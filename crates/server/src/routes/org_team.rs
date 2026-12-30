//! Organization workspace resolution and team/instructor management (`/api/v1/organizer/workspaces`, `/api/v1/organizer/team`).

use anyhow::anyhow;
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use kursingo_shared::{
    auth::{
        AccountRole, AuthUserResponse, contains_forbidden_invisible_chars,
        normalize_and_validate_email, normalize_and_validate_optional_phone,
    },
    commerce::{
        CancellationPolicyDto, OrganizationMemberRole, OrganizationMemberStatus,
        OrganizerAccountType, OrganizerMemberDto, OrganizerMemberListResponse,
        OrganizerWorkspaceListResponse, OrganizerWorkspaceSummary, UpsertOrganizerMemberRequest,
    },
    organizer::{OrganizerProfileDto, is_valid_public_image_url},
};
use sqlx::PgPool;
use uuid::Uuid;

use crate::{
    auth::extractors::{AuthenticatedUser, require_role},
    error::AppError,
    routes::organizer::{MAX_SLUG_ATTEMPTS, base_slug, slug_candidate},
    state::AppState,
};

pub const ORGANIZER_WORKSPACE_HEADER: &str = "x-organizer-id";
const MAX_TEAM_MEMBERS_PER_ORG: i64 = 100;

#[derive(sqlx::FromRow, Clone)]
pub(crate) struct ProfileRow {
    pub id: Uuid,
    pub user_id: Uuid,
    pub slug: String,
    pub display_name: String,
    pub account_type: String,
    pub tagline: Option<String>,
    pub bio: Option<String>,
    pub website_url: Option<String>,
    pub city: Option<String>,
    pub banner_image_url: Option<String>,
    pub phone: Option<String>,
    pub contact_email: Option<String>,
    pub instagram_url: Option<String>,
    pub facebook_url: Option<String>,
    pub legal_name: Option<String>,
    pub tax_id: Option<String>,
    pub invoice_street: Option<String>,
    pub invoice_postal_code: Option<String>,
    pub invoice_city: Option<String>,
    pub default_cancellation_policy: String,
    pub default_free_cancellation_hours: i32,
    pub sibling_discount_percent: i16,
    pub verified: bool,
    pub verification_status: String,
    pub default_currency: String,
    pub commission_bps: i32,
    pub created_at: DateTime<Utc>,
}

impl ProfileRow {
    pub fn account_type_enum(&self) -> OrganizerAccountType {
        OrganizerAccountType::parse(&self.account_type).unwrap_or(OrganizerAccountType::Individual)
    }

    pub fn into_dto(self, member_role: OrganizationMemberRole) -> OrganizerProfileDto {
        OrganizerProfileDto {
            id: self.id.to_string(),
            slug: self.slug,
            display_name: self.display_name,
            account_type: OrganizerAccountType::parse(&self.account_type)
                .unwrap_or(OrganizerAccountType::Individual),
            member_role,
            tagline: self.tagline,
            bio: self.bio,
            website_url: self.website_url,
            city: self.city,
            banner_image_url: self.banner_image_url,
            phone: self.phone,
            contact_email: self.contact_email,
            instagram_url: self.instagram_url,
            facebook_url: self.facebook_url,
            legal_name: self.legal_name,
            tax_id: self.tax_id,
            invoice_street: self.invoice_street,
            invoice_postal_code: self.invoice_postal_code,
            invoice_city: self.invoice_city,
            default_cancellation_policy: CancellationPolicyDto::parse(
                &self.default_cancellation_policy,
            )
            .unwrap_or(CancellationPolicyDto::Standard24h),
            default_free_cancellation_hours: self.default_free_cancellation_hours,
            sibling_discount_percent: self.sibling_discount_percent,
            verified: self.verified,
            default_currency: self.default_currency,
            commission_bps: self.commission_bps,
            member_since: Some(self.created_at.to_rfc3339()),
        }
    }
}

pub(crate) const PROFILE_SELECT_COLS: &str = "\
    id,
    user_id,
    slug,
    display_name,
    account_type,
    tagline,
    bio,
    website_url,
    city,
    banner_image_url,
    phone,
    contact_email,
    instagram_url,
    facebook_url,
    legal_name,
    tax_id,
    invoice_street,
    invoice_postal_code,
    invoice_city,
    default_cancellation_policy,
    default_free_cancellation_hours,
    sibling_discount_percent,
    (verified_at IS NOT NULL) AS verified,
    verification_status,
    default_currency,
    commission_bps,
    created_at";

