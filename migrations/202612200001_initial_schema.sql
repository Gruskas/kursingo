-- Initial relational schema for the Kurs activity marketplace.
-- Design principles:
--   * UUID primary keys via pgcrypto/core gen_random_uuid() (PostgreSQL 13+).
--   * All timestamps stored in UTC (TIMESTAMPTZ) with explicit IANA timezone on activities.
--   * Monetary amounts stored as integer minor units (BIGINT) + ISO 4217 currency code.
--   * TEXT + CHECK constraints for statuses/enums to simplify future migrations.
--   * Strict guardian/account vs. participant separation for family & child privacy.

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------------------
-- Accounts & roles
-- ---------------------------------------------------------------------------

CREATE TABLE users (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email             TEXT NOT NULL,
    password_hash     TEXT NOT NULL,
    display_name      TEXT NOT NULL,
    preferred_locale  TEXT NOT NULL DEFAULT 'pl',
    is_active         BOOLEAN NOT NULL DEFAULT TRUE,
    email_verified_at TIMESTAMPTZ,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT users_email_non_empty CHECK (char_length(trim(email)) > 3),
    CONSTRAINT users_display_name_non_empty CHECK (char_length(trim(display_name)) > 0),
    CONSTRAINT users_preferred_locale_len CHECK (char_length(preferred_locale) BETWEEN 2 AND 16)
);

CREATE UNIQUE INDEX idx_users_email_lower ON users (LOWER(email));

CREATE TRIGGER trg_users_updated_at
    BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE user_roles (
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role       TEXT NOT NULL,
    granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, role),
    CONSTRAINT user_roles_valid CHECK (role IN ('customer', 'organizer', 'admin'))
);

-- Separate participant profiles allow parents/guardians to register children
-- without conflating child records with login accounts.
CREATE TABLE participants (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    first_name    TEXT NOT NULL,
    last_name     TEXT,
    birth_year    SMALLINT,
    is_self       BOOLEAN NOT NULL DEFAULT FALSE,
    notes         TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT participants_first_name_non_empty CHECK (char_length(trim(first_name)) > 0),
    CONSTRAINT participants_birth_year_valid CHECK (
        birth_year IS NULL OR birth_year BETWEEN 1900 AND 2100
    )
);

CREATE INDEX idx_participants_owner ON participants (owner_user_id);

CREATE TRIGGER trg_participants_updated_at
    BEFORE UPDATE ON participants
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- Organizers
-- ---------------------------------------------------------------------------

CREATE TABLE organizer_profiles (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id          UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
    slug             TEXT NOT NULL UNIQUE,
    display_name     TEXT NOT NULL,
    bio              TEXT,
    website_url      TEXT,
    city             TEXT,
    country_code     CHAR(2) NOT NULL DEFAULT 'PL',
    default_currency CHAR(3) NOT NULL DEFAULT 'PLN',
    -- Platform fee in basis points (200 = 2.00%).
    commission_bps   INTEGER NOT NULL DEFAULT 200,
    verified_at      TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT organizer_slug_non_empty CHECK (char_length(trim(slug)) > 0),
    CONSTRAINT organizer_name_non_empty CHECK (char_length(trim(display_name)) > 0),
    CONSTRAINT organizer_commission_bps_range CHECK (commission_bps BETWEEN 0 AND 10000),
    CONSTRAINT organizer_country_upper CHECK (country_code = UPPER(country_code)),
    CONSTRAINT organizer_currency_upper CHECK (default_currency = UPPER(default_currency))
);

CREATE INDEX idx_organizer_profiles_city ON organizer_profiles (city) WHERE city IS NOT NULL;

CREATE TRIGGER trg_organizer_profiles_updated_at
    BEFORE UPDATE ON organizer_profiles
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- Internationalized categories
-- ---------------------------------------------------------------------------

CREATE TABLE categories (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug       TEXT NOT NULL UNIQUE,
    icon_key   TEXT NOT NULL,
    sort_order SMALLINT NOT NULL DEFAULT 0,
    is_active  BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT categories_slug_non_empty CHECK (char_length(trim(slug)) > 0)
);

CREATE TABLE category_translations (
    category_id UUID NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    locale      TEXT NOT NULL,
    name        TEXT NOT NULL,
    description TEXT,
    PRIMARY KEY (category_id, locale),
    CONSTRAINT category_translations_locale_len CHECK (char_length(locale) BETWEEN 2 AND 16),
    CONSTRAINT category_translations_name_non_empty CHECK (char_length(trim(name)) > 0)
);

-- ---------------------------------------------------------------------------
-- Activities, groups, and concrete sessions
-- ---------------------------------------------------------------------------

