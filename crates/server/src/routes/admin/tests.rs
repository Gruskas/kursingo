//! Security and end-to-end integration test suite for the admin console (`/api/v1/admin/*`).
//!
//! - HTTP router security tests run unconditionally under `cargo test --workspace`.
//! - Full PostgreSQL transactional & trigger integration tests run under
//!   `cargo test --workspace --features embedded-db` using an isolated ephemeral PG17 cluster.

use std::{net::SocketAddr, sync::Arc, time::Duration};

use chrono::Utc;
use http::StatusCode;
use kursingo_shared::auth::AccountRole;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    sync::{RwLock, broadcast},
};
use uuid::Uuid;

use crate::{
    auth::{
        password::hash_password,
        session::{
            ADMIN_SESSION_TTL_SECONDS, SESSION_COOKIE_NAME, SESSION_TTL_SECONDS,
            generate_session_token,
        },
    },
    build_router,
    config::{AppConfig, AppEnv},
    dev_store::DevStore,
    rate_limit::RateLimiter,
    state::AppState,
};

struct RawHttpResponse {
    status: u16,
    headers: Vec<(String, String)>,
    #[allow(dead_code)]
    body: String,
}

impl RawHttpResponse {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    }
}

async fn spawn_test_server(state: AppState) -> SocketAddr {
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind ephemeral test port");
    let addr = listener.local_addr().expect("local addr");
    let router = build_router(state);
    tokio::spawn(async move {
        let _ = axum::serve(
            listener,
            router.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .await;
    });
    addr
}

async fn send_http(
    addr: SocketAddr,
    method: &str,
    path: &str,
    headers: &[(&str, &str)],
    body: Option<&str>,
) -> RawHttpResponse {
    let mut stream = TcpStream::connect(addr).await.expect("connect test server");
    let body_bytes = body.unwrap_or("").as_bytes();
    let mut req = format!(
        "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n",
        addr.port()
    );
    let mut has_content_type = false;
    for (k, v) in headers {
        if k.eq_ignore_ascii_case("content-type") {
            has_content_type = true;
        }
        req.push_str(&format!("{k}: {v}\r\n"));
    }
    if body.is_some() {
        if !has_content_type {
            req.push_str("Content-Type: application/json\r\n");
        }
        req.push_str(&format!("Content-Length: {}\r\n", body_bytes.len()));
    }
    req.push_str("\r\n");

    stream
        .write_all(req.as_bytes())
        .await
        .expect("write request head");
    if !body_bytes.is_empty() {
        stream
            .write_all(body_bytes)
            .await
            .expect("write request body");
    }

    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).await.expect("read response");
    let text = String::from_utf8_lossy(&raw).to_string();
    let (head, raw_body) = text
        .split_once("\r\n\r\n")
        .expect("valid HTTP response with headers/body split");
    let mut lines = head.split("\r\n");
    let status_line = lines.next().expect("status line");
    let status: u16 = status_line
        .split_whitespace()
        .nth(1)
        .expect("status code")
        .parse()
        .expect("numeric status");

    let mut parsed_headers = Vec::new();
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            parsed_headers.push((k.trim().to_ascii_lowercase(), v.trim().to_string()));
        }
    }

    // Handle chunked transfer encoding if present.
    let is_chunked = parsed_headers.iter().any(|(k, v)| {
        k == "transfer-encoding" && v.to_ascii_lowercase().contains("chunked")
    });
    let body = if is_chunked {
        decode_chunked(raw_body)
    } else {
        raw_body.to_string()
    };

    RawHttpResponse {
        status,
        headers: parsed_headers,
        body,
    }
}

fn decode_chunked(input: &str) -> String {
    let mut out = String::new();
    let mut rest = input;
    while let Some((size_line, after_size)) = rest.split_once("\r\n") {
        let size_hex = size_line.split(';').next().unwrap_or("").trim();
        let Ok(len) = usize::from_str_radix(size_hex, 16) else {
            break;
        };
        if len == 0 {
            break;
        }
        if after_size.len() < len {
            out.push_str(after_size);
            break;
        }
        out.push_str(&after_size[..len]);
        rest = after_size[len..].strip_prefix("\r\n").unwrap_or("");
    }
    out
}

fn test_config(env: AppEnv) -> AppConfig {
    AppConfig {
        env,
        host: "127.0.0.1".to_string(),
        port: 0,
        database_url: None,
        db_max_connections: 4,
        db_auto_migrate: false,
        db_seed_demo: false,
        allow_in_memory_db: true,
        allow_sandbox_payments: env == AppEnv::Dev,
        embedded_pg_port: 5439,
        default_locale: "pl".to_string(),
        default_currency: "PLN".to_string(),
        cors_allowed_origins: vec!["https://app.kursingo.pl".to_string()],
        public_origins: Vec::new(),
        trusted_proxy_hops: 0,
        trusted_proxy_cidrs: crate::config::IpCidr::default_trusted_proxies(),
    }
}

fn make_state(
    env: AppEnv,
    db: Option<sqlx::PgPool>,
    dev_store: Option<Arc<DevStore>>,
) -> AppState {
    let (chat_events, _) = broadcast::channel(64);
    let (session_revocations, _) = broadcast::channel(64);
    AppState {
        config: test_config(env),
        db,
        dev_store,
        chat_events,
        account_auth_limiter: RateLimiter::new(5, Duration::from_secs(900)),
        sse_connections: Arc::new(std::sync::Mutex::new(std::collections::HashMap::new())),
        session_revocations,
        cities_cache: Arc::new(RwLock::new(None)),
    }
}

