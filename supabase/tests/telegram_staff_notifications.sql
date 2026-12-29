-- Rollback-only simulation. The runner substitutes a fake HTTP transport and
-- fake Vault; do NOT execute this fixture in the production SQL Editor.
BEGIN;
DO $$
DECLARE req uuid:=gen_random_uuid(); msg uuid:=gen_random_uuid(); reply uuid:=gen_random_uuid();
  category uuid; text_value text; before_events integer; token text;
  activation uuid; new_event uuid; long_message uuid:=gen_random_uuid();
BEGIN
  SELECT id INTO category FROM guestcare.categories WHERE code='maintenance' LIMIT 1;
  IF category IS NULL THEN SELECT id INTO category FROM guestcare.categories LIMIT 1; END IF;
  INSERT INTO guestcare.stay_messages(reservation_ref,apartment_ref,guest_name,author_type,author_name,content)
    VALUES('test-old','1A - Apartment 1A','Private Name','guest','Private Name','Not forwarded while disabled');
  IF EXISTS(SELECT 1 FROM guestcare_telegram.outbox) THEN RAISE EXCEPTION 'Disabled hook queued event'; END IF;
  -- A clearly fake secret used only with the simulated HTTP function.
  INSERT INTO vault.decrypted_secrets(name,decrypted_secret) VALUES('guestcare_telegram_bot_token','123456:fake_token_for_local_test_only_abcdef');
  PERFORM guestcare_telegram.enable(-1001234567890);
  IF NOT EXISTS(SELECT 1 FROM guestcare_telegram.config WHERE enabled AND chat_id=-1001234567890) THEN RAISE EXCEPTION 'Activation failed'; END IF;

  INSERT INTO guestcare.requests(id,ticket_number,reservation_ref,apartment_ref,guest_name,category_id,title,description,priority,assigned_department,requested_items)
    VALUES(req,'GC-TELEGRAM-QA','qr-device:qa-1','2B - Apartment 2B','Private Guest',category,'Broken sink','The kitchen sink leaks.', 'high','maintenance','[{"name":"Towels","quantity":2}]');
  INSERT INTO guestcare.attachments(request_id,file_name,file_path,file_size,mime_type,uploaded_by)
    VALUES(req,'photo.jpg','db-photo:fake',12,'image/jpeg','guest');
  INSERT INTO guestcare.stay_messages(id,reservation_ref,apartment_ref,guest_name,author_type,author_name,content)
    VALUES(msg,'qr-device:qa-1','2B - Apartment 2B','Guest device 1234','guest','Guest device 1234','Can I have a towel?');
  PERFORM set_config('guestcare.current_actor_type','guest',true);
  INSERT INTO guestcare.comments(id,request_id,author_type,author_name,content,is_internal)
    VALUES(reply,req,'guest','Private Guest','Please come after 2 PM.',false);
  PERFORM set_config('guestcare.current_actor_type','',true);
  PERFORM set_config('request.jwt.claims','{"role":"authenticated","sub":"abcde000-0000-4000-8000-000000000001","app_metadata":{"guestcare_staff":true}}',true);
  INSERT INTO guestcare.comments(request_id,author_type,author_name,content,is_internal)
    VALUES(req,'staff','QA','This is a staff answer.',false),(req,'staff','QA','Private staff note',true);
  INSERT INTO guestcare.stay_messages(reservation_ref,apartment_ref,guest_name,author_type,author_name,content)
    VALUES('qr-device:qa-1','2B','Private Guest','staff','QA','Staff reply');
  UPDATE guestcare.requests SET status='acknowledged' WHERE id=req;
  IF (SELECT count(*) FROM guestcare_telegram.outbox)<>3 THEN RAISE EXCEPTION 'Guest-only event count mismatch'; END IF;

  text_value:=guestcare_telegram.render_event('request',req);
  IF position('2B' in text_value)=0 OR position('GC-TELEGRAM-QA' in text_value)=0 OR position('HIGH' in text_value)=0
    OR position('The kitchen sink leaks.' in text_value)=0 OR position('2 × Towels' in text_value)=0
    OR position('Photos: 1' in text_value)=0 OR position('Private Guest' in text_value)>0
    THEN RAISE EXCEPTION 'Request notification structure/privacy failed: %',text_value; END IF;
  text_value:=guestcare_telegram.render_event('message',msg);
  IF position('Guest device 1234' in text_value)=0 OR position('Can I have a towel?' in text_value)=0 THEN RAISE EXCEPTION 'Direct message format mismatch'; END IF;
  text_value:=guestcare_telegram.render_event('reply',reply);
  IF position('GC-TELEGRAM-QA' in text_value)=0 OR position('Please come after 2 PM.' in text_value)=0 THEN RAISE EXCEPTION 'Reply notification format mismatch'; END IF;

  IF guestcare_telegram.deliver_pending()<>2 THEN RAISE EXCEPTION 'First batch mismatch'; END IF;
  IF guestcare_telegram.deliver_pending()<>1 THEN RAISE EXCEPTION 'Second batch mismatch'; END IF;
  IF guestcare_telegram.deliver_pending()<>0 OR (SELECT count(*) FROM guestcare_telegram.outbox WHERE state='delivered')<>3 THEN RAISE EXCEPTION 'Duplicate delivery'; END IF;
  -- Verify all transport calls used the approved group and no markup parsing.
  IF EXISTS(SELECT 1 FROM extensions.fake_telegram_calls WHERE payload->>'chat_id'<>'-1001234567890' OR payload?'parse_mode' OR payload->>'protect_content'<>'true') THEN RAISE EXCEPTION 'Wrong group or unsafe attributes'; END IF;

  INSERT INTO guestcare.stay_messages(id,reservation_ref,apartment_ref,guest_name,author_type,author_name,content)
    VALUES(long_message,'qr-device:qa-1','2B','Guest device 1234','guest','Guest device 1234',repeat('😀',4000));
  text_value:=guestcare_telegram.render_event('message',long_message);
  IF length(text_value)>1900 OR position('Long message' in text_value)=0 THEN RAISE EXCEPTION 'Long Unicode message not bounded'; END IF;

  PERFORM set_config('qa.telegram_http_mode','429',true);
  IF guestcare_telegram.deliver_pending()<>0 THEN RAISE EXCEPTION '429 erroneously marked delivered'; END IF;
  IF NOT EXISTS(SELECT 1 FROM guestcare_telegram.outbox WHERE source_id=long_message AND state='pending' AND attempts=1 AND next_attempt_at>now()) THEN RAISE EXCEPTION 'Retry was not scheduled'; END IF;
  IF NOT EXISTS(SELECT 1 FROM guestcare_telegram.config WHERE paused_until>now()) THEN RAISE EXCEPTION 'Rate-limit cooldown not set'; END IF;
  PERFORM set_config('qa.telegram_http_mode','200',true);
  UPDATE guestcare_telegram.config SET paused_until='-infinity';
  UPDATE guestcare_telegram.outbox SET next_attempt_at=now() WHERE source_id=long_message;
  IF guestcare_telegram.deliver_pending()<>1 THEN RAISE EXCEPTION 'Transient failure recovery failed'; END IF;

  -- Failed setup must leave the previously approved group unchanged.
  PERFORM set_config('qa.telegram_http_mode','403',true);
  BEGIN
    PERFORM guestcare_telegram.enable(-1009876543210);
    RAISE EXCEPTION 'bad setup accepted';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM='bad setup accepted' THEN RAISE; END IF; END;
  IF NOT EXISTS(SELECT 1 FROM guestcare_telegram.config WHERE chat_id=-1001234567890 AND enabled) THEN RAISE EXCEPTION 'Failed test changed group'; END IF;
  PERFORM set_config('qa.telegram_http_mode','200',true);
  -- Invalid group does not silently activate. Switching groups cancels old pending events.
  BEGIN
    PERFORM guestcare_telegram.enable(1234);
    RAISE EXCEPTION 'non-group accepted';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM='non-group accepted' THEN RAISE; END IF; END;
  INSERT INTO guestcare.stay_messages(reservation_ref,apartment_ref,guest_name,author_type,author_name,content)
    VALUES('qr-device:qa-1','2B','Guest device 1234','guest','Guest device 1234','Old destination');
  PERFORM guestcare_telegram.enable(-1009876543210);
  IF EXISTS(SELECT 1 FROM guestcare_telegram.outbox WHERE state='pending') THEN RAISE EXCEPTION 'Old group queue not cleared'; END IF;
  PERFORM guestcare_telegram.disable();
  IF EXISTS(SELECT 1 FROM guestcare_telegram.config WHERE enabled) THEN RAISE EXCEPTION 'Disable failed'; END IF;
  SELECT count(*) INTO before_events FROM guestcare_telegram.outbox;
  INSERT INTO guestcare.stay_messages(reservation_ref,apartment_ref,guest_name,author_type,author_name,content)
    VALUES('qr-device:qa-1','2B','Guest device 1234','guest','Guest device 1234','Disabled again');
  IF (SELECT count(*) FROM guestcare_telegram.outbox)<>before_events THEN RAISE EXCEPTION 'Disabled integration still queued'; END IF;
