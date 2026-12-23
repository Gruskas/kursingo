-- Expand allowed activity pricing cadences to support weekly and yearly billing.

ALTER TABLE activities DROP CONSTRAINT IF EXISTS activities_price_unit_valid;

ALTER TABLE activities
    ADD CONSTRAINT activities_price_unit_valid
        CHECK (price_unit IN ('session', 'week', 'month', 'year', 'course', 'workshop'));
