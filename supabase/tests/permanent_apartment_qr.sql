-- Rollback-only: no real stays, messages, or ticket sequence writes.
BEGIN;
UPDATE guestcare.settings SET value=jsonb_set(value,'{reservations}',jsonb_build_array(
  jsonb_build_object('id','QR-QA-A','apartment',jsonb_build_object('unitNumber','1A','name','Apartment 1A'),
    'primaryGuest',jsonb_build_object('fullName','QA Guest A'),'stayStatus','checked_in',
    'checkInDate',now()-interval '1 day','checkOutDate',now()+interval '1 day'),
  jsonb_build_object('id','QR-QA-B','apartment',jsonb_build_object('unitNumber','1B','name','Apartment 1B'),
    'primaryGuest',jsonb_build_object('fullName','QA Guest B'),'stayStatus','checked_in',
    'checkInDate',now()-interval '1 day','checkOutDate',now()+interval '1 day')
)) WHERE key='building_apartments_stays';

DO $$ BEGIN
  IF has_table_privilege('anon','guestcare.stay_access_codes','SELECT') OR has_table_privilege('authenticated','guestcare.stay_access_codes','SELECT')
     OR has_function_privilege('anon','guestcare.staff_unit_access_code(text,text,boolean)','EXECUTE')
  THEN RAISE EXCEPTION 'FAIL: public access to stay credentials'; END IF;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"role":"authenticated","app_metadata":{}}',true);
DO $$ DECLARE denied boolean:=false; BEGIN
  BEGIN PERFORM guestcare.staff_unit_access_code('1A','QR-QA-A',false);
  EXCEPTION WHEN raise_exception THEN IF SQLERRM='Staff access required' THEN denied:=true; ELSE RAISE; END IF; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL: nonstaff obtained code'; END IF;
END $$;
SELECT set_config('request.jwt.claims','{"role":"authenticated","app_metadata":{"guestcare_staff":true}}',true);
DO $$ DECLARE a text; b text; denied boolean:=false; BEGIN
  a:=guestcare.staff_unit_access_code('1A','QR-QA-A',false);
  b:=guestcare.staff_unit_access_code('1B','QR-QA-B',false);
  IF a IS NULL OR length(a)<>12 OR b IS NULL OR a=b THEN RAISE EXCEPTION 'FAIL: stay code issuance'; END IF;
  IF a IS DISTINCT FROM guestcare.staff_unit_access_code('1a','QR-QA-A',false) THEN RAISE EXCEPTION 'FAIL: code changed on reload'; END IF;
  IF guestcare.staff_unit_access_code('2A','QR-QA-A',false) IS NOT NULL THEN RAISE EXCEPTION 'FAIL: vacant apartment issued code'; END IF;
  BEGIN PERFORM guestcare.staff_unit_access_code('1A','QR-QA-B',false);
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'Apartment stay changed%' THEN denied:=true; ELSE RAISE; END IF; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL: wrong reservation accepted'; END IF;
  PERFORM set_config('guestcare.qa_a',a,true); PERFORM set_config('guestcare.qa_b',b,true);
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"anon"}',true);
SET LOCAL ROLE anon;
DO $$ DECLARE raw text; wrong text; result jsonb; denied boolean:=false; BEGIN
  raw:=encode(sha256(convert_to('guestcare:permanent-qr:v1:1A:'||current_setting('guestcare.qa_a'),'UTF8')),'hex');
  wrong:=encode(sha256(convert_to('guestcare:permanent-qr:v1:1B:'||current_setting('guestcare.qa_a'),'UTF8')),'hex');
  result:=guestcare.validate_guest_session(raw);
  IF result->>'reservation_ref' <> 'QR-QA-A' OR result->>'guest_name' <> 'QA Guest A' OR result ? 'token_hash'
  THEN RAISE EXCEPTION 'FAIL: wrong stay session'; END IF;
  IF guestcare.guest_settings(raw) ? 'stay_access_codes' THEN RAISE EXCEPTION 'FAIL: code exposed via guest settings'; END IF;
  BEGIN PERFORM guestcare.validate_guest_session(wrong);
  EXCEPTION WHEN raise_exception THEN IF SQLERRM='Invalid or expired access pass' THEN denied:=true; ELSE RAISE; END IF; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL: code worked on a different apartment'; END IF;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"authenticated","app_metadata":{"guestcare_staff":true}}',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE code text; BEGIN
  code:=guestcare.staff_unit_access_code('1A','QR-QA-A',true);
  IF code=current_setting('guestcare.qa_a') THEN RAISE EXCEPTION 'FAIL: reset did not rotate'; END IF;
  PERFORM set_config('guestcare.qa_rotated',code,true);
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"anon"}',true);
SET LOCAL ROLE anon;
DO $$ DECLARE old_token text; new_token text; denied boolean:=false; BEGIN
  old_token:=encode(sha256(convert_to('guestcare:permanent-qr:v1:1A:'||current_setting('guestcare.qa_a'),'UTF8')),'hex');
  new_token:=encode(sha256(convert_to('guestcare:permanent-qr:v1:1A:'||current_setting('guestcare.qa_rotated'),'UTF8')),'hex');
  BEGIN PERFORM guestcare.validate_guest_session(old_token);
  EXCEPTION WHEN raise_exception THEN IF SQLERRM='Invalid or expired access pass' THEN denied:=true; ELSE RAISE; END IF; END;
  IF NOT denied OR guestcare.validate_guest_session(new_token)->>'reservation_ref'<>'QR-QA-A' THEN RAISE EXCEPTION 'FAIL: rotation not enforced'; END IF;
