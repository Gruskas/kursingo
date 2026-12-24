-- Performance indexes for search, bookings, chat attachments, dashboard, and session cleanup.

-- 1. Drop superseded LOWER(city) index replaced by normalize_pl_search(...) queries.
DROP INDEX IF EXISTS idx_activities_published_city;

-- 2. Expression index matching city filters, autocomplete aggregation, and city_coordinates joins.
CREATE INDEX IF NOT EXISTS idx_activities_published_norm_city
    ON activities (normalize_pl_search(COALESCE(city, '')))
    WHERE status = 'published';

-- 3. Trigram GIN indexes for substring search (LIKE '%...%') on catalog and city autocomplete.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_activities_published_title_trgm
    ON activities USING gin (normalize_pl_search(title) gin_trgm_ops)
    WHERE status = 'published';

CREATE INDEX IF NOT EXISTS idx_activities_published_summary_trgm
    ON activities USING gin (normalize_pl_search(summary) gin_trgm_ops)
    WHERE status = 'published';

CREATE INDEX IF NOT EXISTS idx_city_coordinates_norm_trgm
    ON city_coordinates USING gin (normalized_name gin_trgm_ops);

-- 4. Chat message attachment lookup & account anonymization indexes.
CREATE INDEX IF NOT EXISTS idx_chat_messages_attachment_url
    ON chat_messages (attachment_url)
    WHERE attachment_url IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_chat_messages_author_user_id
    ON chat_messages (author_user_id)
    WHERE author_user_id IS NOT NULL;

-- 5. Booking lookup & organizer dashboard indexes.
CREATE INDEX IF NOT EXISTS idx_bookings_participant_id
    ON bookings (participant_id);

CREATE INDEX IF NOT EXISTS idx_bookings_activity_user_status
    ON bookings (activity_id, user_id, status);

CREATE INDEX IF NOT EXISTS idx_bookings_group_user_status
    ON bookings (group_id, user_id, status);

CREATE INDEX IF NOT EXISTS idx_bookings_session_active
    ON bookings (session_id)
    WHERE status IN ('confirmed', 'attended');

CREATE INDEX IF NOT EXISTS idx_bookings_activity_created_at
    ON bookings (activity_id, created_at DESC);

-- 6. Cover full expired session cleanup (DELETE FROM user_sessions WHERE expires_at < NOW()).
CREATE INDEX IF NOT EXISTS idx_user_sessions_expires_all
    ON user_sessions (expires_at);
