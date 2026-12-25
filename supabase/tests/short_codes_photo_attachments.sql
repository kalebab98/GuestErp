-- Isolated, rollback-only functional/security regression test.
BEGIN;
UPDATE guestcare.settings SET value=jsonb_set(value,'{reservations}',jsonb_build_array(
  jsonb_build_object('id','PIN-QA-A','apartment',jsonb_build_object('unitNumber','1A','name','Apartment 1A'),
    'primaryGuest',jsonb_build_object('fullName','PIN QA A'),'stayStatus','checked_in','checkInDate',now()-interval '1 day','checkOutDate',now()+interval '1 day'),
  jsonb_build_object('id','PIN-QA-B','apartment',jsonb_build_object('unitNumber','1B','name','Apartment 1B'),
    'primaryGuest',jsonb_build_object('fullName','PIN QA B'),'stayStatus','checked_in','checkInDate',now()-interval '1 day','checkOutDate',now()+interval '1 day')
)) WHERE key='building_apartments_stays';
DO $$ BEGIN
  IF has_table_privilege('anon','guestcare.short_stay_codes','SELECT') OR has_table_privilege('authenticated','guestcare.short_stay_codes','SELECT')
    OR has_table_privilege('anon','guestcare.request_photo_payloads','SELECT') OR has_table_privilege('authenticated','guestcare.request_photo_payloads','SELECT')
    OR has_function_privilege('anon','guestcare.staff_request_photo(uuid)','EXECUTE')
  THEN RAISE EXCEPTION 'FAIL: public access to PINs or private photos'; END IF;
END $$;
SELECT set_config('request.jwt.claims','{"role":"authenticated","app_metadata":{"guestcare_staff":true}}',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE a text;b text; BEGIN
  a:=guestcare.staff_unit_short_access_code('1A','PIN-QA-A',false);
  b:=guestcare.staff_unit_short_access_code('1B','PIN-QA-B',false);
  IF a IS NULL OR b IS NULL OR a !~ '^[0-9]{4}$' OR a=b THEN RAISE EXCEPTION 'FAIL: four-digit code issuance'; END IF;
  IF a<>guestcare.staff_unit_short_access_code('1a','PIN-QA-A',false) THEN RAISE EXCEPTION 'FAIL: code changed on reload'; END IF;
  PERFORM set_config('guestcare.pin_a',a,true);PERFORM set_config('guestcare.pin_b',b,true);
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"anon"}',true);
SET LOCAL ROLE anon;
DO $$ DECLARE a text:=current_setting('guestcare.pin_a'); b text:=current_setting('guestcare.pin_b'); t text; t2 text; res jsonb; i integer; BEGIN
  res:=guestcare.guest_exchange_short_code('1A',a);
  IF NOT (res->>'ok')::boolean THEN RAISE EXCEPTION 'FAIL: correct PIN not accepted'; END IF;
  t:=res->>'token';t2:=guestcare.guest_exchange_short_code('1A',a)->>'token';
  IF t !~ '^[0-9a-f]{64}$' OR t=t2 OR guestcare.validate_guest_session(t)->>'reservation_ref'<>'PIN-QA-A' THEN RAISE EXCEPTION 'FAIL: independent session token'; END IF;
  PERFORM set_config('guestcare.pin_old_token',t,true);
  FOR i IN 1..5 LOOP
    IF (guestcare.guest_exchange_short_code('1A',b)->>'ok')::boolean THEN RAISE EXCEPTION 'FAIL: other apartment PIN accepted'; END IF;
  END LOOP;
  IF (guestcare.guest_exchange_short_code('1A',a)->>'ok')::boolean THEN RAISE EXCEPTION 'FAIL: locked PIN still accepted'; END IF;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"authenticated","app_metadata":{"guestcare_staff":true}}',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE a text; BEGIN
  a:=guestcare.staff_unit_short_access_code('1A','PIN-QA-A',true);
  IF a=current_setting('guestcare.pin_a') THEN RAISE EXCEPTION 'FAIL: reset did not rotate PIN'; END IF;
  PERFORM set_config('guestcare.pin_new',a,true);
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"anon"}',true);
SET LOCAL ROLE anon;
DO $$ DECLARE token_a text;token_b text; c uuid; rid uuid:=gen_random_uuid(); result jsonb; photo uuid; uri text:='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAKAAoDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDhqKKKs+RP/9k='; denied boolean:=false;
BEGIN
  BEGIN PERFORM guestcare.validate_guest_session(current_setting('guestcare.pin_old_token'));
  EXCEPTION WHEN raise_exception THEN IF SQLERRM='Invalid or expired access pass' THEN denied:=true; ELSE RAISE; END IF; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL: reset did not revoke session'; END IF;
  token_a:=guestcare.guest_exchange_short_code('1A',current_setting('guestcare.pin_new'))->>'token';
  token_b:=guestcare.guest_exchange_short_code('1B',current_setting('guestcare.pin_b'))->>'token';
  SELECT id INTO c FROM guestcare.categories WHERE code='maintenance';
  result:=guestcare.guest_create_request(token_a,jsonb_build_object('id',rid,'category_id',c,'title','QA maintenance photo','description','Photo attached','priority','medium','attachments',jsonb_build_array(jsonb_build_object('fileName','test.jpg','filePath',uri,'mimeType','image/jpeg'))));
  photo:=(result->'attachments'->0->>'id')::uuid;
  IF photo IS NULL OR result->'attachments'->0->>'file_path' NOT LIKE 'db-photo:%' THEN RAISE EXCEPTION 'FAIL: attachment metadata not persisted'; END IF;
  IF guestcare.guest_request_photo(token_a,photo) IS DISTINCT FROM uri THEN RAISE EXCEPTION 'FAIL: guest photo not retrievable'; END IF;
  IF guestcare.guest_request_photo(token_b,photo) IS NOT NULL THEN RAISE EXCEPTION 'FAIL: cross-apartment photo leak'; END IF;
  IF jsonb_array_length(guestcare.guest_requests(token_a)->'attachments')<>1 OR jsonb_array_length(guestcare.guest_requests(token_b)->'attachments')<>0 THEN RAISE EXCEPTION 'FAIL: attachment metadata isolation'; END IF;
  denied:=false;
  BEGIN
    PERFORM guestcare.guest_create_request(token_a,jsonb_build_object('id',gen_random_uuid(),'category_id',c,'title','Bad QA photo','description','', 'priority','medium',
      'attachments',jsonb_build_array(jsonb_build_object('fileName','bad.jpg','filePath','data:image/jpeg;base64,AAAA','mimeType','image/jpeg'))));
  EXCEPTION WHEN raise_exception THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL: malformed image accepted'; END IF;
  PERFORM set_config('guestcare.pin_photo',photo::text,true);PERFORM set_config('guestcare.pin_uri',uri,true);
  PERFORM set_config('guestcare.pin_current_token',token_a,true);
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"authenticated","app_metadata":{}}',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE denied boolean:=false; BEGIN
  BEGIN PERFORM guestcare.staff_request_photo(current_setting('guestcare.pin_photo')::uuid); EXCEPTION WHEN raise_exception THEN IF SQLERRM='Staff access required' THEN denied:=true; ELSE RAISE; END IF; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL: ordinary authenticated user accessed photo'; END IF;
