-- Hardened admin console schema: immutable audit log, moderation queue metadata,
-- organizer verification workflow, transactional notifications outbox, and listing indexes.

-- 1. Append-only administrative audit log.
CREATE TABLE IF NOT EXISTS admin_audit_log (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    actor_email   TEXT NOT NULL,
    action        TEXT NOT NULL,
    target_type   TEXT NOT NULL,
    target_id     UUID,
    reason        TEXT,
    before_state  JSONB,
    after_state   JSONB,
    ip_address    TEXT,
    user_agent    TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT admin_audit_log_actor_email_non_empty CHECK (char_length(btrim(actor_email)) > 0),
    CONSTRAINT admin_audit_log_action_non_empty CHECK (char_length(btrim(action)) BETWEEN 3 AND 120),
    CONSTRAINT admin_audit_log_target_type_valid CHECK (
        target_type IN ('user', 'organizer', 'activity', 'report', 'order', 'review', 'category', 'system')
    ),
    CONSTRAINT admin_audit_log_reason_len CHECK (
        reason IS NULL OR char_length(btrim(reason)) <= 1000
    )
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_created
    ON admin_audit_log (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_actor
    ON admin_audit_log (actor_user_id, created_at DESC)
    WHERE actor_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_admin_audit_target
    ON admin_audit_log (target_type, target_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_action
    ON admin_audit_log (action, created_at DESC);

-- Prevent in-place tampering with recorded audit rows.
CREATE OR REPLACE FUNCTION prevent_admin_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'admin_audit_log is append-only; UPDATE and DELETE are forbidden';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_admin_audit_log_immutable ON admin_audit_log;
CREATE TRIGGER trg_admin_audit_log_immutable
    BEFORE UPDATE OR DELETE ON admin_audit_log
    FOR EACH ROW EXECUTE FUNCTION prevent_admin_audit_log_mutation();

-- 2. Extend moderation_reports for assignment, atomic resolution actions, and SLA tracking.
ALTER TABLE moderation_reports
    ADD COLUMN IF NOT EXISTS assigned_to UUID REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS resolution_action TEXT,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DROP TRIGGER IF EXISTS trg_moderation_reports_updated_at ON moderation_reports;
CREATE TRIGGER trg_moderation_reports_updated_at
    BEFORE UPDATE ON moderation_reports
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX IF NOT EXISTS idx_moderation_reports_assigned
    ON moderation_reports (assigned_to, status, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_moderation_reports_target
    ON moderation_reports (target_type, target_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_moderation_reports_open_sla
    ON moderation_reports (created_at ASC)
    WHERE status = 'open';

-- 3. Extend organizer_profiles with structured verification workflow (keeping verified_at in sync).
ALTER TABLE organizer_profiles
    ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'pending',
    ADD COLUMN IF NOT EXISTS verification_note TEXT,
    ADD COLUMN IF NOT EXISTS verified_by UUID REFERENCES users(id) ON DELETE SET NULL;

UPDATE organizer_profiles
SET verification_status = CASE
    WHEN verified_at IS NOT NULL THEN 'verified'
    ELSE 'pending'
END
WHERE verification_status = 'pending' AND verified_at IS NOT NULL;

ALTER TABLE organizer_profiles DROP CONSTRAINT IF EXISTS organizer_verification_status_valid;
ALTER TABLE organizer_profiles
    ADD CONSTRAINT organizer_verification_status_valid
    CHECK (verification_status IN ('pending', 'needs_info', 'verified', 'rejected', 'suspended'));

ALTER TABLE organizer_profiles DROP CONSTRAINT IF EXISTS organizer_verification_note_len;
ALTER TABLE organizer_profiles
    ADD CONSTRAINT organizer_verification_note_len
    CHECK (verification_note IS NULL OR char_length(btrim(verification_note)) <= 2000);

CREATE INDEX IF NOT EXISTS idx_organizer_profiles_verification
    ON organizer_profiles (verification_status, created_at ASC);

-- 4. Transactional notifications outbox for admin/moderation decisions.
CREATE TABLE IF NOT EXISTS notifications_outbox (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind        TEXT NOT NULL,
    payload     JSONB NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sent_at     TIMESTAMPTZ,
    attempts    INTEGER NOT NULL DEFAULT 0,
    last_error  TEXT,
    CONSTRAINT notifications_outbox_kind_non_empty CHECK (char_length(btrim(kind)) BETWEEN 3 AND 120),
    CONSTRAINT notifications_outbox_attempts_non_negative CHECK (attempts >= 0)
);

CREATE INDEX IF NOT EXISTS idx_notifications_outbox_pending
    ON notifications_outbox (created_at ASC)
    WHERE sent_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_outbox_user
    ON notifications_outbox (user_id, created_at DESC);

-- 5. Listing & filtering indexes for admin pagination queries.
CREATE INDEX IF NOT EXISTS idx_users_created_at
    ON users (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_users_active_created_at
    ON users (is_active, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_activities_status_created_at
    ON activities (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_activities_category_status
    ON activities (category_id, status);

CREATE INDEX IF NOT EXISTS idx_orders_payment_status_created_at
    ON orders (payment_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_created_at
    ON orders (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_activity_reviews_created_at
    ON activity_reviews (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_organizer_reviews_created_at
    ON organizer_reviews (created_at DESC);
