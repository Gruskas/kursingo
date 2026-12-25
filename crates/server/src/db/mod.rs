//! PostgreSQL connection pool, migration runner, and health probe helpers.

#[cfg(feature = "embedded-db")]
pub mod embedded;
pub mod seed;

use std::time::Duration;

use anyhow::Context;
use kursingo_shared::cities::{POLISH_CITIES, normalize_pl};
use sqlx::{PgPool, migrate::Migrator, postgres::PgPoolOptions};

/// Embedded SQLx migrations loaded from the workspace `migrations/` directory.
static MIGRATOR: Migrator = sqlx::migrate!("../../migrations");

/// Creates a bounded PostgreSQL connection pool using safe defaults.
pub async fn create_pool(database_url: &str, max_connections: u32) -> anyhow::Result<PgPool> {
    PgPoolOptions::new()
        .max_connections(max_connections)
        .acquire_timeout(Duration::from_secs(5))
        .idle_timeout(Duration::from_secs(300))
        .connect(database_url)
        .await
        .context("failed to connect to PostgreSQL")
}

/// Runs all pending embedded migrations against `pool` and syncs the Polish city directory.
pub async fn run_migrations(pool: &PgPool) -> anyhow::Result<()> {
    MIGRATOR
        .run(pool)
        .await
        .context("failed to apply PostgreSQL migrations")?;
    sync_city_coordinates(pool).await
}

/// Keeps the `city_coordinates` lookup table synchronized with `kursingo_shared::cities::POLISH_CITIES`.
async fn sync_city_coordinates(pool: &PgPool) -> anyhow::Result<()> {
    let mut names = Vec::with_capacity(POLISH_CITIES.len());
    let mut normalized = Vec::with_capacity(POLISH_CITIES.len());
    let mut voivodeships = Vec::with_capacity(POLISH_CITIES.len());
    let mut lats = Vec::with_capacity(POLISH_CITIES.len());
    let mut lons = Vec::with_capacity(POLISH_CITIES.len());

    for city in POLISH_CITIES {
        names.push(city.name);
        normalized.push(normalize_pl(city.name));
        voivodeships.push(city.voivodeship);
        lats.push(city.lat);
        lons.push(city.lon);
    }

    sqlx::query(
        "INSERT INTO city_coordinates (name, normalized_name, voivodeship, latitude, longitude)
         SELECT * FROM UNNEST($1::TEXT[], $2::TEXT[], $3::TEXT[], $4::DOUBLE PRECISION[], $5::DOUBLE PRECISION[])
         ON CONFLICT (name) DO UPDATE SET
            normalized_name = EXCLUDED.normalized_name,
            voivodeship = EXCLUDED.voivodeship,
            latitude = EXCLUDED.latitude,
            longitude = EXCLUDED.longitude",
    )
    .bind(&names)
    .bind(&normalized)
    .bind(&voivodeships)
    .bind(&lats)
    .bind(&lons)
    .execute(pool)
    .await
    .context("failed to sync city_coordinates lookup table")?;

    Ok(())
}

/// Executes a lightweight connectivity check against PostgreSQL.
pub async fn ping(pool: &PgPool) -> Result<(), sqlx::Error> {
    sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(pool)
        .await
        .map(|_| ())
}