/// Resolved workspace access for the current request.
#[derive(Clone)]
pub(crate) struct OrganizerAccess {
    pub profile: ProfileRow,
    pub member_role: OrganizationMemberRole,
    pub member_id: Option<Uuid>,
}

impl OrganizerAccess {
    pub fn require_not_suspended(&self) -> Result<(), AppError> {
        if matches!(
            self.profile.verification_status.as_str(),
            "suspended" | "rejected"
        ) {
            return Err(AppError::Forbidden(
                "Profil organizatora został zawieszony lub odrzucony przez administratora."
                    .to_string(),
            ));
        }
        Ok(())
    }

    pub fn require_manage_catalog(&self) -> Result<(), AppError> {
        if !self.member_role.can_manage_catalog() {
            return Err(AppError::Forbidden(
                "Ta operacja wymaga uprawnień właściciela lub menedżera organizacji.".to_string(),
            ));
        }
        Ok(())
    }

    pub fn require_manage_team(&self) -> Result<(), AppError> {
        if !self.member_role.can_manage_team() {
            return Err(AppError::Forbidden(
                "Zarządzanie zespołem wymaga uprawnień właściciela lub menedżera organizacji."
                    .to_string(),
            ));
        }
        Ok(())
    }

    pub fn require_manage_profile(&self) -> Result<(), AppError> {
        if !self.member_role.can_manage_profile() {
            return Err(AppError::Forbidden(
                "Edycja profilu organizacji wymaga uprawnień właściciela lub menedżera."
                    .to_string(),
            ));
        }
        Ok(())
    }
}

pub(crate) fn require_db(state: &AppState) -> Result<&PgPool, AppError> {
    state.db.as_ref().ok_or_else(|| {
        AppError::ServiceUnavailable(
            "Panel organizatora wymaga bazy danych, która nie jest obecnie skonfigurowana."
                .to_string(),
        )
    })
}

fn has_organizer_or_admin_role(user: &AuthUserResponse) -> bool {
    require_role(user, AccountRole::Organizer).is_ok()
        || require_role(user, AccountRole::Admin).is_ok()
}

fn requested_workspace_id(headers: &HeaderMap) -> Result<Option<Uuid>, AppError> {
    let Some(raw) = headers.get(ORGANIZER_WORKSPACE_HEADER) else {
        return Ok(None);
    };
    let s = raw
        .to_str()
        .map_err(|_| AppError::BadRequest("Nieprawidłowy nagłówek X-Organizer-Id.".to_string()))?
        .trim();
    if s.is_empty() {
        return Ok(None);
    }
    Uuid::parse_str(s)
        .map(Some)
        .map_err(|_| AppError::BadRequest("Nieprawidłowy identyfikator organizacji.".to_string()))
}

pub(crate) async fn ensure_owner_membership(
    conn: &mut sqlx::PgConnection,
    organizer_id: Uuid,
    user_id: Uuid,
) -> Result<(), AppError> {
    sqlx::query(
        "INSERT INTO organizer_members
            (organizer_id, user_id, role, status, display_name, email, avatar_url, is_public)
         SELECT $1, u.id, 'owner', 'active', u.display_name, LOWER(u.email), u.avatar_url, TRUE
         FROM users u
         WHERE u.id = $2
           AND NOT EXISTS (
               SELECT 1 FROM organizer_members om
               WHERE om.organizer_id = $1 AND om.user_id = $2
           )",
    )
    .bind(organizer_id)
    .bind(user_id)
    .execute(&mut *conn)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;
    Ok(())
}

async fn fetch_profile_by_id(pool: &PgPool, id: Uuid) -> Result<Option<ProfileRow>, AppError> {
    let sql = format!("SELECT {PROFILE_SELECT_COLS} FROM organizer_profiles WHERE id = $1");
    sqlx::query_as::<_, ProfileRow>(sqlx::AssertSqlSafe(sql))
        .bind(id)
        .fetch_optional(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))
}