#[tokio::test]
async fn admin_routes_reject_unauthenticated_forged_revoked_and_non_admin_requests() {
    let store = Arc::new(DevStore::new());
    let pw_hash = hash_password("SilneHaslo123!".to_string()).await.unwrap();

    let customer = store
        .register_user(
            "klient@example.com".to_string(),
            pw_hash.clone(),
            "Klient".to_string(),
            "pl".to_string(),
            AccountRole::Customer,
        )
        .unwrap();
    let customer_uid = Uuid::parse_str(&customer.id).unwrap();
    let (cust_tok, cust_hash) = generate_session_token().unwrap();
    store
        .create_session(
            customer_uid,
            cust_hash,
            None,
            Utc::now() + chrono::Duration::hours(1),
        )
        .unwrap();

    let organizer = store
        .register_user(
            "org@example.com".to_string(),
            pw_hash.clone(),
            "Organizator".to_string(),
            "pl".to_string(),
            AccountRole::Organizer,
        )
        .unwrap();
    let org_uid = Uuid::parse_str(&organizer.id).unwrap();
    let (org_tok, org_hash) = generate_session_token().unwrap();
    store
        .create_session(
            org_uid,
            org_hash,
            None,
            Utc::now() + chrono::Duration::hours(1),
        )
        .unwrap();

    let admin_user = store
        .register_user(
            "admin@example.com".to_string(),
            pw_hash,
            "Admin".to_string(),
            "pl".to_string(),
            AccountRole::Admin,
        )
        .unwrap();
    let admin_uid = Uuid::parse_str(&admin_user.id).unwrap();
    let (revoked_tok, revoked_hash) = generate_session_token().unwrap();
    store
        .create_session(
            admin_uid,
            revoked_hash,
            None,
            Utc::now() + chrono::Duration::hours(1),
        )
        .unwrap();
    store.revoke_session_hash(&revoked_hash).unwrap();

    let addr = spawn_test_server(make_state(AppEnv::Dev, None, Some(store))).await;

    let sample_id = Uuid::new_v4();
    let endpoints = [
        ("GET", "/api/v1/admin/overview".to_string()),
        ("GET", "/api/v1/admin/traffic".to_string()),
        ("GET", "/api/v1/admin/users".to_string()),
        ("GET", format!("/api/v1/admin/users/{sample_id}")),
        ("PUT", format!("/api/v1/admin/users/{sample_id}/active")),
        ("PUT", format!("/api/v1/admin/users/{sample_id}/roles")),
        ("POST", format!("/api/v1/admin/users/{sample_id}/sessions/revoke")),
        ("GET", "/api/v1/admin/organizers".to_string()),
        ("GET", format!("/api/v1/admin/organizers/{sample_id}")),
        ("PUT", format!("/api/v1/admin/organizers/{sample_id}/verification")),
        ("GET", "/api/v1/admin/activities".to_string()),
        ("GET", format!("/api/v1/admin/activities/{sample_id}")),
        ("PUT", format!("/api/v1/admin/activities/{sample_id}/status")),
        ("PUT", format!("/api/v1/admin/activities/{sample_id}/featured")),
        ("GET", "/api/v1/admin/orders".to_string()),
        ("GET", format!("/api/v1/admin/orders/{sample_id}")),
        ("GET", "/api/v1/admin/reviews".to_string()),
        ("DELETE", format!("/api/v1/admin/reviews/activity/{sample_id}")),
        ("GET", "/api/v1/admin/categories".to_string()),
        ("POST", "/api/v1/admin/categories".to_string()),
        ("PUT", format!("/api/v1/admin/categories/{sample_id}")),
        ("DELETE", format!("/api/v1/admin/categories/{sample_id}")),
        ("GET", "/api/v1/admin/reports".to_string()),
        ("GET", format!("/api/v1/admin/reports/{sample_id}")),
        ("POST", format!("/api/v1/admin/reports/{sample_id}/resolve")),
        ("PUT", format!("/api/v1/admin/reports/{sample_id}/assign")),
        ("GET", "/api/v1/admin/audit".to_string()),
    ];

    let cust_cookie = format!("{SESSION_COOKIE_NAME}={cust_tok}");
    let org_cookie = format!("{SESSION_COOKIE_NAME}={org_tok}");
    let forged_cookie = format!("{SESSION_COOKIE_NAME}=forged_invalid_token_123456");
    let revoked_cookie = format!("{SESSION_COOKIE_NAME}={revoked_tok}");
    let origin = format!("http://127.0.0.1:{}", addr.port());

    for (method, path) in &endpoints {
        let body = if *method == "GET" { None } else { Some("{}") };

        // 1. Unauthenticated -> 401
        let r_anon = send_http(addr, method, path, &[("Origin", &origin)], body).await;
        assert_eq!(
            r_anon.status,
            StatusCode::UNAUTHORIZED.as_u16(),
            "expected 401 for anonymous {method} {path}"
        );

        // 2. Forged cookie -> 401
        let r_forged = send_http(
            addr,
            method,
            path,
            &[("Cookie", &forged_cookie), ("Origin", &origin)],
            body,
        )
        .await;
        assert_eq!(
            r_forged.status,
            StatusCode::UNAUTHORIZED.as_u16(),
            "expected 401 for forged cookie {method} {path}"
        );

        // 3. Revoked admin cookie -> 401
        let r_revoked = send_http(
            addr,
            method,
            path,
            &[("Cookie", &revoked_cookie), ("Origin", &origin)],
            body,
        )
        .await;
        assert_eq!(
            r_revoked.status,
            StatusCode::UNAUTHORIZED.as_u16(),
            "expected 401 for revoked admin cookie {method} {path}"
        );

        // 4. Customer -> 403
        let r_cust = send_http(
            addr,
            method,
            path,
            &[("Cookie", &cust_cookie), ("Origin", &origin)],
            body,
        )
        .await;
        assert_eq!(
            r_cust.status,
            StatusCode::FORBIDDEN.as_u16(),
            "expected 403 for customer {method} {path}"
        );

        // 5. Organizer -> 403
        let r_org = send_http(
            addr,
            method,
            path,
            &[("Cookie", &org_cookie), ("Origin", &origin)],
            body,
        )
        .await;
        assert_eq!(
            r_org.status,
            StatusCode::FORBIDDEN.as_u16(),
            "expected 403 for organizer {method} {path}"
        );
    }
}

#[tokio::test]
async fn admin_routes_enforce_csrf_security_headers_and_no_store() {
    let store = Arc::new(DevStore::new());
    let pw_hash = hash_password("SilneHaslo123!".to_string()).await.unwrap();
    let admin = store
        .register_user(
            "ops@example.com".to_string(),
            pw_hash,
            "Ops".to_string(),
            "pl".to_string(),
            AccountRole::Admin,
        )
        .unwrap();
    let admin_uid = Uuid::parse_str(&admin.id).unwrap();
    let (tok, hash) = generate_session_token().unwrap();
    store
        .create_session(
            admin_uid,
            hash,
            None,
            Utc::now() + chrono::Duration::hours(1),
        )
        .unwrap();

    // Production mode requires Origin/Referer on mutating requests.
    let addr = spawn_test_server(make_state(AppEnv::Prod, None, Some(store))).await;
    let cookie = format!("{SESSION_COOKIE_NAME}={tok}");
    let target = format!("/api/v1/admin/users/{}/roles", Uuid::new_v4());

    // Evil Origin -> 403 CSRF
    let r_evil = send_http(
        addr,
        "PUT",
        &target,
        &[("Cookie", &cookie), ("Origin", "https://evil.attacker")],
        Some("{}"),
    )
    .await;
    assert_eq!(r_evil.status, 403);

    // Origin: null -> 403 CSRF
    let r_null = send_http(
        addr,
        "PUT",
        &target,
        &[("Cookie", &cookie), ("Origin", "null")],
        Some("{}"),
    )
    .await;
    assert_eq!(r_null.status, 403);

    // Sec-Fetch-Site: cross-site -> 403 CSRF
    let r_cross = send_http(
        addr,
        "PUT",
        &target,
        &[
            ("Cookie", &cookie),
            ("Sec-Fetch-Site", "cross-site"),
            ("Origin", "https://evil.attacker"),
        ],
        Some("{}"),
    )
    .await;
    assert_eq!(r_cross.status, 403);

    // Missing Origin & Referer in Prod -> 403 CSRF
    let r_missing = send_http(addr, "PUT", &target, &[("Cookie", &cookie)], Some("{}")).await;
    assert_eq!(r_missing.status, 403);

    // Check strict Cache-Control: no-store & security headers on admin route responses.
    let r_get = send_http(addr, "GET", "/api/v1/admin/overview", &[("Cookie", &cookie)], None).await;
    assert_eq!(
        r_get.header("cache-control"),
        Some("no-store, max-age=0")
    );
    assert_eq!(r_get.header("pragma"), Some("no-cache"));
    assert_eq!(r_get.header("x-content-type-options"), Some("nosniff"));
    assert_eq!(r_get.header("x-frame-options"), Some("DENY"));
    assert!(
        r_get
            .header("content-security-policy")
            .is_some_and(|v| v.contains("frame-ancestors 'none'"))
    );
}

