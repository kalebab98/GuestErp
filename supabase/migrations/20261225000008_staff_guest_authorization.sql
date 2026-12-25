-- SECURITY CUTOVER: apply only with a matching tested frontend and a provisioned
-- staff Auth user whose trusted app_metadata.guestcare_staff is boolean true.
-- Existing anonymous clients will stop working. Back up and stage-test first.
BEGIN;

CREATE OR REPLACE FUNCTION guestcare.is_staff()
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce((auth.jwt()->'app_metadata'->>'guestcare_staff') = 'true', false);
$$;

-- Drop permissive policies in the application's schema, then grant only staff access.
DO $$
DECLARE p record; t text;
BEGIN
  FOR p IN SELECT schemaname, tablename, policyname FROM pg_policies WHERE schemaname = 'guestcare' LOOP
    EXECUTE format('DROP POLICY %I ON %I.%I', p.policyname, p.schemaname, p.tablename);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['categories','portal_sessions','requests','assignments','comments','attachments',
      'feedback','feedback_actions','guest_health','notifications','settings'] LOOP
    EXECUTE format('CREATE POLICY staff_only ON guestcare.%I FOR ALL TO authenticated USING (guestcare.is_staff()) WITH CHECK (guestcare.is_staff())', t);
  END LOOP;
  CREATE POLICY staff_history_read ON guestcare.status_history FOR SELECT TO authenticated USING (guestcare.is_staff());
  CREATE POLICY staff_audit_read ON guestcare.audit_logs FOR SELECT TO authenticated USING (guestcare.is_staff());
END;
$$;
REVOKE ALL ON ALL TABLES IN SCHEMA guestcare FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA guestcare FROM anon;
-- Categories contain only public generic service definitions.
GRANT SELECT ON guestcare.categories TO anon, authenticated;
CREATE POLICY public_category_read ON guestcare.categories FOR SELECT TO anon, authenticated USING (is_active);

