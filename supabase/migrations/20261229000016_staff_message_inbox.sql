-- Inbox entries are actual conversations, never empty QR device sessions.
-- Keep per-device guest scopes and the existing authorization/return contract.
BEGIN;

CREATE OR REPLACE FUNCTION guestcare.staff_stay_threads()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT guestcare.is_staff() THEN RAISE EXCEPTION 'Staff access required'; END IF;
  RETURN coalesce((
    WITH active AS (SELECT * FROM guestcare.active_message_scopes()),
    history AS (
      SELECT DISTINCT ON (reservation_ref) reservation_ref,apartment_ref,guest_name,content,author_type,created_at
      FROM guestcare.stay_messages ORDER BY reservation_ref,created_at DESC,id DESC
    ), unread AS (
      SELECT reservation_ref,count(*) AS unread_count FROM guestcare.stay_messages
      WHERE author_type='guest' AND staff_read_at IS NULL GROUP BY reservation_ref
    ), threads AS (
      SELECT h.reservation_ref,
        coalesce(a.apartment_ref,h.apartment_ref) AS apartment_ref,
        coalesce(a.guest_name,h.guest_name) AS guest_name,
        a.reservation_ref IS NOT NULL AS active,
        h.content AS last_message,h.author_type AS last_author,h.created_at AS last_at,
        coalesce(u.unread_count,0) AS unread_count
      FROM history h LEFT JOIN active a USING(reservation_ref)
      LEFT JOIN unread u ON u.reservation_ref=h.reservation_ref
      ORDER BY (a.reservation_ref IS NOT NULL) DESC,coalesce(u.unread_count,0) DESC,h.created_at DESC,h.reservation_ref
      LIMIT 200
    ) SELECT jsonb_agg(to_jsonb(t) ORDER BY t.active DESC,t.unread_count DESC,t.last_at DESC,t.reservation_ref) FROM threads t
  ),'[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION guestcare.staff_stay_threads() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION guestcare.staff_stay_threads() TO authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;
