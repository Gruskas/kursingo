-- Account management, trusted reviews with organizer replies, and GDPR-safe chat message anonymization.

-- 1. Organizer reply columns on activity_reviews.
ALTER TABLE activity_reviews
    ADD COLUMN IF NOT EXISTS organizer_reply TEXT,
    ADD COLUMN IF NOT EXISTS organizer_replied_at TIMESTAMPTZ;

ALTER TABLE activity_reviews DROP CONSTRAINT IF EXISTS activity_reviews_reply_len;
ALTER TABLE activity_reviews
    ADD CONSTRAINT activity_reviews_reply_len CHECK (
        organizer_reply IS NULL OR char_length(btrim(organizer_reply)) BETWEEN 1 AND 2000
    );

-- 2. Allow soft-deleted chat messages to lose their author reference on account deletion.
ALTER TABLE chat_messages DROP CONSTRAINT IF EXISTS chat_messages_system_author;
ALTER TABLE chat_messages
    ADD CONSTRAINT chat_messages_system_author CHECK (
        (is_system AND author_user_id IS NULL)
        OR (NOT is_system AND (author_user_id IS NOT NULL OR deleted_at IS NOT NULL))
    );