-- The request audit/health triggers need to write derived rows as the function owner.
ALTER FUNCTION guestcare.handle_request_status_change() SECURITY DEFINER;
ALTER FUNCTION guestcare.handle_request_status_change() SET search_path = '';
ALTER FUNCTION guestcare.trg_recalc_health_on_request() SECURITY DEFINER;
ALTER FUNCTION guestcare.trg_recalc_health_on_request() SET search_path = '';
-- Prevent direct API invocation of internal helpers.
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA guestcare FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION guestcare.is_staff() TO authenticated;
GRANT EXECUTE ON FUNCTION guestcare.create_service_request(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION guestcare.record_feedback_action(jsonb) TO authenticated;

-- Real staff roster: admin provisions users in Auth and inserts roster rows.
CREATE TABLE IF NOT EXISTS guestcare.staff_directory (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL CHECK (length(trim(display_name)) > 0),
  department text NOT NULL CHECK (department IN ('maintenance','housekeeping','reception','management')),
  is_active boolean NOT NULL DEFAULT true
);
ALTER TABLE guestcare.staff_directory ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS staff_directory_read ON guestcare.staff_directory;
CREATE POLICY staff_directory_read ON guestcare.staff_directory FOR SELECT TO authenticated USING (guestcare.is_staff());
REVOKE ALL ON guestcare.staff_directory FROM anon, authenticated;
GRANT SELECT ON guestcare.staff_directory TO authenticated;
GRANT ALL ON guestcare.staff_directory TO service_role;

ALTER TABLE guestcare.requests ADD COLUMN IF NOT EXISTS assignment_notes text;

-- The status actor is derived from trusted Auth claims (not the assignee or
-- browser-supplied staff name). Guest actions are marked by the scoped RPC.
CREATE OR REPLACE FUNCTION guestcare.handle_request_status_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor_type text := 'system'; actor_name text := 'GuestCare System'; actor_id uuid;
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status THEN
    IF current_setting('guestcare.current_actor_type',true)='guest' THEN
      actor_type := 'guest'; actor_name := NEW.guest_name;
    ELSIF guestcare.is_staff() THEN
      actor_type := 'staff'; actor_id := auth.uid();
      SELECT display_name INTO actor_name FROM guestcare.staff_directory WHERE user_id=actor_id;
      actor_name := coalesce(actor_name,auth.jwt()->>'email','Staff Member');
    END IF;
    IF NEW.status='reopened' THEN NEW.reopen_count := OLD.reopen_count+1; END IF;
    IF NEW.status='resolved' THEN NEW.resolved_at := now(); END IF;
    IF NEW.status='closed' THEN NEW.closed_at := now(); END IF;
    NEW.updated_at := now();
    INSERT INTO guestcare.status_history(request_id,from_status,to_status,changed_by_type,
      changed_by_id,changed_by_name,change_reason,metadata)
    VALUES (NEW.id,OLD.status,NEW.status,actor_type,actor_id,actor_name,
      CASE WHEN NEW.status='reopened' THEN NEW.reopen_reason ELSE NEW.resolution_notes END,
      jsonb_build_object('priority',NEW.priority,'reopen_count',NEW.reopen_count));
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION guestcare.handle_request_status_change() FROM PUBLIC,anon,authenticated;

-- Whole-JSON settings are updated with compare-and-set instead of last-writer-wins.
CREATE OR REPLACE FUNCTION guestcare.staff_save_setting(setting_key text, setting_value jsonb,
  expected_exists boolean, expected_value jsonb, setting_description text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF NOT guestcare.is_staff() THEN RAISE EXCEPTION 'Staff access required'; END IF;
  IF expected_exists THEN
    UPDATE guestcare.settings SET value=setting_value,updated_at=now()
      WHERE key=setting_key AND value IS NOT DISTINCT FROM expected_value;
    RETURN FOUND;
  ELSE
    INSERT INTO guestcare.settings(key,value,description)
      VALUES(setting_key,setting_value,setting_description) ON CONFLICT (key) DO NOTHING;
    RETURN FOUND;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION guestcare.staff_save_setting(text,jsonb,boolean,jsonb,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION guestcare.staff_save_setting(text,jsonb,boolean,jsonb,text) TO authenticated;

-- Never expose the session hash or other guests' data. Revalidate the stay in the
-- authoritative directory on every guest operation; a checkout or replacement invalidates the QR.
CREATE OR REPLACE FUNCTION guestcare.require_guest_session(token text)
RETURNS guestcare.portal_sessions LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE s guestcare.portal_sessions;
BEGIN
  IF token IS NULL OR token !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invalid or expired access pass'; END IF;
  SELECT * INTO s FROM guestcare.portal_sessions
  WHERE token_hash = encode(sha256(convert_to(token,'UTF8')),'hex')
    AND revoked_at IS NULL AND check_in_date <= now() AND expires_at > now();
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM guestcare.settings d, jsonb_array_elements(coalesce(d.value->'reservations','[]'::jsonb)) stay
    WHERE d.key = 'building_apartments_stays' AND stay->>'id' = s.reservation_ref
      AND stay->>'stayStatus' = 'checked_in'
      AND (stay->>'checkInDate')::timestamptz <= now()
      AND (stay->>'checkOutDate')::timestamptz > now()
  ) THEN RAISE EXCEPTION 'Invalid or expired access pass'; END IF;
  RETURN s;
END;
$$;

CREATE OR REPLACE FUNCTION guestcare.validate_guest_session(token text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE s guestcare.portal_sessions;
BEGIN
  s := guestcare.require_guest_session(token);
  RETURN to_jsonb(s) - 'token_hash' - 'guest_email' - 'guest_phone' - 'ip_address' - 'user_agent';
END;
$$;

CREATE OR REPLACE FUNCTION guestcare.guest_settings(token text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM guestcare.require_guest_session(token);
  RETURN coalesce((SELECT jsonb_object_agg(key,value) FROM guestcare.settings
    WHERE key IN ('portal_faqs','portal_deliverable_items','portal_presets','portal_providers',
    'wifi_config','contact_info','portal_branding','portal_popular_services','portal_category_overrides')), '{}'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION guestcare.guest_requests(token text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE s guestcare.portal_sessions;
BEGIN
  s := guestcare.require_guest_session(token);
  RETURN jsonb_build_object(
    'requests', coalesce((SELECT jsonb_agg(to_jsonb(r) - 'assignment_notes') FROM guestcare.requests r WHERE r.reservation_ref = s.reservation_ref), '[]'::jsonb),
    'comments', coalesce((SELECT jsonb_agg(to_jsonb(c)) FROM guestcare.comments c JOIN guestcare.requests r ON r.id=c.request_id WHERE r.reservation_ref=s.reservation_ref AND NOT c.is_internal),'[]'::jsonb),
    'history', coalesce((SELECT jsonb_agg(to_jsonb(h) - 'metadata' - 'changed_by_id' - 'change_reason') FROM guestcare.status_history h JOIN guestcare.requests r ON r.id=h.request_id WHERE r.reservation_ref=s.reservation_ref),'[]'::jsonb),
    'categories', coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'code',code)) FROM guestcare.categories),'[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION guestcare.guest_create_request(token text, payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE s guestcare.portal_sessions; c guestcare.categories;
BEGIN
  s := guestcare.require_guest_session(token);
  SELECT * INTO c FROM guestcare.categories WHERE id=(payload->>'category_id')::uuid AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unavailable service category'; END IF;
  IF length(trim(coalesce(payload->>'title',''))) = 0 OR length(coalesce(payload->>'description','')) > 10000 THEN
    RAISE EXCEPTION 'Invalid request details';
  END IF;
  -- The guest never decides the identity, department, or staff assignment.
  RETURN guestcare.create_service_request(payload || jsonb_build_object(
    'reservation_ref',s.reservation_ref,'apartment_ref',s.apartment_ref,'guest_name',s.guest_name,
    'assigned_department',c.default_department,'attachments','[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION guestcare.guest_add_comment(token text, request_id uuid, content text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE s guestcare.portal_sessions; c guestcare.comments;
BEGIN
  s := guestcare.require_guest_session(token);
  IF NOT EXISTS (SELECT 1 FROM guestcare.requests r WHERE r.id=request_id AND r.reservation_ref=s.reservation_ref)
    OR length(trim(coalesce(content,''))) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'Invalid comment'; END IF;
  PERFORM set_config('guestcare.current_actor_type','guest',true);
  INSERT INTO guestcare.comments(request_id,author_type,author_name,content,is_internal)
    VALUES (request_id,'guest',s.guest_name,trim(content),false) RETURNING * INTO c;
  PERFORM set_config('guestcare.current_actor_type','',true);
  RETURN to_jsonb(c);
END;
$$;

CREATE OR REPLACE FUNCTION guestcare.guest_confirm_resolution(token text, request_id uuid, satisfied boolean, reason text, expected_updated_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE s guestcare.portal_sessions; r guestcare.requests;
BEGIN
  s := guestcare.require_guest_session(token);
  PERFORM set_config('guestcare.current_actor_type','guest',true);
  UPDATE guestcare.requests SET
    status=CASE WHEN satisfied THEN 'closed' ELSE 'reopened' END,
    guest_confirmed_at=now(), guest_satisfaction=CASE WHEN satisfied THEN 'satisfied' ELSE 'unsatisfied' END,
    reopen_reason=CASE WHEN satisfied THEN reopen_reason ELSE left(reason,4000) END,
    priority=CASE WHEN satisfied THEN priority ELSE 'urgent' END
  WHERE id=request_id AND reservation_ref=s.reservation_ref AND status='resolved' AND updated_at=expected_updated_at
  RETURNING * INTO r;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request changed or is unavailable. Refresh and try again.'; END IF;
  PERFORM set_config('guestcare.current_actor_type','',true);
  RETURN to_jsonb(r) - 'assignment_notes';
END;
$$;

CREATE OR REPLACE FUNCTION guestcare.guest_submit_feedback(token text, payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE s guestcare.portal_sessions; f guestcare.feedback; anonymous boolean;
BEGIN
  s := guestcare.require_guest_session(token);
  anonymous := coalesce((payload->>'is_anonymous')::boolean,false);
  INSERT INTO guestcare.feedback(reservation_ref, apartment_ref, guest_name, overall_rating, cleanliness_rating,
    staff_rating, comfort_rating, comments, is_anonymous)
  VALUES (s.reservation_ref,s.apartment_ref,CASE WHEN anonymous THEN 'Anonymous Guest' ELSE s.guest_name END,
    (payload->>'overall_rating')::int,(payload->>'cleanliness_rating')::int,(payload->>'staff_rating')::int,
    (payload->>'comfort_rating')::int,left(payload->>'comments',10000),anonymous)
  RETURNING * INTO f;
  RETURN to_jsonb(f);
END;
$$;

-- New functions default to PUBLIC execute; explicitly revoke internal access.
REVOKE ALL ON FUNCTION guestcare.require_guest_session(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION guestcare.validate_guest_session(text), guestcare.guest_settings(text),
  guestcare.guest_requests(text), guestcare.guest_create_request(text,jsonb),
  guestcare.guest_add_comment(text,uuid,text), guestcare.guest_confirm_resolution(text,uuid,boolean,text,timestamptz),
  guestcare.guest_submit_feedback(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION guestcare.validate_guest_session(text), guestcare.guest_settings(text),
  guestcare.guest_requests(text), guestcare.guest_create_request(text,jsonb),
  guestcare.guest_add_comment(text,uuid,text), guestcare.guest_confirm_resolution(text,uuid,boolean,text,timestamptz),
  guestcare.guest_submit_feedback(text,jsonb) TO anon,authenticated;

CREATE OR REPLACE FUNCTION guestcare.audit_assignment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.assigned_department IS DISTINCT FROM OLD.assigned_department
    OR NEW.assigned_staff_id IS DISTINCT FROM OLD.assigned_staff_id
    OR NEW.assignment_notes IS DISTINCT FROM OLD.assignment_notes
    OR (NEW.status='assigned' AND OLD.status IS DISTINCT FROM NEW.status) THEN
    INSERT INTO guestcare.assignments(request_id,department,staff_id,staff_name,assigned_by,notes)
    VALUES (NEW.id,NEW.assigned_department,NEW.assigned_staff_id,NEW.assigned_staff_name,auth.uid(),NEW.assignment_notes);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION guestcare.audit_assignment() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS guestcare_assignment_audit ON guestcare.requests;
CREATE TRIGGER guestcare_assignment_audit AFTER UPDATE ON guestcare.requests FOR EACH ROW
EXECUTE FUNCTION guestcare.audit_assignment();
-- Do not expose staff assignment notes to guests.
CREATE OR REPLACE FUNCTION guestcare.identify_comment_author()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF current_setting('guestcare.current_actor_type',true)='guest' THEN
    NEW.author_type := 'guest'; NEW.author_id := NULL; NEW.is_internal := false;
  ELSIF guestcare.is_staff() THEN
    NEW.author_type := 'staff'; NEW.author_id := auth.uid();
    SELECT display_name INTO NEW.author_name FROM guestcare.staff_directory WHERE user_id=auth.uid();
    NEW.author_name := coalesce(NEW.author_name,auth.jwt()->>'email','Staff Member');
  ELSE RAISE EXCEPTION 'Unauthorized comment'; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION guestcare.identify_comment_author() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS guestcare_comment_identity ON guestcare.comments;
CREATE TRIGGER guestcare_comment_identity BEFORE INSERT ON guestcare.comments
FOR EACH ROW EXECUTE FUNCTION guestcare.identify_comment_author();

CREATE OR REPLACE FUNCTION guestcare.record_feedback_action(payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE a guestcare.feedback_actions; staff_name_value text;
BEGIN
  IF NOT guestcare.is_staff() THEN RAISE EXCEPTION 'Staff access required'; END IF;
  SELECT display_name INTO staff_name_value FROM guestcare.staff_directory WHERE user_id=auth.uid();
  INSERT INTO guestcare.feedback_actions(feedback_id,staff_id,staff_name,action_type,notes)
  VALUES ((payload->>'feedback_id')::uuid,auth.uid(),coalesce(staff_name_value,auth.jwt()->>'email','Staff Member'),
    payload->>'action_type',payload->>'notes') RETURNING * INTO a;
  UPDATE guestcare.feedback SET status='actioned',updated_at=a.created_at WHERE id=a.feedback_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Feedback not found'; END IF;
  RETURN to_jsonb(a);
END;
$$;
REVOKE ALL ON FUNCTION guestcare.record_feedback_action(jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION guestcare.record_feedback_action(jsonb) TO authenticated;

-- A database-triggered in-app feed works across devices. No simulated email dispatch.
ALTER TABLE guestcare.notifications ADD COLUMN IF NOT EXISTS dismissed_at timestamptz;
CREATE OR REPLACE FUNCTION guestcare.create_in_app_notification()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE req guestcare.requests;
BEGIN
  IF TG_TABLE_NAME = 'requests' THEN
    IF TG_OP = 'INSERT' THEN
      INSERT INTO guestcare.notifications(recipient_type,recipient_id,channel,title,message,reference_type,reference_id,status,sent_at)
      VALUES ('department',NEW.assigned_department,'in_app','New service request',NEW.apartment_ref||': '||NEW.title,'request',NEW.id,'sent',now());
    ELSIF NEW.status='reopened' AND OLD.status IS DISTINCT FROM NEW.status THEN
      INSERT INTO guestcare.notifications(recipient_type,recipient_id,channel,title,message,reference_type,reference_id,status,sent_at)
      VALUES ('department',NEW.assigned_department,'in_app','Request reopened',NEW.apartment_ref||': '||NEW.title,'request',NEW.id,'sent',now());
    END IF;
  ELSIF TG_TABLE_NAME='comments' THEN
    IF NEW.author_type='guest' THEN
    SELECT * INTO req FROM guestcare.requests WHERE id=NEW.request_id;
    INSERT INTO guestcare.notifications(recipient_type,recipient_id,channel,title,message,reference_type,reference_id,status,sent_at)
    VALUES ('department',req.assigned_department,'in_app','Guest replied',req.ticket_number||': '||left(NEW.content,120),'request',req.id,'sent',now());
    END IF;
  ELSIF TG_TABLE_NAME='feedback' THEN
    IF NEW.overall_rating<=2 THEN
    INSERT INTO guestcare.notifications(recipient_type,recipient_id,channel,title,message,reference_type,reference_id,status,sent_at)
    VALUES ('staff','reception','in_app','Low guest rating',NEW.apartment_ref||' submitted '||NEW.overall_rating||'/5','feedback',NEW.id,'sent',now());
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION guestcare.create_in_app_notification() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS guestcare_request_notification ON guestcare.requests;
CREATE TRIGGER guestcare_request_notification AFTER INSERT OR UPDATE ON guestcare.requests
FOR EACH ROW EXECUTE FUNCTION guestcare.create_in_app_notification();
DROP TRIGGER IF EXISTS guestcare_comment_notification ON guestcare.comments;
CREATE TRIGGER guestcare_comment_notification AFTER INSERT ON guestcare.comments
FOR EACH ROW EXECUTE FUNCTION guestcare.create_in_app_notification();
DROP TRIGGER IF EXISTS guestcare_feedback_notification ON guestcare.feedback;
CREATE TRIGGER guestcare_feedback_notification AFTER INSERT ON guestcare.feedback
FOR EACH ROW EXECUTE FUNCTION guestcare.create_in_app_notification();

DROP TRIGGER IF EXISTS guestcare_feedback_health ON guestcare.feedback;
CREATE TRIGGER guestcare_feedback_health AFTER INSERT OR UPDATE ON guestcare.feedback
FOR EACH ROW EXECUTE FUNCTION guestcare.trg_recalc_health_on_request();

-- Disable anonymous photo uploads/read until a token-scoped upload endpoint exists.
DROP POLICY IF EXISTS p_storage_guestcare_upload ON storage.objects;
DROP POLICY IF EXISTS p_storage_guestcare_read ON storage.objects;
CREATE POLICY guestcare_staff_storage_read ON storage.objects FOR SELECT TO authenticated
USING (bucket_id='guestcare-attachments' AND guestcare.is_staff());
COMMIT;
