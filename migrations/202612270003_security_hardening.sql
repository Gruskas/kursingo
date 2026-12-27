-- Security hardening migration:
-- 1. Moderation lock on activities so organizers cannot self-republish admin-moderated listings.
-- 2. Explicit organizer revocation marker so revoked users cannot silently re-promote via /api/v1/auth/mode.
-- 3. Protect financial order history from cascading deletion when a user account is deleted.
-- 4. Deduplicate open moderation reports per (reporter, target_type, target_id).
-- 5. Enforce server-hosted chat attachment URL prefix at the database layer.

ALTER TABLE activities
    ADD COLUMN IF NOT EXISTS moderation_locked_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS moderation_lock_reason TEXT;

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS organizer_access_revoked_at TIMESTAMPTZ;

ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_user_id_fkey;
ALTER TABLE orders
    ADD CONSTRAINT orders_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;

DELETE FROM moderation_reports
WHERE id IN (
    SELECT id FROM (
        SELECT id,
               ROW_NUMBER() OVER (
                   PARTITION BY reporter_user_id, target_type, target_id
                   ORDER BY created_at ASC, id ASC
               ) AS rn
        FROM moderation_reports
        WHERE status = 'open'
    ) ranked
    WHERE rn > 1
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_moderation_reports_open_dedup
    ON moderation_reports (reporter_user_id, target_type, target_id)
    WHERE status = 'open';

ALTER TABLE chat_messages DROP CONSTRAINT IF EXISTS chat_messages_attachment_url_valid;
ALTER TABLE chat_messages
    ADD CONSTRAINT chat_messages_attachment_url_valid
        CHECK (
            attachment_url IS NULL
            OR attachment_url LIKE '/api/v1/chat/uploads/chat-%'
            OR attachment_url LIKE '/uploads/chat-%'
        );
