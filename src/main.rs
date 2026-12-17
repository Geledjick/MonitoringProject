use anyhow::Ok;
use sqlx::postgres::PgPoolOptions;

mod collector;
mod api;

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

    tokio::spawn(collector::run(pool.clone())); // copy cuz pool is shared link

    let app = api::router(api::AppState { pool });
    let listener = tokio::net::TcpListener::bind("127.0.0.1:8080").await?;
    
    tracing::info!("API listening on http://127.0.0.1:8080");
    axum::serve(listener, app).with_graceful_shutdown(async {
        tokio::signal::ctrl_c().await.ok();
    }).await?;
    
    tracing::info!("shutting down");
    
    Ok(())
}