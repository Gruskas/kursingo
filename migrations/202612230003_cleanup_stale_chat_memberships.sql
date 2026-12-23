-- Remove stale non-organizer chat memberships for users who no longer have an
-- active ('confirmed' or 'attended') booking in the corresponding group or activity.

DELETE FROM chat_thread_members m
USING chat_threads t
WHERE m.thread_id = t.id
  AND t.thread_type = 'group'
  AND m.role = 'member'
  AND NOT EXISTS (
      SELECT 1
      FROM bookings b
      WHERE b.group_id = t.group_id
        AND b.user_id = m.user_id
        AND b.status IN ('confirmed', 'attended')
  );

DELETE FROM chat_thread_members m
USING chat_threads t
WHERE m.thread_id = t.id
  AND t.thread_type = 'activity_general'
  AND m.role = 'member'
  AND NOT EXISTS (
      SELECT 1
      FROM bookings b
      WHERE b.activity_id = t.activity_id
        AND b.user_id = m.user_id
        AND b.status IN ('confirmed', 'attended')
  );
