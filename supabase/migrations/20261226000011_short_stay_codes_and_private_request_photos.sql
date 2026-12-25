-- Additive: four-digit per-stay PINs exchange for independent random bearer
-- tokens. Existing printed apartment URLs and already valid sessions remain
-- compatible. Resetting a PIN revokes all sessions for that reservation.
BEGIN;
CREATE TABLE IF NOT EXISTS guestcare.short_stay_codes (
  reservation_ref text PRIMARY KEY,
  apartment_unit text NOT NULL,
  access_code text NOT NULL CHECK (access_code ~ '^[0-9]{4}$'),
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts BETWEEN 0 AND 5),
  issued_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE guestcare.short_stay_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON guestcare.short_stay_codes FROM PUBLIC,anon,authenticated;
GRANT ALL ON guestcare.short_stay_codes TO service_role;

CREATE OR REPLACE FUNCTION guestcare.staff_unit_short_access_code(unit_code text,expected_reservation_ref text,rotate_code boolean DEFAULT false)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u text:=upper(trim(unit_code)); d jsonb; r jsonb; existing text; previous text; code text; seed bytea; i integer;
BEGIN
  IF NOT guestcare.is_staff() THEN RAISE EXCEPTION 'Staff access required'; END IF;
  IF u IS NULL OR u !~ '^[A-Z0-9-]{1,24}$' OR expected_reservation_ref IS NULL THEN RAISE EXCEPTION 'Invalid apartment or stay'; END IF;
  SELECT value INTO d FROM guestcare.settings WHERE key='building_apartments_stays' FOR SHARE;
  -- Four digits are deliberately limited; serialize issuance so active codes
  -- do not collide across the building.
  PERFORM pg_advisory_xact_lock(hashtextextended('guestcare:short-stay-codes',0));
  SELECT stay INTO r FROM jsonb_array_elements(coalesce(d->'reservations','[]'::jsonb)) stay
  WHERE upper(stay->'apartment'->>'unitNumber')=u AND stay->>'stayStatus'='checked_in'
    AND (stay->>'checkInDate')::timestamptz<=now() AND (stay->>'checkOutDate')::timestamptz>now() LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF r->>'id' IS DISTINCT FROM expected_reservation_ref THEN RAISE EXCEPTION 'Apartment stay changed. Refresh the page and try again'; END IF;
  SELECT access_code INTO existing FROM guestcare.short_stay_codes WHERE reservation_ref=expected_reservation_ref AND apartment_unit=u FOR UPDATE;
  IF existing IS NOT NULL AND NOT coalesce(rotate_code,false) THEN
    UPDATE guestcare.portal_sessions SET
      apartment_ref=left(u||' - '||coalesce(nullif(r->'apartment'->>'name',''),'Apartment '||u),100),
      guest_name=left(coalesce(nullif(r->'primaryGuest'->>'fullName',''),'Guest'),255),
      check_in_date=(r->>'checkInDate')::timestamptz,check_out_date=(r->>'checkOutDate')::timestamptz,expires_at=(r->>'checkOutDate')::timestamptz
    WHERE reservation_ref=expected_reservation_ref AND revoked_at IS NULL AND
      (apartment_ref,guest_name,check_in_date,check_out_date,expires_at) IS DISTINCT FROM
      (left(u||' - '||coalesce(nullif(r->'apartment'->>'name',''),'Apartment '||u),100),left(coalesce(nullif(r->'primaryGuest'->>'fullName',''),'Guest'),255),(r->>'checkInDate')::timestamptz,(r->>'checkOutDate')::timestamptz,(r->>'checkOutDate')::timestamptz);
    RETURN existing;
  END IF;
  SELECT access_code INTO previous FROM guestcare.short_stay_codes WHERE apartment_unit=u ORDER BY issued_at DESC LIMIT 1;
  FOR i IN 1..100 LOOP
    seed:=decode(replace(gen_random_uuid()::text,'-',''),'hex');
    code:=lpad(((get_byte(seed,0)::bigint*16777216+get_byte(seed,1)*65536+get_byte(seed,2)*256+get_byte(seed,3))%10000)::text,4,'0');
    EXIT WHEN code IS DISTINCT FROM existing AND code IS DISTINCT FROM previous AND NOT EXISTS(
      SELECT 1 FROM guestcare.short_stay_codes c JOIN jsonb_array_elements(coalesce(d->'reservations','[]'::jsonb)) a ON a->>'id'=c.reservation_ref
      WHERE c.access_code=code AND a->>'stayStatus'='checked_in'
        AND (a->>'checkInDate')::timestamptz<=now() AND (a->>'checkOutDate')::timestamptz>now()
    );
    code:=NULL;
  END LOOP;
  IF code IS NULL THEN RAISE EXCEPTION 'Could not issue unique PIN. Try again'; END IF;
  IF coalesce(rotate_code,false) THEN
    UPDATE guestcare.portal_sessions SET revoked_at=now(),revocation_reason='Stay PIN reset by reception'
      WHERE reservation_ref=expected_reservation_ref AND revoked_at IS NULL;
  END IF;
  INSERT INTO guestcare.short_stay_codes(reservation_ref,apartment_unit,access_code,failed_attempts,issued_at)
    VALUES(expected_reservation_ref,u,code,0,now())
    ON CONFLICT(reservation_ref) DO UPDATE SET apartment_unit=excluded.apartment_unit,access_code=excluded.access_code,failed_attempts=0,issued_at=now();
  RETURN code;
