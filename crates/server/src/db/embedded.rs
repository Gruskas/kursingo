//! Persistent, project-local embedded PostgreSQL 17 server for development without Docker.
//!
//! All state, cached binaries, and temporary files are isolated inside `<project>/.data/`:
//! - `<project>/.data/postgres` — persistent PostgreSQL cluster (`PGDATA`)
//! - `<project>/.data/pg-cache` — downloaded PostgreSQL 17 binaries
//! - `<project>/.data/tmp` — password file and (on Unix) socket directory
//!
//! Compiled only when the optional `embedded-db` Cargo feature is enabled so production
//! binaries remain small and strictly require an explicit `DATABASE_URL`.

use std::collections::HashMap;
use std::fs;
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::time::Duration;

use anyhow::{Context, bail};
use postgresql_embedded::{BOOTSTRAP_SUPERUSER, PostgreSQL, Settings, Status, V17};

const EMBEDDED_PG_HOST: &str = "127.0.0.1";
const EMBEDDED_PG_DB: &str = "kursingo_dev";
const EMBEDDED_PG_PASSWORD: &str = "kursingo_dev_password";
const THESEUS_RELEASES_URL: &str = "https://github.com/theseus-rs/postgresql-binaries";
const PG_COMMAND_TIMEOUT_SECS: u64 = 60;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EmbeddedPaths {
    pub root: PathBuf,
    pub data_dir: PathBuf,
    pub cache_dir: PathBuf,
    pub tmp_dir: PathBuf,
    pub password_file: PathBuf,
}

/// Running handle to the project-local embedded PostgreSQL instance.
pub struct EmbeddedPostgres {
    instance: PostgreSQL,
    database_url: String,
    paths: EmbeddedPaths,
    port: u16,
}

impl EmbeddedPostgres {
    /// Starts (and installs/initializes on first run) the persistent PostgreSQL 17 instance
    /// inside `<project>/.data/`.
    pub async fn start(port: u16) -> anyhow::Result<Self> {
        let project_root = resolve_project_root()?;
        let paths = prepare_data_dirs(&project_root)?;

        let already_cached = has_cached_binaries(&paths.cache_dir);
        let already_initialized = paths.data_dir.join("postgresql.conf").exists();

        if !already_initialized && paths.password_file.exists() {
            let _ = fs::remove_file(&paths.password_file);
        }

        // Construct `Settings` directly instead of calling `Settings::new()` so
        // `postgresql_embedded` never allocates scratch directories in the OS temp folder.
        let mut configuration = HashMap::new();
        configuration.insert("listen_addresses".to_string(), EMBEDDED_PG_HOST.to_string());
        configuration.insert("timezone".to_string(), "UTC".to_string());
        configuration.insert("log_timezone".to_string(), "UTC".to_string());

        #[cfg(unix)]
        let socket_dir = Some(paths.tmp_dir.clone());
        #[cfg(not(unix))]
        let socket_dir = None;

        let settings = Settings {
            releases_url: THESEUS_RELEASES_URL.to_string(),
            version: V17.clone(),
            installation_dir: paths.cache_dir.clone(),
            password_file: paths.password_file.clone(),
            data_dir: paths.data_dir.clone(),
            host: EMBEDDED_PG_HOST.to_string(),
            port,
            username: BOOTSTRAP_SUPERUSER.to_string(),
            password: EMBEDDED_PG_PASSWORD.to_string(),
            temporary: false,
            timeout: Some(Duration::from_secs(PG_COMMAND_TIMEOUT_SECS)),
            configuration,
            trust_installation_dir: false,
            socket_dir,
        };

        let mut instance = PostgreSQL::new(settings);

        // If our own `.data/postgres` was left running after an abrupt kill/window close,
        // stop that orphaned instance cleanly before checking the port.
        if is_orphaned_local_cluster(&paths.data_dir, port) {
            tracing::warn!(
                port = port,
                data_dir = %paths.data_dir.display(),
                "detected leftover local PostgreSQL from an interrupted run; stopping it cleanly before restart"
            );
            instance.setup().await.with_context(|| {
                format!(
                    "nie udało się przygotować narzędzi PostgreSQL w '{}' do zatrzymania osieroconego procesu",
                    paths.cache_dir.display()
                )
            })?;
            let _ = instance.stop().await;
        }

        ensure_port_available(EMBEDDED_PG_HOST, port)?;

        tracing::info!(
            host = EMBEDDED_PG_HOST,
            port = port,
            data_dir = %paths.data_dir.display(),
            cache_dir = %paths.cache_dir.display(),
            tmp_dir = %paths.tmp_dir.display(),
            cached = already_cached,
            initialized = already_initialized,
            "starting project-local embedded PostgreSQL 17"
        );

        if !already_cached {
            tracing::info!(
                cache_dir = %paths.cache_dir.display(),
                "first run: downloading PostgreSQL 17 binaries into .data/pg-cache (reused on subsequent starts)"
            );
        }

        instance.setup().await.with_context(|| {
            format!(
                "nie udało się zainstalować lub zainicjalizować lokalnego PostgreSQL 17 w '{}' (cache: '{}')",
                paths.data_dir.display(),
                paths.cache_dir.display()
            )
        })?;

        instance.start().await.with_context(|| {
            format!(
                "nie udało się uruchomić lokalnego PostgreSQL na {EMBEDDED_PG_HOST}:{port} (sprawdź logi: '{}')",
                paths.data_dir.join("start.log").display()
            )
        })?;

        let db_exists = instance
            .database_exists(EMBEDDED_PG_DB)
            .await
            .context("nie udało się sprawdzić istnienia lokalnej bazy kursingo_dev")?;

        if !db_exists {
            instance
                .create_database(EMBEDDED_PG_DB)
                .await
                .with_context(|| {
                    format!("nie udało się utworzyć lokalnej bazy '{EMBEDDED_PG_DB}'")
                })?;
            tracing::info!(
                database = EMBEDDED_PG_DB,
                "created local PostgreSQL database"
            );
        }

        let database_url = instance.settings().url(EMBEDDED_PG_DB);
        tracing::info!(
            host = EMBEDDED_PG_HOST,
            port = port,
            database = EMBEDDED_PG_DB,
            data_dir = %paths.data_dir.display(),
            "project-local embedded PostgreSQL 17 is ready"
        );

        Ok(Self {
            instance,
            database_url,
            paths,
            port,
        })
    }

