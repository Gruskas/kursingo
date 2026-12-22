-- Marketplace bookings: a participant seat reserved for one concrete session.
--
-- Invariants:
--   * Only authenticated account owners can reserve seats for participants they own.
--   * Each booking snapshots the activity price/currency at reservation time.
--   * A participant cannot hold two active bookings for the same session.
--   * Seat capacity is enforced transactionally by locking `activity_sessions` before insert.

CREATE TABLE bookings (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    activity_id    UUID NOT NULL REFERENCES activities(id) ON DELETE RESTRICT,
    group_id       UUID NOT NULL REFERENCES activity_groups(id) ON DELETE RESTRICT,
    session_id     UUID NOT NULL REFERENCES activity_sessions(id) ON DELETE RESTRICT,
    participant_id UUID NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    status         TEXT NOT NULL DEFAULT 'confirmed',
    price_minor    BIGINT NOT NULL,
    currency       CHAR(3) NOT NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    cancelled_at   TIMESTAMPTZ,
    CONSTRAINT bookings_status_valid
        CHECK (status IN ('confirmed', 'cancelled', 'attended', 'no_show')),
    CONSTRAINT bookings_price_non_negative CHECK (price_minor >= 0),
    CONSTRAINT bookings_currency_upper CHECK (currency = UPPER(currency)),
    CONSTRAINT bookings_cancelled_at_valid CHECK (
        (status = 'cancelled' AND cancelled_at IS NOT NULL)
        OR (status <> 'cancelled')
    )
);

-- One active seat per participant and session (cancelled seats may be re-booked).
CREATE UNIQUE INDEX uq_bookings_active_session_participant
    ON bookings (session_id, participant_id)
    WHERE status IN ('confirmed', 'attended');

CREATE INDEX idx_bookings_user ON bookings (user_id, created_at DESC);
CREATE INDEX idx_bookings_activity ON bookings (activity_id, created_at DESC);
CREATE INDEX idx_bookings_session_confirmed ON bookings (session_id)
    WHERE status = 'confirmed';

CREATE TRIGGER trg_bookings_updated_at
    BEFORE UPDATE ON bookings
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
