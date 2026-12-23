-- Marketplace features, organizer tools, chat v2 (edit/delete/attachments), and moderation reports.

-- 1. Polish diacritic-insensitive search helper (IMMUTABLE, zero extension privileges required).
CREATE OR REPLACE FUNCTION normalize_pl_search(input TEXT)
RETURNS TEXT AS $$
    SELECT translate(
        lower(COALESCE(input, '')),
        'ąćęłńóśźżĄĆĘŁŃÓŚŹŻ',
        'acelnoszzacelnoszz'
    );
$$ LANGUAGE sql IMMUTABLE STRICT;

-- 2. Activity map coordinates & multi-image gallery.
ALTER TABLE activities
    ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;

ALTER TABLE activities DROP CONSTRAINT IF EXISTS activities_coordinates_valid;
ALTER TABLE activities
    ADD CONSTRAINT activities_coordinates_valid CHECK (
        (latitude IS NULL AND longitude IS NULL)
        OR (
            latitude IS NOT NULL
            AND longitude IS NOT NULL
            AND latitude BETWEEN -90.0 AND 90.0
            AND longitude BETWEEN -180.0 AND 180.0
        )
    );

CREATE TABLE IF NOT EXISTS activity_images (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    activity_id UUID NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
    image_url   TEXT NOT NULL,
    sort_order  SMALLINT NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT activity_images_url_non_empty CHECK (char_length(trim(image_url)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_activity_images_activity
    ON activity_images (activity_id, sort_order ASC, created_at ASC);

-- 3. Reviews and ratings for activities.
CREATE TABLE IF NOT EXISTS activity_reviews (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    activity_id UUID NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    rating      SMALLINT NOT NULL,
    comment     TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT activity_reviews_rating_range CHECK (rating BETWEEN 1 AND 5),
    CONSTRAINT activity_reviews_comment_len CHECK (
        comment IS NULL OR char_length(btrim(comment)) <= 2000
    ),
    CONSTRAINT uq_activity_reviews_user UNIQUE (activity_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_activity_reviews_activity
    ON activity_reviews (activity_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_activity_reviews_updated_at ON activity_reviews;
CREATE TRIGGER trg_activity_reviews_updated_at
    BEFORE UPDATE ON activity_reviews
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 4. User favorites / wishlist.
CREATE TABLE IF NOT EXISTS user_favorites (
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    activity_id UUID NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, activity_id)
);

CREATE INDEX IF NOT EXISTS idx_user_favorites_user
    ON user_favorites (user_id, created_at DESC);

-- 5. Waitlist for sold-out sessions.
CREATE TABLE IF NOT EXISTS session_waitlist (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    session_id     UUID NOT NULL REFERENCES activity_sessions(id) ON DELETE CASCADE,
    participant_id UUID NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    notified_at    TIMESTAMPTZ,
    CONSTRAINT uq_session_waitlist_entry UNIQUE (session_id, participant_id)
);

CREATE INDEX IF NOT EXISTS idx_session_waitlist_user
    ON session_waitlist (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_session_waitlist_session
    ON session_waitlist (session_id, created_at ASC);

-- 6. Chat v2: message edits, soft-delete, and image attachments.
ALTER TABLE chat_messages
    ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS attachment_url TEXT,
    ADD COLUMN IF NOT EXISTS attachment_name TEXT;

ALTER TABLE chat_messages DROP CONSTRAINT IF EXISTS chat_messages_body_len;
ALTER TABLE chat_messages
    ADD CONSTRAINT chat_messages_body_len CHECK (
        (deleted_at IS NOT NULL AND char_length(body) <= 2000)
        OR (attachment_url IS NOT NULL AND char_length(btrim(body)) <= 2000)
        OR (char_length(btrim(body)) BETWEEN 1 AND 2000)
    );

-- 7. Moderation reports (for chat messages, activities, users).
CREATE TABLE IF NOT EXISTS moderation_reports (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reporter_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    target_type      TEXT NOT NULL,
    target_id        UUID NOT NULL,
    reason           TEXT NOT NULL,
    status           TEXT NOT NULL DEFAULT 'open',
    resolution_note  TEXT,
    resolved_by      UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at      TIMESTAMPTZ,
    CONSTRAINT moderation_reports_target_type_valid
        CHECK (target_type IN ('chat_message', 'activity', 'user')),
    CONSTRAINT moderation_reports_status_valid
        CHECK (status IN ('open', 'resolved', 'dismissed')),
    CONSTRAINT moderation_reports_reason_len
        CHECK (char_length(btrim(reason)) BETWEEN 3 AND 1000)
);

CREATE INDEX IF NOT EXISTS idx_moderation_reports_status
    ON moderation_reports (status, created_at DESC);
