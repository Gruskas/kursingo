-- City coordinates lookup table and Haversine distance helper for proximity search.

CREATE TABLE IF NOT EXISTS city_coordinates (
    name            TEXT PRIMARY KEY,
    normalized_name TEXT NOT NULL,
    voivodeship     TEXT NOT NULL,
    latitude        DOUBLE PRECISION NOT NULL,
    longitude       DOUBLE PRECISION NOT NULL,
    CONSTRAINT city_coordinates_lat_range CHECK (latitude BETWEEN -90.0 AND 90.0),
    CONSTRAINT city_coordinates_lon_range CHECK (longitude BETWEEN -180.0 AND 180.0)
);

CREATE INDEX IF NOT EXISTS idx_city_coordinates_normalized_name
    ON city_coordinates (normalized_name text_pattern_ops);

CREATE OR REPLACE FUNCTION haversine_km(
    lat1 DOUBLE PRECISION,
    lon1 DOUBLE PRECISION,
    lat2 DOUBLE PRECISION,
    lon2 DOUBLE PRECISION
) RETURNS DOUBLE PRECISION AS $$
    SELECT 6371.0 * 2.0 * asin(
        LEAST(
            1.0,
            sqrt(
                power(sin(radians(lat2 - lat1) / 2.0), 2)
                + cos(radians(lat1)) * cos(radians(lat2))
                * power(sin(radians(lon2 - lon1) / 2.0), 2)
            )
        )
    );
$$ LANGUAGE sql IMMUTABLE STRICT;
