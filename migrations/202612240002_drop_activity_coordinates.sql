-- Drop unused manual coordinate columns from activities.
ALTER TABLE activities DROP CONSTRAINT IF EXISTS activities_coordinates_valid;
ALTER TABLE activities
    DROP COLUMN IF EXISTS latitude,
    DROP COLUMN IF EXISTS longitude;
