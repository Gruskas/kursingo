-- Multi-language translations for organizer-authored activities.
-- Base activity title/summary/description remain on `activities` in `activities.locale`;
-- additional language versions live in `activity_translations` and are resolved by
-- requested `?locale=` with automatic fallback to the base row.

CREATE TABLE IF NOT EXISTS activity_translations (
    activity_id UUID NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
    locale      TEXT NOT NULL,
    title       TEXT NOT NULL,
    summary     TEXT NOT NULL,
    description TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (activity_id, locale),
    CONSTRAINT activity_translations_locale_valid CHECK (
        locale ~ '^[a-z]{2}(-[a-z]{2})?$'
    ),
    CONSTRAINT activity_translations_title_non_empty CHECK (
        char_length(trim(title)) BETWEEN 1 AND 140
    ),
    CONSTRAINT activity_translations_summary_non_empty CHECK (
        char_length(trim(summary)) BETWEEN 1 AND 280
    ),
    CONSTRAINT activity_translations_description_non_empty CHECK (
        char_length(trim(description)) >= 1
    )
);

CREATE INDEX IF NOT EXISTS idx_activity_translations_locale
    ON activity_translations (locale, activity_id);

DROP TRIGGER IF EXISTS trg_activity_translations_updated_at ON activity_translations;
CREATE TRIGGER trg_activity_translations_updated_at
    BEFORE UPDATE ON activity_translations
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
