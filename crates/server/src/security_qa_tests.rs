//! Comprehensive local end-to-end security regression test suite.
//!
//! Spins up an isolated ephemeral PostgreSQL 17 cluster (`.data/tmp/sec-qa-<uuid>`),
//! applies all migrations, and verifies authentication, session hygiene, moderation locks,
//! IDOR protections, concurrency/business-logic invariants, resource quotas, financial
//! accounting preservation, input validation, upload defenses, CSRF, and security headers.

use std::{
    collections::HashMap,
    net::SocketAddr,
    path::PathBuf,
    sync::Arc,
    time::Duration,
};

use chrono::{Duration as ChronoDuration, Utc};
use postgresql_embedded::{BOOTSTRAP_SUPERUSER, PostgreSQL, Settings, V17};
use serde_json::{Value, json};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    sync::{RwLock, broadcast},
};
use uuid::Uuid;

use crate::{
    auth::{password::hash_password, session::SECURE_SESSION_COOKIE_NAME},
    build_router,
    config::{AppConfig, AppEnv, IpCidr},
    rate_limit::RateLimiter,
    state::AppState,
};

struct RawHttpResponse {
    status: u16,
    headers: Vec<(String, String)>,
    body: String,
}

impl RawHttpResponse {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    }

    fn set_cookie_pair(&self) -> Option<String> {
        self.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case("set-cookie"))
            .and_then(|(_, v)| v.split(';').next())
            .map(|pair| pair.trim().to_string())
    }

    fn json(&self) -> Value {
        serde_json::from_str(&self.body).unwrap_or_else(|err| {
            panic!("invalid JSON body (status {}): {err}\nbody={}", self.status, self.body)
        })
    }
}

async fn spawn_server(state: AppState) -> SocketAddr {
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind ephemeral port");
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
    body: Option<&[u8]>,
) -> RawHttpResponse {
    let mut stream = TcpStream::connect(addr).await.expect("connect test server");
    let body_bytes = body.unwrap_or(&[]);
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

    stream.write_all(req.as_bytes()).await.expect("write head");
    if !body_bytes.is_empty() {
        stream.write_all(body_bytes).await.expect("write body");
    }

    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).await.expect("read response");
    let text = String::from_utf8_lossy(&raw).to_string();
    let (head, raw_body) = text
        .split_once("\r\n\r\n")
        .expect("valid HTTP response");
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

async fn send_json(
    addr: SocketAddr,
    method: &str,
    path: &str,
    headers: &[(&str, &str)],
    payload: &Value,
) -> RawHttpResponse {
    let bytes = serde_json::to_vec(payload).expect("serialize json");
    send_http(addr, method, path, headers, Some(&bytes)).await
}

fn make_state(env: AppEnv, pool: sqlx::PgPool, public_origins: Vec<String>) -> AppState {
    let (chat_events, _) = broadcast::channel(128);
    let (session_revocations, _) = broadcast::channel(128);
    AppState {
        config: AppConfig {
            env,
            host: "127.0.0.1".to_string(),
            port: 0,
            cors_allowed_origins: Vec::new(),
            public_origins,
            default_locale: "pl".to_string(),
            default_currency: "PLN".to_string(),
            database_url: None,
            db_max_connections: 8,
            db_auto_migrate: false,
            db_seed_demo: false,
            allow_in_memory_db: false,
            trusted_proxy_hops: 1,
            trusted_proxy_cidrs: IpCidr::default_trusted_proxies(),
            allow_sandbox_payments: env == AppEnv::Dev,
            embedded_pg_port: 5439,
        },
        db: Some(pool),
        dev_store: None,
        chat_events,
        account_auth_limiter: RateLimiter::new(4, Duration::from_secs(900)),
        sse_connections: Arc::new(std::sync::Mutex::new(HashMap::new())),
        session_revocations,
        cities_cache: Arc::new(RwLock::new(None)),
    }
}

