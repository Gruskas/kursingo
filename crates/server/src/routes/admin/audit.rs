//! `GET /api/v1/admin/audit` — read-only, paginated audit trail viewer.

use axum::{
    Json,
    extract::{Query, State},
};
use kursingo_shared::admin::{AdminAuditLogRow, AdminPageResponse, clamp_page_params};
use serde::Deserialize;
use sqlx::{Postgres, QueryBuilder};

use crate::{
    auth::extractors::AdminUser,
    error::AppError,
    routes::admin::common::{AuditDbRow, escape_like_pattern, require_pg},
    state::AppState,
};

#[derive(Debug, Deserialize)]
pub struct AuditListQuery {
    pub actor: Option<String>,
    pub action: Option<String>,
    pub target_type: Option<String>,
    pub q: Option<String>,
    pub page: Option<u32>,
    pub page_size: Option<u32>,
}

fn push_audit_filters(qb: &mut QueryBuilder<Postgres>, query: &AuditListQuery) {
    let mut has_where = false;
    let mut push_cond = |qb: &mut QueryBuilder<Postgres>| {
        if has_where {
            qb.push(" AND ");
        } else {
            qb.push(" WHERE ");
            has_where = true;
        }
    };

    if let Some(actor) = query
        .actor
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        push_cond(qb);
        qb.push("a.actor_email ILIKE ");
        qb.push_bind(format!("%{}%", escape_like_pattern(actor)));
        qb.push(" ESCAPE '\\'");
    }

    if let Some(action) = query
        .action
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        push_cond(qb);
        qb.push("a.action ILIKE ");
        qb.push_bind(format!("%{}%", escape_like_pattern(action)));
        qb.push(" ESCAPE '\\'");
    }

    if let Some(target_type) = query
        .target_type
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        push_cond(qb);
        qb.push("a.target_type = ");
        qb.push_bind(target_type.to_ascii_lowercase());
    }

    if let Some(q) = query.q.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let pattern = format!("%{}%", escape_like_pattern(q));
        push_cond(qb);
        qb.push("(a.actor_email ILIKE ");
        qb.push_bind(pattern.clone());
        qb.push(" ESCAPE '\\' OR a.action ILIKE ");
        qb.push_bind(pattern.clone());
        qb.push(" ESCAPE '\\' OR COALESCE(a.reason, '') ILIKE ");
        qb.push_bind(pattern);
        qb.push(" ESCAPE '\\')");
    }
}

/// `GET /api/v1/admin/audit`
pub async fn list_audit_log(
    AdminUser(_admin): AdminUser,
    State(state): State<AppState>,
    Query(query): Query<AuditListQuery>,
) -> Result<Json<AdminPageResponse<AdminAuditLogRow>>, AppError> {
    let pool = require_pg(&state)?;
    let (page, page_size) = clamp_page_params(query.page, query.page_size);
    let offset = i64::from(page - 1) * i64::from(page_size);

    let mut count_qb = QueryBuilder::<Postgres>::new("SELECT COUNT(*)::BIGINT FROM admin_audit_log a");
    push_audit_filters(&mut count_qb, &query);
    let total: i64 = count_qb
        .build_query_scalar()
        .fetch_one(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let mut list_qb = QueryBuilder::<Postgres>::new(
        "SELECT
            a.id, a.actor_user_id, a.actor_email, a.action, a.target_type, a.target_id,
            a.reason, a.before_state, a.after_state, a.ip_address, a.created_at
         FROM admin_audit_log a",
    );
    push_audit_filters(&mut list_qb, &query);
    list_qb.push(" ORDER BY a.created_at DESC LIMIT ");
    list_qb.push_bind(i64::from(page_size));
    list_qb.push(" OFFSET ");
    list_qb.push_bind(offset);

    let rows = list_qb
        .build_query_as::<AuditDbRow>()
        .fetch_all(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    Ok(Json(AdminPageResponse {
        items: rows.into_iter().map(AuditDbRow::into_dto).collect(),
        total,
        page,
        page_size,
    }))
}
