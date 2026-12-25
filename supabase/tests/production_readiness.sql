-- Run ONLY on staging after both production-readiness migrations.
-- All QA data is rolled back. This verifies the core guest RPC and access boundaries.
BEGIN;
DO $$
DECLARE
  token_a text := repeat('a',64);
  token_b text := repeat('b',64);
BEGIN
  UPDATE guestcare.settings SET value=jsonb_set(value,'{reservations}',
    coalesce(value->'reservations','[]'::jsonb) || jsonb_build_array(
      jsonb_build_object('id','QA-CUTOVER-A','stayStatus','checked_in','checkInDate',now()-interval '1 day','checkOutDate',now()+interval '1 day'),
      jsonb_build_object('id','QA-CUTOVER-B','stayStatus','checked_in','checkInDate',now()-interval '1 day','checkOutDate',now()+interval '1 day')
    ))
    WHERE key='building_apartments_stays';
  INSERT INTO guestcare.portal_sessions(reservation_ref,apartment_ref,guest_name,token_hash,check_in_date,check_out_date,expires_at)
  VALUES ('QA-CUTOVER-A','QA A','QA Guest A',encode(sha256(convert_to(token_a,'UTF8')),'hex'),now()-interval '1 day',now()+interval '1 day',now()+interval '1 day'),
    ('QA-CUTOVER-B','QA B','QA Guest B',encode(sha256(convert_to(token_b,'UTF8')),'hex'),now()-interval '1 day',now()+interval '1 day',now()+interval '1 day');
END $$;

SET LOCAL ROLE anon;
DO $$
DECLARE token_a text:=repeat('a',64); token_b text:=repeat('b',64); request_id uuid:=gen_random_uuid(); cat uuid;
  result jsonb; blocked boolean;
BEGIN
  -- Anon has no direct access to requests/settings/session tokens.
  blocked := false;
  BEGIN PERFORM 1 FROM guestcare.requests LIMIT 1;
  EXCEPTION WHEN insufficient_privilege THEN blocked:=true; END;
  IF NOT blocked THEN RAISE EXCEPTION 'FAIL: unrestricted direct request access'; END IF;
  blocked := false;
  BEGIN PERFORM 1 FROM guestcare.settings LIMIT 1;
  EXCEPTION WHEN insufficient_privilege THEN blocked:=true; END;
  IF NOT blocked THEN RAISE EXCEPTION 'FAIL: direct settings access'; END IF;
  result := guestcare.validate_guest_session(token_a);
  IF result->>'reservation_ref'<>'QA-CUTOVER-A' OR result ? 'token_hash' THEN
    RAISE EXCEPTION 'FAIL: invalid session response'; END IF;
  SELECT id INTO cat FROM guestcare.categories WHERE code='housekeeping' AND is_active;
  IF cat IS NULL THEN RAISE EXCEPTION 'FAIL: housekeeping category missing'; END IF;
  result := guestcare.guest_create_request(token_a,jsonb_build_object('id',request_id,
    'category_id',cat,'reservation_ref','QA-CUTOVER-B','title','QA test only',
    'description','Rollback-only database test','priority','medium','assigned_department','management',
    'requested_items',jsonb_build_array(jsonb_build_object('name','Test item','quantity',2)),
    'room_access_permission',false));
  IF result->>'reservation_ref'<>'QA-CUTOVER-A' OR result->>'assigned_department'<>'housekeeping' THEN
    RAISE EXCEPTION 'FAIL: guest may spoof reservation or department'; END IF;
  IF result->>'ticket_number' IS NULL OR result->>'room_access_permission'<>'false' THEN
    RAISE EXCEPTION 'FAIL: incomplete request persistence'; END IF;
  result := guestcare.guest_requests(token_b);
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(result->'requests') r WHERE r->>'id'=request_id::text) THEN
    RAISE EXCEPTION 'FAIL: other guest can read request'; END IF;
  blocked := false;
  BEGIN PERFORM guestcare.guest_add_comment(token_b,request_id,'Must be rejected');
  EXCEPTION WHEN OTHERS THEN blocked:=true; END;
  IF NOT blocked THEN RAISE EXCEPTION 'FAIL: other guest can comment'; END IF;
  PERFORM guestcare.guest_add_comment(token_a,request_id,'QA comment');
  PERFORM guestcare.guest_submit_feedback(token_a,jsonb_build_object('overall_rating',4,'is_anonymous',true,'comments','QA feedback'));
  RAISE NOTICE 'PASS: guest access boundaries, request, reply and feedback';
