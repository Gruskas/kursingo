-- Additional indexes supporting marketplace discovery filters and sorting.

CREATE INDEX IF NOT EXISTS idx_activities_published_delivery_price
    ON activities (delivery_mode, price_minor)
    WHERE status = 'published';

CREATE INDEX IF NOT EXISTS idx_activities_published_age
    ON activities (min_age_years, max_age_years)
    WHERE status = 'published';

CREATE INDEX IF NOT EXISTS idx_activity_groups_active_activity
    ON activity_groups (activity_id)
    WHERE is_active = TRUE;