END $$;

DO $$ BEGIN
  IF has_schema_privilege('anon','guestcare_telegram','USAGE') OR has_schema_privilege('authenticated','guestcare_telegram','USAGE') OR
    has_function_privilege('anon','guestcare_telegram.bot_token()','EXECUTE') OR has_function_privilege('authenticated','guestcare_telegram.enable(bigint)','EXECUTE')
    OR has_table_privilege('anon','vault.decrypted_secrets','SELECT') OR has_table_privilege('authenticated','guestcare_telegram.outbox','SELECT')
    THEN RAISE EXCEPTION 'API role can access private integration resources'; END IF;
END $$;
ROLLBACK;

-- On the current passwordless release, verify that actual guest RPC calls
-- under the anon role generate exactly one of each alert. Older fixtures can
-- still run the trigger-only simulation above.
BEGIN;
DO $$ BEGIN
  IF to_regprocedure('guestcare.guest_start_qr_session(text)') IS NOT NULL THEN
    INSERT INTO vault.decrypted_secrets(name,decrypted_secret) VALUES('guestcare_telegram_bot_token','123456:fake_token_for_local_test_only_abcdef');
    PERFORM guestcare_telegram.enable(-1001234567890);
    UPDATE guestcare.settings SET value=jsonb_set(value,'{reservations}',jsonb_build_array(
      jsonb_build_object('id','TELEGRAM-QA-STAY','apartment',jsonb_build_object('unitNumber','1A','name','Apartment 1A'),
        'primaryGuest',jsonb_build_object('fullName','Do not forward this name'),'stayStatus','checked_in',
        'checkInDate',now()-interval '1 day','checkOutDate',now()+interval '1 day')
    )) WHERE key='building_apartments_stays';
  END IF;