END $$;
RESET ROLE;

-- An ordinary Auth account cannot read private rows or initiate staff actions.
SELECT set_config('request.jwt.claims','{"role":"authenticated","app_metadata":{}}',true);
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  IF EXISTS(SELECT 1 FROM guestcare.requests) OR EXISTS(SELECT 1 FROM guestcare.settings) THEN
    RAISE EXCEPTION 'FAIL: ordinary authenticated user can access staff data'; END IF;
  IF guestcare.is_staff() THEN RAISE EXCEPTION 'FAIL: non-staff account treated as staff'; END IF;
END $$;
RESET ROLE;

-- Use an existing provisioned staff roster row; no new Auth account in this test.
DO $$
DECLARE staff_id uuid;
BEGIN
  SELECT user_id INTO staff_id FROM guestcare.staff_directory WHERE is_active LIMIT 1;
  IF staff_id IS NULL THEN RAISE EXCEPTION 'Provision one test staff roster user before running this test'; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',staff_id,'email','qa-staff@example.test',
    'app_metadata',jsonb_build_object('guestcare_staff',true))::text,true);
END $$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE req guestcare.requests; fb uuid; result jsonb;
BEGIN
  IF NOT guestcare.is_staff() THEN RAISE EXCEPTION 'FAIL: staff claim rejected'; END IF;
  IF NOT guestcare.staff_save_setting('qa-cutover-setting','"first"'::jsonb,false,NULL,'QA setting') THEN
    RAISE EXCEPTION 'FAIL: setting insert'; END IF;
  IF guestcare.staff_save_setting('qa-cutover-setting','"conflicting"'::jsonb,false,NULL,'QA setting') THEN
    RAISE EXCEPTION 'FAIL: setting insert conflict overwritten'; END IF;
  IF NOT guestcare.staff_save_setting('qa-cutover-setting','"second"'::jsonb,true,'"first"'::jsonb,'QA setting') THEN
    RAISE EXCEPTION 'FAIL: setting compare-and-set update'; END IF;
  IF guestcare.staff_save_setting('qa-cutover-setting','"conflicting"'::jsonb,true,'"first"'::jsonb,'QA setting') THEN
    RAISE EXCEPTION 'FAIL: stale setting update overwritten'; END IF;
  SELECT * INTO req FROM guestcare.requests WHERE reservation_ref='QA-CUTOVER-A';
  IF NOT FOUND THEN RAISE EXCEPTION 'FAIL: staff cannot read submitted request'; END IF;
  UPDATE guestcare.requests SET status='assigned',assignment_notes='QA assignment notes',assigned_department='housekeeping' WHERE id=req.id;
  IF NOT EXISTS(SELECT 1 FROM guestcare.assignments WHERE request_id=req.id AND notes='QA assignment notes') THEN
    RAISE EXCEPTION 'FAIL: assignment notes/history missing'; END IF;
  INSERT INTO guestcare.comments(request_id,author_type,author_name,content,is_internal)
  VALUES (req.id,'staff','QA spoofed actor','QA INTERNAL NOTE',true);
  IF NOT EXISTS(SELECT 1 FROM guestcare.comments WHERE request_id=req.id AND content='QA INTERNAL NOTE' AND author_id=auth.uid()) THEN
    RAISE EXCEPTION 'FAIL: comment author not bound to staff identity'; END IF;
  INSERT INTO guestcare.comments(request_id,author_type,author_name,content,is_internal)
  VALUES (req.id,'staff','QA spoofed actor','QA PUBLIC STAFF REPLY',false);
  IF NOT EXISTS(SELECT 1 FROM guestcare.comments WHERE request_id=req.id AND content='QA PUBLIC STAFF REPLY' AND author_id=auth.uid() AND NOT is_internal) THEN
    RAISE EXCEPTION 'FAIL: staff reply was not saved'; END IF;
  UPDATE guestcare.requests SET status='resolved',resolution_notes='QA resolved' WHERE id=req.id;
  IF NOT EXISTS(SELECT 1 FROM guestcare.status_history WHERE request_id=req.id AND to_status='resolved' AND changed_by_id=auth.uid()) THEN
    RAISE EXCEPTION 'FAIL: missing status audit'; END IF;
  SELECT id INTO fb FROM guestcare.feedback WHERE reservation_ref='QA-CUTOVER-A';
  result:=guestcare.record_feedback_action(jsonb_build_object('feedback_id',fb,'action_type','contacted_guest','notes','QA followup'));
  IF NOT EXISTS(SELECT 1 FROM guestcare.feedback WHERE id=fb AND status='actioned') THEN
    RAISE EXCEPTION 'FAIL: feedback action not persisted'; END IF;
  IF NOT EXISTS(SELECT 1 FROM guestcare.notifications WHERE reference_id=req.id) THEN
    RAISE EXCEPTION 'FAIL: notification not generated'; END IF;
  RAISE NOTICE 'PASS: staff RLS, assignments, internal note, audit, feedback action, notifications';
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"anon"}',true);
SET LOCAL ROLE anon;
DO $$
DECLARE token_a text:=repeat('a',64); req jsonb; response jsonb;
BEGIN
  response:=guestcare.guest_requests(token_a);
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(response->'comments') c WHERE c->>'content'='QA INTERNAL NOTE') THEN
    RAISE EXCEPTION 'FAIL: internal note exposed'; END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(response->'comments') c WHERE c->>'content'='QA PUBLIC STAFF REPLY' AND c->>'author_type'='staff' AND c->>'is_internal'='false') THEN
    RAISE EXCEPTION 'FAIL: staff reply not visible to guest'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(guestcare.guest_requests(repeat('b',64))->'comments') c WHERE c->>'content'='QA PUBLIC STAFF REPLY') THEN
    RAISE EXCEPTION 'FAIL: staff reply leaked to another guest'; END IF;
  req := response->'requests'->0;
  IF req ? 'assignment_notes' THEN RAISE EXCEPTION 'FAIL: assignment notes exposed'; END IF;
  response:=guestcare.guest_confirm_resolution(token_a,(req->>'id')::uuid,true,NULL,(req->>'updated_at')::timestamptz);
  IF response->>'status'<>'closed' OR response->>'guest_satisfaction'<>'satisfied' THEN
    RAISE EXCEPTION 'FAIL: guest confirmation not persisted'; END IF;
  RAISE NOTICE 'PASS: public reply visible to correct guest, private notes hidden, guest confirmation persisted';
END $$;
RESET ROLE;
UPDATE guestcare.portal_sessions SET revoked_at=now() WHERE reservation_ref='QA-CUTOVER-A';
SET LOCAL ROLE anon;
DO $$
DECLARE blocked boolean:=false;
BEGIN
  BEGIN PERFORM guestcare.guest_requests(repeat('a',64));
  EXCEPTION WHEN OTHERS THEN blocked:=true; END;
  IF NOT blocked THEN RAISE EXCEPTION 'FAIL: revoked pass is still valid'; END IF;
  RAISE NOTICE 'PASS: revoked pass denied';
END $$;
RESET ROLE;
ROLLBACK;
