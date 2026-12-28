//! Typed server configuration loaded from environment variables.

use std::env;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};

use thiserror::Error;

/// IPv4 or IPv6 CIDR block (or single host IP) used to identify trusted reverse proxies.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct IpCidr {
    network: IpAddr,
    prefix_len: u8,
}

impl IpCidr {
    pub const fn loopback_v4() -> Self {
        Self {
            network: IpAddr::V4(Ipv4Addr::LOCALHOST),
            prefix_len: 32,
        }
    }

    pub const fn loopback_v6() -> Self {
        Self {
            network: IpAddr::V6(Ipv6Addr::LOCALHOST),
            prefix_len: 128,
        }
    }

    pub fn default_trusted_proxies() -> Vec<Self> {
        vec![Self::loopback_v4(), Self::loopback_v6()]
    }

    pub fn parse(raw: &str) -> Result<Self, String> {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            return Err("empty CIDR".to_string());
        }
        if let Some((ip_part, prefix_part)) = trimmed.split_once('/') {
            let ip: IpAddr = ip_part
                .trim()
                .parse()
                .map_err(|_| format!("invalid IP address in '{trimmed}'"))?;
            let max_prefix = match ip {
                IpAddr::V4(_) => 32,
                IpAddr::V6(_) => 128,
            };
            let prefix_len: u8 = prefix_part
                .trim()
                .parse()
                .map_err(|_| format!("invalid CIDR prefix in '{trimmed}'"))?;
            if prefix_len > max_prefix {
                return Err(format!("CIDR prefix out of range in '{trimmed}'"));
            }
            Ok(Self {
                network: ip,
                prefix_len,
            })
        } else {
            let ip: IpAddr = trimmed
                .parse()
                .map_err(|_| format!("invalid IP address '{trimmed}'"))?;
            let prefix_len = match ip {
                IpAddr::V4(_) => 32,
                IpAddr::V6(_) => 128,
            };
            Ok(Self {
                network: ip,
                prefix_len,
            })
        }
    }

    pub fn contains(&self, addr: IpAddr) -> bool {
        match (self.network, addr) {
            (IpAddr::V4(net), IpAddr::V4(candidate)) => Self::match_v4(net, candidate, self.prefix_len),
            (IpAddr::V4(net), IpAddr::V6(candidate)) => candidate
                .to_ipv4_mapped()
                .is_some_and(|v4| Self::match_v4(net, v4, self.prefix_len)),
            (IpAddr::V6(net), IpAddr::V6(candidate)) => Self::match_v6(net, candidate, self.prefix_len),
            (IpAddr::V6(net), IpAddr::V4(candidate)) => {
                Self::match_v6(net, candidate.to_ipv6_mapped(), self.prefix_len)
            }
        }
    }

    fn match_v4(net: Ipv4Addr, candidate: Ipv4Addr, prefix_len: u8) -> bool {
        let mask = if prefix_len == 0 {
            0u32
        } else {
            !0u32 << (32 - prefix_len)
        };
        (u32::from(net) & mask) == (u32::from(candidate) & mask)
    }

    fn match_v6(net: Ipv6Addr, candidate: Ipv6Addr, prefix_len: u8) -> bool {
        let mask = if prefix_len == 0 {
            0u128
        } else {
            !0u128 << (128 - prefix_len)
        };
        (u128::from(net) & mask) == (u128::from(candidate) & mask)
    }
}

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
    pub host: String,
    pub port: u16,
    pub cors_allowed_origins: Vec<String>,
    pub public_origins: Vec<String>,
    pub default_locale: String,
    pub default_currency: String,
    pub database_url: Option<String>,
    pub db_max_connections: u32,
    pub db_auto_migrate: bool,
    pub db_seed_demo: bool,
    pub allow_in_memory_db: bool,
    pub trusted_proxy_hops: usize,
    pub trusted_proxy_cidrs: Vec<IpCidr>,
    pub allow_sandbox_payments: bool,
    #[cfg_attr(not(feature = "embedded-db"), allow(dead_code))]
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
            _ => {
                #[cfg(not(debug_assertions))]
                {
                    return Err(ConfigError::MissingVar { var: "APP_ENV" });
                }
                #[cfg(debug_assertions)]
                {
                    AppEnv::Dev
                }
            }
        };

        let host = env::var("API_HOST")
            .or_else(|_| env::var("HOST"))
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| "127.0.0.1".to_string());

        let port = if env::var("API_PORT")
            .ok()
            .is_some_and(|v| !v.trim().is_empty())
        {
            parse_port_env("API_PORT", 8080)?
        } else {
            parse_port_env("PORT", 8080)?
        };

        let cors_allowed_origins = env::var("CORS_ALLOWED_ORIGINS")
            .ok()
            .map(|raw| {
                raw.split(',')
                    .map(|origin| origin.trim().to_string())
                    .filter(|origin| !origin.is_empty())
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();

        let public_origins = env::var("PUBLIC_APP_ORIGINS")
            .ok()
            .map(|raw| {
                raw.split(',')
                    .map(|origin| origin.trim().trim_end_matches('/').to_ascii_lowercase())
                    .filter(|origin| !origin.is_empty())
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();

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

        validate_public_origins(env, &public_origins)?;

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
        let db_seed_demo = parse_bool_env("DB_SEED_DEMO", false)?;
        let allow_in_memory_db = parse_bool_env("ALLOW_IN_MEMORY_DB", false)?;
        let trusted_proxy_hops = match env::var("TRUSTED_PROXY_HOPS") {
            Ok(raw) if !raw.trim().is_empty() => {
                raw.trim().parse::<usize>().map_err(|_| ConfigError::InvalidValue {
                    var: "TRUSTED_PROXY_HOPS",
                    value: raw,
                })?
            }
            _ => 0,
        };
        let trusted_proxy_cidrs = match env::var("TRUSTED_PROXY_CIDRS") {
            Ok(raw) if !raw.trim().is_empty() => {
                let mut parsed = Vec::new();
                for entry in raw.split(',').map(str::trim).filter(|s| !s.is_empty()) {
                    let cidr = IpCidr::parse(entry).map_err(|_| ConfigError::InvalidValue {
                        var: "TRUSTED_PROXY_CIDRS",
                        value: entry.to_string(),
                    })?;
                    parsed.push(cidr);
                }
                if parsed.is_empty() {
                    IpCidr::default_trusted_proxies()
                } else {
                    parsed
                }
            }
            _ => IpCidr::default_trusted_proxies(),
        };
        let allow_sandbox_payments =
            parse_bool_env("ALLOW_SANDBOX_PAYMENTS", env == AppEnv::Dev)?;
        if env == AppEnv::Prod && allow_sandbox_payments {
            return Err(ConfigError::InvalidValue {
                var: "ALLOW_SANDBOX_PAYMENTS",
                value: "true".to_string(),
            });
        }
        let embedded_pg_port = parse_port_env("EMBEDDED_PG_PORT", DEFAULT_EMBEDDED_PG_PORT)?;

        Ok(Self {
            env,
            host,
            port,
            cors_allowed_origins,
            public_origins,
            default_locale,
            default_currency,
            database_url,
            db_max_connections,
            db_auto_migrate,
            db_seed_demo,
            allow_in_memory_db,
            trusted_proxy_hops,
            trusted_proxy_cidrs,
            allow_sandbox_payments,
            embedded_pg_port,
        })
    }

    /// Resolves the TCP address the API server binds to.
    pub fn bind_addr(&self) -> Result<SocketAddr, ConfigError> {
        let joined = format!("{}:{}", self.host, self.port);
        joined.parse().map_err(|_| ConfigError::InvalidValue {
            var: "API_HOST",
            value: joined,
        })
    }
}

fn validate_public_origins(env: AppEnv, public_origins: &[String]) -> Result<(), ConfigError> {
    if matches!(env, AppEnv::Staging | AppEnv::Prod) && public_origins.is_empty() {
        return Err(ConfigError::MissingVar {
            var: "PUBLIC_APP_ORIGINS",
        });
    }

    for origin in public_origins {
        let valid = origin
            .strip_prefix("https://")
            .or_else(|| origin.strip_prefix("http://"))
            .is_some_and(|rest| !rest.is_empty() && !rest.contains('/'));
        if !valid {
            return Err(ConfigError::InvalidValue {
                var: "PUBLIC_APP_ORIGINS",
                value: origin.clone(),
            });
        }
    }

    Ok(())
}

fn parse_port_env(var: &'static str, default: u16) -> Result<u16, ConfigError> {
    match env::var(var) {
        Ok(raw) if !raw.trim().is_empty() => {
            let parsed: u16 = raw.trim().parse().map_err(|_| ConfigError::InvalidValue {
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
    fn parses_and_matches_ip_cidrs() {
        let docker_net = IpCidr::parse("172.16.0.0/12").unwrap();
        assert!(docker_net.contains("172.18.0.4".parse().unwrap()));
        assert!(!docker_net.contains("192.168.1.1".parse().unwrap()));

        let single = IpCidr::parse("10.0.0.5").unwrap();
        assert!(single.contains("10.0.0.5".parse().unwrap()));
        assert!(!single.contains("10.0.0.6".parse().unwrap()));

        let v6 = IpCidr::parse("fd00::/8").unwrap();
        assert!(v6.contains("fd12:3456::1".parse().unwrap()));
        assert!(!v6.contains("2001:db8::1".parse().unwrap()));

        assert!(IpCidr::parse("10.0.0.1/33").is_err());
        assert!(IpCidr::parse("not-an-ip").is_err());
    }

    #[test]
    fn parses_known_app_envs() {
        assert_eq!(AppEnv::parse("dev").unwrap(), AppEnv::Dev);
        assert_eq!(AppEnv::parse("Production").unwrap(), AppEnv::Prod);
        assert_eq!(AppEnv::parse("staging").unwrap(), AppEnv::Staging);
        assert!(AppEnv::parse("unknown").is_err());
    }

    #[test]
    fn requires_valid_public_app_origins_in_staging_and_prod() {
        assert!(validate_public_origins(AppEnv::Dev, &[]).is_ok());
        assert!(matches!(
            validate_public_origins(AppEnv::Staging, &[]),
            Err(ConfigError::MissingVar {
                var: "PUBLIC_APP_ORIGINS"
            })
        ));
        assert!(matches!(
            validate_public_origins(AppEnv::Prod, &[]),
            Err(ConfigError::MissingVar {
                var: "PUBLIC_APP_ORIGINS"
            })
        ));
        assert!(validate_public_origins(
            AppEnv::Prod,
            &["https://kursingo.pl".to_string()]
        )
        .is_ok());
        assert!(matches!(
            validate_public_origins(AppEnv::Prod, &["kursingo.pl".to_string()]),
            Err(ConfigError::InvalidValue {
                var: "PUBLIC_APP_ORIGINS",
                ..
            })
        ));
        assert!(matches!(
            validate_public_origins(AppEnv::Staging, &["https://kursingo.pl/path".to_string()]),
            Err(ConfigError::InvalidValue {
                var: "PUBLIC_APP_ORIGINS",
                ..
            })
        ));
    }
}
