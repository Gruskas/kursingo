-- Extended registration and account profile fields:
-- structured name, date of birth, phone, city, and legal/marketing consent timestamps.

ALTER TABLE users
    ADD COLUMN first_name TEXT,
    ADD COLUMN last_name TEXT,
    ADD COLUMN date_of_birth DATE,
    ADD COLUMN phone TEXT,
    ADD COLUMN city TEXT,
    ADD COLUMN terms_accepted_at TIMESTAMPTZ,
    ADD COLUMN marketing_consent_at TIMESTAMPTZ;

ALTER TABLE users
    ADD CONSTRAINT users_first_name_len CHECK (
        first_name IS NULL OR char_length(trim(first_name)) BETWEEN 2 AND 60
    ),
    ADD CONSTRAINT users_last_name_len CHECK (
        last_name IS NULL OR char_length(trim(last_name)) BETWEEN 2 AND 60
    ),
    ADD CONSTRAINT users_date_of_birth_valid CHECK (
        date_of_birth IS NULL OR (date_of_birth >= DATE '1900-01-01' AND date_of_birth <= CURRENT_DATE)
    ),
    ADD CONSTRAINT users_phone_len CHECK (
        phone IS NULL OR char_length(trim(phone)) BETWEEN 6 AND 32
    ),
    ADD CONSTRAINT users_city_len CHECK (
        city IS NULL OR char_length(trim(city)) BETWEEN 2 AND 100
    );
