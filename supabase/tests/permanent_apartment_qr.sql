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
  IF has_table_privilege('anon','guestcare.stay_messages','SELECT') OR has_table_privilege('authenticated','guestcare.stay_messages','INSERT') OR has_function_privilege('anon','guestcare.staff_stay_threads()','EXECUTE') THEN RAISE EXCEPTION 'FAIL: direct messaging grants unsafe'; END IF;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"role":"authenticated","app_metadata":{}}',true);
DO $$ DECLARE denied boolean:=false; BEGIN
  BEGIN PERFORM guestcare.staff_unit_access_code('1A','QR-QA-A',false);
  EXCEPTION WHEN raise_exception THEN IF SQLERRM='Staff access required' THEN denied:=true; ELSE RAISE; END IF; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL: nonstaff obtained code'; END IF;
  denied:=false;
  BEGIN PERFORM guestcare.staff_stay_threads(); EXCEPTION WHEN raise_exception THEN IF SQLERRM='Staff access required' THEN denied:=true; ELSE RAISE; END IF; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL: nonstaff can access inbox'; END IF;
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
  result:=guestcare.guest_send_stay_message(raw,'QA direct guest message');
  IF result->>'reservation_ref'<>'QR-QA-A' OR result->>'author_type'<>'guest' OR result ? 'staff_author_id' THEN RAISE EXCEPTION 'FAIL: guest messaging identity'; END IF;
  wrong:=encode(sha256(convert_to('guestcare:permanent-qr:v1:1B:'||current_setting('guestcare.qa_b'),'UTF8')),'hex');
  IF jsonb_array_length(guestcare.guest_stay_messages(wrong))<>0 THEN RAISE EXCEPTION 'FAIL: other guest saw direct message'; END IF;
  IF jsonb_array_length(guestcare.guest_stay_messages(raw))<>1 THEN RAISE EXCEPTION 'FAIL: guest message not saved'; END IF;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"authenticated","app_metadata":{"guestcare_staff":true}}',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE code text; reply jsonb; BEGIN
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(guestcare.staff_stay_threads()) t WHERE t->>'reservation_ref'='QR-QA-A' AND t->>'unread_count'='1') THEN RAISE EXCEPTION 'FAIL: unread thread not in inbox'; END IF;
  IF jsonb_array_length(guestcare.staff_stay_messages('QR-QA-A'))<>1 THEN RAISE EXCEPTION 'FAIL: staff cannot read direct message'; END IF;
  reply:=guestcare.staff_send_stay_message('QR-QA-A','QA front desk response');
  IF reply->>'author_type'<>'staff' THEN RAISE EXCEPTION 'FAIL: staff response'; END IF;
  PERFORM guestcare.staff_mark_stay_messages_read('QR-QA-A',(reply->>'created_at')::timestamptz);
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(guestcare.staff_stay_threads()) t WHERE t->>'reservation_ref'='QR-QA-A' AND t->>'unread_count'='0') THEN RAISE EXCEPTION 'FAIL: unread mark'; END IF;
  IF NOT guestcare.staff_save_setting('portal_category_overrides','{"housekeeping":{"imageUrl":"https://example.test/housekeeping.jpg"}}'::jsonb,false,NULL,'QA image configuration')
    THEN RAISE EXCEPTION 'FAIL: category photo configuration not saved'; END IF;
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
  IF guestcare.guest_settings(new_token)->'portal_category_overrides'->'housekeeping'->>'imageUrl'<>'https://example.test/housekeeping.jpg' THEN RAISE EXCEPTION 'FAIL: configured picture not exposed'; END IF;
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(guestcare.guest_stay_messages(new_token)) m WHERE m->>'content'='QA front desk response' AND NOT(m ? 'staff_read_at') AND NOT(m ? 'staff_author_id')) THEN RAISE EXCEPTION 'FAIL: direct response not visible'; END IF;
END $$;
RESET ROLE;
UPDATE guestcare.settings SET value=jsonb_set(value,'{reservations,0,stayStatus}','"checked_out"') WHERE key='building_apartments_stays';
SET LOCAL ROLE anon;
DO $$ DECLARE old_token text; denied boolean:=false; BEGIN
  old_token:=encode(sha256(convert_to('guestcare:permanent-qr:v1:1A:'||current_setting('guestcare.qa_rotated'),'UTF8')),'hex');
  BEGIN PERFORM guestcare.guest_stay_messages(old_token);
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
  IF jsonb_array_length(guestcare.guest_stay_messages(new_token))<>0 THEN RAISE EXCEPTION 'FAIL: old stay conversation exposed to replacement'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