    pub fn database_url(&self) -> &str {
        &self.database_url
    }

    pub fn port(&self) -> u16 {
        self.port
    }

    pub fn paths(&self) -> &EmbeddedPaths {
        &self.paths
    }

    /// Gracefully stops the PostgreSQL process so Windows file locks and PID files are released cleanly.
    pub async fn stop(self) {
        if self.instance.status() == Status::Started {
            tracing::info!(
                port = self.port,
                data_dir = %self.paths.data_dir.display(),
                "stopping project-local embedded PostgreSQL"
            );
            match self.instance.stop().await {
                Ok(()) => tracing::info!("project-local embedded PostgreSQL stopped cleanly"),
                Err(err) => tracing::warn!(
                    error = %err,
                    "failed to stop embedded PostgreSQL cleanly during shutdown"
                ),
            }
        }
    }
}

fn resolve_project_root() -> anyhow::Result<PathBuf> {
    if let Ok(explicit) = std::env::var("EMBEDDED_PG_DATA_ROOT") {
        let trimmed = explicit.trim();
        if !trimmed.is_empty() {
            return Ok(PathBuf::from(trimmed));
        }
    }

    let cwd = std::env::current_dir().context("failed to read current working directory")?;
    for ancestor in cwd.ancestors() {
        if ancestor.join("Cargo.toml").is_file() && ancestor.join("migrations").is_dir() {
            return Ok(ancestor.to_path_buf());
        }
    }

    Ok(cwd)
}

fn prepare_data_dirs(project_root: &Path) -> anyhow::Result<EmbeddedPaths> {
    let root = project_root.join(".data");
    let data_dir = root.join("postgres");
    let cache_dir = root.join("pg-cache");
    let tmp_dir = root.join("tmp");
    let password_file = tmp_dir.join(".pgpass");

    for dir in [&root, &data_dir, &cache_dir, &tmp_dir] {
        fs::create_dir_all(dir).with_context(|| {
            format!(
                "nie udało się utworzyć katalogu lokalnej bazy '{}'",
                dir.display()
            )
        })?;
    }

    Ok(EmbeddedPaths {
        root,
        data_dir,
        cache_dir,
        tmp_dir,
        password_file,
    })
}

fn has_cached_binaries(cache_dir: &Path) -> bool {
    fs::read_dir(cache_dir)
        .ok()
        .map(|entries| {
            entries
                .flatten()
                .any(|entry| entry.path().join("bin").is_dir())
        })
        .unwrap_or(false)
}

fn is_orphaned_local_cluster(data_dir: &Path, port: u16) -> bool {
    let pid_file = data_dir.join("postmaster.pid");
    let Ok(content) = fs::read_to_string(&pid_file) else {
        return false;
    };
    let mut lines = content.lines();
    let _pid = lines.next();
    let _dir = lines.next();
    let _started = lines.next();
    let pid_port = lines
        .next()
        .and_then(|line| line.trim().parse::<u16>().ok());
    pid_port == Some(port)
}

fn ensure_port_available(host: &str, port: u16) -> anyhow::Result<()> {
    match TcpListener::bind((host, port)) {
        Ok(listener) => {
            drop(listener);
            Ok(())
        }
        Err(err) => bail!(
            "Port {host}:{port} jest już zajęty ({err}). Nie można uruchomić lokalnego PostgreSQL (.data/postgres). \
             Zatrzymaj proces używający tego portu, ustaw inny EMBEDDED_PG_PORT w .env albo podaj własny DATABASE_URL."
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_busy_tcp_port_with_clear_message() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).expect("bind ephemeral port");
        let port = listener.local_addr().unwrap().port();

        let err = ensure_port_available("127.0.0.1", port).unwrap_err();
        let msg = err.to_string();
        assert!(msg.contains(&port.to_string()));
        assert!(msg.contains("EMBEDDED_PG_PORT"));
        assert!(msg.contains("DATABASE_URL"));
    }

    #[test]
    fn prepares_isolated_data_subdirectories() {
        let unique = format!("kursingo-embedded-test-{}", uuid::Uuid::new_v4());
        let base = std::env::temp_dir().join(unique);
        let paths = prepare_data_dirs(&base).expect("create dirs");

        assert!(paths.root.ends_with(".data"));
        assert!(paths.data_dir.is_dir());
        assert!(paths.cache_dir.is_dir());
        assert!(paths.tmp_dir.is_dir());
        assert_eq!(paths.password_file, paths.tmp_dir.join(".pgpass"));

        let _ = fs::remove_dir_all(&base);
    }
}
