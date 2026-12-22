//! Typed server configuration loaded from environment variables.

use std::env;

use thiserror::Error;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AppEnv {
    Dev,
    Staging,
    Prod,
}

impl AppEnv {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Dev => "dev",
            Self::Staging => "staging",
            Self::Prod => "prod",
        }
    }

    fn parse(raw: &str) -> Result<Self, ConfigError> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "dev" | "development" => Ok(Self::Dev),
            "staging" => Ok(Self::Staging),
            "prod" | "production" => Ok(Self::Prod),
            other => Err(ConfigError::InvalidValue {
                var: "APP_ENV",
                value: other.to_string(),
            }),
        }
    }
}

/// Default TCP port for the optional project-local embedded PostgreSQL in dev.
pub const DEFAULT_EMBEDDED_PG_PORT: u16 = 5439;

#[derive(Debug, Clone)]
pub struct AppConfig {
    pub env: AppEnv,
    pub default_locale: String,
    pub default_currency: String,
    pub database_url: Option<String>,
    pub db_max_connections: u32,
    pub db_auto_migrate: bool,
    pub db_seed_demo: bool,
    pub db_seed_demo_explicit: bool,
    pub allow_in_memory_db: bool,
    pub embedded_pg_port: u16,
}

#[derive(Debug, Error)]
pub enum ConfigError {
    #[error("missing required environment variable {var}")]
    MissingVar { var: &'static str },

    #[error("invalid value '{value}' for environment variable {var}")]
    InvalidValue { var: &'static str, value: String },
}

impl AppConfig {
    /// Loads configuration from the process environment (after optional `.env` load).
    pub fn from_env() -> Result<Self, ConfigError> {
        let env = match env::var("APP_ENV") {
            Ok(v) if !v.trim().is_empty() => AppEnv::parse(&v)?,
            _ => AppEnv::Dev,
        };

        let default_locale = env::var("DEFAULT_LOCALE")
            .ok()
            .filter(|v| !v.trim().is_empty())
            .unwrap_or_else(|| "pl".to_string());

        let default_currency = env::var("DEFAULT_CURRENCY")
            .ok()
            .filter(|v| !v.trim().is_empty())
            .map(|v| v.to_ascii_uppercase())
            .unwrap_or_else(|| "PLN".to_string());

        let database_url = env::var("DATABASE_URL")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty());

        if matches!(env, AppEnv::Staging | AppEnv::Prod) && database_url.is_none() {
            return Err(ConfigError::MissingVar {
                var: "DATABASE_URL",
            });
        }

        let db_max_connections = match env::var("DB_MAX_CONNECTIONS") {
            Ok(v) if !v.trim().is_empty() => {
                let parsed: u32 = v.trim().parse().map_err(|_| ConfigError::InvalidValue {
                    var: "DB_MAX_CONNECTIONS",
                    value: v.clone(),
                })?;
                if parsed == 0 {
                    return Err(ConfigError::InvalidValue {
                        var: "DB_MAX_CONNECTIONS",
                        value: v,
                    });
                }
                parsed
            }
            _ => 10,
        };

        let db_auto_migrate = parse_bool_env("DB_AUTO_MIGRATE", false)?;
        let db_seed_demo_explicit = env::var("DB_SEED_DEMO")
            .ok()
            .is_some_and(|v| !v.trim().is_empty());
        let db_seed_demo = parse_bool_env("DB_SEED_DEMO", false)?;
        let allow_in_memory_db = parse_bool_env("ALLOW_IN_MEMORY_DB", false)?;
        let embedded_pg_port = parse_port_env("EMBEDDED_PG_PORT", DEFAULT_EMBEDDED_PG_PORT)?;

        Ok(Self {
            env,
            default_locale,
            default_currency,
            database_url,
            db_max_connections,
            db_auto_migrate,
            db_seed_demo,
            db_seed_demo_explicit,
            allow_in_memory_db,
            embedded_pg_port,
        })
    }
}

fn parse_port_env(var: &'static str, default: u16) -> Result<u16, ConfigError> {
    match env::var(var) {
        Ok(raw) if !raw.trim().is_empty() => {
            let parsed: u16 = raw
                .trim()
                .parse()
                .map_err(|_| ConfigError::InvalidValue {
                    var,
                    value: raw.clone(),
                })?;
            if parsed == 0 {
                return Err(ConfigError::InvalidValue { var, value: raw });
            }
            Ok(parsed)
        }
        _ => Ok(default),
    }
}

fn parse_bool_env(var: &'static str, default: bool) -> Result<bool, ConfigError> {
    match env::var(var) {
        Ok(raw) if !raw.trim().is_empty() => match raw.trim().to_ascii_lowercase().as_str() {
            "true" | "1" | "yes" => Ok(true),
            "false" | "0" | "no" => Ok(false),
            other => Err(ConfigError::InvalidValue {
                var,
                value: other.to_string(),
            }),
        },
        _ => Ok(default),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_known_app_envs() {
        assert_eq!(AppEnv::parse("dev").unwrap(), AppEnv::Dev);
        assert_eq!(AppEnv::parse("Production").unwrap(), AppEnv::Prod);
        assert_eq!(AppEnv::parse("staging").unwrap(), AppEnv::Staging);
        assert!(AppEnv::parse("unknown").is_err());
    }
}
