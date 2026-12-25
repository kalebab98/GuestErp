-- Additive: independent front-desk conversations, scoped to the reservation,
-- not the apartment. The existing request messaging and QR flows are unchanged.
BEGIN;

CREATE TABLE IF NOT EXISTS guestcare.stay_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_ref text NOT NULL,
  apartment_ref text NOT NULL,
  guest_name text NOT NULL,
  author_type text NOT NULL CHECK (author_type IN ('guest','staff')),
  author_name text NOT NULL,
  staff_author_id uuid,
  content text NOT NULL CHECK (length(trim(content)) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  staff_read_at timestamptz
);
CREATE INDEX IF NOT EXISTS stay_messages_thread_idx ON guestcare.stay_messages(reservation_ref,created_at DESC,id);
CREATE INDEX IF NOT EXISTS stay_messages_unread_idx ON guestcare.stay_messages(reservation_ref) WHERE author_type='guest' AND staff_read_at IS NULL;
ALTER TABLE guestcare.stay_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON guestcare.stay_messages FROM PUBLIC,anon,authenticated;
GRANT ALL ON guestcare.stay_messages TO service_role;

-- Never reveal internal staff identifiers or read markers to guests.
CREATE OR REPLACE FUNCTION guestcare.guest_stay_messages(token text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE s guestcare.portal_sessions;
BEGIN
  s:=guestcare.require_guest_session(token);
  RETURN coalesce((SELECT jsonb_agg(to_jsonb(m) - 'staff_author_id' - 'staff_read_at' ORDER BY m.created_at,m.id)
    FROM (SELECT * FROM guestcare.stay_messages x WHERE x.reservation_ref=s.reservation_ref
          ORDER BY x.created_at DESC,x.id DESC LIMIT 300) m),'[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION guestcare.guest_send_stay_message(token text,message_text text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s guestcare.portal_sessions; m guestcare.stay_messages;
BEGIN
  PERFORM 1 FROM guestcare.settings WHERE key='building_apartments_stays' FOR SHARE;
  s:=guestcare.require_guest_session(token);
  IF length(trim(coalesce(message_text,''))) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'Enter a message of 1 to 4000 characters'; END IF;
  INSERT INTO guestcare.stay_messages(reservation_ref,apartment_ref,guest_name,author_type,author_name,content)
    VALUES(s.reservation_ref,s.apartment_ref,s.guest_name,'guest',s.guest_name,trim(message_text)) RETURNING * INTO m;
  RETURN to_jsonb(m) - 'staff_author_id' - 'staff_read_at';
END $$;

-- Include all current stays (so reception can initiate a conversation) plus
-- previous conversations for reference. Historic stays cannot receive replies.
CREATE OR REPLACE FUNCTION guestcare.staff_stay_threads()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT guestcare.is_staff() THEN RAISE EXCEPTION 'Staff access required'; END IF;
  RETURN coalesce((
    WITH active AS (
      SELECT r->>'id' AS reservation_ref,
        upper(r->'apartment'->>'unitNumber') || ' - ' || coalesce(r->'apartment'->>'name','Apartment') AS apartment_ref,
        coalesce(nullif(r->'primaryGuest'->>'fullName',''),'Guest') AS guest_name
      FROM guestcare.settings d CROSS JOIN LATERAL jsonb_array_elements(coalesce(d.value->'reservations','[]'::jsonb)) r
      WHERE d.key='building_apartments_stays' AND r->>'stayStatus'='checked_in'
        AND (r->>'checkInDate')::timestamptz<=now() AND (r->>'checkOutDate')::timestamptz>now()
    ), history AS (
      SELECT DISTINCT ON (reservation_ref) reservation_ref,apartment_ref,guest_name,content,author_type,created_at
      FROM guestcare.stay_messages ORDER BY reservation_ref,created_at DESC,id DESC
    ), unread AS (
      SELECT reservation_ref,count(*) AS unread_count FROM guestcare.stay_messages
      WHERE author_type='guest' AND staff_read_at IS NULL GROUP BY reservation_ref
    ), threads AS (
      SELECT coalesce(a.reservation_ref,h.reservation_ref) AS reservation_ref,
        coalesce(a.apartment_ref,h.apartment_ref) AS apartment_ref,
        coalesce(a.guest_name,h.guest_name) AS guest_name, a.reservation_ref IS NOT NULL AS active,
        h.content AS last_message,h.author_type AS last_author,h.created_at AS last_at,
        coalesce(u.unread_count,0) AS unread_count
      FROM active a FULL JOIN history h USING(reservation_ref)
      LEFT JOIN unread u ON u.reservation_ref=coalesce(a.reservation_ref,h.reservation_ref)
      ORDER BY (a.reservation_ref IS NOT NULL) DESC,coalesce(u.unread_count,0) DESC,h.created_at DESC NULLS LAST
      LIMIT 200
    ) SELECT jsonb_agg(to_jsonb(t) ORDER BY t.active DESC,t.unread_count DESC,t.last_at DESC NULLS LAST) FROM threads t
  ),'[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION guestcare.staff_stay_messages(stay_ref text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT guestcare.is_staff() THEN RAISE EXCEPTION 'Staff access required'; END IF;
  RETURN coalesce((SELECT jsonb_agg(to_jsonb(m) - 'staff_author_id' ORDER BY m.created_at,m.id)
    FROM (SELECT * FROM guestcare.stay_messages x WHERE x.reservation_ref=stay_ref ORDER BY x.created_at DESC,x.id DESC LIMIT 300) m),'[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION guestcare.staff_mark_stay_messages_read(stay_ref text,through_at timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT guestcare.is_staff() THEN RAISE EXCEPTION 'Staff access required'; END IF;
  UPDATE guestcare.stay_messages SET staff_read_at=now()
  WHERE reservation_ref=stay_ref AND author_type='guest' AND staff_read_at IS NULL AND created_at<=through_at;
END $$;

CREATE OR REPLACE FUNCTION guestcare.staff_send_stay_message(stay_ref text,message_text text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb; r jsonb; m guestcare.stay_messages; staff_name text;
BEGIN
  IF NOT guestcare.is_staff() THEN RAISE EXCEPTION 'Staff access required'; END IF;
  IF length(trim(coalesce(message_text,''))) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'Enter a message of 1 to 4000 characters'; END IF;
  SELECT value INTO d FROM guestcare.settings WHERE key='building_apartments_stays' FOR SHARE;
  SELECT stay INTO r FROM jsonb_array_elements(coalesce(d->'reservations','[]'::jsonb)) stay
  WHERE stay->>'id'=stay_ref AND stay->>'stayStatus'='checked_in'
    AND (stay->>'checkInDate')::timestamptz<=now() AND (stay->>'checkOutDate')::timestamptz>now();
  IF NOT FOUND THEN RAISE EXCEPTION 'This stay is no longer active. Refresh the inbox.'; END IF;
  SELECT display_name INTO staff_name FROM guestcare.staff_directory WHERE user_id=auth.uid();
  INSERT INTO guestcare.stay_messages(reservation_ref,apartment_ref,guest_name,author_type,author_name,staff_author_id,content)
  VALUES(stay_ref,upper(r->'apartment'->>'unitNumber')||' - '||coalesce(r->'apartment'->>'name','Apartment'),
    coalesce(nullif(r->'primaryGuest'->>'fullName',''),'Guest'),'staff',coalesce(staff_name,'Front Desk'),auth.uid(),trim(message_text))
  RETURNING * INTO m;
  RETURN to_jsonb(m) - 'staff_author_id';
END $$;

REVOKE ALL ON FUNCTION guestcare.guest_stay_messages(text),guestcare.guest_send_stay_message(text,text),
  guestcare.staff_stay_threads(),guestcare.staff_stay_messages(text),guestcare.staff_send_stay_message(text,text),
  guestcare.staff_mark_stay_messages_read(text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION guestcare.guest_stay_messages(text),guestcare.guest_send_stay_message(text,text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION guestcare.staff_stay_threads(),guestcare.staff_stay_messages(text),guestcare.staff_send_stay_message(text,text),
  guestcare.staff_mark_stay_messages_read(text,timestamptz) TO authenticated;

-- Only public category artwork belongs here, never guest documents or photos.
-- Public delivery makes artwork available without exposing the private attachment bucket.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES ('guestcare-category-images','guestcare-category-images',true,2097152,ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT(id) DO NOTHING;
DROP POLICY IF EXISTS guestcare_category_image_upload ON storage.objects;
CREATE POLICY guestcare_category_image_upload ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id='guestcare-category-images' AND guestcare.is_staff());
DROP POLICY IF EXISTS guestcare_category_image_staff_read ON storage.objects;
CREATE POLICY guestcare_category_image_staff_read ON storage.objects FOR SELECT TO authenticated
USING (bucket_id='guestcare-category-images' AND guestcare.is_staff());
NOTIFY pgrst,'reload schema';
COMMIT;
