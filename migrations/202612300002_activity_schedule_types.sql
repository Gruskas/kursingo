-- Activity schedule types:
--   * one_time   — single-date event/workshop that auto-archives once its session/end time passes
--   * recurring  — ongoing classes (tutoring, dance, etc.) with no automatic expiration
--   * fixed_term — fixed-term course/camp that auto-archives once the course ends

ALTER TABLE activities
    ADD COLUMN IF NOT EXISTS schedule_type TEXT NOT NULL DEFAULT 'recurring',
    ADD COLUMN IF NOT EXISTS schedule_ends_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS auto_archived_at TIMESTAMPTZ;

ALTER TABLE activities DROP CONSTRAINT IF EXISTS activities_schedule_type_valid;
ALTER TABLE activities
    ADD CONSTRAINT activities_schedule_type_valid
        CHECK (schedule_type IN ('one_time', 'recurring', 'fixed_term'));

ALTER TABLE activities DROP CONSTRAINT IF EXISTS activities_schedule_ends_at_valid;
ALTER TABLE activities
    ADD CONSTRAINT activities_schedule_ends_at_valid
        CHECK (schedule_type <> 'recurring' OR schedule_ends_at IS NULL);

CREATE INDEX IF NOT EXISTS idx_activities_published_expiring
    ON activities (schedule_ends_at)
    WHERE status = 'published' AND schedule_type IN ('one_time', 'fixed_term');
