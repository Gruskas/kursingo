-- Privacy-first site traffic monitoring & real-time presence tables.
-- Stores hashed visitor identities (never raw IP addresses), human vs. bot classification,
-- pageview events for historical charts/breakdowns, and active browsing sessions for live presence.

CREATE TABLE IF NOT EXISTS traffic_events (
    id               BIGSERIAL PRIMARY KEY,
    occurred_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    visitor_hash     TEXT NOT NULL,
    session_key      TEXT NOT NULL,
    user_id          UUID REFERENCES users(id) ON DELETE SET NULL,
    visitor_kind     TEXT NOT NULL,
    is_bot           BOOLEAN NOT NULL DEFAULT FALSE,
    bot_name         TEXT,
    bot_category     TEXT,
    path             TEXT NOT NULL,
    referrer_host    TEXT,
    device_type      TEXT NOT NULL DEFAULT 'unknown',
    browser_family   TEXT NOT NULL DEFAULT 'Other',
    os_family        TEXT NOT NULL DEFAULT 'Other',
    source           TEXT NOT NULL DEFAULT 'client',
    user_agent_short TEXT,
    CONSTRAINT traffic_events_visitor_kind_valid CHECK (visitor_kind IN ('user', 'guest', 'bot')),
    CONSTRAINT traffic_events_device_type_valid CHECK (
        device_type IN ('desktop', 'mobile', 'tablet', 'bot', 'unknown')
    ),
    CONSTRAINT traffic_events_source_valid CHECK (source IN ('client', 'server')),
    CONSTRAINT traffic_events_path_len CHECK (char_length(path) BETWEEN 1 AND 256),
    CONSTRAINT traffic_events_visitor_hash_len CHECK (char_length(visitor_hash) BETWEEN 8 AND 128),
    CONSTRAINT traffic_events_session_key_len CHECK (char_length(session_key) BETWEEN 8 AND 128)
);

CREATE INDEX IF NOT EXISTS idx_traffic_events_occurred_at
    ON traffic_events (occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_traffic_events_bot_occurred
    ON traffic_events (is_bot, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_traffic_events_path_occurred
    ON traffic_events (path, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_traffic_events_session_path_occurred
    ON traffic_events (session_key, path, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_traffic_events_visitor_occurred
    ON traffic_events (visitor_hash, occurred_at DESC);

CREATE TABLE IF NOT EXISTS traffic_active_sessions (
    session_key     TEXT PRIMARY KEY,
    visitor_hash    TEXT NOT NULL,
    user_id         UUID REFERENCES users(id) ON DELETE SET NULL,
    visitor_kind    TEXT NOT NULL,
    is_bot          BOOLEAN NOT NULL DEFAULT FALSE,
    bot_name        TEXT,
    bot_category    TEXT,
    current_path    TEXT NOT NULL,
    device_type     TEXT NOT NULL DEFAULT 'unknown',
    browser_family  TEXT NOT NULL DEFAULT 'Other',
    os_family       TEXT NOT NULL DEFAULT 'Other',
    first_seen_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    pageview_count  INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT traffic_active_sessions_kind_valid CHECK (visitor_kind IN ('user', 'guest', 'bot')),
    CONSTRAINT traffic_active_sessions_device_valid CHECK (
        device_type IN ('desktop', 'mobile', 'tablet', 'bot', 'unknown')
    ),
    CONSTRAINT traffic_active_sessions_path_len CHECK (char_length(current_path) BETWEEN 1 AND 256),
    CONSTRAINT traffic_active_sessions_pageviews_pos CHECK (pageview_count >= 0)
);

CREATE INDEX IF NOT EXISTS idx_traffic_active_sessions_last_seen
    ON traffic_active_sessions (last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_traffic_active_sessions_bot_last_seen
    ON traffic_active_sessions (is_bot, last_seen_at DESC);
