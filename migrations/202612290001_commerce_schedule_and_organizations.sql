-- Kursingo commercial, schedule, online-access, and organization/team upgrade:
--   1. Organizer vs Organization account type + multi-instructor team (`organizer_members`)
--   2. Cancellation & refund policy defaults + per-activity rules + per-booking snapshots
--   3. Activity exact coordinates (`latitude`, `longitude`) for map search
--   4. Private online/hybrid meeting links & instructions (activity/group/session override)
--   5. Session reschedule & cancellation metadata
--   6. Activity passes (`pass_offers`, `user_passes`, `pass_ledger`) & full-cycle `series_enrollments`
--   7. Promo codes, gift vouchers, sibling discounts & order invoice/consent records

-- ---------------------------------------------------------------------------
-- 1. Organization & team management
-- ---------------------------------------------------------------------------

ALTER TABLE organizer_profiles
    ADD COLUMN IF NOT EXISTS account_type TEXT NOT NULL DEFAULT 'individual',
    ADD COLUMN IF NOT EXISTS legal_name TEXT,
    ADD COLUMN IF NOT EXISTS tax_id TEXT,
    ADD COLUMN IF NOT EXISTS invoice_street TEXT,
    ADD COLUMN IF NOT EXISTS invoice_postal_code TEXT,
    ADD COLUMN IF NOT EXISTS invoice_city TEXT,
    ADD COLUMN IF NOT EXISTS default_cancellation_policy TEXT NOT NULL DEFAULT 'standard_24h',
    ADD COLUMN IF NOT EXISTS default_free_cancellation_hours INTEGER NOT NULL DEFAULT 24,
    ADD COLUMN IF NOT EXISTS sibling_discount_percent SMALLINT NOT NULL DEFAULT 0;

ALTER TABLE organizer_profiles DROP CONSTRAINT IF EXISTS organizer_profiles_account_type_valid;
ALTER TABLE organizer_profiles
    ADD CONSTRAINT organizer_profiles_account_type_valid
        CHECK (account_type IN ('individual', 'organization'));

ALTER TABLE organizer_profiles DROP CONSTRAINT IF EXISTS organizer_profiles_default_cancel_policy_valid;
ALTER TABLE organizer_profiles
    ADD CONSTRAINT organizer_profiles_default_cancel_policy_valid
        CHECK (default_cancellation_policy IN ('flexible', 'standard_24h', 'strict_48h', 'custom_hours', 'non_refundable'));

ALTER TABLE organizer_profiles DROP CONSTRAINT IF EXISTS organizer_profiles_default_cancel_hours_range;
ALTER TABLE organizer_profiles
    ADD CONSTRAINT organizer_profiles_default_cancel_hours_range
        CHECK (default_free_cancellation_hours BETWEEN 0 AND 720);

ALTER TABLE organizer_profiles DROP CONSTRAINT IF EXISTS organizer_profiles_sibling_discount_range;
ALTER TABLE organizer_profiles
    ADD CONSTRAINT organizer_profiles_sibling_discount_range
        CHECK (sibling_discount_percent BETWEEN 0 AND 50);