async fn fetch_profile_by_owner(pool: &PgPool, user_id: Uuid) -> Result<Option<ProfileRow>, AppError> {
    let sql = format!("SELECT {PROFILE_SELECT_COLS} FROM organizer_profiles WHERE user_id = $1");
    sqlx::query_as::<_, ProfileRow>(sqlx::AssertSqlSafe(sql))
        .bind(user_id)
        .fetch_optional(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))
}

async fn create_personal_profile(
    pool: &PgPool,
    user_id: Uuid,
    display_name: &str,
) -> Result<(), AppError> {
    let base = base_slug(display_name);
    for attempt in 0..MAX_SLUG_ATTEMPTS {
        let candidate = slug_candidate(&base, attempt);
        let result = sqlx::query(
            "INSERT INTO organizer_profiles
                (user_id, slug, display_name, city, country_code, default_currency, verified_at)
             VALUES ($1, $2, $3, NULL, 'PL', 'PLN', NULL)
             ON CONFLICT (user_id) DO NOTHING",
        )
        .bind(user_id)
        .bind(&candidate)
        .bind(display_name)
        .execute(pool)
        .await;

        match result {
            Ok(_) => {
                if let Some(profile) = fetch_profile_by_owner(pool, user_id).await? {
                    let mut conn = pool
                        .acquire()
                        .await
                        .map_err(|err| AppError::Internal(err.into()))?;
                    ensure_owner_membership(&mut conn, profile.id, user_id).await?;
                }
                return Ok(());
            }
            Err(sqlx::Error::Database(db_err)) if db_err.code().as_deref() == Some("23505") => {
                continue;
            }
            Err(err) => return Err(AppError::Internal(err.into())),
        }
    }
    Err(AppError::Internal(anyhow!(
        "could not allocate a unique organizer slug"
    )))
}

#[derive(sqlx::FromRow)]
struct MemberLookupRow {
    id: Uuid,
    organizer_id: Uuid,
    role: String,
}

