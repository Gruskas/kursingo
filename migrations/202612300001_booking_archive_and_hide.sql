-- Allow customers to archive or hide (soft-delete) bookings from their personal
-- "Moje rezerwacje" list once they have left the class (cancelled or session ended),
-- while preserving accounting, order invoices, organizer rosters, and pass ledgers.

ALTER TABLE bookings
    ADD COLUMN IF NOT EXISTS user_archived_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS user_deleted_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_bookings_user_visible
    ON bookings (user_id, created_at DESC)
    WHERE user_deleted_at IS NULL;
