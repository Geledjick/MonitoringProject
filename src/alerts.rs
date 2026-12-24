use std::time::Duration;

use axum::{
    extract::{Query, State},
    http::StatusCode,
    response::Html,
    Json,
};
use serde::Deserialize;
use sqlx::PgPool;

use crate::api::{db_err, ApiError, AppState};

fn bad(msg: &str) -> ApiError {
    (StatusCode::BAD_REQUEST, msg.to_string())
}

// handlers
#[derive(Deserialize)]
pub struct NewAlert {
    email: String,
    source_id: i32,
    metric_id: i32,
    direction: String, // "above" or "below"
    price: f64,
}

pub async fn create_alert(
    State(state): State<AppState>,
    Json(a): Json<NewAlert>,
) -> Result<StatusCode, ApiError> {
    let email = a.email.trim().to_lowercase();
    if !email.contains('@') || email.len() > 254 {
        return Err(bad("invalid email"));
    }
    if !a.price.is_finite() || a.price <= 0.0 {
        return Err(bad("price must be a positive number"));
    }
    // "above X" is stored as max_value = X, "below X" as min_value = X
    let (min, max) = match a.direction.as_str() {
        "above" => (None, Some(a.price)),
        "below" => (Some(a.price), None),
        _ => return Err(bad("direction must be above or below")),
    };

    // Without accounts, this cap keeps one address from filling the table
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM thresholds WHERE email = $1")
        .bind(&email)
        .fetch_one(&state.pool)
        .await
        .map_err(db_err)?;
    if count >= 5 {
        return Err(bad("limit of 5 alerts per email"));
    }

    sqlx::query(
        "INSERT INTO thresholds (email, source_id, metric_id, min_value, max_value)
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(&email)
    .bind(a.source_id)
    .bind(a.metric_id)
    .bind(min)
    .bind(max)
    .execute(&state.pool)
    .await
    .map_err(db_err)?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
pub struct TokenParam {
    token: String,
}

pub async fn unsubscribe(
    State(state): State<AppState>,
    Query(p): Query<TokenParam>,
) -> Result<Html<&'static str>, ApiError> {
    let r = sqlx::query("DELETE FROM thresholds WHERE unsubscribe_token = $1")
        .bind(&p.token)
        .execute(&state.pool)
        .await
        .map_err(db_err)?;
    let page = if r.rows_affected() > 0 {
        "<body style=\"font-family:sans-serif;background:#0b0e11;color:#eaecef;text-align:center;padding-top:80px\">\
         <h2>Done</h2><p>This alert was removed.</p></body>"
    } else {
        "<body style=\"font-family:sans-serif;background:#0b0e11;color:#eaecef;text-align:center;padding-top:80px\">\
         <h2>Link is invalid or already used</h2></body>"
    };
    Ok(Html(page))
}

// brevo
struct Mailer {
    client: reqwest::Client,
    api_key: String,
    from_email: String,
    from_name: String,
    public_url: String,
}

fn build_mailer() -> Option<Mailer> {
    Some(Mailer {
        client: reqwest::Client::builder()
            .timeout(Duration::from_secs(10))
            .build()
            .ok()?,
        api_key: std::env::var("BREVO_API_KEY").ok()?,
        from_email: std::env::var("MAIL_FROM_EMAIL").ok()?,
        from_name: std::env::var("MAIL_FROM_NAME").unwrap_or_else(|_| "Crypto Monitor".into()),
        public_url: std::env::var("PUBLIC_URL").unwrap_or_else(|_| "http://127.0.0.1:8080".into()),
    })
}

async fn send(m: &Mailer, to: &str, subject: &str, text: String) -> anyhow::Result<()> {
    let resp = m
        .client
        .post("https://api.brevo.com/v3/smtp/email")
        .header("api-key", &m.api_key)
        .json(&serde_json::json!({
            "sender": { "name": m.from_name, "email": m.from_email },
            "to": [ { "email": to } ],
            "subject": subject,
            "textContent": text,
        }))
        .send()
        .await?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        anyhow::bail!("Brevo answered {status}: {body}"); // the body explains what is wrong
    }
    Ok(())
}

// background task
#[derive(sqlx::FromRow)]
struct Due {
    id: i32,
    email: String,
    metric: String,
    min_value: Option<f64>,
    max_value: Option<f64>,
    unsubscribe_token: String,
    value: f64,
}

pub async fn run(pool: PgPool) {
    let Some(mailer) = build_mailer() else {
        tracing::warn!("BREVO_API_KEY / MAIL_FROM_EMAIL not set: email alerts are disabled");
        return;
    };
    let mut interval = tokio::time::interval(Duration::from_secs(30));

    loop {
        interval.tick().await;

        // active rules
        let due: Vec<Due> = match sqlx::query_as(
            "SELECT t.id, t.email, m.name AS metric, t.min_value, t.max_value,
                    t.unsubscribe_token, lt.value
             FROM thresholds t
             JOIN metrics m ON m.id = t.metric_id
             JOIN LATERAL (
                 SELECT value, measured_at FROM measurements
                 WHERE source_id = t.source_id AND metric_id = t.metric_id
                 ORDER BY measured_at DESC LIMIT 1) lt ON true
             WHERE t.is_active
               AND lt.measured_at > now() - interval '5 minutes'
               AND (t.last_alert_at IS NULL OR t.last_alert_at < now() - interval '30 minutes')
               AND ((t.max_value IS NOT NULL AND lt.value > t.max_value)
                 OR (t.min_value IS NOT NULL AND lt.value < t.min_value))",
        )
        .fetch_all(&pool)
        .await
        {
            Ok(v) => v,
            Err(e) => {
                tracing::error!(error = %e, "alert query failed");
                continue;
            }
        };

        for d in due {
            let what = match (d.max_value, d.min_value) {
                (Some(max), _) if d.value > max => {
                    format!("{} is now {:.2}, above your limit of {:.2}.", d.metric, d.value, max)
                }
                (_, Some(min)) if d.value < min => {
                    format!("{} is now {:.2}, below your limit of {:.2}.", d.metric, d.value, min)
                }
                _ => continue,
            };
            let text = format!(
                "{what}\n\nStop this alert: {}/api/unsubscribe?token={}\n",
                mailer.public_url, d.unsubscribe_token
            );

            match send(&mailer, &d.email, &format!("Price alert: {}", d.metric), text).await {
                Ok(()) => {
                    tracing::info!(to = %d.email, metric = %d.metric, "alert sent");
                    if let Err(e) =
                        sqlx::query("UPDATE thresholds SET last_alert_at = now() WHERE id = $1")
                            .bind(d.id)
                            .execute(&pool)
                            .await
                    {
                        tracing::error!(error = %e, "failed to update last_alert_at");
                    }
                }

                Err(e) => tracing::error!(to = %d.email, error = %e, "failed to send alert"),
            }
        }
    }
}