-- Local rollback-only regression: scanning never creates an inbox entry.
BEGIN;
UPDATE guestcare.settings SET value=jsonb_build_object(
  'apartments',jsonb_build_array(jsonb_build_object('unitNumber','1A','name','QA')),
  'reservations',jsonb_build_array(jsonb_build_object('id','INBOX-QA-STAY','apartment',jsonb_build_object('unitNumber','1A','name','QA'),
    'primaryGuest',jsonb_build_object('fullName','QA'),'stayStatus','checked_in',
    'checkInDate',now()-interval '1 day','checkOutDate',now()+interval '1 day')))
WHERE key='building_apartments_stays';

SELECT set_config('request.jwt.claims','{"role":"anon"}',true);
SET LOCAL ROLE anon;
DO $$ DECLARE a text; b text; BEGIN
  a:=guestcare.guest_start_qr_session('1A')->>'token';
  b:=guestcare.guest_start_qr_session('1A')->>'token';
  IF a IS NULL OR b IS NULL OR a=b THEN RAISE EXCEPTION 'FAIL: distinct devices'; END IF;
  PERFORM set_config('guestcare.inbox_a',a,true);
  PERFORM set_config('guestcare.inbox_b',b,true);
  PERFORM set_config('guestcare.inbox_ref_a',guestcare.validate_guest_session(a)->>'reservation_ref',true);
  PERFORM set_config('guestcare.inbox_ref_b',guestcare.validate_guest_session(b)->>'reservation_ref',true);
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"authenticated","app_metadata":{"guestcare_staff":true}}',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(guestcare.staff_stay_threads()) t WHERE t->>'reservation_ref' IN (current_setting('guestcare.inbox_ref_a'),current_setting('guestcare.inbox_ref_b'))) THEN
    RAISE EXCEPTION 'FAIL: empty sessions appeared in inbox';
  END IF;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"anon"}',true);
SET LOCAL ROLE anon;
SELECT guestcare.guest_send_stay_message(current_setting('guestcare.inbox_a'),'Inbox QA first message');
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"authenticated","app_metadata":{"guestcare_staff":true}}',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE rows jsonb:=guestcare.staff_stay_threads(); BEGIN
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(rows) t WHERE t->>'reservation_ref'=current_setting('guestcare.inbox_ref_a') AND (t->>'unread_count')::int=1 AND (t->>'active')::boolean)
  OR EXISTS(SELECT 1 FROM jsonb_array_elements(rows) t WHERE t->>'reservation_ref'=current_setting('guestcare.inbox_ref_b'))
  THEN RAISE EXCEPTION 'FAIL: inbox message/empty filter or unread count'; END IF;
  PERFORM guestcare.staff_send_stay_message(current_setting('guestcare.inbox_ref_a'),'Inbox QA targeted reply');
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"anon"}',true);
SET LOCAL ROLE anon;
DO $$ BEGIN
  IF jsonb_array_length(guestcare.guest_stay_messages(current_setting('guestcare.inbox_a')))<>2
  OR jsonb_array_length(guestcare.guest_stay_messages(current_setting('guestcare.inbox_b')))<>0
  THEN RAISE EXCEPTION 'FAIL: reply crossed devices'; END IF;
  PERFORM guestcare.guest_send_stay_message(current_setting('guestcare.inbox_b'),'Second device conversation');
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"authenticated","app_metadata":{}}',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE denied boolean:=false; BEGIN
  BEGIN PERFORM guestcare.staff_stay_threads(); EXCEPTION WHEN raise_exception THEN denied:=SQLERRM='Staff access required'; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL: nonstaff access'; END IF;
END $$;
RESET ROLE;
UPDATE guestcare.settings SET value=jsonb_set(value,'{reservations,0,stayStatus}','"checked_out"') WHERE key='building_apartments_stays';
SELECT set_config('request.jwt.claims','{"role":"authenticated","app_metadata":{"guestcare_staff":true}}',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF (SELECT count(*) FROM jsonb_array_elements(guestcare.staff_stay_threads()) t WHERE t->>'reservation_ref' IN (current_setting('guestcare.inbox_ref_a'),current_setting('guestcare.inbox_ref_b')) AND NOT (t->>'active')::boolean)<>2 THEN
    RAISE EXCEPTION 'FAIL: archived conversations not retained';
  END IF;
END $$;
RESET ROLE;
ROLLBACK;