END $$;
SELECT set_config('request.jwt.claims','{"role":"anon"}',true);
SET LOCAL ROLE anon;
DO $$
DECLARE token text; category uuid; ticket uuid:=gen_random_uuid();
BEGIN
  IF to_regprocedure('guestcare.guest_start_qr_session(text)') IS NULL THEN RETURN; END IF;
  token:=guestcare.guest_start_qr_session('1A')->>'token';
  IF token IS NULL THEN RAISE EXCEPTION 'Passwordless session failed'; END IF;
  SELECT id INTO category FROM guestcare.categories WHERE code='maintenance';
  PERFORM guestcare.guest_send_stay_message(token,'QA direct message through QR RPC');
  PERFORM guestcare.guest_create_request(token,jsonb_build_object('id',ticket,'category_id',category,'title','QA request through QR RPC','description','QA issue','priority','high'));
  PERFORM guestcare.guest_add_comment(token,ticket,'QA reply through QR RPC');
END $$;
RESET ROLE;
DO $$ BEGIN
  IF to_regprocedure('guestcare.guest_start_qr_session(text)') IS NOT NULL THEN
    IF (SELECT count(*) FROM guestcare_telegram.outbox)<>3 THEN RAISE EXCEPTION 'Guest RPC alerts missing'; END IF;
    IF EXISTS(SELECT 1 FROM guestcare_telegram.outbox WHERE guestcare_telegram.render_event(event_type,source_id) LIKE '%Do not forward this name%') THEN RAISE EXCEPTION 'Private booking name forwarded'; END IF;
  END IF;
END $$;
ROLLBACK;