END $$;

-- Failures RETURN a result instead of raising: failed attempts must commit.
-- Five incorrect attempts lock this stay PIN until staff explicitly reset it.
CREATE OR REPLACE FUNCTION guestcare.guest_exchange_short_code(unit_code text,pin text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u text:=upper(trim(unit_code)); d jsonb; r jsonb; c guestcare.short_stay_codes; raw text; check_in timestamptz; check_out timestamptz;
BEGIN
  IF u IS NULL OR u !~ '^[A-Z0-9-]{1,24}$' OR pin IS NULL OR pin !~ '^[0-9]{4}$' THEN
    RETURN jsonb_build_object('ok',false,'message','Enter the four-digit code from reception.');
  END IF;
  SELECT value INTO d FROM guestcare.settings WHERE key='building_apartments_stays' FOR SHARE;
  SELECT stay INTO r FROM jsonb_array_elements(coalesce(d->'reservations','[]'::jsonb)) stay
  WHERE upper(stay->'apartment'->>'unitNumber')=u AND stay->>'stayStatus'='checked_in'
    AND (stay->>'checkInDate')::timestamptz<=now() AND (stay->>'checkOutDate')::timestamptz>now() LIMIT 1;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'message','Invalid or expired stay code. Contact reception.'); END IF;
  SELECT * INTO c FROM guestcare.short_stay_codes WHERE reservation_ref=r->>'id' AND apartment_unit=u FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'message','Invalid or expired stay code. Contact reception.'); END IF;
  IF c.failed_attempts>=5 THEN RETURN jsonb_build_object('ok',false,'message','Too many attempts. Ask reception to reset your stay code.'); END IF;
  IF c.access_code<>pin THEN
    UPDATE guestcare.short_stay_codes SET failed_attempts=failed_attempts+1 WHERE reservation_ref=c.reservation_ref;
    RETURN jsonb_build_object('ok',false,'message',CASE WHEN c.failed_attempts>=4 THEN 'Too many attempts. Ask reception to reset your stay code.' ELSE 'Incorrect stay code. Check the code from reception.' END);
  END IF;
  UPDATE guestcare.short_stay_codes SET failed_attempts=0 WHERE reservation_ref=c.reservation_ref;
  raw:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
  check_in:=(r->>'checkInDate')::timestamptz; check_out:=(r->>'checkOutDate')::timestamptz;
  INSERT INTO guestcare.portal_sessions(reservation_ref,apartment_ref,guest_name,token_hash,check_in_date,check_out_date,expires_at)
  VALUES(c.reservation_ref,left(u||' - '||coalesce(nullif(r->'apartment'->>'name',''),'Apartment '||u),100),
    left(coalesce(nullif(r->'primaryGuest'->>'fullName',''),'Guest'),255),encode(sha256(convert_to(raw,'UTF8')),'hex'),check_in,check_out,check_out);
  RETURN jsonb_build_object('ok',true,'token',raw);