#[tokio::test]
async fn switch_mode_cannot_escalate_to_admin_and_admin_login_uses_12h_ttl() {
    let store = Arc::new(DevStore::new());
    let pw_hash = hash_password("SilneHaslo123!".to_string()).await.unwrap();

    let customer = store
        .register_user(
            "user1@example.com".to_string(),
            pw_hash.clone(),
            "User One".to_string(),
            "pl".to_string(),
            AccountRole::Customer,
        )
        .unwrap();
    let cust_uid = Uuid::parse_str(&customer.id).unwrap();
    let (cust_tok, cust_hash) = generate_session_token().unwrap();
    store
        .create_session(
            cust_uid,
            cust_hash,
            None,
            Utc::now() + chrono::Duration::hours(1),
        )
        .unwrap();

    store
        .register_user(
            "admin1@example.com".to_string(),
            pw_hash,
            "Admin One".to_string(),
            "pl".to_string(),
            AccountRole::Admin,
        )
        .unwrap();

    let addr = spawn_test_server(make_state(AppEnv::Dev, None, Some(store))).await;
    let origin = format!("http://127.0.0.1:{}", addr.port());
    let cust_cookie = format!("{SESSION_COOKIE_NAME}={cust_tok}");

    // Attempt privilege escalation via /api/v1/auth/mode -> rejected by enum deserialization (422).
    let r_esc = send_http(
        addr,
        "POST",
        "/api/v1/auth/mode",
        &[("Cookie", &cust_cookie), ("Origin", &origin)],
        Some(r#"{"mode":"admin"}"#),
    )
    .await;
    assert!(
        r_esc.status == 400 || r_esc.status == 422,
        "expected 400/422 for admin mode escalation, got {}",
        r_esc.status
    );

    // Customer login receives 14-day Max-Age.
    let r_cust_login = send_http(
        addr,
        "POST",
        "/api/v1/auth/login",
        &[("Origin", &origin)],
        Some(r#"{"email":"user1@example.com","password":"SilneHaslo123!"}"#),
    )
    .await;
    assert_eq!(r_cust_login.status, 200);
    let cust_set_cookie = r_cust_login
        .header("set-cookie")
        .expect("customer set-cookie");
    assert!(
        cust_set_cookie.contains(&format!("Max-Age={SESSION_TTL_SECONDS}")),
        "customer cookie should have 14d TTL: {cust_set_cookie}"
    );

    // Admin login receives shorter 12-hour Max-Age.
    let r_admin_login = send_http(
        addr,
        "POST",
        "/api/v1/auth/login",
        &[("Origin", &origin)],
        Some(r#"{"email":"admin1@example.com","password":"SilneHaslo123!"}"#),
    )
    .await;
    assert_eq!(r_admin_login.status, 200);
    let admin_set_cookie = r_admin_login
        .header("set-cookie")
        .expect("admin set-cookie");
    assert!(
        admin_set_cookie.contains(&format!("Max-Age={ADMIN_SESSION_TTL_SECONDS}")),
        "admin cookie must have 12h TTL: {admin_set_cookie}"
    );
}

#[tokio::test]
async fn admin_write_rate_limiter_enforces_429_with_retry_after() {
    let store = Arc::new(DevStore::new());
    let pw_hash = hash_password("SilneHaslo123!".to_string()).await.unwrap();
    let admin = store
        .register_user(
            "burst-admin@example.com".to_string(),
            pw_hash,
            "Burst Admin".to_string(),
            "pl".to_string(),
            AccountRole::Admin,
        )
        .unwrap();
    let admin_uid = Uuid::parse_str(&admin.id).unwrap();
    let (tok, hash) = generate_session_token().unwrap();
    store
        .create_session(
            admin_uid,
            hash,
            None,
            Utc::now() + chrono::Duration::hours(1),
        )
        .unwrap();

    let addr = spawn_test_server(make_state(AppEnv::Dev, None, Some(store))).await;
    let origin = format!("http://127.0.0.1:{}", addr.port());
    let cookie = format!("{SESSION_COOKIE_NAME}={tok}");
    let target = format!("/api/v1/admin/users/{}/sessions/revoke", Uuid::new_v4());

    // admin_write_limiter allows 40 req/min; the 41st must be rate-limited with 429 + Retry-After.
    let mut hit_429 = false;
    for _ in 0..42 {
        let resp = send_http(
            addr,
            "POST",
            &target,
            &[("Cookie", &cookie), ("Origin", &origin)],
            Some(r#"{"reason":"test"}"#),
        )
        .await;
        if resp.status == 429 {
            assert!(
                resp.header("retry-after").is_some(),
                "429 response must include Retry-After header"
            );
            hit_429 = true;
            break;
        }
    }
    assert!(hit_429, "expected admin write rate limiter to trigger 429");
}

#[tokio::test]
async fn admin_session_enforces_12h_ttl_and_rejects_preexisting_14d_sessions() {
    let store = Arc::new(DevStore::new());
    let pw_hash = hash_password("SilneHaslo123!".to_string()).await.unwrap();
    let admin = store
        .register_user(
            "ttl-admin@example.com".to_string(),
            pw_hash,
            "TTL Admin".to_string(),
            "pl".to_string(),
            AccountRole::Admin,
        )
        .unwrap();
    let admin_uid = Uuid::parse_str(&admin.id).unwrap();

    // 1. Pre-existing 14-day customer session that inherited admin role out-of-band -> must be 401.
    let (long_tok, long_hash) = generate_session_token().unwrap();
    store
        .create_session_with_created_at(
            admin_uid,
            long_hash,
            Utc::now(),
            Utc::now() + chrono::Duration::seconds(SESSION_TTL_SECONDS),
        )
        .unwrap();

    // 2. Aged 13-hour session -> must be 401 even if expires_at is still in the future.
    let (aged_tok, aged_hash) = generate_session_token().unwrap();
    let created_13h_ago = Utc::now() - chrono::Duration::hours(13);
    store
        .create_session_with_created_at(
            admin_uid,
            aged_hash,
            created_13h_ago,
            Utc::now() + chrono::Duration::hours(1),
        )
        .unwrap();

    // 3. Fresh 12-hour admin session -> passes middleware (returns 503 on in-memory store for overview).
    let (fresh_tok, fresh_hash) = generate_session_token().unwrap();
    store
        .create_session_with_created_at(
            admin_uid,
            fresh_hash,
            Utc::now(),
            Utc::now() + chrono::Duration::seconds(ADMIN_SESSION_TTL_SECONDS),
        )
        .unwrap();

    let addr = spawn_test_server(make_state(AppEnv::Staging, None, Some(store))).await;

    let r_long = send_http(
        addr,
        "GET",
        "/api/v1/admin/overview",
        &[("Cookie", &format!("{SESSION_COOKIE_NAME}={long_tok}"))],
        None,
    )
    .await;
    assert_eq!(r_long.status, 401, "14-day session must not access admin routes");

    let r_aged = send_http(
        addr,
        "GET",
        "/api/v1/admin/overview",
        &[("Cookie", &format!("{SESSION_COOKIE_NAME}={aged_tok}"))],
        None,
    )
    .await;
    assert_eq!(r_aged.status, 401, "session older than 12h must not access admin routes");

    let r_fresh = send_http(
        addr,
        "GET",
        "/api/v1/admin/overview",
        &[("Cookie", &format!("{SESSION_COOKIE_NAME}={fresh_tok}"))],
        None,
    )
    .await;
    assert_ne!(
        r_fresh.status, 401,
        "fresh 12h admin session must pass admin auth middleware"
    );

    // Staging /health must redact crate version just like prod.
    let r_health = send_http(addr, "GET", "/health", &[], None).await;
    assert_eq!(r_health.status, 200);
    assert!(
        r_health.body.contains("\"version\":\"redacted\""),
        "staging /health should redact version: {}",
        r_health.body
    );
}

/// Full end-to-end PostgreSQL 17 security, immutability, transaction, concurrency, and workflow test.
/// Runs against an isolated ephemeral PG cluster inside `.data/tmp/test-pg-<uuid>` when compiled
/// with `--features embedded-db`.
#[cfg(feature = "embedded-db")]
#[tokio::test]
async fn full_postgres_admin_security_and_workflow_suite() {
    use std::collections::HashMap;
    use std::path::PathBuf;

    use postgresql_embedded::{BOOTSTRAP_SUPERUSER, PostgreSQL, Settings, V17};

    let repo_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .to_path_buf();
    let cache_dir = repo_root.join(".data").join("pg-cache");
    let run_id = Uuid::new_v4();
    let base_tmp = repo_root
        .join(".data")
        .join("tmp")
        .join(format!("admin-test-{run_id}"));
    let data_dir = base_tmp.join("data");
    let password_file = base_tmp.join(".pgpass");
    std::fs::create_dir_all(&data_dir).unwrap();

    // Pick a free local port.
    let probe = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let pg_port = probe.local_addr().unwrap().port();
    drop(probe);

    let mut configuration = HashMap::new();
    configuration.insert("listen_addresses".to_string(), "127.0.0.1".to_string());
    configuration.insert("timezone".to_string(), "UTC".to_string());
    configuration.insert("log_timezone".to_string(), "UTC".to_string());

    let settings = Settings {
        releases_url: "https://github.com/theseus-rs/postgresql-binaries".to_string(),
        version: V17.clone(),
        installation_dir: cache_dir,
        password_file,
        data_dir,
        host: "127.0.0.1".to_string(),
        port: pg_port,
        username: BOOTSTRAP_SUPERUSER.to_string(),
        password: "test_admin_password".to_string(),
        temporary: true,
        timeout: Some(Duration::from_secs(60)),
        configuration,
        trust_installation_dir: false,
        socket_dir: None,
    };

    let mut pg = PostgreSQL::new(settings);
    pg.setup().await.expect("setup isolated PG17");
    pg.start().await.expect("start isolated PG17");
    pg.create_database("kursingo_admin_test")
        .await
        .expect("create test database");
    let db_url = pg.settings().url("kursingo_admin_test");
    let pool = crate::db::create_pool(&db_url, 8)
        .await
        .expect("connect to test PG");
    crate::db::run_migrations(&pool)
        .await
        .expect("apply all migrations including 202612260001_admin_console");

    // Seed accounts: Admin1, Admin2, Organizer1, Customer1 (with child participant PII)
    let admin1_pw = "AdminPass1234!";
    let admin1_hash = hash_password(admin1_pw.to_string()).await.unwrap();
    let other_hash = hash_password("OtherPass1234!".to_string()).await.unwrap();

    let admin1_id: Uuid = sqlx::query_scalar(
        "INSERT INTO users (email, password_hash, display_name, preferred_locale, is_active)
         VALUES ('admin1@kursingo.test', $1, 'Admin One', 'pl', TRUE) RETURNING id",
    )
    .bind(&admin1_hash)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query("INSERT INTO user_roles (user_id, role) VALUES ($1, 'admin'), ($1, 'customer')")
        .bind(admin1_id)
        .execute(&pool)
        .await
        .unwrap();

    let admin2_id: Uuid = sqlx::query_scalar(
        "INSERT INTO users (email, password_hash, display_name, preferred_locale, is_active)
         VALUES ('admin2@kursingo.test', $1, 'Admin Two', 'pl', TRUE) RETURNING id",
    )
    .bind(&other_hash)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query("INSERT INTO user_roles (user_id, role) VALUES ($1, 'admin')")
        .bind(admin2_id)
        .execute(&pool)
        .await
        .unwrap();

    let org_user_id: Uuid = sqlx::query_scalar(
        "INSERT INTO users (email, password_hash, display_name, preferred_locale, is_active)
         VALUES ('org1@kursingo.test', $1, 'Studio Testowe', 'pl', TRUE) RETURNING id",
    )
    .bind(&other_hash)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query("INSERT INTO user_roles (user_id, role) VALUES ($1, 'organizer')")
        .bind(org_user_id)
        .execute(&pool)
        .await
        .unwrap();
    let org_id: Uuid = sqlx::query_scalar(
        "INSERT INTO organizer_profiles (user_id, slug, display_name, city, bio)
         VALUES ($1, 'studio-testowe', 'Studio Testowe', 'Warszawa', 'Profesjonalna pracownia testowa dla zajęć.')
         RETURNING id",
    )
    .bind(org_user_id)
    .fetch_one(&pool)
    .await
    .unwrap();

    let cust_id: Uuid = sqlx::query_scalar(
        "INSERT INTO users (email, password_hash, display_name, preferred_locale, is_active)
         VALUES ('rodzic@kursingo.test', $1, 'Anna 100%_Rodzic', 'pl', TRUE) RETURNING id",
    )
    .bind(&other_hash)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query("INSERT INTO user_roles (user_id, role) VALUES ($1, 'customer')")
        .bind(cust_id)
        .execute(&pool)
        .await
        .unwrap();
    // Sensitive child participant PII that must NEVER leak in admin user endpoints.
    sqlx::query(
        "INSERT INTO participants (owner_user_id, first_name, birth_year, notes)
         VALUES ($1, 'Jaś', 2018, 'SECRET_ALLERGY_PEANUTS_PII')",
    )
    .bind(cust_id)
    .execute(&pool)
    .await
    .unwrap();

    // Seed activity, group, session, order, booking, review, chat message, moderation reports.
    let sport_cat_id: Uuid =
        sqlx::query_scalar("SELECT id FROM categories WHERE slug = 'sport'")
            .fetch_one(&pool)
            .await
            .unwrap();
    let art_cat_id: Uuid = sqlx::query_scalar("SELECT id FROM categories WHERE slug = 'art'")
        .fetch_one(&pool)
        .await
        .unwrap();

    let activity_id: Uuid = sqlx::query_scalar(
        "INSERT INTO activities (
            organizer_id, category_id, slug, title, summary, description,
            status, delivery_mode, locale, currency, price_minor, price_unit, city
        ) VALUES (
            $1, $2, 'zajecia-testowe', 'Zajęcia Testowe', 'Krótki opis testowy', 'Pełny opis testowy zajęć dla uczestników powyżej 40 znaków.',
            'published', 'in_person', 'pl', 'PLN', 12000, 'session', 'Warszawa'
        ) RETURNING id",
    )
    .bind(org_id)
    .bind(sport_cat_id)
    .fetch_one(&pool)
    .await
    .unwrap();

    let group_id: Uuid = sqlx::query_scalar(
        "INSERT INTO activity_groups (activity_id, name, capacity) VALUES ($1, 'Grupa A', 10) RETURNING id",
    )
    .bind(activity_id)
    .fetch_one(&pool)
    .await
    .unwrap();

    let session_id: Uuid = sqlx::query_scalar(
        "INSERT INTO activity_sessions (group_id, starts_at, ends_at, status)
         VALUES ($1, NOW() + INTERVAL '3 days', NOW() + INTERVAL '3 days 1 hour', 'scheduled') RETURNING id",
    )
    .bind(group_id)
    .fetch_one(&pool)
    .await
    .unwrap();

    let participant_id: Uuid =
        sqlx::query_scalar("SELECT id FROM participants WHERE owner_user_id = $1 LIMIT 1")
            .bind(cust_id)
            .fetch_one(&pool)
            .await
            .unwrap();

    let order_id: Uuid = sqlx::query_scalar(
        "INSERT INTO orders (order_number, user_id, total_minor, currency, payment_method, payment_provider, payment_status, external_payment_id, paid_at)
         VALUES ('KRS-2026-0001', $1, 12000, 'PLN', 'blik', 'sandbox_upay', 'paid', 'ext-sandbox-1', NOW()) RETURNING id",
    )
    .bind(cust_id)
    .fetch_one(&pool)
    .await
    .unwrap();

    sqlx::query(
        "INSERT INTO bookings (user_id, participant_id, activity_id, group_id, session_id, order_id, status, price_minor, currency, payment_method, payment_status)
         VALUES ($1, $2, $3, $4, $5, $6, 'confirmed', 12000, 'PLN', 'blik', 'paid')",
    )
    .bind(cust_id)
    .bind(participant_id)
    .bind(activity_id)
    .bind(group_id)
    .bind(session_id)
    .bind(order_id)
    .execute(&pool)
    .await
    .unwrap();

    let review_id: Uuid = sqlx::query_scalar(
        "INSERT INTO activity_reviews (activity_id, user_id, rating, comment)
         VALUES ($1, $2, 1, 'Obraźliwy spam reklamowy') RETURNING id",
    )
    .bind(activity_id)
    .bind(cust_id)
    .fetch_one(&pool)
    .await
    .unwrap();

    let thread_id: Uuid = sqlx::query_scalar(
        "INSERT INTO chat_threads (activity_id, thread_type)
         VALUES ($1, 'activity_general') RETURNING id",
    )
    .bind(activity_id)
    .fetch_one(&pool)
    .await
    .unwrap();

    let msg_id: Uuid = sqlx::query_scalar(
        "INSERT INTO chat_messages (thread_id, author_user_id, body)
         VALUES ($1, $2, 'Nieodpowiednia wiadomość spamowa') RETURNING id",
    )
    .bind(thread_id)
    .bind(cust_id)
    .fetch_one(&pool)
    .await
    .unwrap();

    let msg_report_id: Uuid = sqlx::query_scalar(
        "INSERT INTO moderation_reports (reporter_user_id, target_type, target_id, reason)
         VALUES ($1, 'chat_message', $2, 'Spam na czacie') RETURNING id",
    )
    .bind(org_user_id)
    .bind(msg_id)
    .fetch_one(&pool)
    .await
    .unwrap();

    let act_report_id: Uuid = sqlx::query_scalar(
        "INSERT INTO moderation_reports (reporter_user_id, target_type, target_id, reason)
         VALUES ($1, 'activity', $2, 'Podejrzana oferta') RETURNING id",
    )
    .bind(cust_id)
    .bind(activity_id)
    .fetch_one(&pool)
    .await
    .unwrap();

    // Create active session for Admin1 and Customer1
    let (admin1_tok, admin1_tok_hash) = generate_session_token().unwrap();
    sqlx::query(
        "INSERT INTO user_sessions (user_id, token_hash, user_agent, expires_at)
         VALUES ($1, $2, 'AdminTestAgent/1.0', NOW() + INTERVAL '12 hours')",
    )
    .bind(admin1_id)
    .bind(admin1_tok_hash.as_slice())
    .execute(&pool)
    .await
    .unwrap();

    let (_cust_tok, cust_tok_hash) = generate_session_token().unwrap();
    sqlx::query(
        "INSERT INTO user_sessions (user_id, token_hash, user_agent, expires_at)
         VALUES ($1, $2, 'CustAgent/1.0', NOW() + INTERVAL '14 days')",
    )
    .bind(cust_id)
    .bind(cust_tok_hash.as_slice())
    .execute(&pool)
    .await
    .unwrap();

    let state = make_state(AppEnv::Dev, Some(pool.clone()), None);
    let cities_cache_ref = state.cities_cache.clone();
    let addr = spawn_test_server(state).await;
    let origin = format!("http://127.0.0.1:{}", addr.port());
    let admin_cookie = format!("{SESSION_COOKIE_NAME}={admin1_tok}");

    // 1. Overview & Pagination clamping
    let r_ov = send_http(addr, "GET", "/api/v1/admin/overview?range=30d", &[("Cookie", &admin_cookie)], None).await;
    assert_eq!(r_ov.status, 200, "overview failed: {}", r_ov.body);
    assert!(r_ov.body.contains("\"open_reports_count\":2"));
    assert!(r_ov.body.contains("\"pending_organizers_count\":1"));

    // 2. SQL Injection & LIKE wildcard escaping + Pagination clamp + PII minimization
    let r_sqli = send_http(
        addr,
        "GET",
        "/api/v1/admin/users?q=%25%3B%20DROP%20TABLE%20users%3B--&page=0&page_size=999",
        &[("Cookie", &admin_cookie)],
        None,
    )
    .await;
    assert_eq!(r_sqli.status, 200);
    assert!(r_sqli.body.contains("\"page\":1"));
    assert!(r_sqli.body.contains("\"page_size\":100"));
    assert!(r_sqli.body.contains("\"total\":0"));

    // Escaped wildcard search matches literally "100%_"
    let r_like = send_http(
        addr,
        "GET",
        "/api/v1/admin/users?q=100%25_",
        &[("Cookie", &admin_cookie)],
        None,
    )
    .await;
    assert_eq!(r_like.status, 200);
    assert!(r_like.body.contains("rodzic@kursingo.test"));
    assert!(!r_like.body.contains("SECRET_ALLERGY_PEANUTS_PII"));

    // User detail never leaks child PII or password/token hashes
    let r_udetail = send_http(
        addr,
        "GET",
        &format!("/api/v1/admin/users/{cust_id}"),
        &[("Cookie", &admin_cookie)],
        None,
    )
    .await;
    assert_eq!(r_udetail.status, 200);
    assert!(!r_udetail.body.contains("SECRET_ALLERGY_PEANUTS_PII"));
    assert!(!r_udetail.body.contains("password_hash"));
    assert!(!r_udetail.body.contains("token_hash"));

    // 3. Self-suspension & Self-demotion blocked (409)
    let r_self_susp = send_http(
        addr,
        "PUT",
        &format!("/api/v1/admin/users/{admin1_id}/active"),
        &[("Cookie", &admin_cookie), ("Origin", &origin)],
        Some(r#"{"value":false,"reason":"Test self suspend"}"#),
    )
    .await;
    assert_eq!(r_self_susp.status, 409);

    let r_self_demote = send_http(
        addr,
        "PUT",
        &format!("/api/v1/admin/users/{admin1_id}/roles"),
        &[("Cookie", &admin_cookie), ("Origin", &origin)],
        Some(&format!(
            r#"{{"roles":["customer"],"reason":"Self demote","current_password":"{admin1_pw}"}}"#
        )),
    )
    .await;
    assert_eq!(r_self_demote.status, 409);

    // 4. Step-up password verification on role edit (wrong password -> 401; right password -> 204)
    let r_bad_pw = send_http(
        addr,
        "PUT",
        &format!("/api/v1/admin/users/{admin2_id}/roles"),
        &[("Cookie", &admin_cookie), ("Origin", &origin)],
        Some(r#"{"roles":["customer"],"reason":"Demote admin2","current_password":"WrongPassword!"}"#),
    )
    .await;
    assert_eq!(r_bad_pw.status, 401);

    let r_good_demote = send_http(
        addr,
        "PUT",
        &format!("/api/v1/admin/users/{admin2_id}/roles"),
        &[("Cookie", &admin_cookie), ("Origin", &origin)],
        Some(&format!(
            r#"{{"roles":["customer"],"reason":"Odebranie roli admin2","current_password":"{admin1_pw}"}}"#
        )),
    )
    .await;
    assert_eq!(r_good_demote.status, 204, "demote admin2 failed: {}", r_good_demote.body);

    // 5. Atomic report resolution: mismatched action fails cleanly without closing report
    let r_mismatch = send_http(
        addr,
        "POST",
        &format!("/api/v1/admin/reports/{msg_report_id}/resolve"),
        &[("Cookie", &admin_cookie), ("Origin", &origin)],
        Some(r#"{"status":"resolved","resolution_note":"Zła akcja","action":"archive_activity"}"#),
    )
    .await;
    assert_eq!(r_mismatch.status, 400);

    // Valid soft_delete_message executes atomically
    let r_del_msg = send_http(
        addr,
        "POST",
        &format!("/api/v1/admin/reports/{msg_report_id}/resolve"),
        &[("Cookie", &admin_cookie), ("Origin", &origin)],
        Some(r#"{"status":"resolved","resolution_note":"Potwierdzony spam","action":"soft_delete_message"}"#),
    )
    .await;
    assert_eq!(r_del_msg.status, 204, "resolve msg failed: {}", r_del_msg.body);

    let msg_deleted: bool =
        sqlx::query_scalar("SELECT deleted_at IS NOT NULL FROM chat_messages WHERE id = $1")
            .bind(msg_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert!(msg_deleted, "chat message must be soft-deleted atomically");

    // Double-resolve must return 409 Conflict
    let r_double = send_http(
        addr,
        "POST",
        &format!("/api/v1/admin/reports/{msg_report_id}/resolve"),
        &[("Cookie", &admin_cookie), ("Origin", &origin)],
        Some(r#"{"status":"dismissed","resolution_note":"Ponowne","action":"none"}"#),
    )
    .await;
    assert_eq!(r_double.status, 409);

    // Resolve activity report with archive_activity
    let r_arch_act = send_http(
        addr,
        "POST",
        &format!("/api/v1/admin/reports/{act_report_id}/resolve"),
        &[("Cookie", &admin_cookie), ("Origin", &origin)],
        Some(r#"{"status":"resolved","resolution_note":"Oferta narusza regulamin","action":"archive_activity"}"#),
    )
    .await;
    assert_eq!(r_arch_act.status, 204);
    let act_status: String =
        sqlx::query_scalar("SELECT status FROM activities WHERE id = $1")
            .bind(activity_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(act_status, "archived");

    // 6. Organizer verification workflow & verified_at sync
    let r_rej_no_note = send_http(
        addr,
        "PUT",
        &format!("/api/v1/admin/organizers/{org_id}/verification"),
        &[("Cookie", &admin_cookie), ("Origin", &origin)],
        Some(r#"{"status":"rejected","note":""}"#),
    )
    .await;
    assert_eq!(r_rej_no_note.status, 400);

    let r_verify = send_http(
        addr,
        "PUT",
        &format!("/api/v1/admin/organizers/{org_id}/verification"),
        &[("Cookie", &admin_cookie), ("Origin", &origin)],
        Some(r#"{"status":"verified","note":"Profil kompletny"}"#),
    )
    .await;
    assert_eq!(r_verify.status, 204);
    let verified_at_set: bool =
        sqlx::query_scalar("SELECT verified_at IS NOT NULL FROM organizer_profiles WHERE id = $1")
            .bind(org_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert!(verified_at_set);

    // 7. Activity list (CTE+LATERAL), detail (warnings), status update invalidates cities_cache & requires reason
    let r_acts = send_http(
        addr,
        "GET",
        "/api/v1/admin/activities?q=Testowe",
        &[("Cookie", &admin_cookie)],
        None,
    )
    .await;
    assert_eq!(r_acts.status, 200, "list activities failed: {}", r_acts.body);
    assert!(r_acts.body.contains("\"bookings_count\":1"));
    assert!(r_acts.body.contains("\"reviews_count\":1"));

    let r_act_detail = send_http(
        addr,
        "GET",
        &format!("/api/v1/admin/activities/{activity_id}"),
        &[("Cookie", &admin_cookie)],
        None,
    )
    .await;
    assert_eq!(r_act_detail.status, 200);
    assert!(r_act_detail.body.contains("Brak zdjęcia okładki"));

    let r_org_detail = send_http(
        addr,
        "GET",
        &format!("/api/v1/admin/organizers/{org_id}"),
        &[("Cookie", &admin_cookie)],
        None,
    )
    .await;
    assert_eq!(r_org_detail.status, 200);
    assert!(r_org_detail.body.contains("Studio Testowe"));

    let r_rep_detail = send_http(
        addr,
        "GET",
        &format!("/api/v1/admin/reports/{msg_report_id}"),
        &[("Cookie", &admin_cookie)],
        None,
    )
    .await;
    assert_eq!(r_rep_detail.status, 200);
    assert!(r_rep_detail.body.contains("Spam na czacie"));

    // Revoking sessions without step-up password -> 400
    let r_revoke_no_pw = send_http(
        addr,
        "POST",
        &format!("/api/v1/admin/users/{cust_id}/sessions/revoke"),
        &[("Cookie", &admin_cookie), ("Origin", &origin)],
        Some(r#"{"reason":"Wymuszenie wylogowania testowego"}"#),
    )
    .await;
    assert_eq!(r_revoke_no_pw.status, 400);

    let r_revoke_sess = send_http(
        addr,
        "POST",
        &format!("/api/v1/admin/users/{cust_id}/sessions/revoke"),
        &[("Cookie", &admin_cookie), ("Origin", &origin)],
        Some(&format!(
            r#"{{"reason":"Wymuszenie wylogowania testowego","current_password":"{admin1_pw}"}}"#
        )),
    )
    .await;
    assert_eq!(r_revoke_sess.status, 204);

    *cities_cache_ref.write().await = Some(crate::state::CitiesCacheEntry {
        fetched_at: std::time::Instant::now(),
        available_cities: vec!["Warszawa".to_string()],
        published_counts: vec![],
    });
    let r_act_pub = send_http(
        addr,
        "PUT",
        &format!("/api/v1/admin/activities/{activity_id}/status"),
        &[("Cookie", &admin_cookie), ("Origin", &origin)],
        Some(r#"{"status":"published","reason":"Przywrócono po poprawkach"}"#),
    )
    .await;
    assert_eq!(r_act_pub.status, 204);
    assert!(
        cities_cache_ref.read().await.is_none(),
        "activity status change must invalidate cities_cache"
    );

    // 8. Orders read-only check & no refund mutation route
    let r_ord = send_http(
        addr,
        "GET",
        &format!("/api/v1/admin/orders/{order_id}"),
        &[("Cookie", &admin_cookie)],
        None,
    )
    .await;
    assert_eq!(r_ord.status, 200);
    assert!(r_ord.body.contains("\"is_sandbox\":true"));
    assert!(r_ord.body.contains("KRS-2026-0001"));

    let r_no_refund = send_http(
        addr,
        "POST",
        &format!("/api/v1/admin/orders/{order_id}/refund"),
        &[("Cookie", &admin_cookie), ("Origin", &origin)],
        Some("{}"),
    )
    .await;
    assert_eq!(r_no_refund.status, 404);

    // 9. Review listing & moderation (requires reason)
    let r_revs = send_http(
        addr,
        "GET",
        "/api/v1/admin/reviews?kind=activity&rating=1",
        &[("Cookie", &admin_cookie)],
        None,
    )
    .await;
    assert_eq!(r_revs.status, 200);
    assert!(r_revs.body.contains("Obraźliwy spam reklamowy"));

    let r_del_rev = send_http(
        addr,
        "DELETE",
        &format!("/api/v1/admin/reviews/activity/{review_id}"),
        &[("Cookie", &admin_cookie), ("Origin", &origin)],
        Some(r#"{"reason":"Spam niezgodny z regulaminem"}"#),
    )
    .await;
    assert_eq!(r_del_rev.status, 204);

    // 10. Categories bilingual + safe delete with atomic reassign
    let r_cat_create = send_http(
        addr,
        "POST",
        "/api/v1/admin/categories",
        &[("Cookie", &admin_cookie), ("Origin", &origin)],
        Some(r#"{"slug":"foto-test","icon_key":"camera","sort_order":99,"is_active":true,"name":"Fotografia","name_en":"Photography"}"#),
    )
    .await;
    assert_eq!(r_cat_create.status, 201);
    assert!(r_cat_create.body.contains("\"name_en\":\"Photography\""));

    // Deleting category without step-up password -> 400
    let r_cat_no_pw = send_http(
        addr,
        "DELETE",
        &format!("/api/v1/admin/categories/{sport_cat_id}"),
        &[("Cookie", &admin_cookie), ("Origin", &origin)],
        Some(r#"{"reason":"Porządkowanie kategorii"}"#),
    )
    .await;
    assert_eq!(r_cat_no_pw.status, 400);

    // Deleting `sport` (which owns `activity_id`) without reassign_to_category_id -> 409
    let r_cat_block = send_http(
        addr,
        "DELETE",
        &format!("/api/v1/admin/categories/{sport_cat_id}"),
        &[("Cookie", &admin_cookie), ("Origin", &origin)],
        Some(&format!(
            r#"{{"reason":"Porządkowanie kategorii","current_password":"{admin1_pw}"}}"#
        )),
    )
    .await;
    assert_eq!(r_cat_block.status, 409);

    // Deleting `sport` WITH reassign_to_category_id = `art_cat_id` -> 200 and activity moved
    let r_cat_reassign = send_http(
        addr,
        "DELETE",
        &format!("/api/v1/admin/categories/{sport_cat_id}"),
        &[("Cookie", &admin_cookie), ("Origin", &origin)],
        Some(&format!(
            r#"{{"reason":"Scalenie kategorii","reassign_to_category_id":"{art_cat_id}","current_password":"{admin1_pw}"}}"#
        )),
    )
    .await;
    assert_eq!(r_cat_reassign.status, 200);
    let moved_cat: Uuid = sqlx::query_scalar("SELECT category_id FROM activities WHERE id = $1")
        .bind(activity_id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(moved_cat, art_cat_id);

    // 11. Audit log contains all recorded actions & is strictly IMMUTABLE at DB trigger level!
    let r_audit = send_http(
        addr,
        "GET",
        "/api/v1/admin/audit?page=1&page_size=50",
        &[("Cookie", &admin_cookie)],
        None,
    )
    .await;
    assert_eq!(r_audit.status, 200);
    assert!(r_audit.body.contains("admin.user.roles.update"));
    assert!(r_audit.body.contains("admin.report.resolve"));
    assert!(r_audit.body.contains("admin.organizer.verification.update"));
    assert!(r_audit.body.contains("admin.review.delete"));
    assert!(r_audit.body.contains("admin.category.delete"));

    let audit_id: Uuid = sqlx::query_scalar("SELECT id FROM admin_audit_log LIMIT 1")
        .fetch_one(&pool)
        .await
        .unwrap();
    let update_err = sqlx::query("UPDATE admin_audit_log SET reason = 'tampered' WHERE id = $1")
        .bind(audit_id)
        .execute(&pool)
        .await;
    assert!(
        update_err.is_err(),
        "admin_audit_log UPDATE must be rejected by immutability trigger"
    );
    let delete_err = sqlx::query("DELETE FROM admin_audit_log WHERE id = $1")
        .bind(audit_id)
        .execute(&pool)
        .await;
    assert!(
        delete_err.is_err(),
        "admin_audit_log DELETE must be rejected by immutability trigger"
    );

    // 12. Verify notifications_outbox received transactional events
    let outbox_count: i64 = sqlx::query_scalar("SELECT COUNT(*)::BIGINT FROM notifications_outbox")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert!(outbox_count >= 4, "expected outbox notifications, got {outbox_count}");

    // 13. Traffic monitoring: human users, anonymous guests, bot classification, dedup, and exclusions
    let chrome_ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    let safari_ios_ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

    // 13a. Logged-in human visits `/` twice rapidly (deduplicated) and `/szukaj`
    let r_t1 = send_http(
        addr,
        "POST",
        "/api/v1/traffic/event",
        &[
            ("Cookie", &admin_cookie),
            ("Origin", &origin),
            ("User-Agent", chrome_ua),
        ],
        Some(r#"{"kind":"pageview","path":"/","referrer":"https://www.google.com/search?q=kursingo","visitor_id":"visitor_logged_123","source":"client","viewport_width":1440}"#),
    )
    .await;
    assert_eq!(r_t1.status, 204);

    let r_t1_dup = send_http(
        addr,
        "POST",
        "/api/v1/traffic/event",
        &[
            ("Cookie", &admin_cookie),
            ("Origin", &origin),
            ("User-Agent", chrome_ua),
        ],
        Some(r#"{"kind":"pageview","path":"/","visitor_id":"visitor_logged_123","source":"client","viewport_width":1440}"#),
    )
    .await;
    assert_eq!(r_t1_dup.status, 204);

    let r_t2 = send_http(
        addr,
        "POST",
        "/api/v1/traffic/event",
        &[
            ("Cookie", &admin_cookie),
            ("Origin", &origin),
            ("User-Agent", chrome_ua),
        ],
        Some(r#"{"kind":"pageview","path":"/szukaj?city=Warszawa","visitor_id":"visitor_logged_123","source":"client","viewport_width":1440}"#),
    )
    .await;
    assert_eq!(r_t2.status, 204);

    // 13b. Admin routes must be silently excluded from traffic stats
    let r_t_admin = send_http(
        addr,
        "POST",
        "/api/v1/traffic/event",
        &[
            ("Cookie", &admin_cookie),
            ("Origin", &origin),
            ("User-Agent", chrome_ua),
        ],
        Some(r#"{"kind":"pageview","path":"/admin/ruch","visitor_id":"visitor_logged_123","source":"client"}"#),
    )
    .await;
    assert_eq!(r_t_admin.status, 204);

    // 13c. Anonymous mobile guest visits `/zajecia/zajecia-testowe` + sends heartbeat
    let r_t_guest = send_http(
        addr,
        "POST",
        "/api/v1/traffic/event",
        &[("Origin", &origin), ("User-Agent", safari_ios_ua)],
        Some(r#"{"kind":"pageview","path":"/zajecia/zajecia-testowe","visitor_id":"visitor_guest_456","source":"client","viewport_width":390}"#),
    )
    .await;
    assert_eq!(r_t_guest.status, 204);

    let r_t_hb = send_http(
        addr,
        "POST",
        "/api/v1/traffic/event",
        &[("Origin", &origin), ("User-Agent", safari_ios_ua)],
        Some(r#"{"kind":"heartbeat","path":"/zajecia/zajecia-testowe","visitor_id":"visitor_guest_456","source":"client","viewport_width":390}"#),
    )
    .await;
    assert_eq!(r_t_hb.status, 204);

    // 13d. Bots: Googlebot (server), GPTBot (server), and WebDriver automation (client)
    for (ua, path, src, webdriver) in [
        (
            "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
            "/sitemap.xml",
            "server",
            false,
        ),
        (
            "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2",
            "/",
            "server",
            false,
        ),
        (chrome_ua, "/szukaj", "client", true),
    ] {
        let body = format!(
            r#"{{"kind":"pageview","path":"{path}","source":"{src}","is_webdriver":{webdriver}}}"#
        );
        let res = send_http(
            addr,
            "POST",
            "/api/v1/traffic/event",
            &[("User-Agent", ua)],
            Some(&body),
        )
        .await;
        assert_eq!(res.status, 204);
    }

    // 13e. Verify GET /api/v1/admin/traffic?range=24h aggregates live & historical traffic accurately
    let r_traffic = send_http(
        addr,
        "GET",
        "/api/v1/admin/traffic?range=24h",
        &[("Cookie", &admin_cookie)],
        None,
    )
    .await;
    assert_eq!(r_traffic.status, 200, "traffic endpoint failed: {}", r_traffic.body);
    assert_eq!(
        r_traffic.header("cache-control"),
        Some("no-store, max-age=0")
    );
    let traffic_json: kursingo_shared::traffic::AdminTrafficResponse =
        serde_json::from_str(&r_traffic.body).expect("deserialize AdminTrafficResponse");
    assert_eq!(traffic_json.range, "24h");
    assert_eq!(traffic_json.timeline.len(), 24);
    assert_eq!(traffic_json.live.active_humans_now, 2);
    assert_eq!(traffic_json.live.active_users_now, 1);
    assert_eq!(traffic_json.live.active_guests_now, 1);
    assert_eq!(traffic_json.live.active_bots_now, 3);
    assert_eq!(traffic_json.summary.human_pageviews, 3); // `/` (deduped) + `/szukaj` + `/zajecia/zajecia-testowe`
    assert_eq!(traffic_json.summary.unique_human_visitors, 2);
    assert_eq!(traffic_json.summary.unique_logged_in_users, 1);
    assert_eq!(traffic_json.summary.unique_guests, 1);
    assert_eq!(traffic_json.summary.logged_in_pageviews, 2);
    assert_eq!(traffic_json.summary.guest_pageviews, 1);
    assert_eq!(traffic_json.summary.bot_hits, 3);
    assert_eq!(traffic_json.summary.unique_bots, 3);
    assert!(
        !traffic_json.top_pages.iter().any(|p| p.path.starts_with("/admin")),
        "admin paths must never appear in traffic top_pages"
    );
    assert!(traffic_json.top_bots.iter().any(|b| b.bot_name == "Googlebot"));
    assert!(traffic_json.top_bots.iter().any(|b| b.bot_name == "GPTBot"));
    assert!(traffic_json.top_referrers.iter().any(|r| r.label == "google.com"));

    // 13f. Verify GET /api/v1/admin/overview includes live & range traffic KPIs
    let r_ov_after = send_http(
        addr,
        "GET",
        "/api/v1/admin/overview?range=7d",
        &[("Cookie", &admin_cookie)],
        None,
    )
    .await;
    assert_eq!(r_ov_after.status, 200);
    let ov_json: kursingo_shared::admin::AdminOverviewResponse =
        serde_json::from_str(&r_ov_after.body).expect("deserialize AdminOverviewResponse");
    assert_eq!(ov_json.active_humans_now, 2);
    assert_eq!(ov_json.active_bots_now, 3);
    assert_eq!(ov_json.unique_human_visitors_in_range, 2);
    assert_eq!(ov_json.human_pageviews_in_range, 3);
    assert_eq!(ov_json.bot_hits_in_range, 3);

    pool.close().await;
    let _ = pg.stop().await;
    let _ = std::fs::remove_dir_all(&base_tmp);
}
