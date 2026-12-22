-- Expand chat threads to support:
--   * activity_general: one general discussion thread per activity
--   * group:            one dedicated chat thread per activity_groups row
--   * direct:           one private 1-on-1 thread per (activity, client user)
--
-- Security notes:
--   * Thread access continues to be derived strictly from chat_thread_members.
--   * Partial unique indexes enforce uniqueness for each thread kind cleanly.

ALTER TABLE chat_threads DROP CONSTRAINT IF EXISTS chat_threads_activity_id_key;

ALTER TABLE chat_threads
    ADD COLUMN thread_type TEXT NOT NULL DEFAULT 'activity_general',
    ADD COLUMN group_id UUID REFERENCES activity_groups(id) ON DELETE CASCADE,
    ADD COLUMN direct_user_id UUID REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE chat_threads
    ADD CONSTRAINT chat_threads_type_valid
        CHECK (thread_type IN ('activity_general', 'group', 'direct')),
    ADD CONSTRAINT chat_threads_shape_valid CHECK (
        (thread_type = 'activity_general' AND group_id IS NULL AND direct_user_id IS NULL)
        OR (thread_type = 'group' AND group_id IS NOT NULL AND direct_user_id IS NULL)
        OR (thread_type = 'direct' AND group_id IS NULL AND direct_user_id IS NOT NULL)
    );

CREATE UNIQUE INDEX idx_chat_threads_activity_general
    ON chat_threads (activity_id)
    WHERE thread_type = 'activity_general';

CREATE UNIQUE INDEX idx_chat_threads_group
    ON chat_threads (group_id)
    WHERE thread_type = 'group';

CREATE UNIQUE INDEX idx_chat_threads_direct
    ON chat_threads (activity_id, direct_user_id)
    WHERE thread_type = 'direct';

CREATE INDEX idx_chat_threads_activity
    ON chat_threads (activity_id);

-- Backfill 1: ensure every existing activity has a general chat thread.
INSERT INTO chat_threads (activity_id, thread_type)
SELECT a.id, 'activity_general'
FROM activities a
ON CONFLICT (activity_id) WHERE thread_type = 'activity_general' DO NOTHING;

INSERT INTO chat_thread_members (thread_id, user_id, role)
SELECT ct.id, op.user_id, 'organizer'
FROM chat_threads ct
INNER JOIN activities a ON a.id = ct.activity_id
INNER JOIN organizer_profiles op ON op.id = a.organizer_id
WHERE ct.thread_type = 'activity_general'
ON CONFLICT (thread_id, user_id) DO UPDATE SET role = 'organizer';

-- Backfill 2: ensure every existing activity group has its own group chat thread.
INSERT INTO chat_threads (activity_id, group_id, thread_type)
SELECT g.activity_id, g.id, 'group'
FROM activity_groups g
ON CONFLICT (group_id) WHERE thread_type = 'group' DO NOTHING;

INSERT INTO chat_thread_members (thread_id, user_id, role)
SELECT ct.id, op.user_id, 'organizer'
FROM chat_threads ct
INNER JOIN activities a ON a.id = ct.activity_id
INNER JOIN organizer_profiles op ON op.id = a.organizer_id
WHERE ct.thread_type = 'group'
ON CONFLICT (thread_id, user_id) DO UPDATE SET role = 'organizer';

-- Backfill 3: enroll existing confirmed/attended booking owners in both general and group chats.
INSERT INTO chat_thread_members (thread_id, user_id, role)
SELECT DISTINCT ct.id, b.user_id, 'member'
FROM bookings b
INNER JOIN chat_threads ct
    ON ct.activity_id = b.activity_id AND ct.thread_type = 'activity_general'
WHERE b.status IN ('confirmed', 'attended')
ON CONFLICT DO NOTHING;

INSERT INTO chat_thread_members (thread_id, user_id, role)
SELECT DISTINCT ct.id, b.user_id, 'member'
FROM bookings b
INNER JOIN chat_threads ct
    ON ct.group_id = b.group_id AND ct.thread_type = 'group'
WHERE b.status IN ('confirmed', 'attended')
ON CONFLICT DO NOTHING;
