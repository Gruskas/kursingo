-- Activity group chat and account avatars.
--
-- One chat thread per activity: the organizer is enrolled automatically, and every
-- account that books a seat for any session of the activity joins the same group chat.
-- Messages are plain text (never HTML) and capped at 2000 characters.
--
-- Security notes:
--   * Thread access is derived from chat_thread_members, never from client-supplied IDs.
--   * avatar_url stores only server-generated `/uploads/...` paths verified by magic bytes.
--   * System messages (joins) have no author and are rendered as notices.

ALTER TABLE users ADD COLUMN avatar_url TEXT;

CREATE TABLE chat_threads (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    activity_id UUID NOT NULL UNIQUE REFERENCES activities(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE chat_thread_members (
    thread_id    UUID NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
    user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role         TEXT NOT NULL DEFAULT 'member',
    joined_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_read_at TIMESTAMPTZ,
    PRIMARY KEY (thread_id, user_id),
    CONSTRAINT chat_thread_members_role_valid CHECK (role IN ('organizer', 'member'))
);

CREATE INDEX idx_chat_thread_members_user
    ON chat_thread_members (user_id, joined_at DESC);

CREATE TABLE chat_messages (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    thread_id      UUID NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
    author_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    body           TEXT NOT NULL,
    is_system      BOOLEAN NOT NULL DEFAULT FALSE,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chat_messages_body_len
        CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
    CONSTRAINT chat_messages_system_author
        CHECK ((is_system AND author_user_id IS NULL) OR (NOT is_system AND author_user_id IS NOT NULL))
);

CREATE INDEX idx_chat_messages_thread_created
    ON chat_messages (thread_id, created_at DESC, id DESC);

CREATE TRIGGER trg_chat_threads_updated_at
    BEFORE UPDATE ON chat_threads
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
