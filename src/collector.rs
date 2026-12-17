use std::time::Duration;
use chrono::Utc;
use serde::Deserialize;
use sqlx::PgPool;

// for answers from the sources
#[derive(Deserialize)]
struct Ticker {
    symbol: String,
    price: String,
}

async fn fetch_with_retry(client: &reqwest::Client, url: &str, symbols:&str) -> anyhow::Result<Vec<Ticker>> {
    let mut delay = Duration::from_secs(1);
    let mut last_err = None;

    for attempt in 1..=3 {
        // an attempt sends, checks, parses the json
        let result = async {
            let resp = client
                .get(url)
                .query(&[("symbols", symbols)])
                .send()
                .await?
                .error_for_status()?;
            Ok::<_, reqwest::Error>(resp.json::<Vec<Ticker>>().await?)
        }.await;

        match result {
            Ok(tickers) => return Ok(tickers),
            Err(e) => {
                tracing::warn!(attempt, error = %e, "request to API failed");
                last_err = Some(e);
                if attempt < 3 {
                    tokio::time::sleep(delay).await;
                    delay *= 2;
                }
            }
        }
    }

    Err(anyhow::anyhow!("all 3 attempts failed: {}", last_err.unwrap()))
}

async fn collect_source(pool: &PgPool, client: &reqwest::Client, source_id: i32, base_url: &str) -> anyhow::Result<()> {
    // which pairs do we track from the metrics table?
    let metrics: Vec<(i32, String)> = sqlx::query_as("SELECT id, name FROM metrics")
        .fetch_all(pool)
        .await?;

    // build the json vec for the request
    let names: Vec<&str> = metrics.iter().map(|(_, n)| n.as_str()).collect();
    let symbols = serde_json::to_string(&names)?;
    
    let url = format!("{}/api/v3/ticker/price", base_url);
    
    let tickers = fetch_with_retry(client, &url, &symbols).await?;
    
    // match each ticker to its metric id and parse the price
    let mut ids: Vec<i32> = Vec::new();
    let mut values: Vec<f64> = Vec::new();
    for t in tickers {
        let Some((id, _)) = metrics.iter().find(|(_, n)| *n == t.symbol) else {
            tracing::warn!(symbol = ?t.symbol, "NO MATCH in metrics");
            continue; // a symbol we dont track 
        };

        match t.price.parse::<f64>() {
            Ok(v) => {
                ids.push(*id);
                values.push(v);
            },

            Err(e) => tracing::error!(symbol = %t.symbol, error = %e, "bad price"),
        }
    }

    // unpack the two vecs into rows
    sqlx::query(
        "INSERT INTO measurements (source_id, metric_id, value, measured_at)
         SELECT $1::int, t.m, t.v, $4::timestamptz
         FROM UNNEST($2::int[], $3::float8[]) AS t(m, v)
         ON CONFLICT DO NOTHING",
    ).bind(source_id)
    .bind(&ids)
    .bind(&values)
    .bind(Utc::now())
    .execute(pool)
    .await?;

    tracing::info!(source_id, saved = ids.len(), "measurements saved");
    Ok(())
}

pub async fn run(pool: PgPool) {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .build()
        .expect("failed to build HTTP client");

    let mut interval = tokio::time::interval(Duration::from_secs(10));

    loop {
        interval.tick().await;

        let sources: Vec<(i32, String)> = match sqlx::query_as("SELECT id, base_url FROM sources WHERE is_active")
            .fetch_all(&pool)
            .await {
                Ok(s) => s,
                Err(e) => {
                    tracing::error!(error = %e, "failed to read sources");
                    continue; // skip this tick, try again at the next one
                }
            };

        for (id, base_url) in sources {
            if let Err(e) = collect_source(&pool, &client, id, &base_url).await {
                tracing::error!(source_id = id, error = %e, "collection failed");
            }
        }
    }
}