END $$;
RESET ROLE;
UPDATE guestcare.settings SET value=jsonb_set(value,'{reservations,0,stayStatus}','"checked_out"') WHERE key='building_apartments_stays';
SET LOCAL ROLE anon;
DO $$ DECLARE old_token text; denied boolean:=false; BEGIN
  old_token:=encode(sha256(convert_to('guestcare:permanent-qr:v1:1A:'||current_setting('guestcare.qa_rotated'),'UTF8')),'hex');
  BEGIN PERFORM guestcare.validate_guest_session(old_token);
  EXCEPTION WHEN raise_exception THEN IF SQLERRM='Invalid or expired access pass' THEN denied:=true; ELSE RAISE; END IF; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL: checked-out guest retained access'; END IF;
END $$;
RESET ROLE;
UPDATE guestcare.settings SET value=jsonb_set(jsonb_set(jsonb_set(value,'{reservations,0,stayStatus}','"checked_in"'),'{reservations,0,id}','"QR-QA-NEW"'),'{reservations,0,primaryGuest,fullName}','"QA New Guest"') WHERE key='building_apartments_stays';
SELECT set_config('request.jwt.claims','{"role":"authenticated","app_metadata":{"guestcare_staff":true}}',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE code text; BEGIN
  code:=guestcare.staff_unit_access_code('1A','QR-QA-NEW',false);
  IF code IS NULL OR code=current_setting('guestcare.qa_rotated') THEN RAISE EXCEPTION 'FAIL: new stay reused credential'; END IF;
  PERFORM set_config('guestcare.qa_new',code,true);
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"anon"}',true);
SET LOCAL ROLE anon;
DO $$ DECLARE old_token text; new_token text; denied boolean:=false; BEGIN
  old_token:=encode(sha256(convert_to('guestcare:permanent-qr:v1:1A:'||current_setting('guestcare.qa_rotated'),'UTF8')),'hex');
  new_token:=encode(sha256(convert_to('guestcare:permanent-qr:v1:1A:'||current_setting('guestcare.qa_new'),'UTF8')),'hex');
  BEGIN PERFORM guestcare.validate_guest_session(old_token);
  EXCEPTION WHEN raise_exception THEN IF SQLERRM='Invalid or expired access pass' THEN denied:=true; ELSE RAISE; END IF; END;
  IF NOT denied OR guestcare.validate_guest_session(new_token)->>'guest_name'<>'QA New Guest' THEN RAISE EXCEPTION 'FAIL: replacement guest access'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