END $$;
SELECT set_config('request.jwt.claims','{"role":"authenticated","app_metadata":{"guestcare_staff":true}}',true);
DO $$ BEGIN
  IF guestcare.staff_request_photo(current_setting('guestcare.pin_photo')::uuid) IS DISTINCT FROM current_setting('guestcare.pin_uri') THEN RAISE EXCEPTION 'FAIL: staff photo read'; END IF;
END $$;
RESET ROLE;
UPDATE guestcare.settings SET value=jsonb_set(jsonb_set(value,'{reservations,0,id}','"PIN-QA-NEW"'),'{reservations,0,primaryGuest,fullName}','"Replacement Guest"') WHERE key='building_apartments_stays';
SET LOCAL ROLE authenticated;
DO $$ DECLARE new_pin text; BEGIN
  new_pin:=guestcare.staff_unit_short_access_code('1A','PIN-QA-NEW',false);
  IF new_pin IS NULL OR new_pin=current_setting('guestcare.pin_new') THEN RAISE EXCEPTION 'FAIL: replacement reused previous PIN'; END IF;
  PERFORM set_config('guestcare.replacement_pin',new_pin,true);
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"anon"}',true);
SET LOCAL ROLE anon;
DO $$ DECLARE t text;denied boolean:=false; BEGIN
  BEGIN PERFORM guestcare.guest_request_photo(current_setting('guestcare.pin_current_token'),current_setting('guestcare.pin_photo')::uuid);
  EXCEPTION WHEN raise_exception THEN IF SQLERRM='Invalid or expired access pass' THEN denied:=true; ELSE RAISE; END IF; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL: previous guest retained photo access'; END IF;
  t:=guestcare.guest_exchange_short_code('1A',current_setting('guestcare.replacement_pin'))->>'token';
  IF t IS NULL OR guestcare.guest_request_photo(t,current_setting('guestcare.pin_photo')::uuid) IS NOT NULL THEN RAISE EXCEPTION 'FAIL: replacement guest saw old photo'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