CREATE TABLE IF NOT EXISTS organizer_members (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organizer_id UUID NOT NULL REFERENCES organizer_profiles(id) ON DELETE CASCADE,
    user_id      UUID REFERENCES users(id) ON DELETE SET NULL,
    role         TEXT NOT NULL DEFAULT 'instructor',
    status       TEXT NOT NULL DEFAULT 'active',
    display_name TEXT NOT NULL,
    title        TEXT,
    bio          TEXT,
    avatar_url   TEXT,
    email        TEXT,
    phone        TEXT,
    is_public    BOOLEAN NOT NULL DEFAULT TRUE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT organizer_members_role_valid CHECK (role IN ('owner', 'manager', 'instructor')),
    CONSTRAINT organizer_members_status_valid CHECK (status IN ('active', 'invited', 'inactive')),
    CONSTRAINT organizer_members_name_len CHECK (char_length(trim(display_name)) BETWEEN 1 AND 120),
    CONSTRAINT organizer_members_title_len CHECK (title IS NULL OR char_length(trim(title)) <= 120),
    CONSTRAINT organizer_members_bio_len CHECK (bio IS NULL OR char_length(trim(bio)) <= 1500),
    CONSTRAINT organizer_members_email_len CHECK (email IS NULL OR char_length(trim(email)) BETWEEN 3 AND 254),
    CONSTRAINT organizer_members_phone_len CHECK (phone IS NULL OR char_length(trim(phone)) BETWEEN 6 AND 32)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_organizer_members_org_user
    ON organizer_members (organizer_id, user_id)
    WHERE user_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_organizer_members_org_email
    ON organizer_members (organizer_id, LOWER(email))
    WHERE email IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_organizer_members_user_active
    ON organizer_members (user_id)
    WHERE user_id IS NOT NULL AND status = 'active';

CREATE INDEX IF NOT EXISTS idx_organizer_members_org
    ON organizer_members (organizer_id, role, created_at);

DROP TRIGGER IF EXISTS trg_organizer_members_updated_at ON organizer_members;
CREATE TRIGGER trg_organizer_members_updated_at
    BEFORE UPDATE ON organizer_members
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Backfill owner membership for all existing organizer profiles.
INSERT INTO organizer_members (organizer_id, user_id, role, status, display_name, email, avatar_url, is_public)
SELECT
    op.id,
    op.user_id,
    'owner',
    'active',
    u.display_name,
    LOWER(u.email),
    u.avatar_url,
    TRUE
FROM organizer_profiles op
INNER JOIN users u ON u.id = op.user_id
WHERE NOT EXISTS (
    SELECT 1
    FROM organizer_members om
    WHERE om.organizer_id = op.id
      AND om.user_id = op.user_id
);

-- ---------------------------------------------------------------------------
-- 2. Activities: cancellation policy, exact coordinates, online access, discounts
-- ---------------------------------------------------------------------------

ALTER TABLE activities
    ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS cancellation_policy TEXT NOT NULL DEFAULT 'standard_24h',
    ADD COLUMN IF NOT EXISTS free_cancellation_hours INTEGER NOT NULL DEFAULT 24,
    ADD COLUMN IF NOT EXISTS cancellation_note TEXT,
    ADD COLUMN IF NOT EXISTS sibling_discount_percent SMALLINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS online_meeting_url TEXT,
    ADD COLUMN IF NOT EXISTS online_meeting_password TEXT,
    ADD COLUMN IF NOT EXISTS online_meeting_instructions TEXT,
    ADD COLUMN IF NOT EXISTS online_link_reveal_minutes INTEGER NOT NULL DEFAULT 30;

ALTER TABLE activities DROP CONSTRAINT IF EXISTS activities_coords_valid;
ALTER TABLE activities
    ADD CONSTRAINT activities_coords_valid CHECK (
        (latitude IS NULL AND longitude IS NULL)
        OR (
            latitude IS NOT NULL
            AND longitude IS NOT NULL
            AND latitude BETWEEN -90.0 AND 90.0
            AND longitude BETWEEN -180.0 AND 180.0
        )
    );

ALTER TABLE activities DROP CONSTRAINT IF EXISTS activities_cancel_policy_valid;
ALTER TABLE activities
    ADD CONSTRAINT activities_cancel_policy_valid
        CHECK (cancellation_policy IN ('flexible', 'standard_24h', 'strict_48h', 'custom_hours', 'non_refundable'));

ALTER TABLE activities DROP CONSTRAINT IF EXISTS activities_cancel_hours_range;
ALTER TABLE activities
    ADD CONSTRAINT activities_cancel_hours_range
        CHECK (free_cancellation_hours BETWEEN 0 AND 720);

ALTER TABLE activities DROP CONSTRAINT IF EXISTS activities_cancel_note_len;
ALTER TABLE activities
    ADD CONSTRAINT activities_cancel_note_len
        CHECK (cancellation_note IS NULL OR char_length(trim(cancellation_note)) <= 500);

ALTER TABLE activities DROP CONSTRAINT IF EXISTS activities_sibling_discount_range;
ALTER TABLE activities
    ADD CONSTRAINT activities_sibling_discount_range
        CHECK (sibling_discount_percent BETWEEN 0 AND 50);

ALTER TABLE activities DROP CONSTRAINT IF EXISTS activities_online_url_len;
ALTER TABLE activities
    ADD CONSTRAINT activities_online_url_len
        CHECK (online_meeting_url IS NULL OR char_length(trim(online_meeting_url)) <= 500);

ALTER TABLE activities DROP CONSTRAINT IF EXISTS activities_online_pw_len;
ALTER TABLE activities
    ADD CONSTRAINT activities_online_pw_len
        CHECK (online_meeting_password IS NULL OR char_length(trim(online_meeting_password)) <= 64);

ALTER TABLE activities DROP CONSTRAINT IF EXISTS activities_online_instructions_len;
ALTER TABLE activities
    ADD CONSTRAINT activities_online_instructions_len
        CHECK (online_meeting_instructions IS NULL OR char_length(trim(online_meeting_instructions)) <= 1000);

ALTER TABLE activities DROP CONSTRAINT IF EXISTS activities_online_reveal_range;
ALTER TABLE activities
    ADD CONSTRAINT activities_online_reveal_range
        CHECK (online_link_reveal_minutes BETWEEN 0 AND 10080);

-- ---------------------------------------------------------------------------
-- 3. Groups & sessions: instructors, cycle enrollment, online overrides, reschedule/cancel
-- ---------------------------------------------------------------------------

ALTER TABLE activity_groups
    ADD COLUMN IF NOT EXISTS instructor_member_id UUID REFERENCES organizer_members(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS allow_single_session_booking BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS allow_series_enrollment BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS series_price_minor BIGINT,
    ADD COLUMN IF NOT EXISTS series_discount_percent SMALLINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS meeting_url TEXT,
    ADD COLUMN IF NOT EXISTS meeting_password TEXT,
    ADD COLUMN IF NOT EXISTS meeting_instructions TEXT;

ALTER TABLE activity_groups DROP CONSTRAINT IF EXISTS activity_groups_booking_mode_valid;
ALTER TABLE activity_groups
    ADD CONSTRAINT activity_groups_booking_mode_valid
        CHECK (allow_single_session_booking OR allow_series_enrollment);

ALTER TABLE activity_groups DROP CONSTRAINT IF EXISTS activity_groups_series_price_valid;
ALTER TABLE activity_groups
    ADD CONSTRAINT activity_groups_series_price_valid
        CHECK (series_price_minor IS NULL OR series_price_minor >= 0);

ALTER TABLE activity_groups DROP CONSTRAINT IF EXISTS activity_groups_series_discount_valid;
ALTER TABLE activity_groups
    ADD CONSTRAINT activity_groups_series_discount_valid
        CHECK (series_discount_percent BETWEEN 0 AND 90);

CREATE INDEX IF NOT EXISTS idx_activity_groups_instructor
    ON activity_groups (instructor_member_id)
    WHERE instructor_member_id IS NOT NULL;

ALTER TABLE activity_sessions
    ADD COLUMN IF NOT EXISTS instructor_member_id UUID REFERENCES organizer_members(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS meeting_url TEXT,
    ADD COLUMN IF NOT EXISTS meeting_password TEXT,
    ADD COLUMN IF NOT EXISTS meeting_instructions TEXT,
    ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS cancel_reason TEXT,
    ADD COLUMN IF NOT EXISTS rescheduled_from_starts_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS rescheduled_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_activity_sessions_instructor
    ON activity_sessions (instructor_member_id, starts_at)
    WHERE instructor_member_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 4. Activity passes, credit ledger & full-cycle series enrollments
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS pass_offers (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organizer_id  UUID NOT NULL REFERENCES organizer_profiles(id) ON DELETE CASCADE,
    activity_id   UUID REFERENCES activities(id) ON DELETE CASCADE,
    name          TEXT NOT NULL,
    description   TEXT,
    pass_kind     TEXT NOT NULL DEFAULT 'pack',
    total_credits INTEGER,
    validity_days INTEGER NOT NULL DEFAULT 30,
    price_minor   BIGINT NOT NULL,
    currency      CHAR(3) NOT NULL DEFAULT 'PLN',
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT pass_offers_name_len CHECK (char_length(trim(name)) BETWEEN 1 AND 120),
    CONSTRAINT pass_offers_desc_len CHECK (description IS NULL OR char_length(trim(description)) <= 500),
    CONSTRAINT pass_offers_kind_valid CHECK (pass_kind IN ('pack', 'unlimited')),
    CONSTRAINT pass_offers_credits_valid CHECK (
        (pass_kind = 'pack' AND total_credits IS NOT NULL AND total_credits BETWEEN 1 AND 500)
        OR (pass_kind = 'unlimited' AND total_credits IS NULL)
    ),
    CONSTRAINT pass_offers_validity_range CHECK (validity_days BETWEEN 1 AND 365),
    CONSTRAINT pass_offers_price_non_negative CHECK (price_minor >= 0),
    CONSTRAINT pass_offers_currency_upper CHECK (currency = UPPER(currency))
);

CREATE INDEX IF NOT EXISTS idx_pass_offers_organizer ON pass_offers (organizer_id, is_active);
CREATE INDEX IF NOT EXISTS idx_pass_offers_activity ON pass_offers (activity_id) WHERE activity_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_pass_offers_updated_at ON pass_offers;
CREATE TRIGGER trg_pass_offers_updated_at
    BEFORE UPDATE ON pass_offers
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS user_passes (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pass_offer_id     UUID NOT NULL REFERENCES pass_offers(id) ON DELETE RESTRICT,
    organizer_id      UUID NOT NULL REFERENCES organizer_profiles(id) ON DELETE RESTRICT,
    activity_id       UUID REFERENCES activities(id) ON DELETE SET NULL,
    user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    participant_id    UUID REFERENCES participants(id) ON DELETE SET NULL,
    order_id          UUID REFERENCES orders(id) ON DELETE SET NULL,
    name              TEXT NOT NULL,
    pass_kind         TEXT NOT NULL,
    total_credits     INTEGER,
    remaining_credits INTEGER,
    starts_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at        TIMESTAMPTZ NOT NULL,
    price_minor       BIGINT NOT NULL,
    currency          CHAR(3) NOT NULL DEFAULT 'PLN',
    status            TEXT NOT NULL DEFAULT 'active',
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT user_passes_kind_valid CHECK (pass_kind IN ('pack', 'unlimited')),
    CONSTRAINT user_passes_status_valid CHECK (status IN ('active', 'exhausted', 'expired', 'cancelled')),
    CONSTRAINT user_passes_dates_valid CHECK (expires_at > starts_at),
    CONSTRAINT user_passes_price_non_negative CHECK (price_minor >= 0),
    CONSTRAINT user_passes_credits_valid CHECK (
        (pass_kind = 'pack'
            AND total_credits IS NOT NULL
            AND total_credits > 0
            AND remaining_credits IS NOT NULL
            AND remaining_credits >= 0
            AND remaining_credits <= total_credits)
        OR (pass_kind = 'unlimited' AND total_credits IS NULL AND remaining_credits IS NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_user_passes_user ON user_passes (user_id, status, expires_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_passes_organizer ON user_passes (organizer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_passes_order ON user_passes (order_id) WHERE order_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_user_passes_updated_at ON user_passes;
CREATE TRIGGER trg_user_passes_updated_at
    BEFORE UPDATE ON user_passes
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS pass_ledger (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_pass_id UUID NOT NULL REFERENCES user_passes(id) ON DELETE CASCADE,
    booking_id   UUID REFERENCES bookings(id) ON DELETE SET NULL,
    delta        INTEGER NOT NULL,
    reason       TEXT NOT NULL,
    note         TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT pass_ledger_reason_valid CHECK (
        reason IN ('purchase', 'redemption', 'cancel_refund', 'organizer_cancel_refund', 'manual_adjust')
    )
);

CREATE INDEX IF NOT EXISTS idx_pass_ledger_pass ON pass_ledger (user_pass_id, created_at DESC);

CREATE TABLE IF NOT EXISTS series_enrollments (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id       UUID REFERENCES orders(id) ON DELETE SET NULL,
    user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    activity_id    UUID NOT NULL REFERENCES activities(id) ON DELETE RESTRICT,
    group_id       UUID NOT NULL REFERENCES activity_groups(id) ON DELETE RESTRICT,
    participant_id UUID NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    sessions_count INTEGER NOT NULL,
    total_minor    BIGINT NOT NULL,
    currency       CHAR(3) NOT NULL DEFAULT 'PLN',
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT series_enrollments_sessions_pos CHECK (sessions_count > 0),
    CONSTRAINT series_enrollments_total_non_neg CHECK (total_minor >= 0)
);

CREATE INDEX IF NOT EXISTS idx_series_enrollments_user ON series_enrollments (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_series_enrollments_order ON series_enrollments (order_id) WHERE order_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 5. Promo codes, gift vouchers, sibling discounts & invoice/consent metadata
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS promo_codes (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organizer_id            UUID REFERENCES organizer_profiles(id) ON DELETE CASCADE,
    activity_id             UUID REFERENCES activities(id) ON DELETE CASCADE,
    code                    TEXT NOT NULL,
    kind                    TEXT NOT NULL,
    discount_percent        SMALLINT,
    discount_minor          BIGINT,
    initial_balance_minor   BIGINT,
    remaining_balance_minor BIGINT,
    currency                CHAR(3) NOT NULL DEFAULT 'PLN',
    min_order_minor         BIGINT NOT NULL DEFAULT 0,
    max_uses                INTEGER,
    used_count              INTEGER NOT NULL DEFAULT 0,
    valid_from              TIMESTAMPTZ,
    valid_until             TIMESTAMPTZ,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    note                    TEXT,
    created_by_user_id      UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT promo_codes_code_len CHECK (char_length(trim(code)) BETWEEN 3 AND 40),
    CONSTRAINT promo_codes_kind_valid CHECK (kind IN ('promo_percent', 'promo_fixed', 'gift_voucher')),
    CONSTRAINT promo_codes_currency_upper CHECK (currency = UPPER(currency)),
    CONSTRAINT promo_codes_min_order_non_neg CHECK (min_order_minor >= 0),
    CONSTRAINT promo_codes_max_uses_pos CHECK (max_uses IS NULL OR max_uses > 0),
    CONSTRAINT promo_codes_used_non_neg CHECK (used_count >= 0),
    CONSTRAINT promo_codes_note_len CHECK (note IS NULL OR char_length(trim(note)) <= 240),
    CONSTRAINT promo_codes_dates_valid CHECK (valid_from IS NULL OR valid_until IS NULL OR valid_until >= valid_from),
    CONSTRAINT promo_codes_kind_fields_valid CHECK (
        (kind = 'promo_percent' AND discount_percent BETWEEN 1 AND 100 AND discount_minor IS NULL AND initial_balance_minor IS NULL)
        OR (kind = 'promo_fixed' AND discount_minor IS NOT NULL AND discount_minor > 0 AND discount_percent IS NULL AND initial_balance_minor IS NULL)
        OR (kind = 'gift_voucher'
            AND initial_balance_minor IS NOT NULL
            AND initial_balance_minor > 0
            AND remaining_balance_minor IS NOT NULL
            AND remaining_balance_minor >= 0
            AND remaining_balance_minor <= initial_balance_minor
            AND discount_percent IS NULL
            AND discount_minor IS NULL)
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_promo_codes_code_lower ON promo_codes (LOWER(code));
CREATE INDEX IF NOT EXISTS idx_promo_codes_organizer ON promo_codes (organizer_id, is_active);

DROP TRIGGER IF EXISTS trg_promo_codes_updated_at ON promo_codes;
CREATE TRIGGER trg_promo_codes_updated_at
    BEFORE UPDATE ON promo_codes
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS subtotal_minor BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS sibling_discount_minor BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS promo_discount_minor BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS promo_code_id UUID REFERENCES promo_codes(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS promo_code_snapshot TEXT,
    ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS guardian_consent_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS invoice_requested BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS invoice_number TEXT,
    ADD COLUMN IF NOT EXISTS invoice_buyer_name TEXT,
    ADD COLUMN IF NOT EXISTS invoice_tax_id TEXT,
    ADD COLUMN IF NOT EXISTS invoice_street TEXT,
    ADD COLUMN IF NOT EXISTS invoice_postal_code TEXT,
    ADD COLUMN IF NOT EXISTS invoice_city TEXT,
    ADD COLUMN IF NOT EXISTS invoice_country_code CHAR(2);

UPDATE orders
SET subtotal_minor = total_minor
WHERE subtotal_minor = 0 AND total_minor > 0;

CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_invoice_number
    ON orders (invoice_number)
    WHERE invoice_number IS NOT NULL;

ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_payment_method_valid;
ALTER TABLE orders
    ADD CONSTRAINT orders_payment_method_valid
        CHECK (payment_method IN ('blik', 'card', 'transfer', 'on_site', 'free', 'pass', 'voucher'));

ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_discounts_non_neg;
ALTER TABLE orders
    ADD CONSTRAINT orders_discounts_non_neg
        CHECK (subtotal_minor >= 0 AND sibling_discount_minor >= 0 AND promo_discount_minor >= 0);

CREATE TABLE IF NOT EXISTS promo_code_redemptions (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    promo_code_id  UUID NOT NULL REFERENCES promo_codes(id) ON DELETE CASCADE,
    order_id       UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    discount_minor BIGINT NOT NULL CHECK (discount_minor > 0),
    restored_at    TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_promo_redemptions_order ON promo_code_redemptions (order_id);
CREATE INDEX IF NOT EXISTS idx_promo_redemptions_code ON promo_code_redemptions (promo_code_id, created_at DESC);

ALTER TABLE bookings
    ADD COLUMN IF NOT EXISTS user_pass_id UUID REFERENCES user_passes(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS series_enrollment_id UUID REFERENCES series_enrollments(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS original_price_minor BIGINT,
    ADD COLUMN IF NOT EXISTS cancellation_policy_snapshot TEXT,
    ADD COLUMN IF NOT EXISTS free_cancellation_hours_snapshot INTEGER,
    ADD COLUMN IF NOT EXISTS refund_eligible_at_cancel BOOLEAN;

ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_payment_method_valid;
ALTER TABLE bookings
    ADD CONSTRAINT bookings_payment_method_valid
        CHECK (payment_method IN ('blik', 'card', 'transfer', 'on_site', 'free', 'pass', 'voucher'));

CREATE INDEX IF NOT EXISTS idx_bookings_user_pass ON bookings (user_pass_id) WHERE user_pass_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_bookings_series ON bookings (series_enrollment_id) WHERE series_enrollment_id IS NOT NULL;
