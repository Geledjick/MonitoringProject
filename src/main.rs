use anyhow::Ok;
use sqlx::postgres::PgPoolOptions;

mod collector;
mod api;
mod alerts;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    // read .env
    dotenvy::dotenv().ok();

    // turn on logging to the term
    tracing_subscriber::fmt::init();

    // take the bd url from the env
    let database_url = std::env::var("DATABASE_URL")?;

    // create a conn pool
    let pool = PgPoolOptions::new()
        .max_connections(10)
        .connect(&database_url)
        .await?;
    tracing::info!("connected to database");

    // apply every migrations 
    sqlx::migrate!().run(&pool).await?;
    tracing::info!("migrations applied");

    // copy cuz pool is shared link
    tokio::spawn(collector::run(pool.clone()));
    tokio::spawn(alerts::run(pool.clone()));

    let static_dir = std::env::var("STATIC_DIR")
        .unwrap_or_else(|_| "frontend/dist".into());
    let bind_addr = std::env::var("BIND_ADDR")
        .unwrap_or_else(|_| "127.0.0.1:8080".into());
    
    let app = api::router(api::AppState { pool }, &static_dir);
    let listener = tokio::net::TcpListener::bind(&bind_addr).await?;
    tracing::info!("API listening on http://{bind_addr}");
    
    axum::serve(listener, app).with_graceful_shutdown(async {
        tokio::signal::ctrl_c().await.ok();
    }).await?;
    
    tracing::info!("shutting down");
    
    Ok(())
}