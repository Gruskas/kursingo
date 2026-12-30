//! End-to-end PostgreSQL 17 integration tests covering:
//! - Organizations & multi-instructor team management + RBAC + auto-claim on signup
//! - Cancellation policy deadlines & snapshots
//! - Passes (purchase, credit redemption, refundable vs late cancel, organizer cancel refund)
//! - Series / full-cycle enrollment + automatic sibling discounts + promo codes + gift vouchers
//! - Checkout consents + NIP-validated invoices + order detail
//! - Private online meeting URL security & reveal-window gating
//! - Visual schedule conflict detection, rescheduling, and cancellation with chat notifications

use std::{collections::HashMap, net::SocketAddr, path::PathBuf, sync::Arc, time::Duration};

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
    build_router,
    config::{AppConfig, AppEnv},
    rate_limit::RateLimiter,
    state::AppState,
};

struct HttpResp {
    status: u16,
    headers: Vec<(String, String)>,
    body: String,
}

impl HttpResp {
    fn cookie(&self) -> Option<String> {
        self.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case("set-cookie"))
            .and_then(|(_, v)| v.split(';').next())
            .map(|p| p.trim().to_string())
    }

    fn json(&self) -> Value {
        serde_json::from_str(&self.body).unwrap_or_else(|e| {
            panic!("invalid json (status={}): {e}\nbody={}", self.status, self.body)
        })
    }
}

fn decode_chunked(raw: &str) -> String {
    let mut out = String::new();
    let mut rest = raw;
    while let Some((size_hex, tail)) = rest.split_once("\r\n") {
        let size = usize::from_str_radix(size_hex.trim(), 16).unwrap_or(0);
        if size == 0 {
            break;
        }
        if tail.len() < size {
            break;
        }
        out.push_str(&tail[..size]);
        rest = tail.get(size + 2..).unwrap_or("");
    }
    out
}

async fn send(
    addr: SocketAddr,
    method: &str,
    path: &str,
    headers: &[(&str, &str)],
    body: Option<&Value>,
) -> HttpResp {
    let mut stream = TcpStream::connect(addr).await.expect("connect");
    let body_bytes = body.map(|v| serde_json::to_vec(v).unwrap()).unwrap_or_default();
    let mut req = format!(
        "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n",
        addr.port()
    );
    for (k, v) in headers {
        req.push_str(&format!("{k}: {v}\r\n"));
    }
    if body.is_some() {
        req.push_str("Content-Type: application/json\r\n");
        req.push_str(&format!("Content-Length: {}\r\n", body_bytes.len()));
    }
    req.push_str("\r\n");
    stream.write_all(req.as_bytes()).await.unwrap();
    if !body_bytes.is_empty() {
        stream.write_all(&body_bytes).await.unwrap();
    }
    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).await.unwrap();
    let text = String::from_utf8_lossy(&raw).to_string();
    let (head, raw_body) = text.split_once("\r\n\r\n").expect("valid http");
    let mut lines = head.split("\r\n");
    let status: u16 = lines
        .next()
        .unwrap()
        .split_whitespace()
        .nth(1)
        .unwrap()
        .parse()
        .unwrap();
    let mut parsed_headers = Vec::new();
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            parsed_headers.push((k.trim().to_ascii_lowercase(), v.trim().to_string()));
        }
    }
    let is_chunked = parsed_headers
        .iter()
        .any(|(k, v)| k == "transfer-encoding" && v.to_ascii_lowercase().contains("chunked"));
    let body = if is_chunked {
        decode_chunked(raw_body)
    } else {
        raw_body.to_string()
    };
    HttpResp {
        status,
        headers: parsed_headers,
        body,
    }
}

async fn register_user(addr: SocketAddr, email: &str, first: &str, last: &str, mode: &str) -> (String, String) {
    let resp = send(
        addr,
        "POST",
        "/api/v1/auth/register",
        &[],
        Some(&json!({
            "email": email,
            "password": "StrongPassword!123",
            "first_name": first,
            "last_name": last,
            "date_of_birth": "1990-05-15",
            "account_mode": mode,
            "accepted_terms": true
        })),
    )
    .await;
    assert_eq!(resp.status, 201, "register failed: {}", resp.body);
    let cookie = resp.cookie().expect("cookie");
    let uid = resp.json()["id"].as_str().unwrap().to_string();
    (uid, cookie)
}

