-- Cart checkout orders, booking payment metadata (uPay-ready), and direct organizer reviews.

-- 1. Orders table grouping one or more bookings paid/confirmed together at checkout.
CREATE TABLE IF NOT EXISTS orders (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_number        TEXT NOT NULL UNIQUE,
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    total_minor         BIGINT NOT NULL,
    currency            CHAR(3) NOT NULL DEFAULT 'PLN',
    payment_method      TEXT NOT NULL,
    payment_provider    TEXT NOT NULL DEFAULT 'sandbox_upay',
    payment_status      TEXT NOT NULL,
    external_payment_id TEXT,
    paid_at             TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT orders_total_non_negative CHECK (total_minor >= 0),
    CONSTRAINT orders_currency_upper CHECK (currency = UPPER(currency)),
    CONSTRAINT orders_payment_method_valid
        CHECK (payment_method IN ('blik', 'card', 'transfer', 'on_site', 'free')),
    CONSTRAINT orders_payment_provider_valid
        CHECK (payment_provider IN ('sandbox_upay', 'upay', 'on_site', 'none')),
    CONSTRAINT orders_payment_status_valid
        CHECK (payment_status IN ('pending', 'paid', 'pay_on_site', 'refunded', 'failed'))
);

CREATE INDEX IF NOT EXISTS idx_orders_user_created_at
    ON orders (user_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_orders_updated_at ON orders;
CREATE TRIGGER trg_orders_updated_at
    BEFORE UPDATE ON orders
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 2. Link bookings to orders and record payment method & status per seat reservation.
ALTER TABLE bookings
    ADD COLUMN IF NOT EXISTS order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS payment_method TEXT NOT NULL DEFAULT 'on_site',
    ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'pay_on_site';

UPDATE bookings
SET payment_method = 'free',
    payment_status = 'paid'
WHERE price_minor = 0
  AND payment_method = 'on_site';

ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_payment_method_valid;
ALTER TABLE bookings
    ADD CONSTRAINT bookings_payment_method_valid
        CHECK (payment_method IN ('blik', 'card', 'transfer', 'on_site', 'free'));

ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_payment_status_valid;
ALTER TABLE bookings
    ADD CONSTRAINT bookings_payment_status_valid
        CHECK (payment_status IN ('pending', 'paid', 'pay_on_site', 'refunded', 'failed'));

CREATE INDEX IF NOT EXISTS idx_bookings_order_id
    ON bookings (order_id)
    WHERE order_id IS NOT NULL;

-- 3. Direct organizer reviews (1-5 stars + optional comment + public organizer reply).
CREATE TABLE IF NOT EXISTS organizer_reviews (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organizer_id         UUID NOT NULL REFERENCES organizer_profiles(id) ON DELETE CASCADE,
    user_id              UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    rating               SMALLINT NOT NULL,
    comment              TEXT,
    organizer_reply      TEXT,
    organizer_replied_at TIMESTAMPTZ,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT organizer_reviews_rating_range CHECK (rating BETWEEN 1 AND 5),
    CONSTRAINT organizer_reviews_comment_len CHECK (
        comment IS NULL OR char_length(btrim(comment)) <= 2000
    ),
    CONSTRAINT organizer_reviews_reply_len CHECK (
        organizer_reply IS NULL OR char_length(btrim(organizer_reply)) BETWEEN 1 AND 2000
    ),
    CONSTRAINT uq_organizer_reviews_user UNIQUE (organizer_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_organizer_reviews_organizer
    ON organizer_reviews (organizer_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_organizer_reviews_updated_at ON organizer_reviews;
CREATE TRIGGER trg_organizer_reviews_updated_at
    BEFORE UPDATE ON organizer_reviews
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
