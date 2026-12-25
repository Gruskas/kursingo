-- Audit performance indexes (PERF-01 & PERF-02):
-- 1. Covering partial index for unread chat message counts per thread.
-- 2. Missing pg_trgm GIN indexes on organizer display_name and published activity city
--    so OR-ed text search predicates can use BitmapOr instead of full table scans.

CREATE INDEX IF NOT EXISTS idx_chat_messages_unread
    ON chat_messages (thread_id, created_at DESC)
    INCLUDE (author_user_id)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_organizer_profiles_display_name_trgm
    ON organizer_profiles USING gin (normalize_pl_search(display_name) gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_activities_published_city_trgm
    ON activities USING gin (normalize_pl_search(COALESCE(city, '')) gin_trgm_ops)
    WHERE status = 'published';
