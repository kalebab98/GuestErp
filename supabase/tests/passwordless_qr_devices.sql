-- Rollback-only rehearsal using a synthetic active booking and a vacant room.
BEGIN;
UPDATE guestcare.settings SET value=jsonb_build_object(
  'apartments',jsonb_build_array(jsonb_build_object('unitNumber','1A','name','QR QA'),jsonb_build_object('unitNumber','1B','name','Vacant')),
  'reservations',jsonb_build_array(jsonb_build_object('id','NO-PIN-QA-STAY','apartment',jsonb_build_object('unitNumber','1A','name','QR QA'),
    'primaryGuest',jsonb_build_object('fullName','PRIVATE BOOKING IDENTITY'),'stayStatus','checked_in',
    'checkInDate',now()-interval '1 day','checkOutDate',now()+interval '1 day')))
WHERE key='building_apartments_stays';

DO $$ BEGIN
  IF has_table_privilege('anon','guestcare.qr_guest_devices','SELECT') OR has_table_privilege('authenticated','guestcare.qr_guest_devices','SELECT')
    OR has_table_privilege('anon','guestcare.qr_paused_units','SELECT') OR has_function_privilege('anon','guestcare.staff_set_qr_paused(text,boolean)','EXECUTE')
    OR has_function_privilege('anon','guestcare.active_message_scopes()','EXECUTE')
  THEN RAISE EXCEPTION 'FAIL: private QR controls leaked'; END IF;
END $$;
SELECT set_config('request.jwt.claims','{"role":"anon"}',true);
SET LOCAL ROLE anon;
DO $$
DECLARE a text; b text; res jsonb; req uuid:=gen_random_uuid(); category uuid; photo uuid; denied boolean:=false; i integer;
BEGIN
  IF (guestcare.guest_start_qr_session('1B')->>'ok')::boolean OR (guestcare.guest_start_qr_session('INVALID')->>'ok')::boolean THEN
    RAISE EXCEPTION 'FAIL: vacant or missing room granted access'; END IF;
  a:=guestcare.guest_start_qr_session('1A')->>'token';
  b:=guestcare.guest_start_qr_session('1A')->>'token';
  IF a IS NULL OR b IS NULL OR a=b OR a !~ '^[0-9a-f]{64}$' OR b !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'FAIL: distinct passwordless credentials'; END IF;
  res:=guestcare.validate_guest_session(a);
  IF res->>'reservation_ref' NOT LIKE 'qr-device:%' OR res->>'guest_name' LIKE '%PRIVATE%' OR res ? 'token_hash'
     OR res->>'reservation_ref'=guestcare.validate_guest_session(b)->>'reservation_ref' THEN RAISE EXCEPTION 'FAIL: booking identity or scope leaked'; END IF;
  PERFORM set_config('guestcare.qr_a',a,true); PERFORM set_config('guestcare.qr_b',b,true); PERFORM set_config('guestcare.qr_scope',res->>'reservation_ref',true);
  SELECT id INTO category FROM guestcare.categories WHERE code='maintenance';
  res:=guestcare.guest_create_request(a,jsonb_build_object('id',req,'category_id',category,'title','QA device A repair','description','private request',
    'priority','medium','reservation_ref','NO-PIN-QA-STAY','guest_name','Not trusted','room_access_permission',true,
    'attachments',jsonb_build_array(jsonb_build_object('fileName','qa.jpg','filePath','data:image/jpeg;base64,/9j//9k=','mimeType','image/jpeg'))));
  photo:=(res->'attachments'->0->>'id')::uuid;
  IF res->>'reservation_ref'<>current_setting('guestcare.qr_scope') OR res->>'guest_name'='Not trusted' OR res->>'room_access_permission' IS DISTINCT FROM 'false' OR photo IS NULL THEN RAISE EXCEPTION 'FAIL: request scope or photo'; END IF;
  IF jsonb_array_length(guestcare.guest_requests(a)->'requests')<>1 OR jsonb_array_length(guestcare.guest_requests(b)->'requests')<>0
    OR guestcare.guest_request_photo(b,photo) IS NOT NULL OR guestcare.guest_request_photo(a,photo) IS NULL THEN RAISE EXCEPTION 'FAIL: cross-device requests or photos'; END IF;
  BEGIN PERFORM guestcare.guest_add_comment(b,req,'Cross-device attempt'); EXCEPTION WHEN raise_exception THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL: cross-device comment allowed'; END IF;
  PERFORM guestcare.guest_send_stay_message(a,'Private hello');
  IF jsonb_array_length(guestcare.guest_stay_messages(b))<>0 THEN RAISE EXCEPTION 'FAIL: cross-device direct chat'; END IF;
  FOR i IN 1..29 LOOP PERFORM guestcare.guest_send_stay_message(a,'Throttle test'); END LOOP;
  denied:=false;
  BEGIN PERFORM guestcare.guest_send_stay_message(a,'Excess message'); EXCEPTION WHEN raise_exception THEN denied:=SQLERRM LIKE 'Too many requests%'; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL: device message limit'; END IF;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"authenticated","app_metadata":{}}',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE denied boolean:=false; BEGIN
  BEGIN PERFORM guestcare.staff_set_qr_paused('1A',true); EXCEPTION WHEN raise_exception THEN denied:=SQLERRM='Staff access required'; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL: nonstaff pause allowed'; END IF;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"authenticated","app_metadata":{"guestcare_staff":true}}',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE ref text:=current_setting('guestcare.qr_scope'); BEGIN
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(guestcare.staff_stay_threads()) t WHERE t->>'reservation_ref'=ref AND (t->>'active')::boolean) THEN
    RAISE EXCEPTION 'FAIL: new device thread absent from staff inbox'; END IF;
  PERFORM guestcare.staff_send_stay_message(ref,'Reception reply only to device A');
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"anon"}',true);
SET LOCAL ROLE anon;
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(guestcare.guest_stay_messages(current_setting('guestcare.qr_a'))) m WHERE m->>'content'='Reception reply only to device A')
    OR jsonb_array_length(guestcare.guest_stay_messages(current_setting('guestcare.qr_b')))<>0 THEN RAISE EXCEPTION 'FAIL: staff reply isolation'; END IF;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"authenticated","app_metadata":{"guestcare_staff":true}}',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF guestcare.staff_set_qr_paused('1A',true) IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: pause write'; END IF;
  IF NOT (guestcare.staff_qr_paused_units() ? '1A') THEN RAISE EXCEPTION 'FAIL: pause read'; END IF;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"anon"}',true);