CREATE TABLE activities (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organizer_id    UUID NOT NULL REFERENCES organizer_profiles(id) ON DELETE RESTRICT,
    category_id     UUID NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
    slug            TEXT NOT NULL UNIQUE,
    title           TEXT NOT NULL,
    summary         TEXT NOT NULL,
    description     TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'draft',
    delivery_mode   TEXT NOT NULL DEFAULT 'in_person',
    locale          TEXT NOT NULL DEFAULT 'pl',
    currency        CHAR(3) NOT NULL DEFAULT 'PLN',
    -- Stored in minor units (e.g. grosze for PLN: 9500 = 95.00 PLN).
    price_minor     BIGINT NOT NULL,
    price_unit      TEXT NOT NULL DEFAULT 'session',
    min_age_years   SMALLINT,
    max_age_years   SMALLINT,
    country_code    CHAR(2) NOT NULL DEFAULT 'PL',
    city            TEXT,
    district        TEXT,
    address_line    TEXT,
    timezone        TEXT NOT NULL DEFAULT 'Europe/Warsaw',
    cover_image_url TEXT,
    is_featured     BOOLEAN NOT NULL DEFAULT FALSE,
    published_at    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT activities_slug_non_empty CHECK (char_length(trim(slug)) > 0),
    CONSTRAINT activities_title_non_empty CHECK (char_length(trim(title)) > 0),
    CONSTRAINT activities_status_valid CHECK (status IN ('draft', 'published', 'archived')),
    CONSTRAINT activities_delivery_mode_valid CHECK (delivery_mode IN ('in_person', 'online', 'hybrid')),
    CONSTRAINT activities_price_non_negative CHECK (price_minor >= 0),
    CONSTRAINT activities_price_unit_valid CHECK (price_unit IN ('session', 'course', 'month', 'workshop')),
    CONSTRAINT activities_currency_upper CHECK (currency = UPPER(currency)),
    CONSTRAINT activities_country_upper CHECK (country_code = UPPER(country_code)),
    CONSTRAINT activities_age_range_valid CHECK (
        (min_age_years IS NULL OR min_age_years >= 0)
        AND (max_age_years IS NULL OR max_age_years >= 0)
        AND (min_age_years IS NULL OR max_age_years IS NULL OR min_age_years <= max_age_years)
    )
);

CREATE INDEX idx_activities_organizer ON activities (organizer_id);
CREATE INDEX idx_activities_published_category ON activities (category_id, published_at DESC)
    WHERE status = 'published';
CREATE INDEX idx_activities_published_city ON activities (LOWER(city))
    WHERE status = 'published' AND city IS NOT NULL;
CREATE INDEX idx_activities_published_featured ON activities (published_at DESC)
    WHERE status = 'published' AND is_featured = TRUE;

CREATE TRIGGER trg_activities_updated_at
    BEFORE UPDATE ON activities
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE activity_groups (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    activity_id    UUID NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
    name           TEXT NOT NULL,
    schedule_label TEXT,
    capacity       INTEGER NOT NULL,
    starts_on      DATE,
    ends_on        DATE,
    is_active      BOOLEAN NOT NULL DEFAULT TRUE,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT activity_groups_name_non_empty CHECK (char_length(trim(name)) > 0),
    CONSTRAINT activity_groups_capacity_positive CHECK (capacity > 0),
    CONSTRAINT activity_groups_date_range_valid CHECK (
        starts_on IS NULL OR ends_on IS NULL OR starts_on <= ends_on
    )
);

CREATE INDEX idx_activity_groups_activity ON activity_groups (activity_id);

CREATE TRIGGER trg_activity_groups_updated_at
    BEFORE UPDATE ON activity_groups
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE activity_sessions (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id          UUID NOT NULL REFERENCES activity_groups(id) ON DELETE CASCADE,
    starts_at         TIMESTAMPTZ NOT NULL,
    ends_at           TIMESTAMPTZ NOT NULL,
    capacity_override INTEGER,
    status            TEXT NOT NULL DEFAULT 'scheduled',
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT activity_sessions_time_order CHECK (ends_at > starts_at),
    CONSTRAINT activity_sessions_capacity_positive CHECK (
        capacity_override IS NULL OR capacity_override > 0
    ),
    CONSTRAINT activity_sessions_status_valid CHECK (
        status IN ('scheduled', 'cancelled', 'completed')
    )
);

CREATE INDEX idx_activity_sessions_group_starts ON activity_sessions (group_id, starts_at);
CREATE INDEX idx_activity_sessions_starts_at ON activity_sessions (starts_at)
    WHERE status = 'scheduled';
