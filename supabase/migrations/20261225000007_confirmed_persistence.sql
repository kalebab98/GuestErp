-- Stage alongside production-readiness frontend. Review against a staging database.
-- This migration adds data fields and atomic writes; it does NOT replace migration 06's
-- permissive authorization. Do not deploy to real guests until access is hardened.
BEGIN;

ALTER TABLE guestcare.requests
  ADD COLUMN IF NOT EXISTS subcategory_id text,
  ADD COLUMN IF NOT EXISTS subcategory_name text,
  ADD COLUMN IF NOT EXISTS requested_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS preferred_time_window text,
  ADD COLUMN IF NOT EXISTS room_access_permission boolean;

-- The project's 16 physical unit identifiers are organizational metadata.
-- Never seed guest names, contact details, or reservations; preserve existing records.
INSERT INTO guestcare.settings(key,value,description)
SELECT 'building_apartments_stays', jsonb_build_object('apartments',jsonb_agg(
  jsonb_build_object('id','apt-'||floor||lower(side),'unitNumber',floor||side,
  'name','Apartment '||floor||side,'building','Main Residence','floor',floor,
  'type',CASE WHEN floor=8 THEN 'penthouse' WHEN (floor%2=0 AND side='A') OR (floor%2=1 AND side='B') THEN 'two_bedroom' ELSE 'one_bedroom' END,'features','[]'::jsonb) ORDER BY floor,side),'reservations','[]'::jsonb),
  'Apartment directory (verify physical unit details before launch)'
FROM generate_series(1,8) floor CROSS JOIN unnest(ARRAY['A','B']) side
ON CONFLICT (key) DO NOTHING;

-- The server generates each ticket. Lock the sequence allocation via nextval, and
-- skip any legacy ticket numbers created by a client.
CREATE OR REPLACE FUNCTION guestcare.generate_ticket_number()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  prefix text := 'GC-' || to_char(now() AT TIME ZONE 'Africa/Addis_Ababa', 'YYYYMMDD') || '-';
  suffix text;
BEGIN
  IF NEW.ticket_number IS NULL OR NEW.ticket_number = '' THEN
    LOOP
      suffix := nextval('guestcare.ticket_seq')::text;
      NEW.ticket_number := prefix || lpad(suffix, greatest(4, length(suffix)), '0');
      EXIT WHEN NOT EXISTS (SELECT 1 FROM guestcare.requests WHERE ticket_number = NEW.ticket_number);
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;

-- Security invoker intentionally preserves the caller's existing RLS permissions.
-- The entire request, attachment metadata and initial history succeed or fail together.
CREATE OR REPLACE FUNCTION guestcare.create_service_request(payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  r guestcare.requests;
  attachment jsonb;
BEGIN
  INSERT INTO guestcare.requests(
    id, ticket_number, reservation_ref, apartment_ref, guest_name,
    category_id, title, description, priority, assigned_department, subcategory_id,
    subcategory_name, requested_items, preferred_time_window, room_access_permission
  ) VALUES (
    (payload->>'id')::uuid, '', payload->>'reservation_ref', payload->>'apartment_ref',
    payload->>'guest_name', (payload->>'category_id')::uuid, payload->>'title',
    payload->>'description', payload->>'priority', payload->>'assigned_department',
    payload->>'subcategory_id', payload->>'subcategory_name',
    coalesce(payload->'requested_items', '[]'::jsonb),
    payload->>'preferred_time_window', (payload->>'room_access_permission')::boolean
  ) RETURNING * INTO r;

  FOR attachment IN SELECT value FROM jsonb_array_elements(coalesce(payload->'attachments', '[]'::jsonb))
  LOOP
    INSERT INTO guestcare.attachments (request_id, file_name, file_path, file_size, mime_type, uploaded_by)
    VALUES (r.id, attachment->>'fileName', attachment->>'filePath',
      (attachment->>'fileSize')::integer, attachment->>'mimeType', 'guest');
  END LOOP;
  INSERT INTO guestcare.status_history(request_id, to_status, changed_by_type, changed_by_name, change_reason)
  VALUES (r.id, 'new', 'guest', r.guest_name, 'Initial guest submission');
  RETURN to_jsonb(r);
END;
$$;

CREATE OR REPLACE FUNCTION guestcare.record_feedback_action(payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  action guestcare.feedback_actions;
BEGIN
  INSERT INTO guestcare.feedback_actions(feedback_id, staff_name, action_type, notes)
  VALUES ((payload->>'feedback_id')::uuid, payload->>'staff_name', payload->>'action_type', payload->>'notes')
  RETURNING * INTO action;
  UPDATE guestcare.feedback SET status = 'actioned', updated_at = action.created_at
    WHERE id = action.feedback_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Feedback could not be updated'; END IF;
  RETURN to_jsonb(action);
END;
$$;

REVOKE ALL ON FUNCTION guestcare.create_service_request(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION guestcare.record_feedback_action(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION guestcare.create_service_request(jsonb) TO anon, authenticated;
-- Existing frontend has no actual staff auth. Allowing anon here is temporary,
-- and MUST be removed during auth cutover.
GRANT EXECUTE ON FUNCTION guestcare.record_feedback_action(jsonb) TO anon, authenticated;

DO $$
DECLARE t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY['feedback', 'feedback_actions', 'status_history', 'attachments', 'guest_health', 'categories'] LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_publication_tables
          WHERE pubname = 'supabase_realtime' AND schemaname = 'guestcare' AND tablename = t) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE guestcare.%I', t);
      END IF;
    END LOOP;
  END IF;
END;
$$;
COMMIT;
