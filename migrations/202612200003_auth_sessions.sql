-- Authentication sessions and password-reset token foundations.
-- Security notes:
--   * Only SHA-256 hashes of high-entropy opaque tokens are persisted.
--   * Raw tokens live exclusively in HttpOnly session cookies (or one-time emails).

CREATE TABLE user_sessions (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash BYTEA NOT NULL UNIQUE,
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    CONSTRAINT user_sessions_token_hash_len CHECK (octet_length(token_hash) = 32),
    CONSTRAINT user_sessions_expiry_valid CHECK (expires_at > created_at)
);

CREATE INDEX idx_user_sessions_active_user
    ON user_sessions (user_id)
    WHERE revoked_at IS NULL;

CREATE INDEX idx_user_sessions_expires_at
    ON user_sessions (expires_at)
    WHERE revoked_at IS NULL;

CREATE TABLE password_reset_tokens (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash BYTEA NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    used_at    TIMESTAMPTZ,
    CONSTRAINT password_reset_token_hash_len CHECK (octet_length(token_hash) = 32),
    CONSTRAINT password_reset_expiry_valid CHECK (expires_at > created_at)
);

CREATE INDEX idx_password_reset_tokens_user ON password_reset_tokens (user_id);