#[tokio::test]
async fn full_security_hardening_regression_suite() {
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
        .join(format!("sec-qa-{run_id}"));
    let data_dir = base_tmp.join("data");
    let password_file = base_tmp.join(".pgpass");
    std::fs::create_dir_all(&data_dir).unwrap();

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
        password: "test_sec_password".to_string(),
        temporary: true,
        timeout: Some(Duration::from_secs(60)),
        configuration,
        trust_installation_dir: false,
        socket_dir: None,
    };

    let mut pg = PostgreSQL::new(settings);
    pg.setup().await.expect("setup isolated PG17");
    pg.start().await.expect("start isolated PG17");
    pg.create_database("kursingo_sec_qa")
        .await
        .expect("create sec qa database");
    let db_url = pg.settings().url("kursingo_sec_qa");
    let pool = crate::db::create_pool(&db_url, 12)
        .await
        .expect("connect to PG17");
    crate::db::run_migrations(&pool)
        .await
        .expect("apply all migrations including security hardening");

    let dev_state = make_state(AppEnv::Dev, pool.clone(), Vec::new());
    let mut chat_rx = dev_state.chat_events.subscribe();
    let prod_state = make_state(
        AppEnv::Prod,
        pool.clone(),
        vec!["https://kursingo.pl".to_string()],
    );
    let dev_addr = spawn_server(dev_state).await;
    let prod_addr = spawn_server(prod_state).await;

    // Seed an admin account directly in DB.
    let admin_pw = "AdminSecPass123!";
    let admin_hash = hash_password(admin_pw.to_string()).await.unwrap();
    let admin_id: Uuid = sqlx::query_scalar(
        "INSERT INTO users (email, password_hash, display_name, preferred_locale, is_active)
         VALUES ('admin-qa@kursingo.test', $1, 'QA Admin', 'pl', TRUE) RETURNING id",
    )
    .bind(&admin_hash)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query("INSERT INTO user_roles (user_id, role) VALUES ($1, 'admin'), ($1, 'customer')")
        .bind(admin_id)
        .execute(&pool)
        .await
        .unwrap();

    let admin_login = send_json(
        dev_addr,
        "POST",
        "/api/v1/auth/login",
        &[],
        &json!({ "email": "admin-qa@kursingo.test", "password": admin_pw }),
    )
    .await;
    assert_eq!(admin_login.status, 200);
    let admin_cookie = admin_login.set_cookie_pair().expect("admin cookie");

    // 1. Unauthenticated private route rejected (401).
    assert_eq!(
        send_http(dev_addr, "GET", "/api/v1/bookings", &[], None)
            .await
            .status,
        401
    );

    // 2. Registration enforces accepted_terms=true and date_of_birth >= 16 years.
    assert_eq!(
        send_json(
            dev_addr,
            "POST",
            "/api/v1/auth/register",
            &[],
            &json!({
                "email": "noterms@kursingo.test",
                "password": "StrongPassword123!",
                "display_name": "No Terms",
                "date_of_birth": "1995-05-10"
            }),
        )
        .await
        .status,
        400,
        "missing accepted_terms must be rejected"
    );
    assert_eq!(
        send_json(
            dev_addr,
            "POST",
            "/api/v1/auth/register",
            &[],
            &json!({
                "email": "nodob@kursingo.test",
                "password": "StrongPassword123!",
                "display_name": "No Dob",
                "accepted_terms": true
            }),
        )
        .await
        .status,
        400,
        "missing date_of_birth must be rejected"
    );
    assert_eq!(
        send_json(
            dev_addr,
            "POST",
            "/api/v1/auth/register",
            &[],
            &json!({
                "email": "underage@kursingo.test",
                "password": "StrongPassword123!",
                "display_name": "Young Kid",
                "date_of_birth": "2020-01-01",
                "accepted_terms": true
            }),
        )
        .await
        .status,
        400,
        "under-16 date_of_birth must be rejected"
    );

    // Register valid Organizer, Customer A, Customer B, Customer C (for account deletion test).
    let reg_org = send_json(
        dev_addr,
        "POST",
        "/api/v1/auth/register",
        &[],
        &json!({
            "email": "org-qa@kursingo.test",
            "password": "OrgPassword123!",
            "display_name": "Studio Bezpieczne",
            "date_of_birth": "1990-04-12",
            "accepted_terms": true,
            "account_mode": "organizer"
        }),
    )
    .await;
    assert_eq!(reg_org.status, 201);
    let org_user_id = reg_org.json()["id"].as_str().unwrap().to_string();
    let org_cookie = reg_org.set_cookie_pair().unwrap();

    // Duplicate registration returns 409 with softened generic message.
    let dup_reg = send_json(
        dev_addr,
        "POST",
        "/api/v1/auth/register",
        &[],
        &json!({
            "email": "org-qa@kursingo.test",
            "password": "OrgPassword123!",
            "display_name": "Dup Org",
            "date_of_birth": "1990-04-12",
            "accepted_terms": true
        }),
    )
    .await;
    assert_eq!(dup_reg.status, 409);
    assert!(
        !dup_reg.body.contains("już istnieje"),
        "duplicate register message should not overtly confirm existence"
    );

    let reg_a = send_json(
        dev_addr,
        "POST",
        "/api/v1/auth/register",
        &[],
        &json!({
            "email": "cust-a@kursingo.test",
            "password": "CustAPassword123!",
            "display_name": "Klient Alfa",
            "date_of_birth": "1992-06-20",
            "accepted_terms": true
        }),
    )
    .await;
    assert_eq!(reg_a.status, 201);
    let cust_a_cookie = reg_a.set_cookie_pair().unwrap();

    let reg_b = send_json(
        dev_addr,
        "POST",
        "/api/v1/auth/register",
        &[],
        &json!({
            "email": "cust-b@kursingo.test",
            "password": "CustBPassword123!",
            "display_name": "Klient Beta",
            "date_of_birth": "1993-07-15",
            "accepted_terms": true
        }),
    )
    .await;
    assert_eq!(reg_b.status, 201);
    let cust_b_cookie = reg_b.set_cookie_pair().unwrap();

    // 3. Overlong password (>128 chars) rejected immediately before Argon2.
    let huge_pw = "A".repeat(500);
    assert_eq!(
        send_json(
            dev_addr,
            "POST",
            "/api/v1/auth/login",
            &[],
            &json!({ "email": "cust-a@kursingo.test", "password": huge_pw }),
        )
        .await
        .status,
        401
    );

    // 4. Password change rotates current session token & invalidates old cookie.
    let old_a_cookie = cust_a_cookie.clone();
    let pw_change = send_json(
        dev_addr,
        "PUT",
        "/api/v1/account/password",
        &[("Cookie", &old_a_cookie)],
        &json!({
            "current_password": "CustAPassword123!",
            "new_password": "CustANewPassword456!"
        }),
    )
    .await;
    assert_eq!(pw_change.status, 204);
    let cust_a_cookie = pw_change
        .set_cookie_pair()
        .expect("rotated session cookie after password change");
    assert_ne!(old_a_cookie, cust_a_cookie);
    assert_eq!(
        send_http(
            dev_addr,
            "GET",
            "/api/v1/bookings",
            &[("Cookie", &old_a_cookie)],
            None,
        )
        .await
        .status,
        401,
        "pre-rotation session cookie must be invalidated"
    );
    assert_eq!(
        send_http(
            dev_addr,
            "GET",
            "/api/v1/bookings",
            &[("Cookie", &cust_a_cookie)],
            None,
        )
        .await
        .status,
        200,
        "rotated session cookie must work immediately"
    );

    // 5. Session cap (MAX_SESSIONS_PER_USER = 10) evicts oldest session.
    for _ in 0..12 {
        let r = send_json(
            dev_addr,
            "POST",
            "/api/v1/auth/login",
            &[],
            &json!({ "email": "cust-b@kursingo.test", "password": "CustBPassword123!" }),
        )
        .await;
        assert_eq!(r.status, 200);
    }
    assert_eq!(
        send_http(
            dev_addr,
            "GET",
            "/api/v1/bookings",
            &[("Cookie", &cust_b_cookie)],
            None,
        )
        .await
        .status,
        401,
        "oldest session must be evicted once session cap is exceeded"
    );
    let cust_b_uid = Uuid::parse_str(reg_b.json()["id"].as_str().unwrap()).unwrap();
    let active_b_sessions: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)::BIGINT FROM user_sessions WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > NOW()",
    )
    .bind(cust_b_uid)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert!(
        active_b_sessions <= 10,
        "expected <= 10 active sessions, got {active_b_sessions}"
    );
    // Re-login Customer B to obtain a fresh surviving cookie.
    let cust_b_login = send_json(
        dev_addr,
        "POST",
        "/api/v1/auth/login",
        &[],
        &json!({ "email": "cust-b@kursingo.test", "password": "CustBPassword123!" }),
    )
    .await;
    assert_eq!(cust_b_login.status, 200);
    let cust_b_cookie = cust_b_login.set_cookie_pair().unwrap();

    // 6. Prod headers, __Host- cookie prefix, redacted /health version, strict public_origins CSRF.
    let prod_health = send_http(prod_addr, "GET", "/health", &[], None).await;
    assert_eq!(prod_health.status, 200);
    assert_eq!(prod_health.json()["version"], "redacted");
    assert!(prod_health.header("strict-transport-security").is_some());
    assert_eq!(prod_health.header("x-content-type-options"), Some("nosniff"));
    assert_eq!(prod_health.header("x-frame-options"), Some("DENY"));
    assert_eq!(prod_health.header("cache-control"), Some("no-store"));
    assert_eq!(prod_health.header("pragma"), Some("no-cache"));

    // Prod CSRF rejects missing Origin and spoofed X-Forwarded-Host when PUBLIC_APP_ORIGINS is configured.
    assert_eq!(
        send_json(
            prod_addr,
            "POST",
            "/api/v1/auth/login",
            &[],
            &json!({ "email": "cust-b@kursingo.test", "password": "CustBPassword123!" }),
        )
        .await
        .status,
        403
    );
    assert_eq!(
        send_json(
            prod_addr,
            "POST",
            "/api/v1/auth/login",
            &[
                ("Origin", "https://evil.example"),
                ("X-Forwarded-Host", "evil.example"),
                ("X-Forwarded-Proto", "https"),
            ],
            &json!({ "email": "cust-b@kursingo.test", "password": "CustBPassword123!" }),
        )
        .await
        .status,
        403,
        "spoofed X-Forwarded-Host must not bypass PUBLIC_APP_ORIGINS"
    );

    // Valid Prod login sets __Host-kursingo_session + Secure + HttpOnly + SameSite=Lax.
    let prod_login = send_json(
        prod_addr,
        "POST",
        "/api/v1/auth/login",
        &[
            ("Origin", "https://kursingo.pl"),
            ("X-Forwarded-For", "198.51.100.5"),
        ],
        &json!({ "email": "cust-b@kursingo.test", "password": "CustBPassword123!" }),
    )
    .await;
    assert_eq!(prod_login.status, 200);
    let prod_set_cookie = prod_login.header("set-cookie").expect("prod set-cookie");
    assert!(prod_set_cookie.starts_with(&format!("{SECURE_SESSION_COOKIE_NAME}=")));
    assert!(prod_set_cookie.contains("Secure"));
    assert!(prod_set_cookie.contains("HttpOnly"));
    assert!(prod_set_cookie.contains("SameSite=Lax"));
    let prod_b_cookie = prod_login.set_cookie_pair().unwrap();

    // 7. Per-(email, IP) login lockout prevents cross-IP account lockout DoS.
    for _ in 0..4 {
        let r = send_json(
            prod_addr,
            "POST",
            "/api/v1/auth/login",
            &[
                ("Origin", "https://kursingo.pl"),
                ("X-Forwarded-For", "198.51.100.10"),
            ],
            &json!({ "email": "cust-b@kursingo.test", "password": "WrongPassword99!" }),
        )
        .await;
        assert_eq!(r.status, 401);
    }
    let locked_ip_a = send_json(
        prod_addr,
        "POST",
        "/api/v1/auth/login",
        &[
            ("Origin", "https://kursingo.pl"),
            ("X-Forwarded-For", "198.51.100.10"),
        ],
        &json!({ "email": "cust-b@kursingo.test", "password": "CustBPassword123!" }),
    )
    .await;
    assert_eq!(locked_ip_a.status, 429);
    assert!(locked_ip_a.header("retry-after").is_some());

    let legit_ip_b = send_json(
        prod_addr,
        "POST",
        "/api/v1/auth/login",
        &[
            ("Origin", "https://kursingo.pl"),
            ("X-Forwarded-For", "198.51.100.20"),
        ],
        &json!({ "email": "cust-b@kursingo.test", "password": "CustBPassword123!" }),
    )
    .await;
    assert_eq!(
        legit_ip_b.status, 200,
        "attacker IP lockout must not lock out victim from a different IP"
    );

    // 8. Organizer creates a published activity with a 1-seat session and a multi-seat session.
    let act_payload = json!({
        "slug": "bezpieczny-tenis-qa",
        "title": "Bezpieczny Tenis QA",
        "summary": "Trening tenisa dla testów bezpieczeństwa platformy.",
        "description": "Pełny opis zajęć tenisowych w ramach automatycznych testów regresji bezpieczeństwa Kursingo.",
        "category_slug": "sport",
        "delivery_mode": "in_person",
        "price_minor": 10000,
        "price_unit": "session",
        "city": "Warszawa",
        "address_line": "ul. Kortowa 1",
        "status": "published",
        "initial_groups": [
            {
                "name": "Grupa QA",
                "schedule_label": "Wtorki 18:00",
                "capacity": 1,
                "is_active": true
            }
        ]
    });
    let created_act = send_json(
        dev_addr,
        "POST",
        "/api/v1/organizer/activities",
        &[("Cookie", &org_cookie)],
        &act_payload,
    )
    .await;
    assert_eq!(created_act.status, 201);
    let act_json = created_act.json();
    let activity_id = act_json["activity"]["id"].as_str().unwrap().to_string();
    let group_id = act_json["groups"][0]["id"].as_str().unwrap().to_string();

    let start_1 = (Utc::now() + ChronoDuration::days(3)).to_rfc3339();
    let end_1 = (Utc::now() + ChronoDuration::days(3) + ChronoDuration::hours(1)).to_rfc3339();
    let sess_resp = send_json(
        dev_addr,
        "POST",
        &format!("/api/v1/organizer/groups/{group_id}/sessions"),
        &[("Cookie", &org_cookie)],
        &json!({ "starts_at": start_1, "ends_at": end_1, "capacity_override": 1 }),
    )
    .await;
    assert_eq!(sess_resp.status, 201);
    let session_1_id = sess_resp.json()["groups"][0]["sessions"][0]["id"]
        .as_str()
        .unwrap()
        .to_string();

    // 9. Organizer profile validation rejects mailto injection, fake Instagram domain, invalid phone.
    assert_eq!(
        send_json(
            dev_addr,
            "PUT",
            "/api/v1/organizer/profile",
            &[("Cookie", &org_cookie)],
            &json!({
                "display_name": "Studio Bezpieczne",
                "contact_email": "ok@studio.pl?subject=phish&bcc=evil@x.pl"
            }),
        )
        .await
        .status,
        400
    );
    assert_eq!(
        send_json(
            dev_addr,
            "PUT",
            "/api/v1/organizer/profile",
            &[("Cookie", &org_cookie)],
            &json!({
                "display_name": "Studio Bezpieczne",
                "instagram_url": "https://evil.example/fake-instagram"
            }),
        )
        .await
        .status,
        400
    );
    assert_eq!(
        send_json(
            dev_addr,
            "PUT",
            "/api/v1/organizer/profile",
            &[("Cookie", &org_cookie)],
            &json!({
                "display_name": "Studio Bezpieczne",
                "phone": "javascript:alert(1)"
            }),
        )
        .await
        .status,
        400
    );

    // 10. Invalid calendar dates & overlong city search rejected with 400.
    assert_eq!(
        send_http(dev_addr, "GET", "/api/v1/activities?date_from=2026-02-31", &[], None)
            .await
            .status,
        400
    );
    assert_eq!(
        send_http(dev_addr, "GET", "/api/v1/activities?date_to=9999-99-99", &[], None)
            .await
            .status,
        400
    );
    let long_city = format!("/api/v1/cities?q={}", "a".repeat(85));
    assert_eq!(
        send_http(dev_addr, "GET", &long_city, &[], None).await.status,
        400
    );

    // 11. Moderation lock: admin archives activity -> organizer CANNOT self-republish (403); admin republishes -> unlocked.
    let admin_archive = send_json(
        dev_addr,
        "PUT",
        &format!("/api/v1/admin/activities/{activity_id}/status"),
        &[("Cookie", &admin_cookie)],
        &json!({ "status": "archived", "reason": "Naruszenie regulaminu — test blokady" }),
    )
    .await;
    assert_eq!(admin_archive.status, 204);

    let self_republish = send_json(
        dev_addr,
        "PUT",
        &format!("/api/v1/organizer/activities/{activity_id}"),
        &[("Cookie", &org_cookie)],
        &act_payload,
    )
    .await;
    assert_eq!(
        self_republish.status, 403,
        "organizer must not be able to self-republish an admin-moderated activity"
    );

    let admin_restore = send_json(
        dev_addr,
        "PUT",
        &format!("/api/v1/admin/activities/{activity_id}/status"),
        &[("Cookie", &admin_cookie)],
        &json!({ "status": "published", "reason": "Przywrócenie po weryfikacji" }),
    )
    .await;
    assert_eq!(admin_restore.status, 204);

    // Fetch participants for Organizer, Customer A, Customer B.
    let org_part_id = send_http(
        dev_addr,
        "GET",
        "/api/v1/participants",
        &[("Cookie", &org_cookie)],
        None,
    )
    .await
    .json()["items"][0]["id"]
        .as_str()
        .unwrap()
        .to_string();
    let part_a_id = send_http(
        dev_addr,
        "GET",
        "/api/v1/participants",
        &[("Cookie", &cust_a_cookie)],
        None,
    )
    .await
    .json()["items"][0]["id"]
        .as_str()
        .unwrap()
        .to_string();
    let part_b_id = send_http(
        dev_addr,
        "GET",
        "/api/v1/participants",
        &[("Cookie", &cust_b_cookie)],
        None,
    )
    .await
    .json()["items"][0]["id"]
        .as_str()
        .unwrap()
        .to_string();

    // 12. Organizer self-booking blocked (403).
    assert_eq!(
        send_json(
            dev_addr,
            "POST",
            "/api/v1/bookings",
            &[("Cookie", &org_cookie)],
            &json!({ "session_id": session_1_id, "participant_id": org_part_id }),
        )
        .await
        .status,
        403
    );

    // 13. Price TOCTOU guard on single booking (409) & Prod blocks sandbox BLIK (503).
    assert_eq!(
        send_json(
            dev_addr,
            "POST",
            "/api/v1/bookings",
            &[("Cookie", &cust_a_cookie)],
            &json!({
                "session_id": session_1_id,
                "participant_id": part_a_id,
                "expected_price_minor": 100
            }),
        )
        .await
        .status,
        409
    );
    assert_eq!(
        send_json(
            prod_addr,
            "POST",
            "/api/v1/bookings/checkout",
            &[
                ("Cookie", &prod_b_cookie),
                ("Origin", "https://kursingo.pl"),
                ("X-Forwarded-For", "198.51.100.30"),
            ],
            &json!({
                "items": [{ "session_id": session_1_id, "participant_id": part_b_id }],
                "payment_method": "blik",
                "expected_total_minor": 10000
            }),
        )
        .await
        .status,
        503,
        "production must reject sandbox online payment settlement"
    );

    // 14. Concurrent 1-seat booking race resolves cleanly: exactly one 201 and one 409.
    let body_a = json!({
        "session_id": session_1_id,
        "participant_id": part_a_id,
        "expected_price_minor": 10000
    });
    let body_b = json!({
        "session_id": session_1_id,
        "participant_id": part_b_id,
        "expected_price_minor": 10000
    });
    let hdr_a = [("Cookie", cust_a_cookie.as_str())];
    let hdr_b = [("Cookie", cust_b_cookie.as_str())];
    let (res_a, res_b) = tokio::join!(
        send_json(dev_addr, "POST", "/api/v1/bookings", &hdr_a, &body_a),
        send_json(dev_addr, "POST", "/api/v1/bookings", &hdr_b, &body_b),
    );
    let mut statuses = [res_a.status, res_b.status];
    statuses.sort();
    assert_eq!(statuses, [201, 409]);

    let (winner_cookie, loser_cookie, winner_booking_json) = if res_a.status == 201 {
        (&cust_a_cookie, &cust_b_cookie, res_a.json())
    } else {
        (&cust_b_cookie, &cust_a_cookie, res_b.json())
    };
    let winner_booking_id = winner_booking_json["id"].as_str().unwrap().to_string();
    let group_thread_id = winner_booking_json["group_chat_thread_id"]
        .as_str()
        .unwrap()
        .to_string();

    // 15. Cross-user IDOR protections on booking cancel, chat thread, and chat message reporting.
    assert_eq!(
        send_http(
            dev_addr,
            "POST",
            &format!("/api/v1/bookings/{winner_booking_id}/cancel"),
            &[("Cookie", loser_cookie.as_str())],
            None,
        )
        .await
        .status,
        404
    );
    assert_eq!(
        send_http(
            dev_addr,
            "GET",
            &format!("/api/v1/chat/threads/{group_thread_id}/messages"),
            &[("Cookie", loser_cookie.as_str())],
            None,
        )
        .await
        .status,
        404
    );

    // Winner sends a chat message; loser cannot report a message from a thread they are not in (404).
    let sent_msg = send_json(
        dev_addr,
        "POST",
        &format!("/api/v1/chat/threads/{group_thread_id}/messages"),
        &[("Cookie", winner_cookie.as_str())],
        &json!({ "body": "Cześć, testowa wiadomość czatu!" }),
    )
    .await;
    assert_eq!(sent_msg.status, 201);
    let msg_id = sent_msg.json()["id"].as_str().unwrap().to_string();

    assert_eq!(
        send_json(
            dev_addr,
            "POST",
            "/api/v1/reports",
            &[("Cookie", loser_cookie.as_str())],
            &json!({
                "target_type": "chat_message",
                "target_id": msg_id,
                "reason": "Nieautoryzowane zgłoszenie cudzej wiadomości"
            }),
        )
        .await
        .status,
        404,
        "non-member must not be able to report or probe private chat messages"
    );

    // 16. Reports reject nonexistent targets (404) and deduplicate open reports (409).
    assert_eq!(
        send_json(
            dev_addr,
            "POST",
            "/api/v1/reports",
            &[("Cookie", winner_cookie.as_str())],
            &json!({
                "target_type": "activity",
                "target_id": Uuid::new_v4().to_string(),
                "reason": "Zgłoszenie nieistniejącej oferty"
            }),
        )
        .await
        .status,
        404
    );
    assert_eq!(
        send_json(
            dev_addr,
            "POST",
            "/api/v1/reports",
            &[("Cookie", winner_cookie.as_str())],
            &json!({
                "target_type": "chat_message",
                "target_id": msg_id,
                "reason": "Pierwsze zgłoszenie testowe"
            }),
        )
        .await
        .status,
        201
    );
    assert_eq!(
        send_json(
            dev_addr,
            "POST",
            "/api/v1/reports",
            &[("Cookie", winner_cookie.as_str())],
            &json!({
                "target_type": "chat_message",
                "target_id": msg_id,
                "reason": "Duplikat otwartego zgłoszenia"
            }),
        )
        .await
        .status,
        409
    );

    // Admin resolves the chat message report with SoftDeleteMessage -> broadcasts `message_deleted`.
    let report_id: Uuid = sqlx::query_scalar(
        "SELECT id FROM moderation_reports WHERE target_type = 'chat_message' AND target_id = $1 AND status = 'open'",
    )
    .bind(Uuid::parse_str(&msg_id).unwrap())
    .fetch_one(&pool)
    .await
    .unwrap();
    // Drain earlier `message_created` broadcast before resolving.
    while chat_rx.try_recv().is_ok() {}
    let resolve_resp = send_json(
        dev_addr,
        "POST",
        &format!("/api/v1/admin/reports/{report_id}/resolve"),
        &[("Cookie", &admin_cookie)],
        &json!({
            "status": "resolved",
            "action": "soft_delete_message",
            "resolution_note": "Usunięto w ramach moderacji testowej"
        }),
    )
    .await;
    assert_eq!(resolve_resp.status, 204);
    let broadcast_evt = tokio::time::timeout(Duration::from_secs(2), chat_rx.recv())
        .await
        .expect("broadcast timeout")
        .expect("broadcast event");
    assert_eq!(broadcast_evt.kind, "message_deleted");

    // 17. Upload defenses: SVG rejected (400), public /uploads/chat-* rejected (404), traversal rejected (404).
    assert_eq!(
        send_http(
            dev_addr,
            "POST",
            "/api/v1/chat/uploads",
            &[
                ("Cookie", winner_cookie.as_str()),
                ("Content-Type", "image/svg+xml"),
            ],
            Some(b"<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"),
        )
        .await
        .status,
        400
    );
    assert_eq!(
        send_http(
            dev_addr,
            "GET",
            "/uploads/chat-550e8400-e29b-41d4-a716-446655440000-0123456789abcdef0123456789abcdef.jpg",
            &[],
            None,
        )
        .await
        .status,
        404
    );
    assert_eq!(
        send_http(dev_addr, "GET", "/uploads/..%2fCargo.toml", &[], None)
            .await
            .status,
        404
    );

    // 18. Account deletion with paid order history preserves orders & bookings, marks refunded, scrubs PII.
    let reg_c = send_json(
        dev_addr,
        "POST",
        "/api/v1/auth/register",
        &[],
        &json!({
            "email": "cust-c-paid@kursingo.test",
            "password": "CustCPassword123!",
            "display_name": "Klient Płatny",
            "date_of_birth": "1989-08-08",
            "accepted_terms": true
        }),
    )
    .await;
    assert_eq!(reg_c.status, 201);
    let cust_c_id = Uuid::parse_str(reg_c.json()["id"].as_str().unwrap()).unwrap();
    let cust_c_cookie = reg_c.set_cookie_pair().unwrap();
    let part_c_id = send_http(
        dev_addr,
        "GET",
        "/api/v1/participants",
        &[("Cookie", &cust_c_cookie)],
        None,
    )
    .await
    .json()["items"][0]["id"]
        .as_str()
        .unwrap()
        .to_string();

    // Create 12 future sessions on the group (capacity 5) for quota & paid deletion checks.
    let mut extra_session_ids = Vec::new();
    for day_offset in 5..17 {
        let s_start = (Utc::now() + ChronoDuration::days(day_offset)).to_rfc3339();
        let s_end =
            (Utc::now() + ChronoDuration::days(day_offset) + ChronoDuration::hours(1)).to_rfc3339();
        let sr = send_json(
            dev_addr,
            "POST",
            &format!("/api/v1/organizer/groups/{group_id}/sessions"),
            &[("Cookie", &org_cookie)],
            &json!({ "starts_at": s_start, "ends_at": s_end, "capacity_override": 5 }),
        )
        .await;
        assert_eq!(sr.status, 201);
        let sessions = sr.json()["groups"][0]["sessions"].as_array().unwrap().clone();
        extra_session_ids.push(sessions.last().unwrap()["id"].as_str().unwrap().to_string());
    }

    let paid_checkout = send_json(
        dev_addr,
        "POST",
        "/api/v1/bookings/checkout",
        &[("Cookie", &cust_c_cookie)],
        &json!({
            "items": [{ "session_id": extra_session_ids[0], "participant_id": part_c_id }],
            "payment_method": "blik",
            "expected_total_minor": 10000
        }),
    )
    .await;
    assert_eq!(paid_checkout.status, 201);
    let paid_order_id = Uuid::parse_str(paid_checkout.json()["order"]["id"].as_str().unwrap()).unwrap();

    let del_c = send_json(
        dev_addr,
        "DELETE",
        "/api/v1/account",
        &[("Cookie", &cust_c_cookie)],
        &json!({ "current_password": "CustCPassword123!" }),
    )
    .await;
    assert_eq!(del_c.status, 204);

    let (order_status, booking_status, booking_pay_status, user_active, user_email, part_name): (
        String,
        String,
        String,
        bool,
        String,
        String,
    ) = sqlx::query_as(
        "SELECT
            o.payment_status,
            b.status,
            b.payment_status,
            u.is_active,
            u.email,
            p.first_name
         FROM orders o
         INNER JOIN bookings b ON b.order_id = o.id
         INNER JOIN users u ON u.id = o.user_id
         INNER JOIN participants p ON p.id = b.participant_id
         WHERE o.id = $1",
    )
    .bind(paid_order_id)
    .fetch_one(&pool)
    .await
    .expect("financial order and booking history must be preserved after account deletion");
    assert_eq!(order_status, "refunded");
    assert_eq!(booking_status, "cancelled");
    assert_eq!(booking_pay_status, "refunded");
    assert!(!user_active);
    assert!(user_email.starts_with(&format!("deleted-{cust_c_id}@")));
    assert_eq!(part_name, "Usunięty uczestnik");

    // 19. Active unpaid on_site booking cap (10 allowed, 11th -> 409) & Participant cap (20 allowed, 21st -> 409).
    let reg_quota = send_json(
        dev_addr,
        "POST",
        "/api/v1/auth/register",
        &[],
        &json!({
            "email": "quota@kursingo.test",
            "password": "QuotaPassword123!",
            "display_name": "Klient Limit",
            "date_of_birth": "1991-02-02",
            "accepted_terms": true
        }),
    )
    .await;
    assert_eq!(reg_quota.status, 201);
    let quota_cookie = reg_quota.set_cookie_pair().unwrap();
    let quota_self_part = send_http(
        dev_addr,
        "GET",
        "/api/v1/participants",
        &[("Cookie", &quota_cookie)],
        None,
    )
    .await
    .json()["items"][0]["id"]
        .as_str()
        .unwrap()
        .to_string();

    for sid in &extra_session_ids[1..11] {
        let r = send_json(
            dev_addr,
            "POST",
            "/api/v1/bookings",
            &[("Cookie", &quota_cookie)],
            &json!({ "session_id": sid, "participant_id": quota_self_part, "payment_method": "on_site" }),
        )
        .await;
        assert_eq!(r.status, 201);
    }
    let eleventh_on_site = send_json(
        dev_addr,
        "POST",
        "/api/v1/bookings",
        &[("Cookie", &quota_cookie)],
        &json!({ "session_id": extra_session_ids[11], "participant_id": quota_self_part, "payment_method": "on_site" }),
    )
    .await;
    assert_eq!(
        eleventh_on_site.status, 409,
        "11th concurrent unpaid on_site booking must be rejected"
    );

    // Account starts with 1 self-participant -> 19 more succeed (total 20), 20th extra fails (409).
    for i in 1..=19 {
        let r = send_json(
            dev_addr,
            "POST",
            "/api/v1/participants",
            &[("Cookie", &quota_cookie)],
            &json!({ "first_name": format!("Dziecko{i}") }),
        )
        .await;
        assert_eq!(r.status, 201);
    }
    let twenty_first_part = send_json(
        dev_addr,
        "POST",
        "/api/v1/participants",
        &[("Cookie", &quota_cookie)],
        &json!({ "first_name": "Nadmiarowe" }),
    )
    .await;
    assert_eq!(twenty_first_part.status, 409);

    // 20. Suspended organizer disappears from public catalog, cannot be booked/messaged, cannot create offers.
    let org_profile_id: Uuid =
        sqlx::query_scalar("SELECT id FROM organizer_profiles WHERE user_id = $1")
            .bind(Uuid::parse_str(&org_user_id).unwrap())
            .fetch_one(&pool)
            .await
            .unwrap();
    let org_slug: String =
        sqlx::query_scalar("SELECT slug FROM organizer_profiles WHERE id = $1")
            .bind(org_profile_id)
            .fetch_one(&pool)
            .await
            .unwrap();

    let suspend_org = send_json(
        dev_addr,
        "PUT",
        &format!("/api/v1/admin/organizers/{org_profile_id}/verification"),
        &[("Cookie", &admin_cookie)],
        &json!({ "status": "suspended", "note": "Zawieszenie profilu w teście bezpieczeństwa" }),
    )
    .await;
    assert_eq!(suspend_org.status, 204);

    assert_eq!(
        send_http(dev_addr, "GET", "/api/v1/activities/bezpieczny-tenis-qa", &[], None)
            .await
            .status,
        404,
        "suspended organizer activity must be hidden from public detail"
    );
    assert_eq!(
        send_http(dev_addr, "GET", &format!("/api/v1/organizers/{org_slug}"), &[], None)
            .await
            .status,
        404,
        "suspended organizer public profile must return 404"
    );
    let catalog_after_suspend = send_http(dev_addr, "GET", "/api/v1/activities", &[], None)
        .await
        .json();
    assert_eq!(catalog_after_suspend["total"], 0);
    assert_eq!(
        send_json(
            dev_addr,
            "POST",
            "/api/v1/bookings",
            &[("Cookie", &cust_a_cookie)],
            &json!({ "session_id": extra_session_ids[0], "participant_id": part_a_id }),
        )
        .await
        .status,
        404,
        "suspended organizer sessions must not be bookable"
    );
    assert_eq!(
        send_json(
            dev_addr,
            "POST",
            "/api/v1/chat/activities/bezpieczny-tenis-qa/direct",
            &[("Cookie", &cust_a_cookie)],
            &json!({ "initial_message": "Hej" }),
        )
        .await
        .status,
        404
    );
    assert_eq!(
        send_json(
            dev_addr,
            "POST",
            "/api/v1/organizer/activities",
            &[("Cookie", &org_cookie)],
            &json!({
                "slug": "nowa-oferta-zawieszonego",
                "title": "Nowa oferta zawieszonego",
                "summary": "Opis krótki oferty.",
                "description": "Pełny opis oferty testowej dla zawieszonego organizatora.",
                "category_slug": "sport",
                "delivery_mode": "online",
                "price_minor": 5000,
                "price_unit": "session",
                "status": "published"
            }),
        )
        .await
        .status,
        403,
        "suspended organizer must not create activities"
    );

    // 21. Revoking organizer role blocks self-re-promotion via POST /api/v1/auth/mode.
    let revoke_org_role = send_json(
        dev_addr,
        "PUT",
        &format!("/api/v1/admin/users/{org_user_id}/roles"),
        &[("Cookie", &admin_cookie)],
        &json!({
            "roles": ["customer"],
            "reason": "Odebranie uprawnień organizatora w teście",
            "current_password": admin_pw
        }),
    )
    .await;
    assert_eq!(revoke_org_role.status, 204);

    let re_promote = send_json(
        dev_addr,
        "POST",
        "/api/v1/auth/mode",
        &[("Cookie", &org_cookie)],
        &json!({ "mode": "organizer" }),
    )
    .await;
    assert_eq!(
        re_promote.status, 403,
        "revoked organizer must not silently self-restore role via /api/v1/auth/mode"
    );

    pool.close().await;
    let _ = pg.stop().await;
    let _ = std::fs::remove_dir_all(&base_tmp);
}