#[tokio::test]
async fn commerce_schedule_and_organization_end_to_end() {
    let project_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .to_path_buf();
    let base_tmp = project_root
        .join(".data")
        .join("tmp")
        .join(format!("commerce-qa-{}", Uuid::new_v4()));
    let pg_data = base_tmp.join("pg");
    let pg_cache = project_root.join(".data").join("pg-cache");
    std::fs::create_dir_all(&pg_data).unwrap();
    std::fs::create_dir_all(&pg_cache).unwrap();

    let mut settings = Settings::new();
    settings.version = V17.clone();
    settings.port = 0;
    settings.data_dir = pg_data;
    settings.installation_dir = pg_cache;
    settings.temporary = true;
    settings.username = BOOTSTRAP_SUPERUSER.to_string();
    settings.password = "postgres".to_string();

    let mut pg = PostgreSQL::new(settings);
    pg.setup().await.expect("setup pg");
    pg.start().await.expect("start pg");
    pg.create_database("kursingo_commerce_qa").await.expect("create db");
    let db_url = pg.settings().url("kursingo_commerce_qa");

    let pool = crate::db::create_pool(&db_url, 8).await.unwrap();
    crate::db::run_migrations(&pool).await.unwrap();

    let config = AppConfig {
        env: AppEnv::Dev,
        host: "127.0.0.1".to_string(),
        port: 0,
        database_url: Some(db_url),
        db_max_connections: 8,
        db_auto_migrate: false,
        db_seed_demo: false,
        allow_in_memory_db: false,
        embedded_pg_port: 5439,
        default_locale: "pl".to_string(),
        default_currency: "PLN".to_string(),
        cors_allowed_origins: Vec::new(),
        public_origins: Vec::new(),
        trusted_proxy_hops: 0,
        trusted_proxy_cidrs: Vec::new(),
        allow_sandbox_payments: true,
    };

    let (chat_events, _) = broadcast::channel(128);
    let (session_revocations, _) = broadcast::channel(64);
    let state = AppState {
        config,
        db: Some(pool.clone()),
        dev_store: None,
        chat_events,
        account_auth_limiter: RateLimiter::new(8, Duration::from_secs(900)),
        sse_connections: Arc::new(std::sync::Mutex::new(HashMap::new())),
        session_revocations,
        cities_cache: Arc::new(RwLock::new(None)),
    };

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let router = build_router(state);
    tokio::spawn(async move {
        let _ = axum::serve(
            listener,
            router.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .await;
    });

    // 1. Register Organization owner + Customer + Instructor (invited before registration!)
    let (_owner_id, owner_cookie) =
        register_user(addr, "owner@akademia.pl", "Marek", "Nowak", "organizer").await;
    let (_cust_id, cust_cookie) =
        register_user(addr, "rodzic@example.pl", "Ewa", "Kowalska", "customer").await;

    // Upgrade owner profile to organization with 15% sibling discount + seller NIP.
    let prof_resp = send(
        addr,
        "PUT",
        "/api/v1/organizer/profile",
        &[("Cookie", &owner_cookie)],
        Some(&json!({
            "display_name": "Akademia Ruchu",
            "account_type": "organization",
            "city": "Kraków",
            "legal_name": "Akademia Ruchu Sp. z o.o.",
            "tax_id": "526-104-08-28",
            "default_cancellation_policy": "standard_24h",
            "sibling_discount_percent": 15
        })),
    )
    .await;
    assert_eq!(prof_resp.status, 200, "update profile: {}", prof_resp.body);
    let org_id = prof_resp.json()["id"].as_str().unwrap().to_string();
    let org_slug = prof_resp.json()["slug"].as_str().unwrap().to_string();
    assert_eq!(prof_resp.json()["account_type"], "organization");

    // 2. Invite an instructor by email BEFORE they register!
    let add_inst = send(
        addr,
        "POST",
        "/api/v1/organizer/team",
        &[("Cookie", &owner_cookie)],
        Some(&json!({
            "display_name": "Trenerka Ola",
            "role": "instructor",
            "title": "Instruktorka akrobatyki",
            "bio": "10 lat doświadczenia z dziećmi.",
            "email": "ola.trener@akademia.pl",
            "is_public": true
        })),
    )
    .await;
    assert_eq!(add_inst.status, 201, "add team member: {}", add_inst.body);
    let team_items = add_inst.json()["items"].as_array().unwrap().clone();
    let inst_member = team_items
        .iter()
        .find(|m| m["display_name"] == "Trenerka Ola")
        .unwrap();
    let inst_member_id = inst_member["id"].as_str().unwrap().to_string();
    assert_eq!(inst_member["status"], "invited");

    // Now Ola registers as a normal customer — invitation must auto-claim and grant workspace access!
    let (_inst_uid, inst_cookie) =
        register_user(addr, "ola.trener@akademia.pl", "Ola", "Zielinska", "customer").await;
    let ws_resp = send(
        addr,
        "GET",
        "/api/v1/organizer/workspaces",
        &[("Cookie", &inst_cookie)],
        None,
    )
    .await;
    assert_eq!(ws_resp.status, 200, "workspaces: {}", ws_resp.body);
    assert_eq!(ws_resp.json()["items"][0]["organizer_id"], org_id);
    assert_eq!(ws_resp.json()["items"][0]["role"], "instructor");

    // Instructor MUST NOT be able to create activities or delete team members (RBAC).
    let forbidden_create = send(
        addr,
        "POST",
        "/api/v1/organizer/activities",
        &[("Cookie", &inst_cookie), ("X-Organizer-Id", &org_id)],
        Some(&json!({
            "title": "Nieautoryzowane zajęcia",
            "summary": "Opis",
            "description": "Opis",
            "category_slug": "sport",
            "delivery_mode": "online",
            "price_minor": 5000,
            "price_unit": "session",
            "status": "draft",
            "initial_groups": []
        })),
    )
    .await;
    assert_eq!(forbidden_create.status, 403);

    // 3. Owner creates hybrid activity with coords, 24h cancellation policy, online link (reveal 30m), series group + instructor.
    let create_act = send(
        addr,
        "POST",
        "/api/v1/organizer/activities",
        &[("Cookie", &owner_cookie)],
        Some(&json!({
            "slug": "akrobatyka-krakow-qa",
            "title": "Akrobatyka dla dzieci",
            "summary": "Zajęcia ogólnorozwojowe w Krakowie.",
            "description": "Pełny opis programu zajęć.",
            "category_slug": "sport",
            "delivery_mode": "hybrid",
            "price_minor": 10000,
            "price_unit": "session",
            "city": "Kraków",
            "address_line": "ul. Sportowa 10",
            "latitude": 50.0647,
            "longitude": 19.9450,
            "cancellation_policy": "standard_24h",
            "sibling_discount_percent": 15,
            "online_meeting_url": "https://meet.google.com/secret-room-123",
            "online_meeting_password": "tajne",
            "online_meeting_instructions": "Rozgrzewka 5 min przed startem.",
            "online_link_reveal_minutes": 30,
            "status": "published",
            "initial_groups": [{
                "name": "Grupa Wtorek",
                "capacity": 10,
                "is_active": true,
                "instructor_member_id": inst_member_id,
                "allow_single_session_booking": true,
                "allow_series_enrollment": true,
                "series_discount_percent": 20
            }]
        })),
    )
    .await;
    assert_eq!(create_act.status, 201, "create activity: {}", create_act.body);
    let act_json = create_act.json();
    let activity_id = act_json["activity"]["id"].as_str().unwrap().to_string();
    let group_id = act_json["groups"][0]["id"].as_str().unwrap().to_string();

    // Add 3 upcoming sessions: 1 in 2 hours (past 24h cancel window, outside 30m reveal), 2 in +48h and +72h.
    let now = Utc::now();
    let s1_start = now + ChronoDuration::hours(2);
    let s2_start = now + ChronoDuration::hours(48);
    let s3_start = now + ChronoDuration::hours(72);
    for st in [s1_start, s2_start, s3_start] {
        let r = send(
            addr,
            "POST",
            &format!("/api/v1/organizer/groups/{group_id}/sessions"),
            &[("Cookie", &owner_cookie)],
            Some(&json!({
                "starts_at": st.to_rfc3339(),
                "ends_at": (st + ChronoDuration::hours(1)).to_rfc3339()
            })),
        )
        .await;
        assert_eq!(r.status, 201, "add session: {}", r.body);
    }

    // 4. Create Pass Offer (4 credits, 30 days, 300 PLN) + Gift Voucher (100 PLN).
    let pass_offer_resp = send(
        addr,
        "POST",
        "/api/v1/organizer/passes",
        &[("Cookie", &owner_cookie)],
        Some(&json!({
            "activity_id": activity_id,
            "name": "Karnet 4 wejścia",
            "pass_kind": "pack",
            "total_credits": 4,
            "validity_days": 30,
            "price_minor": 30000,
            "is_active": true
        })),
    )
    .await;
    assert_eq!(pass_offer_resp.status, 201, "pass offer: {}", pass_offer_resp.body);
    let pass_offer_id = pass_offer_resp.json()["items"][0]["id"]
        .as_str()
        .unwrap()
        .to_string();

    let voucher_resp = send(
        addr,
        "POST",
        "/api/v1/organizer/promos",
        &[("Cookie", &owner_cookie)],
        Some(&json!({
            "code": "VOUCHER100",
            "kind": "gift_voucher",
            "initial_balance_minor": 10000,
            "min_order_minor": 0,
            "is_active": true
        })),
    )
    .await;
    assert_eq!(voucher_resp.status, 201, "voucher: {}", voucher_resp.body);

    // 5. Public activity detail must NEVER leak private online_meeting_url, and MUST expose coords, team, passes, computed series total!
    let pub_act = send(addr, "GET", "/api/v1/activities/akrobatyka-krakow-qa", &[], None).await;
    assert_eq!(pub_act.status, 200);
    assert!(!pub_act.body.contains("secret-room-123"), "private meeting URL leaked!");
    let pub_json = pub_act.json();
    assert_eq!(pub_json["has_online_meeting_info"], true);
    assert_eq!(pub_json["groups"][0]["computed_series_sessions_count"], 3);
    // 3 sessions * 100 PLN - 20% = 240 PLN (24000 minor)
    assert_eq!(pub_json["groups"][0]["computed_series_total_minor"], 24000);
    assert_eq!(pub_json["groups"][0]["instructor"]["display_name"], "Trenerka Ola");
    assert_eq!(pub_json["pass_offers"].as_array().unwrap().len(), 1);
    let session_ids: Vec<String> = pub_json["groups"][0]["upcoming_sessions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["id"].as_str().unwrap().to_string())
        .collect();
    assert_eq!(session_ids.len(), 3);

    // Public organization profile exposes team members & passes.
    let pub_org = send(addr, "GET", &format!("/api/v1/organizers/{org_slug}"), &[], None).await;
    assert_eq!(pub_org.status, 200);
    assert_eq!(pub_org.json()["account_type"], "organization");
    assert!(pub_org.json()["team_members"].as_array().unwrap().len() >= 2);

    // 6. Customer adds 2 child participants and checks Quote + Checkout (Series for 2 siblings + Voucher + Invoice).
    let c1 = send(
        addr,
        "POST",
        "/api/v1/participants",
        &[("Cookie", &cust_cookie)],
        Some(&json!({ "first_name": "Kasia", "birth_year": 2016 })),
    )
    .await
    .json()["id"]
        .as_str()
        .unwrap()
        .to_string();
    let c2 = send(
        addr,
        "POST",
        "/api/v1/participants",
        &[("Cookie", &cust_cookie)],
        Some(&json!({ "first_name": "Tomek", "birth_year": 2018 })),
    )
    .await
    .json()["id"]
        .as_str()
        .unwrap()
        .to_string();

    let quote = send(
        addr,
        "POST",
        "/api/v1/bookings/quote",
        &[("Cookie", &cust_cookie)],
        Some(&json!({
            "series_enrollments": [
                { "group_id": group_id, "participant_id": c1 },
                { "group_id": group_id, "participant_id": c2 }
            ],
            "promo_code": "VOUCHER100"
        })),
    )
    .await;
    assert_eq!(quote.status, 200, "quote: {}", quote.body);
    let qj = quote.json();
    // Subtotal: 2 * 24000 = 48000; 2nd child gets 15% sibling discount = 3600; voucher = 10000 => total = 34400!
    assert_eq!(qj["subtotal_minor"], 48000);
    assert_eq!(qj["sibling_discount_minor"], 3600);
    assert_eq!(qj["promo_discount_minor"], 10000);
    assert_eq!(qj["total_minor"], 34400);
    assert_eq!(qj["requires_guardian_consent"], true);

    let checkout = send(
        addr,
        "POST",
        "/api/v1/bookings/checkout",
        &[("Cookie", &cust_cookie)],
        Some(&json!({
            "series_enrollments": [
                { "group_id": group_id, "participant_id": c1 },
                { "group_id": group_id, "participant_id": c2 }
            ],
            "payment_method": "blik",
            "expected_total_minor": 34400,
            "promo_code": "VOUCHER100",
            "accepted_terms": true,
            "guardian_consent": true,
            "invoice_requested": true,
            "invoice_details": {
                "buyer_name": "Ewa Kowalska Studio",
                "tax_id": "5261040828",
                "street": "ul. Kwiatowa 5",
                "postal_code": "30-001",
                "city": "Kraków",
                "country_code": "PL"
            }
        })),
    )
    .await;
    assert_eq!(checkout.status, 201, "checkout: {}", checkout.body);
    let cj = checkout.json();
    assert_eq!(cj["bookings"].as_array().unwrap().len(), 6);
    assert_eq!(cj["order"]["total_minor"], 34400);
    assert!(cj["order"]["invoice_number"].as_str().unwrap().starts_with("FV/"));
    let order_id = cj["order"]["id"].as_str().unwrap().to_string();

    // Verify order invoice detail endpoint.
    let order_det = send(
        addr,
        "GET",
        &format!("/api/v1/orders/{order_id}"),
        &[("Cookie", &cust_cookie)],
        None,
    )
    .await;
    assert_eq!(order_det.status, 200);
    assert_eq!(order_det.json()["invoice_details"]["tax_id"], "5261040828");
    assert_eq!(order_det.json()["lines"].as_array().unwrap().len(), 6);

    // 7. Buy a 4-credit pass for self participant, redeem 1 credit on s2 (+48h) and 1 on s1 (+2h).
    let parts = send(addr, "GET", "/api/v1/participants", &[("Cookie", &cust_cookie)], None)
        .await
        .json();
    let self_pid = parts["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["is_self"] == true)
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_string();

    let buy_pass = send(
        addr,
        "POST",
        "/api/v1/bookings/checkout",
        &[("Cookie", &cust_cookie)],
        Some(&json!({
            "pass_purchases": [{ "pass_offer_id": pass_offer_id, "participant_id": self_pid }],
            "payment_method": "blik",
            "accepted_terms": true
        })),
    )
    .await;
    assert_eq!(buy_pass.status, 201, "buy pass: {}", buy_pass.body);
    let user_pass_id = buy_pass.json()["passes"][0]["id"]
        .as_str()
        .unwrap()
        .to_string();
    assert_eq!(buy_pass.json()["passes"][0]["remaining_credits"], 4);

    // Redeem pass on s2 (+48h, within 24h free cancel) and s1 (+2h, past 24h cancel window).
    let b_far = send(
        addr,
        "POST",
        "/api/v1/bookings",
        &[("Cookie", &cust_cookie)],
        Some(&json!({
            "session_id": session_ids[1],
            "participant_id": self_pid,
            "user_pass_id": user_pass_id
        })),
    )
    .await;
    assert_eq!(b_far.status, 201, "redeem far: {}", b_far.body);
    let b_far_id = b_far.json()["id"].as_str().unwrap().to_string();
    assert_eq!(b_far.json()["refundable_now"], true);
    assert_eq!(b_far.json()["can_archive_or_delete"], false);
    assert!(b_far.json()["archived_at"].is_null());

    // Active future booking MUST NOT be archivable or deletable before leaving the class.
    let archive_active = send(
        addr,
        "POST",
        &format!("/api/v1/bookings/{b_far_id}/archive"),
        &[("Cookie", &cust_cookie)],
        None,
    )
    .await;
    assert_eq!(archive_active.status, 409, "archive active: {}", archive_active.body);

    let delete_active = send(
        addr,
        "DELETE",
        &format!("/api/v1/bookings/{b_far_id}"),
        &[("Cookie", &cust_cookie)],
        None,
    )
    .await;
    assert_eq!(delete_active.status, 409, "delete active: {}", delete_active.body);

    let b_soon = send(
        addr,
        "POST",
        "/api/v1/bookings",
        &[("Cookie", &cust_cookie)],
        Some(&json!({
            "session_id": session_ids[0],
            "participant_id": self_pid,
            "user_pass_id": user_pass_id
        })),
    )
    .await;
    assert_eq!(b_soon.status, 201, "redeem soon: {}", b_soon.body);
    let b_soon_id = b_soon.json()["id"].as_str().unwrap().to_string();
    assert_eq!(b_soon.json()["refundable_now"], false);

    // Cancel b_far -> credit MUST be returned (2 -> 3) and archive/delete becomes allowed.
    let cancel_far = send(
        addr,
        "POST",
        &format!("/api/v1/bookings/{b_far_id}/cancel"),
        &[("Cookie", &cust_cookie)],
        None,
    )
    .await;
    assert_eq!(cancel_far.status, 200);
    assert_eq!(cancel_far.json()["can_archive_or_delete"], true);

    // Archive, unarchive, then permanently remove cancelled booking from customer list.
    let archived_far = send(
        addr,
        "POST",
        &format!("/api/v1/bookings/{b_far_id}/archive"),
        &[("Cookie", &cust_cookie)],
        None,
    )
    .await;
    assert_eq!(archived_far.status, 200, "archive cancelled: {}", archived_far.body);
    assert!(archived_far.json()["archived_at"].is_string());

    let unarchived_far = send(
        addr,
        "POST",
        &format!("/api/v1/bookings/{b_far_id}/unarchive"),
        &[("Cookie", &cust_cookie)],
        None,
    )
    .await;
    assert_eq!(unarchived_far.status, 200, "unarchive: {}", unarchived_far.body);
    assert!(unarchived_far.json()["archived_at"].is_null());

    let deleted_far = send(
        addr,
        "DELETE",
        &format!("/api/v1/bookings/{b_far_id}"),
        &[("Cookie", &cust_cookie)],
        None,
    )
    .await;
    assert_eq!(deleted_far.status, 204, "delete cancelled: {}", deleted_far.body);

    let list_after_del = send(addr, "GET", "/api/v1/bookings", &[("Cookie", &cust_cookie)], None)
        .await
        .json();
    assert!(
        !list_after_del["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|b| b["id"] == b_far_id),
        "deleted booking should not appear in GET /api/v1/bookings"
    );

    let delete_again = send(
        addr,
        "DELETE",
        &format!("/api/v1/bookings/{b_far_id}"),
        &[("Cookie", &cust_cookie)],
        None,
    )
    .await;
    assert_eq!(delete_again.status, 404);

    let archive_deleted = send(
        addr,
        "POST",
        &format!("/api/v1/bookings/{b_far_id}/archive"),
        &[("Cookie", &cust_cookie)],
        None,
    )
    .await;
    assert_eq!(archive_deleted.status, 404);

    // Cancel b_soon (past 24h deadline) -> credit MUST NOT be returned (stays 3).
    let cancel_soon = send(
        addr,
        "POST",
        &format!("/api/v1/bookings/{b_soon_id}/cancel"),
        &[("Cookie", &cust_cookie)],
        None,
    )
    .await;
    assert_eq!(cancel_soon.status, 200);

    let passes_after = send(addr, "GET", "/api/v1/passes", &[("Cookie", &cust_cookie)], None)
        .await
        .json();
    assert_eq!(passes_after["items"][0]["remaining_credits"], 3);

    // 8. Redeem pass on s3 (+72h), then Organizer cancels s3 -> pass credit MUST return (2 -> 3) + group chat notified!
    let b_s3 = send(
        addr,
        "POST",
        "/api/v1/bookings",
        &[("Cookie", &cust_cookie)],
        Some(&json!({
            "session_id": session_ids[2],
            "participant_id": self_pid,
            "user_pass_id": user_pass_id
        })),
    )
    .await;
    assert_eq!(b_s3.status, 201);

    let org_cancel_s3 = send(
        addr,
        "POST",
        &format!("/api/v1/organizer/sessions/{}/cancel", session_ids[2]),
        &[("Cookie", &owner_cookie)],
        Some(&json!({ "reason": "Awaria sali sportowej", "notify_chat": true })),
    )
    .await;
    assert_eq!(org_cancel_s3.status, 200, "cancel session: {}", org_cancel_s3.body);
    assert_eq!(org_cancel_s3.json()["refunded_passes_count"], 1);
    assert_eq!(org_cancel_s3.json()["notified_chat"], true);

    let passes_final = send(addr, "GET", "/api/v1/passes", &[("Cookie", &cust_cookie)], None)
        .await
        .json();
    assert_eq!(passes_final["items"][0]["remaining_credits"], 3);

    // Deleting a cancelled order-backed booking MUST keep the order invoice lines intact.
    let s3_order_booking_id = cj["bookings"]
        .as_array()
        .unwrap()
        .iter()
        .find(|b| b["session_id"] == session_ids[2])
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_string();
    let del_order_booking = send(
        addr,
        "DELETE",
        &format!("/api/v1/bookings/{s3_order_booking_id}"),
        &[("Cookie", &cust_cookie)],
        None,
    )
    .await;
    assert_eq!(
        del_order_booking.status, 204,
        "delete cancelled order booking: {}",
        del_order_booking.body
    );
    let order_after_del = send(
        addr,
        "GET",
        &format!("/api/v1/orders/{order_id}"),
        &[("Cookie", &cust_cookie)],
        None,
    )
    .await;
    assert_eq!(order_after_del.status, 200);
    assert_eq!(order_after_del.json()["lines"].as_array().unwrap().len(), 6);

    // 9. Instructor sees their schedule + reschedule session s2 works and notifies chat!
    let sched = send(
        addr,
        "GET",
        "/api/v1/organizer/schedule",
        &[("Cookie", &inst_cookie), ("X-Organizer-Id", &org_id)],
        None,
    )
    .await;
    assert_eq!(sched.status, 200, "schedule: {}", sched.body);
    assert_eq!(sched.json()["sessions"].as_array().unwrap().len(), 2);

    let resched = send(
        addr,
        "POST",
        &format!("/api/v1/organizer/sessions/{}/reschedule", session_ids[1]),
        &[("Cookie", &inst_cookie), ("X-Organizer-Id", &org_id)],
        Some(&json!({
            "starts_at": (s2_start + ChronoDuration::hours(2)).to_rfc3339(),
            "ends_at": (s2_start + ChronoDuration::hours(3)).to_rfc3339(),
            "reason": "Przesunięcie na prośbę grupy",
            "notify_chat": true
        })),
    )
    .await;
    assert_eq!(resched.status, 200, "reschedule: {}", resched.body);
    assert!(resched.json()["rescheduled_from_starts_at"].is_string());

    // 10. Activity schedule types: one_time, recurring, fixed_term + automatic archiving!
    let now = Utc::now();
    let ot_start = now + ChronoDuration::hours(24);
    let ot_end = ot_start + ChronoDuration::hours(2);
    let create_ot = send(
        addr,
        "POST",
        "/api/v1/organizer/activities",
        &[("Cookie", &owner_cookie)],
        Some(&json!({
            "title": "Jednorazowe warsztaty ceramiczne",
            "summary": "Warsztat jednorazowy",
            "description": "Pełny opis warsztatu jednorazowego.",
            "category_slug": "sport",
            "delivery_mode": "in_person",
            "schedule_type": "one_time",
            "one_time_starts_at": ot_start.to_rfc3339(),
            "one_time_ends_at": ot_end.to_rfc3339(),
            "price_minor": 12000,
            "price_unit": "workshop",
            "city": "Kraków",
            "status": "published",
            "initial_groups": [{ "name": "Grupa jednorazowa", "capacity": 10 }]
        })),
    )
    .await;
    assert_eq!(create_ot.status, 201, "create one_time: {}", create_ot.body);
    let ot_j = create_ot.json();
    let ot_id = ot_j["activity"]["id"].as_str().unwrap().to_string();
    let ot_slug = ot_j["activity"]["slug"].as_str().unwrap().to_string();
    let ot_group_id = ot_j["groups"][0]["id"].as_str().unwrap().to_string();
    assert_eq!(ot_j["activity"]["schedule_type"], "one_time");
    assert!(ot_j["activity"]["schedule_ends_at"].is_string());
    assert_eq!(ot_j["groups"][0]["sessions"].as_array().unwrap().len(), 1);

    // One-time activities reject recurring session generation and second active session in group.
    let ot_rec = send(
        addr,
        "POST",
        &format!("/api/v1/organizer/groups/{ot_group_id}/sessions/recurring"),
        &[("Cookie", &owner_cookie)],
        Some(&json!({
            "start_date": (now + ChronoDuration::days(2)).format("%Y-%m-%d").to_string(),
            "end_date": (now + ChronoDuration::days(14)).format("%Y-%m-%d").to_string(),
            "weekdays": [1, 3],
            "start_time": "17:00",
            "end_time": "18:00"
        })),
    )
    .await;
    assert_eq!(ot_rec.status, 400, "one_time recurring reject: {}", ot_rec.body);

    let ot_second_sess = send(
        addr,
        "POST",
        &format!("/api/v1/organizer/groups/{ot_group_id}/sessions"),
        &[("Cookie", &owner_cookie)],
        Some(&json!({
            "starts_at": (now + ChronoDuration::hours(48)).to_rfc3339(),
            "ends_at": (now + ChronoDuration::hours(50)).to_rfc3339()
        })),
    )
    .await;
    assert_eq!(ot_second_sess.status, 409, "one_time second session reject: {}", ot_second_sess.body);

    // Public filter by schedule_type=one_time finds the active one-time event.
    let list_ot = send(addr, "GET", "/api/v1/activities?schedule_type=one_time", &[], None).await;
    assert_eq!(list_ot.status, 200);
    assert!(
        list_ot.json()["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|a| a["id"] == ot_id)
    );

    // Create a fixed_term course ending in the future.
    let ft_end = now + ChronoDuration::days(14);
    let create_ft = send(
        addr,
        "POST",
        "/api/v1/organizer/activities",
        &[("Cookie", &owner_cookie)],
        Some(&json!({
            "title": "Kurs pływania — edycja zimowa",
            "summary": "Kurs na czas określony",
            "description": "Pełny opis kursu na czas określony.",
            "category_slug": "sport",
            "delivery_mode": "in_person",
            "schedule_type": "fixed_term",
            "schedule_ends_at": ft_end.to_rfc3339(),
            "price_minor": 60000,
            "price_unit": "course",
            "city": "Kraków",
            "status": "published",
            "initial_groups": [{ "name": "Grupa kursowa", "capacity": 12 }]
        })),
    )
    .await;
    assert_eq!(create_ft.status, 201, "create fixed_term: {}", create_ft.body);
    let ft_j = create_ft.json();
    let ft_id = ft_j["activity"]["id"].as_str().unwrap().to_string();
    let ft_slug = ft_j["activity"]["slug"].as_str().unwrap().to_string();
    assert_eq!(ft_j["activity"]["schedule_type"], "fixed_term");

    let list_ft = send(addr, "GET", "/api/v1/activities?schedule_type=fixed_term", &[], None).await;
    assert_eq!(list_ft.status, 200);
    assert!(
        list_ft.json()["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|a| a["id"] == ft_id)
    );

    // Expire both one_time and fixed_term in DB to simulate time passing past their end date.
    let past_start = now - ChronoDuration::hours(3);
    let past_end = now - ChronoDuration::hours(1);
    let ot_uuid = uuid::Uuid::parse_str(&ot_id).unwrap();
    let ft_uuid = uuid::Uuid::parse_str(&ft_id).unwrap();

    sqlx::query(
        "UPDATE activity_sessions s
         SET starts_at = $2, ends_at = $3
         FROM activity_groups g
         WHERE g.id = s.group_id AND g.activity_id = $1",
    )
    .bind(ot_uuid)
    .bind(past_start)
    .bind(past_end)
    .execute(&pool)
    .await
    .unwrap();

    sqlx::query("UPDATE activities SET schedule_ends_at = $2 WHERE id = ANY($1)")
        .bind(&[ot_uuid, ft_uuid][..])
        .bind(past_end)
        .execute(&pool)
        .await
        .unwrap();

    // Immediately hidden from public catalog & detail even before archiver sweep runs!
    let ot_pub_expired = send(addr, "GET", &format!("/api/v1/activities/{ot_slug}"), &[], None).await;
    assert_eq!(ot_pub_expired.status, 404, "expired one_time must disappear publicly");
    let ft_pub_expired = send(addr, "GET", &format!("/api/v1/activities/{ft_slug}"), &[], None).await;
    assert_eq!(ft_pub_expired.status, 404, "expired fixed_term must disappear publicly");

    // Auto-archiver transitions expired one_time & fixed_term to 'archived', while recurring stays published!
    let archived_count = crate::routes::marketplace::archive_expired_activities(&pool)
        .await
        .unwrap();
    assert_eq!(archived_count, 2);

    let ot_org_after = send(
        addr,
        "GET",
        &format!("/api/v1/organizer/activities/{ot_id}"),
        &[("Cookie", &owner_cookie)],
        None,
    )
    .await;
    assert_eq!(ot_org_after.status, 200);
    assert_eq!(ot_org_after.json()["activity"]["status"], "archived");
    assert!(ot_org_after.json()["activity"]["auto_archived_at"].is_string());

    let ft_org_after = send(
        addr,
        "GET",
        &format!("/api/v1/organizer/activities/{ft_id}"),
        &[("Cookie", &owner_cookie)],
        None,
    )
    .await;
    assert_eq!(ft_org_after.status, 200);
    assert_eq!(ft_org_after.json()["activity"]["status"], "archived");
    assert!(ft_org_after.json()["activity"]["auto_archived_at"].is_string());

    // Trying to re-publish expired fixed_term without updating its past end date is rejected.
    let republish_expired = send(
        addr,
        "PUT",
        &format!("/api/v1/organizer/activities/{ft_id}"),
        &[("Cookie", &owner_cookie)],
        Some(&json!({
            "title": "Kurs pływania — edycja zimowa",
            "summary": "Kurs na czas określony",
            "description": "Pełny opis kursu na czas określony.",
            "category_slug": "sport",
            "delivery_mode": "in_person",
            "schedule_type": "fixed_term",
            "schedule_ends_at": past_end.to_rfc3339(),
            "price_minor": 60000,
            "price_unit": "course",
            "city": "Kraków",
            "status": "published",
            "initial_groups": []
        })),
    )
    .await;
    assert_eq!(
        republish_expired.status, 400,
        "republishing past fixed_term must fail: {}",
        republish_expired.body
    );

    // Original recurring activity remains published!
    let rec_org_after = send(
        addr,
        "GET",
        &format!("/api/v1/organizer/activities/{activity_id}"),
        &[("Cookie", &owner_cookie)],
        None,
    )
    .await;
    assert_eq!(rec_org_after.status, 200);
    assert_eq!(rec_org_after.json()["activity"]["status"], "published");
    assert_eq!(rec_org_after.json()["activity"]["schedule_type"], "recurring");

    // 11. Role-specific registration: organizer onboarding fields persisted directly to organizer_profiles!
    let bad_social_reg = send(
        addr,
        "POST",
        "/api/v1/auth/register",
        &[],
        Some(&json!({
            "email": "bad-social-org@example.pl",
            "password": "Password123!",
            "first_name": "Kamil",
            "last_name": "Nowak",
            "date_of_birth": "1990-04-12",
            "account_mode": "organizer",
            "organizer_instagram_url": "https://not-instagram.example.com/studio",
            "accepted_terms": true
        })),
    )
    .await;
    assert_eq!(bad_social_reg.status, 400, "invalid instagram url must fail: {}", bad_social_reg.body);

    let full_org_reg = send(
        addr,
        "POST",
        "/api/v1/auth/register",
        &[],
        Some(&json!({
            "email": "studio-owner@example.pl",
            "password": "Password123!",
            "first_name": "Marek",
            "last_name": "Zieliński",
            "date_of_birth": "1988-07-22",
            "city": "Gdańsk",
            "account_mode": "organizer",
            "organization_name": "Studio Ruchu Fala",
            "organizer_bio": "Prowadzimy zajęcia taneczne i jogę dla początkujących oraz zaawansowanych.",
            "organizer_contact_email": "kontakt@studiofala.pl",
            "organizer_website_url": "https://studiofala.pl",
            "organizer_instagram_url": "https://instagram.com/studiofala",
            "organizer_facebook_url": "https://facebook.com/studiofala",
            "accepted_terms": true
        })),
    )
    .await;
    assert_eq!(full_org_reg.status, 201, "full organizer register: {}", full_org_reg.body);
    let full_org_cookie = full_org_reg.cookie().expect("session cookie");

    let full_org_prof = send(
        addr,
        "GET",
        "/api/v1/organizer/profile",
        &[("Cookie", &full_org_cookie)],
        None,
    )
    .await;
    assert_eq!(full_org_prof.status, 200, "organizer profile: {}", full_org_prof.body);
    let fp = full_org_prof.json();
    assert_eq!(fp["display_name"], "Studio Ruchu Fala");
    assert_eq!(fp["account_type"], "organization");
    assert_eq!(
        fp["bio"],
        "Prowadzimy zajęcia taneczne i jogę dla początkujących oraz zaawansowanych."
    );
    assert_eq!(fp["contact_email"], "kontakt@studiofala.pl");
    assert_eq!(fp["website_url"], "https://studiofala.pl");
    assert_eq!(fp["instagram_url"], "https://instagram.com/studiofala");
    assert_eq!(fp["facebook_url"], "https://facebook.com/studiofala");
    assert_eq!(fp["city"], "Gdańsk");

    pool.close().await;
    let _ = pg.stop().await;
    let _ = std::fs::remove_dir_all(&base_tmp);
}