END $$;
REVOKE ALL ON FUNCTION guestcare.staff_unit_short_access_code(text,text,boolean),guestcare.guest_exchange_short_code(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION guestcare.staff_unit_short_access_code(text,text,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION guestcare.guest_exchange_short_code(text,text) TO anon,authenticated;

-- Compressed JPEG payloads are separate from ticket metadata: the normal
-- request poll never downloads image bytes, and nobody can list raw photos.
CREATE TABLE IF NOT EXISTS guestcare.request_photo_payloads (
  attachment_id uuid PRIMARY KEY REFERENCES guestcare.attachments(id) ON DELETE CASCADE,
  image_bytes bytea NOT NULL CHECK (octet_length(image_bytes) BETWEEN 4 AND 300000)
);
ALTER TABLE guestcare.request_photo_payloads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON guestcare.request_photo_payloads FROM PUBLIC,anon,authenticated;
GRANT ALL ON guestcare.request_photo_payloads TO service_role;

CREATE OR REPLACE FUNCTION guestcare.guest_create_request(token text,payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s guestcare.portal_sessions; c guestcare.categories; result jsonb; photo jsonb; raw bytea; file_id uuid; path text; result_attachments jsonb;
BEGIN
  s:=guestcare.require_guest_session(token);
  SELECT * INTO c FROM guestcare.categories WHERE id=(payload->>'category_id')::uuid AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unavailable service category'; END IF;
  IF length(trim(coalesce(payload->>'title','')))=0 OR length(coalesce(payload->>'description',''))>10000 THEN RAISE EXCEPTION 'Invalid request details'; END IF;
  IF jsonb_typeof(coalesce(payload->'attachments','[]'::jsonb))<>'array' OR jsonb_array_length(coalesce(payload->'attachments','[]'::jsonb))>2 THEN RAISE EXCEPTION 'Attach up to two photos'; END IF;
  result:=guestcare.create_service_request(payload || jsonb_build_object(
    'reservation_ref',s.reservation_ref,'apartment_ref',s.apartment_ref,'guest_name',s.guest_name,
    'assigned_department',c.default_department,'attachments','[]'::jsonb));
  FOR photo IN SELECT value FROM jsonb_array_elements(coalesce(payload->'attachments','[]'::jsonb)) LOOP
    path:=photo->>'filePath';
    IF photo->>'mimeType' IS DISTINCT FROM 'image/jpeg' OR path IS NULL OR left(path,23)<>'data:image/jpeg;base64,' OR length(path)>400023 THEN
      RAISE EXCEPTION 'Photo must be a compressed JPEG under 300 KB';
    END IF;
    raw:=decode(substr(path,24),'base64');
    IF octet_length(raw) NOT BETWEEN 4 AND 300000 OR substring(raw FROM 1 FOR 3)<>decode('ffd8ff','hex')
      OR substring(raw FROM octet_length(raw)-1 FOR 2)<>decode('ffd9','hex') THEN RAISE EXCEPTION 'Invalid JPEG photo'; END IF;
    file_id:=gen_random_uuid();
    INSERT INTO guestcare.attachments(id,request_id,file_name,file_path,file_size,mime_type,uploaded_by)
    VALUES(file_id,(result->>'id')::uuid,left(coalesce(nullif(photo->>'fileName',''),'Photo.jpg'),255),'db-photo:'||file_id,octet_length(raw),'image/jpeg','guest');
    INSERT INTO guestcare.request_photo_payloads(attachment_id,image_bytes) VALUES(file_id,raw);
  END LOOP;
  SELECT coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) INTO result_attachments FROM guestcare.attachments a WHERE a.request_id=(result->>'id')::uuid;
  RETURN result||jsonb_build_object('attachments',result_attachments);
END $$;

CREATE OR REPLACE FUNCTION guestcare.guest_requests(token text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE s guestcare.portal_sessions;
BEGIN
  s:=guestcare.require_guest_session(token);
  RETURN jsonb_build_object(
    'requests',coalesce((SELECT jsonb_agg(to_jsonb(r)-'assignment_notes') FROM guestcare.requests r WHERE r.reservation_ref=s.reservation_ref),'[]'::jsonb),
    'comments',coalesce((SELECT jsonb_agg(to_jsonb(c)) FROM guestcare.comments c JOIN guestcare.requests r ON r.id=c.request_id WHERE r.reservation_ref=s.reservation_ref AND NOT c.is_internal),'[]'::jsonb),
    'history',coalesce((SELECT jsonb_agg(to_jsonb(h)-'metadata'-'changed_by_id'-'change_reason') FROM guestcare.status_history h JOIN guestcare.requests r ON r.id=h.request_id WHERE r.reservation_ref=s.reservation_ref),'[]'::jsonb),
    'attachments',coalesce((SELECT jsonb_agg(to_jsonb(a)) FROM guestcare.attachments a JOIN guestcare.requests r ON r.id=a.request_id WHERE r.reservation_ref=s.reservation_ref AND a.file_path LIKE 'db-photo:%'),'[]'::jsonb),
    'categories',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'code',code)) FROM guestcare.categories),'[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION guestcare.guest_request_photo(token text,photo_id uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE s guestcare.portal_sessions; result text;
BEGIN
  s:=guestcare.require_guest_session(token);
  SELECT 'data:image/jpeg;base64,'||replace(encode(p.image_bytes,'base64'),E'\n','') INTO result
  FROM guestcare.request_photo_payloads p JOIN guestcare.attachments a ON a.id=p.attachment_id JOIN guestcare.requests r ON r.id=a.request_id
  WHERE p.attachment_id=photo_id AND r.reservation_ref=s.reservation_ref;
  RETURN result;
END $$;
CREATE OR REPLACE FUNCTION guestcare.staff_request_photo(photo_id uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT guestcare.is_staff() THEN RAISE EXCEPTION 'Staff access required'; END IF;
  RETURN (SELECT 'data:image/jpeg;base64,'||replace(encode(image_bytes,'base64'),E'\n','') FROM guestcare.request_photo_payloads WHERE attachment_id=photo_id);
END $$;
REVOKE ALL ON FUNCTION guestcare.guest_create_request(text,jsonb),guestcare.guest_requests(text),guestcare.guest_request_photo(text,uuid),guestcare.staff_request_photo(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION guestcare.guest_create_request(text,jsonb),guestcare.guest_requests(text),guestcare.guest_request_photo(text,uuid) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION guestcare.staff_request_photo(uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