SET LOCAL ROLE anon;
DO $$ DECLARE denied boolean:=false; BEGIN
  IF (guestcare.guest_start_qr_session('1A')->>'ok')::boolean THEN RAISE EXCEPTION 'FAIL: paused QR admitted new device'; END IF;
  BEGIN PERFORM guestcare.validate_guest_session(current_setting('guestcare.qr_a')); EXCEPTION WHEN raise_exception THEN denied:=SQLERRM='Invalid or expired access pass'; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL: paused device retained access'; END IF;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"authenticated","app_metadata":{"guestcare_staff":true}}',true);
SET LOCAL ROLE authenticated;
SELECT guestcare.staff_set_qr_paused('1A',false);
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"anon"}',true);
SET LOCAL ROLE anon;
DO $$ DECLARE t text; denied boolean:=false; BEGIN
  BEGIN PERFORM guestcare.validate_guest_session(current_setting('guestcare.qr_a')); EXCEPTION WHEN raise_exception THEN denied:=SQLERRM='Invalid or expired access pass'; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL: pause-revoked token revived'; END IF;
  t:=guestcare.guest_start_qr_session('1A')->>'token';
  IF t IS NULL OR jsonb_array_length(guestcare.guest_requests(t)->'requests')<>0 THEN RAISE EXCEPTION 'FAIL: resumed QR disclosed old requests'; END IF;
  PERFORM set_config('guestcare.qr_checkout_token',t,true);
END $$;
RESET ROLE;
UPDATE guestcare.settings SET value=jsonb_set(value,'{reservations,0,stayStatus}','"checked_out"') WHERE key='building_apartments_stays';
SET LOCAL ROLE anon;
DO $$ DECLARE denied boolean:=false; BEGIN
  BEGIN PERFORM guestcare.guest_stay_messages(current_setting('guestcare.qr_checkout_token')); EXCEPTION WHEN raise_exception THEN denied:=SQLERRM='Invalid or expired access pass'; END;
  IF NOT denied OR (guestcare.guest_start_qr_session('1A')->>'ok')::boolean THEN RAISE EXCEPTION 'FAIL: checkout invalidation'; END IF;
END $$;
RESET ROLE;
UPDATE guestcare.settings SET value=jsonb_set(jsonb_set(value,'{reservations,0,id}','"NO-PIN-QA-REPLACEMENT"'),'{reservations,0,stayStatus}','"checked_in"') WHERE key='building_apartments_stays';
SET LOCAL ROLE anon;
DO $$ DECLARE t text; denied boolean:=false; i integer; BEGIN
  BEGIN PERFORM guestcare.guest_requests(current_setting('guestcare.qr_checkout_token')); EXCEPTION WHEN raise_exception THEN denied:=SQLERRM='Invalid or expired access pass'; END;
  t:=guestcare.guest_start_qr_session('1A')->>'token';
  IF NOT denied OR t IS NULL OR jsonb_array_length(guestcare.guest_stay_messages(t))<>0 OR jsonb_array_length(guestcare.guest_requests(t)->'requests')<>0
    THEN RAISE EXCEPTION 'FAIL: replacement stay inherited old history'; END IF;
  FOR i IN 1..16 LOOP
    IF NOT (guestcare.guest_start_qr_session('1A')->>'ok')::boolean THEN RAISE EXCEPTION 'FAIL: premature connection throttle'; END IF;
  END LOOP;
  IF (guestcare.guest_start_qr_session('1A')->>'ok')::boolean THEN RAISE EXCEPTION 'FAIL: unit connection throttle'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