/// Resolves the active organizer/organization workspace and role for the authenticated user.
/// Supports both personal organizer owners and invited organization managers/instructors.
pub(crate) async fn resolve_organizer_access(
    pool: &PgPool,
    user: &AuthUserResponse,
    headers: &HeaderMap,
) -> Result<OrganizerAccess, AppError> {
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let requested = requested_workspace_id(headers)?;

    if let Some(org_id) = requested {
        let profile = fetch_profile_by_id(pool, org_id)
            .await?
            .ok_or(AppError::NotFound)?;

        if profile.user_id == user_id {
            let member_id: Option<Uuid> = sqlx::query_scalar(
                "SELECT id FROM organizer_members WHERE organizer_id = $1 AND user_id = $2",
            )
            .bind(profile.id)
            .bind(user_id)
            .fetch_optional(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
            return Ok(OrganizerAccess {
                profile,
                member_role: OrganizationMemberRole::Owner,
                member_id,
            });
        }

        let member = sqlx::query_as::<_, MemberLookupRow>(
            "SELECT id, organizer_id, role
             FROM organizer_members
             WHERE organizer_id = $1
               AND user_id = $2
               AND status = 'active'",
        )
        .bind(org_id)
        .bind(user_id)
        .fetch_optional(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?
        .ok_or_else(|| {
            AppError::Forbidden("Nie masz dostępu do wybranej organizacji.".to_string())
        })?;

        let member_role = OrganizationMemberRole::parse(&member.role)
            .unwrap_or(OrganizationMemberRole::Instructor);
        return Ok(OrganizerAccess {
            profile,
            member_role,
            member_id: Some(member.id),
        });
    }

    // 1. Prefer user's own organizer profile if it already exists.
    if let Some(profile) = fetch_profile_by_owner(pool, user_id).await? {
        let member_id: Option<Uuid> = sqlx::query_scalar(
            "SELECT id FROM organizer_members WHERE organizer_id = $1 AND user_id = $2",
        )
        .bind(profile.id)
        .bind(user_id)
        .fetch_optional(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
        return Ok(OrganizerAccess {
            profile,
            member_role: OrganizationMemberRole::Owner,
            member_id,
        });
    }

    // 2. Otherwise check if the user is an active manager/instructor in an organization.
    if let Some(member) = sqlx::query_as::<_, MemberLookupRow>(
        "SELECT om.id, om.organizer_id, om.role
         FROM organizer_members om
         INNER JOIN organizer_profiles op ON op.id = om.organizer_id
         WHERE om.user_id = $1
           AND om.status = 'active'
         ORDER BY
             CASE om.role WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END ASC,
             om.created_at ASC
         LIMIT 1",
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    {
        if let Some(profile) = fetch_profile_by_id(pool, member.organizer_id).await? {
            let member_role = OrganizationMemberRole::parse(&member.role)
                .unwrap_or(OrganizationMemberRole::Instructor);
            return Ok(OrganizerAccess {
                profile,
                member_role,
                member_id: Some(member.id),
            });
        }
    }

    // 3. Finally, if user has organizer/admin role, auto-create personal organizer profile.
    if has_organizer_or_admin_role(user) {
        create_personal_profile(pool, user_id, &user.display_name).await?;
        let profile = fetch_profile_by_owner(pool, user_id)
            .await?
            .ok_or_else(|| AppError::Internal(anyhow!("organizer profile missing after creation")))?;
        let member_id: Option<Uuid> = sqlx::query_scalar(
            "SELECT id FROM organizer_members WHERE organizer_id = $1 AND user_id = $2",
        )
        .bind(profile.id)
        .bind(user_id)
        .fetch_optional(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
        return Ok(OrganizerAccess {
            profile,
            member_role: OrganizationMemberRole::Owner,
            member_id,
        });
    }

    Err(AppError::Forbidden(
        "Brak uprawnień do panelu organizatora.".to_string(),
    ))
}

/// Verifies an optional `instructor_member_id` belongs to the organizer and is active.
pub(crate) async fn validate_instructor_member_id(
    conn: &mut sqlx::PgConnection,
    organizer_id: Uuid,
    raw: Option<&str>,
) -> Result<Option<Uuid>, AppError> {
    let Some(trimmed) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let member_id = Uuid::parse_str(trimmed)
        .map_err(|_| AppError::BadRequest("Nieprawidłowy identyfikator prowadzącego.".to_string()))?;
    let valid: bool = sqlx::query_scalar(
        "SELECT EXISTS(
            SELECT 1 FROM organizer_members
            WHERE id = $1 AND organizer_id = $2 AND status <> 'inactive'
         )",
    )
    .bind(member_id)
    .bind(organizer_id)
    .fetch_one(&mut *conn)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;
    if !valid {
        return Err(AppError::BadRequest(
            "Wybrany prowadzący nie należy do tej organizacji lub jest nieaktywny.".to_string(),
        ));
    }
    Ok(Some(member_id))
}

/// Auto-enrolls a linked instructor's account into the group chat thread if they have a `user_id`.
pub(crate) async fn enroll_instructor_in_group_chat(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    activity_id: Uuid,
    group_id: Uuid,
    group_name: &str,
    organizer_user_id: Uuid,
    instructor_member_id: Option<Uuid>,
) -> Result<(), AppError> {
    let Some(member_id) = instructor_member_id else {
        return Ok(());
    };
    let linked_user: Option<(Uuid, String)> = sqlx::query_as(
        "SELECT u.id, u.display_name
         FROM organizer_members om
         INNER JOIN users u ON u.id = om.user_id AND u.is_active = TRUE
         WHERE om.id = $1 AND om.status = 'active'",
    )
    .bind(member_id)
    .fetch_optional(&mut **tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let Some((instructor_user_id, instructor_name)) = linked_user else {
        return Ok(());
    };
    if instructor_user_id == organizer_user_id {
        return Ok(());
    }

    let thread_id = crate::routes::chat::ensure_group_thread(
        tx,
        activity_id,
        group_id,
        group_name,
        organizer_user_id,
    )
    .await?;
    crate::routes::chat::enroll_member_in_thread(tx, thread_id, instructor_user_id, &instructor_name)
        .await?;
    Ok(())
}

/// `GET /api/v1/organizer/workspaces` — lists all studios/organizations accessible to the user.
pub async fn list_workspaces(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
) -> Result<Json<OrganizerWorkspaceListResponse>, AppError> {
    let pool = require_db(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;

    #[derive(sqlx::FromRow)]
    struct WorkspaceRow {
        organizer_id: Uuid,
        slug: String,
        display_name: String,
        account_type: String,
        role: String,
        verified: bool,
        is_owner: bool,
    }

    let rows = sqlx::query_as::<_, WorkspaceRow>(
        "SELECT
            op.id AS organizer_id,
            op.slug,
            op.display_name,
            op.account_type,
            CASE
                WHEN op.user_id = $1 THEN 'owner'
                ELSE om.role
            END AS role,
            (op.verified_at IS NOT NULL) AS verified,
            (op.user_id = $1) AS is_owner
         FROM organizer_profiles op
         LEFT JOIN organizer_members om
             ON om.organizer_id = op.id AND om.user_id = $1 AND om.status = 'active'
         WHERE op.user_id = $1 OR om.id IS NOT NULL
         ORDER BY (op.user_id = $1) DESC, op.display_name ASC",
    )
    .bind(user_id)
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let items = rows
        .into_iter()
        .map(|row| OrganizerWorkspaceSummary {
            organizer_id: row.organizer_id.to_string(),
            slug: row.slug,
            display_name: row.display_name,
            account_type: OrganizerAccountType::parse(&row.account_type)
                .unwrap_or(OrganizerAccountType::Individual),
            role: OrganizationMemberRole::parse(&row.role)
                .unwrap_or(OrganizationMemberRole::Instructor),
            verified: row.verified,
            is_owner: row.is_owner,
        })
        .collect();

    Ok(Json(OrganizerWorkspaceListResponse { items }))
}

#[derive(sqlx::FromRow)]
struct MemberRow {
    id: Uuid,
    organizer_id: Uuid,
    user_id: Option<Uuid>,
    role: String,
    status: String,
    display_name: String,
    title: Option<String>,
    bio: Option<String>,
    avatar_url: Option<String>,
    user_avatar_url: Option<String>,
    email: Option<String>,
    phone: Option<String>,
    is_public: bool,
    assigned_groups_count: i64,
    upcoming_sessions_count: i64,
    created_at: DateTime<Utc>,
}

fn map_member_row(row: MemberRow) -> OrganizerMemberDto {
    OrganizerMemberDto {
        id: row.id.to_string(),
        organizer_id: row.organizer_id.to_string(),
        user_id: row.user_id.map(|id| id.to_string()),
        role: OrganizationMemberRole::parse(&row.role)
            .unwrap_or(OrganizationMemberRole::Instructor),
        status: OrganizationMemberStatus::parse(&row.status)
            .unwrap_or(OrganizationMemberStatus::Active),
        display_name: row.display_name,
        title: row.title,
        bio: row.bio,
        avatar_url: row.avatar_url.or(row.user_avatar_url),
        email: row.email,
        phone: row.phone,
        is_public: row.is_public,
        assigned_groups_count: row.assigned_groups_count,
        upcoming_sessions_count: row.upcoming_sessions_count,
        created_at: row.created_at.to_rfc3339(),
    }
}

async fn load_team_members(
    pool: &PgPool,
    organizer_id: Uuid,
) -> Result<Vec<OrganizerMemberDto>, AppError> {
    let rows = sqlx::query_as::<_, MemberRow>(
        "SELECT
            om.id,
            om.organizer_id,
            om.user_id,
            om.role,
            om.status,
            om.display_name,
            om.title,
            om.bio,
            om.avatar_url,
            u.avatar_url AS user_avatar_url,
            om.email,
            om.phone,
            om.is_public,
            (
                SELECT COUNT(*)::BIGINT
                FROM activity_groups g
                WHERE g.instructor_member_id = om.id
            ) AS assigned_groups_count,
            (
                SELECT COUNT(*)::BIGINT
                FROM activity_sessions s
                INNER JOIN activity_groups g ON g.id = s.group_id
                WHERE COALESCE(s.instructor_member_id, g.instructor_member_id) = om.id
                  AND s.status = 'scheduled'
                  AND s.starts_at > NOW()
            ) AS upcoming_sessions_count,
            om.created_at
         FROM organizer_members om
         LEFT JOIN users u ON u.id = om.user_id
         WHERE om.organizer_id = $1
         ORDER BY
             CASE om.role WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END ASC,
             om.created_at ASC",
    )
    .bind(organizer_id)
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    Ok(rows.into_iter().map(map_member_row).collect())
}

/// `GET /api/v1/organizer/team`
pub async fn list_team(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<OrganizerMemberListResponse>, AppError> {
    let pool = require_db(&state)?;
    let access = resolve_organizer_access(pool, &user, &headers).await?;
    let mut conn = pool
        .acquire()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
    ensure_owner_membership(&mut conn, access.profile.id, access.profile.user_id).await?;
    drop(conn);

    let items = load_team_members(pool, access.profile.id).await?;
    Ok(Json(OrganizerMemberListResponse {
        account_type: access.profile.account_type_enum(),
        my_role: access.member_role,
        items,
    }))
}

struct NormalizedMemberInput {
    display_name: String,
    role: OrganizationMemberRole,
    title: Option<String>,
    bio: Option<String>,
    avatar_url: Option<String>,
    email: Option<String>,
    phone: Option<String>,
    is_public: bool,
    status: Option<OrganizationMemberStatus>,
}

fn trim_opt(raw: Option<String>) -> Option<String> {
    raw.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

fn normalize_member_input(
    payload: UpsertOrganizerMemberRequest,
    allow_owner_role: bool,
) -> Result<NormalizedMemberInput, AppError> {
    let display_name = payload.display_name.trim().to_string();
    if !(2..=120).contains(&display_name.chars().count()) {
        return Err(AppError::BadRequest(
            "Imię i nazwisko prowadzącego musi mieć od 2 do 120 znaków.".to_string(),
        ));
    }
    if contains_forbidden_invisible_chars(&display_name) {
        return Err(AppError::BadRequest(
            "Nazwa prowadzącego zawiera niedozwolone znaki.".to_string(),
        ));
    }
    if payload.role == OrganizationMemberRole::Owner && !allow_owner_role {
        return Err(AppError::BadRequest(
            "Nowemu członkowi zespołu można nadać rolę Menedżera lub Prowadzącego.".to_string(),
        ));
    }

    let title = trim_opt(payload.title);
    if title.as_ref().is_some_and(|t| t.chars().count() > 120) {
        return Err(AppError::BadRequest(
            "Stanowisko / specjalizacja może mieć maksymalnie 120 znaków.".to_string(),
        ));
    }

    let bio = trim_opt(payload.bio);
    if bio.as_ref().is_some_and(|b| b.chars().count() > 1500) {
        return Err(AppError::BadRequest(
            "Opis prowadzącego może mieć maksymalnie 1500 znaków.".to_string(),
        ));
    }

    let avatar_url = trim_opt(payload.avatar_url);
    if let Some(ref url) = avatar_url
        && !is_valid_public_image_url(url)
    {
        return Err(AppError::BadRequest(
            "Nieprawidłowy adres zdjęcia prowadzącego.".to_string(),
        ));
    }

    let email = match trim_opt(payload.email) {
        Some(raw) => Some(
            normalize_and_validate_email(&raw)
                .map_err(|msg| AppError::BadRequest(msg.to_string()))?,
        ),
        None => None,
    };

    let phone = normalize_and_validate_optional_phone(payload.phone.as_deref())
        .map_err(|msg| AppError::BadRequest(msg.to_string()))?;

    Ok(NormalizedMemberInput {
        display_name,
        role: payload.role,
        title,
        bio,
        avatar_url,
        email,
        phone,
        is_public: payload.is_public,
        status: payload.status,
    })
}

/// `POST /api/v1/organizer/team` — adds an instructor or manager to the organization.
pub async fn add_team_member(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<UpsertOrganizerMemberRequest>,
) -> Result<(StatusCode, Json<OrganizerMemberListResponse>), AppError> {
    let pool = require_db(&state)?;
    let access = resolve_organizer_access(pool, &user, &headers).await?;
    access.require_not_suspended()?;
    access.require_manage_team()?;

    let input = normalize_member_input(payload, false)?;

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    sqlx::query("SELECT id FROM organizer_profiles WHERE id = $1 FOR UPDATE")
        .bind(access.profile.id)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    ensure_owner_membership(&mut tx, access.profile.id, access.profile.user_id).await?;

    let member_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)::BIGINT FROM organizer_members WHERE organizer_id = $1",
    )
    .bind(access.profile.id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if member_count >= MAX_TEAM_MEMBERS_PER_ORG {
        return Err(AppError::Conflict(format!(
            "Osiągnięto limit {MAX_TEAM_MEMBERS_PER_ORG} członków zespołu w organizacji."
        )));
    }

    // Adding a team member automatically upgrades profile to `organization`.
    if access.profile.account_type != "organization" {
        sqlx::query("UPDATE organizer_profiles SET account_type = 'organization' WHERE id = $1")
            .bind(access.profile.id)
            .execute(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
    }

    // If email matches an active Kursingo user, link their account immediately.
    let (linked_user_id, effective_status) = if let Some(ref email) = input.email {
        let found: Option<(Uuid, Option<DateTime<Utc>>)> = sqlx::query_as(
            "SELECT id, organizer_access_revoked_at
             FROM users
             WHERE LOWER(email) = $1 AND is_active = TRUE",
        )
        .bind(email)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        if let Some((uid, revoked_at)) = found {
            if revoked_at.is_none() {
                sqlx::query(
                    "INSERT INTO user_roles (user_id, role) VALUES ($1, 'organizer')
                     ON CONFLICT (user_id, role) DO NOTHING",
                )
                .bind(uid)
                .execute(&mut *tx)
                .await
                .map_err(|err| AppError::Internal(err.into()))?;
            }
            (Some(uid), OrganizationMemberStatus::Active)
        } else {
            (None, OrganizationMemberStatus::Invited)
        }
    } else {
        (None, OrganizationMemberStatus::Active)
    };

    let insert_res = sqlx::query(
        "INSERT INTO organizer_members
            (organizer_id, user_id, role, status, display_name, title, bio, avatar_url, email, phone, is_public)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)",
    )
    .bind(access.profile.id)
    .bind(linked_user_id)
    .bind(input.role.as_str())
    .bind(effective_status.as_str())
    .bind(&input.display_name)
    .bind(&input.title)
    .bind(&input.bio)
    .bind(&input.avatar_url)
    .bind(&input.email)
    .bind(&input.phone)
    .bind(input.is_public)
    .execute(&mut *tx)
    .await;

    if let Err(err) = insert_res {
        return match err {
            sqlx::Error::Database(db_err) if db_err.code().as_deref() == Some("23505") => {
                Err(AppError::Conflict(
                    "Osoba o tym adresie e-mail lub koncie jest już w zespole tej organizacji."
                        .to_string(),
                ))
            }
            other => Err(AppError::Internal(other.into())),
        };
    }

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let items = load_team_members(pool, access.profile.id).await?;
    Ok((
        StatusCode::CREATED,
        Json(OrganizerMemberListResponse {
            account_type: OrganizerAccountType::Organization,
            my_role: access.member_role,
            items,
        }),
    ))
}

/// `PUT /api/v1/organizer/team/{member_id}` — updates a team member's profile or permissions.
pub async fn update_team_member(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(member_id): Path<String>,
    Json(payload): Json<UpsertOrganizerMemberRequest>,
) -> Result<Json<OrganizerMemberListResponse>, AppError> {
    let pool = require_db(&state)?;
    let access = resolve_organizer_access(pool, &user, &headers).await?;
    access.require_not_suspended()?;
    access.require_manage_team()?;

    let member_id = Uuid::parse_str(&member_id).map_err(|_| AppError::NotFound)?;

    #[derive(sqlx::FromRow)]
    struct ExistingMember {
        role: String,
        status: String,
        user_id: Option<Uuid>,
        email: Option<String>,
    }

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let existing = sqlx::query_as::<_, ExistingMember>(
        "SELECT role, status, user_id, email
         FROM organizer_members
         WHERE id = $1 AND organizer_id = $2
         FOR UPDATE",
    )
    .bind(member_id)
    .bind(access.profile.id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    let is_owner_row = existing.role == "owner";
    if is_owner_row && access.member_role != OrganizationMemberRole::Owner {
        return Err(AppError::Forbidden(
            "Tylko właściciel organizacji może edytować własny profil w zespole.".to_string(),
        ));
    }

    let input = normalize_member_input(payload, is_owner_row)?;
    let next_role = if is_owner_row {
        OrganizationMemberRole::Owner
    } else {
        input.role
    };

    let (next_user_id, default_status) = if is_owner_row {
        (existing.user_id, OrganizationMemberStatus::Active)
    } else if input.email != existing.email {
        if let Some(ref email) = input.email {
            let found: Option<(Uuid, Option<DateTime<Utc>>)> = sqlx::query_as(
                "SELECT id, organizer_access_revoked_at
                 FROM users
                 WHERE LOWER(email) = $1 AND is_active = TRUE",
            )
            .bind(email)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
            if let Some((uid, revoked_at)) = found {
                if revoked_at.is_none() {
                    sqlx::query(
                        "INSERT INTO user_roles (user_id, role) VALUES ($1, 'organizer')
                         ON CONFLICT (user_id, role) DO NOTHING",
                    )
                    .bind(uid)
                    .execute(&mut *tx)
                    .await
                    .map_err(|err| AppError::Internal(err.into()))?;
                }
                (Some(uid), OrganizationMemberStatus::Active)
            } else {
                (None, OrganizationMemberStatus::Invited)
            }
        } else {
            (None, OrganizationMemberStatus::Active)
        }
    } else {
        (
            existing.user_id,
            OrganizationMemberStatus::parse(&existing.status)
                .unwrap_or(OrganizationMemberStatus::Active),
        )
    };

    let next_status = if is_owner_row {
        OrganizationMemberStatus::Active
    } else {
        input.status.unwrap_or(default_status)
    };

    let update_res = sqlx::query(
        "UPDATE organizer_members
         SET user_id = $3,
             role = $4,
             status = $5,
             display_name = $6,
             title = $7,
             bio = $8,
             avatar_url = $9,
             email = $10,
             phone = $11,
             is_public = $12
         WHERE id = $1 AND organizer_id = $2",
    )
    .bind(member_id)
    .bind(access.profile.id)
    .bind(next_user_id)
    .bind(next_role.as_str())
    .bind(next_status.as_str())
    .bind(&input.display_name)
    .bind(&input.title)
    .bind(&input.bio)
    .bind(&input.avatar_url)
    .bind(&input.email)
    .bind(&input.phone)
    .bind(input.is_public)
    .execute(&mut *tx)
    .await;

    if let Err(err) = update_res {
        return match err {
            sqlx::Error::Database(db_err) if db_err.code().as_deref() == Some("23505") => {
                Err(AppError::Conflict(
                    "Inny członek zespołu ma już przypisany ten adres e-mail lub konto."
                        .to_string(),
                ))
            }
            other => Err(AppError::Internal(other.into())),
        };
    }

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let items = load_team_members(pool, access.profile.id).await?;
    Ok(Json(OrganizerMemberListResponse {
        account_type: access.profile.account_type_enum(),
        my_role: access.member_role,
        items,
    }))
}

/// `DELETE /api/v1/organizer/team/{member_id}` — removes a non-owner team member.
pub async fn remove_team_member(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(member_id): Path<String>,
) -> Result<Json<OrganizerMemberListResponse>, AppError> {
    let pool = require_db(&state)?;
    let access = resolve_organizer_access(pool, &user, &headers).await?;
    access.require_not_suspended()?;
    access.require_manage_team()?;

    let member_id = Uuid::parse_str(&member_id).map_err(|_| AppError::NotFound)?;

    let existing_role: Option<String> = sqlx::query_scalar(
        "SELECT role FROM organizer_members WHERE id = $1 AND organizer_id = $2",
    )
    .bind(member_id)
    .bind(access.profile.id)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let Some(existing_role) = existing_role else {
        return Err(AppError::NotFound);
    };
    if existing_role == "owner" {
        return Err(AppError::Conflict(
            "Nie można usunąć właściciela organizacji z zespołu.".to_string(),
        ));
    }

    sqlx::query("DELETE FROM organizer_members WHERE id = $1 AND organizer_id = $2")
        .bind(member_id)
        .bind(access.profile.id)
        .execute(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let items = load_team_members(pool, access.profile.id).await?;
    Ok(Json(OrganizerMemberListResponse {
        account_type: access.profile.account_type_enum(),
        my_role: access.member_role,
        items,
    }))
}
