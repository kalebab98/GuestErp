-- Passwordless permanent QR access. Unit links are PUBLIC, never proof of
-- identity. Each new browser receives a random token and an independent scope.
-- Guest RPCs already scope requests, comments, photos and messages by
-- reservation_ref; the synthetic scope cannot match the PMS reservation or
-- another device. The staff-only mapping binds each scope to the current stay.
BEGIN;
CREATE TABLE IF NOT EXISTS guestcare.qr_guest_devices (
  session_id uuid PRIMARY KEY REFERENCES guestcare.portal_sessions(id) ON DELETE CASCADE,
  scope_ref text NOT NULL UNIQUE CHECK (scope_ref ~ '^qr-device:[0-9a-f-]{36}$'),
  stay_ref text NOT NULL,
  apartment_unit text NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS qr_guest_device_stay_idx ON guestcare.qr_guest_devices(stay_ref);
CREATE INDEX IF NOT EXISTS qr_guest_device_unit_time_idx ON guestcare.qr_guest_devices(apartment_unit,issued_at DESC);
ALTER TABLE guestcare.qr_guest_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON guestcare.qr_guest_devices FROM PUBLIC,anon,authenticated;
GRANT ALL ON guestcare.qr_guest_devices TO service_role;

-- Reception may pause the public QR entry point during suspected misuse.
CREATE TABLE IF NOT EXISTS guestcare.qr_paused_units (
  apartment_unit text PRIMARY KEY CHECK (apartment_unit ~ '^[A-Z0-9-]{1,24}$'),
  paused_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE guestcare.qr_paused_units ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON guestcare.qr_paused_units FROM PUBLIC,anon,authenticated;
GRANT ALL ON guestcare.qr_paused_units TO service_role;

CREATE OR REPLACE FUNCTION guestcare.staff_qr_paused_units()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT guestcare.is_staff() THEN RAISE EXCEPTION 'Staff access required'; END IF;
  RETURN coalesce((SELECT jsonb_agg(apartment_unit ORDER BY apartment_unit) FROM guestcare.qr_paused_units),'[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION guestcare.staff_set_qr_paused(unit_code text, paused boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u text:=upper(trim(unit_code)); directory jsonb;
BEGIN
  IF NOT guestcare.is_staff() THEN RAISE EXCEPTION 'Staff access required'; END IF;
  IF u IS NULL OR u !~ '^[A-Z0-9-]{1,24}$' OR paused IS NULL THEN RAISE EXCEPTION 'Invalid apartment'; END IF;
  SELECT value INTO directory FROM guestcare.settings WHERE key='building_apartments_stays' FOR SHARE;
  PERFORM pg_advisory_xact_lock(hashtextextended('guestcare:qr-device:'||u,0));
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(directory->'apartments','[]'::jsonb)) a WHERE upper(a->>'unitNumber')=u) THEN
    RAISE EXCEPTION 'Invalid apartment';
  END IF;
  IF paused THEN
    INSERT INTO guestcare.qr_paused_units(apartment_unit) VALUES(u) ON CONFLICT DO NOTHING;
    UPDATE guestcare.portal_sessions p SET revoked_at=now(),revocation_reason='Public QR access paused by staff'
      FROM guestcare.qr_guest_devices d WHERE d.session_id=p.id AND d.apartment_unit=u AND p.revoked_at IS NULL;
  ELSE
    DELETE FROM guestcare.qr_paused_units WHERE apartment_unit=u;
  END IF;
  RETURN paused;
END $$;
REVOKE ALL ON FUNCTION guestcare.staff_qr_paused_units(),guestcare.staff_set_qr_paused(text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION guestcare.staff_qr_paused_units(),guestcare.staff_set_qr_paused(text,boolean) TO authenticated;

-- Existing staff PIN sessions remain compatible. Never turn a unit locator
-- into a token for the actual reservation. Use a new, anonymous scope instead.
CREATE OR REPLACE FUNCTION guestcare.guest_start_qr_session(unit_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u text:=upper(trim(unit_code)); directory jsonb; r jsonb; n integer; sid uuid:=gen_random_uuid();
  scope text; raw text; until_at timestamptz;
BEGIN
  IF u IS NULL OR u !~ '^[A-Z0-9-]{1,24}$' THEN
    RETURN jsonb_build_object('ok',false,'message','Invalid apartment QR. Please scan the label in your apartment.');
  END IF;
  SELECT value INTO directory FROM guestcare.settings WHERE key='building_apartments_stays' FOR SHARE;
  PERFORM pg_advisory_xact_lock(hashtextextended('guestcare:qr-device:'||u,0));
  IF EXISTS(SELECT 1 FROM guestcare.qr_paused_units WHERE apartment_unit=u) THEN
    RETURN jsonb_build_object('ok',false,'message','Guest access is not available yet. Please contact reception.');
  END IF;
  SELECT count(*) INTO n FROM jsonb_array_elements(coalesce(directory->'reservations','[]'::jsonb)) a
    WHERE upper(a->'apartment'->>'unitNumber')=u AND a->>'stayStatus'='checked_in'
      AND (a->>'checkInDate')::timestamptz<=now() AND (a->>'checkOutDate')::timestamptz>now();
  IF n<>1 THEN RETURN jsonb_build_object('ok',false,'message','Guest access is not available yet. Please contact reception.'); END IF;
  SELECT a INTO r FROM jsonb_array_elements(coalesce(directory->'reservations','[]'::jsonb)) a
    WHERE upper(a->'apartment'->>'unitNumber')=u AND a->>'stayStatus'='checked_in'
      AND (a->>'checkInDate')::timestamptz<=now() AND (a->>'checkOutDate')::timestamptz>now();
  IF r->>'id' IS NULL OR r->>'id' LIKE 'qr-device:%' THEN
    RETURN jsonb_build_object('ok',false,'message','Guest access is not available yet. Please contact reception.');
  END IF;
  IF (SELECT count(*) FROM guestcare.qr_guest_devices WHERE apartment_unit=u AND issued_at>now()-interval '10 minutes')>=20 THEN
    RETURN jsonb_build_object('ok',false,'message','Too many new connections. Please try again in a few minutes.');
  END IF;
  scope:='qr-device:'||sid::text;
  raw:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
  until_at:=(r->>'checkOutDate')::timestamptz;
  INSERT INTO guestcare.portal_sessions(id,reservation_ref,apartment_ref,guest_name,token_hash,check_in_date,check_out_date,expires_at)
    VALUES(sid,scope,left(u||' - '||coalesce(nullif(r->'apartment'->>'name',''),'Apartment '||u),100),
      'Guest device '||upper(right(sid::text,6)),encode(sha256(convert_to(raw,'UTF8')),'hex'),now(),until_at,until_at);
  INSERT INTO guestcare.qr_guest_devices(session_id,scope_ref,stay_ref,apartment_unit)
    VALUES(sid,scope,r->>'id',u);
  RETURN jsonb_build_object('ok',true,'token',raw);
END $$;
REVOKE ALL ON FUNCTION guestcare.guest_start_qr_session(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION guestcare.guest_start_qr_session(text) TO anon,authenticated;

-- Every existing guest RPC calls this. Validate QR scopes against the current
-- stay, not against the public apartment locator; never follow a replacement.
CREATE OR REPLACE FUNCTION guestcare.require_guest_session(token text)
RETURNS guestcare.portal_sessions LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE s guestcare.portal_sessions; device guestcare.qr_guest_devices; r jsonb;
BEGIN
  IF token IS NULL OR token !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invalid or expired access pass'; END IF;
  SELECT * INTO s FROM guestcare.portal_sessions
  WHERE token_hash=encode(sha256(convert_to(token,'UTF8')),'hex') AND revoked_at IS NULL AND check_in_date<=now() AND expires_at>now();
  IF NOT FOUND THEN RAISE EXCEPTION 'Invalid or expired access pass'; END IF;
  SELECT * INTO device FROM guestcare.qr_guest_devices WHERE session_id=s.id AND scope_ref=s.reservation_ref;
  IF FOUND THEN
    SELECT stay INTO r FROM guestcare.settings d CROSS JOIN LATERAL jsonb_array_elements(coalesce(d.value->'reservations','[]'::jsonb)) stay
      WHERE d.key='building_apartments_stays' AND stay->>'id'=device.stay_ref
        AND upper(stay->'apartment'->>'unitNumber')=device.apartment_unit AND stay->>'stayStatus'='checked_in'
        AND (stay->>'checkInDate')::timestamptz<=now() AND (stay->>'checkOutDate')::timestamptz>now();
    IF NOT FOUND OR EXISTS(SELECT 1 FROM guestcare.qr_paused_units WHERE apartment_unit=device.apartment_unit) THEN RAISE EXCEPTION 'Invalid or expired access pass'; END IF;
    s.apartment_ref:=left(device.apartment_unit||' - '||coalesce(nullif(r->'apartment'->>'name',''),'Apartment '||device.apartment_unit),100);
    s.check_out_date:=(r->>'checkOutDate')::timestamptz;
    s.expires_at:=s.check_out_date;
  ELSE
    IF s.reservation_ref LIKE 'qr-device:%' OR s.expires_at<=now() OR NOT EXISTS (
      SELECT 1 FROM guestcare.settings d CROSS JOIN LATERAL jsonb_array_elements(coalesce(d.value->'reservations','[]'::jsonb)) stay
      WHERE d.key='building_apartments_stays' AND stay->>'id'=s.reservation_ref AND stay->>'stayStatus'='checked_in'
        AND (stay->>'checkInDate')::timestamptz<=now() AND (stay->>'checkOutDate')::timestamptz>now()
    ) THEN RAISE EXCEPTION 'Invalid or expired access pass'; END IF;
  END IF;
  RETURN s;
END $$;
REVOKE ALL ON FUNCTION guestcare.require_guest_session(text) FROM PUBLIC,anon,authenticated;

-- Revoke rather than merely reject checked-out or replaced device scopes.
-- If reception extends the same stay before it ends, preserve its devices.
CREATE OR REPLACE FUNCTION guestcare.reconcile_qr_devices_on_directory_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NEW.key<>'building_apartments_stays' OR NEW.value IS NOT DISTINCT FROM OLD.value THEN RETURN NEW; END IF;
  UPDATE guestcare.portal_sessions p SET revoked_at=now(),revocation_reason='QR guest stay ended or changed'
    FROM guestcare.qr_guest_devices d WHERE d.session_id=p.id AND p.revoked_at IS NULL
      AND (p.expires_at<=now() OR NOT EXISTS(
        SELECT 1 FROM jsonb_array_elements(coalesce(NEW.value->'reservations','[]'::jsonb)) stay
          WHERE stay->>'id'=d.stay_ref AND upper(stay->'apartment'->>'unitNumber')=d.apartment_unit
            AND stay->>'stayStatus'='checked_in' AND (stay->>'checkInDate')::timestamptz<=now()
            AND (stay->>'checkOutDate')::timestamptz>now()));
  UPDATE guestcare.portal_sessions p SET check_out_date=(stay->>'checkOutDate')::timestamptz,expires_at=(stay->>'checkOutDate')::timestamptz,
    apartment_ref=left(d.apartment_unit||' - '||coalesce(nullif(stay->'apartment'->>'name',''),'Apartment '||d.apartment_unit),100)
    FROM guestcare.qr_guest_devices d CROSS JOIN LATERAL jsonb_array_elements(coalesce(NEW.value->'reservations','[]'::jsonb)) stay
    WHERE p.id=d.session_id AND p.revoked_at IS NULL AND stay->>'id'=d.stay_ref
      AND upper(stay->'apartment'->>'unitNumber')=d.apartment_unit;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION guestcare.reconcile_qr_devices_on_directory_change() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS reconcile_qr_devices ON guestcare.settings;
CREATE TRIGGER reconcile_qr_devices AFTER UPDATE OF value ON guestcare.settings FOR EACH ROW
  EXECUTE FUNCTION guestcare.reconcile_qr_devices_on_directory_change();

-- Staff-only lookup: distinct connected devices, with their apartment labels.
-- Legacy authenticated stays/messages remain usable; new QR devices are separate.
CREATE OR REPLACE FUNCTION guestcare.active_message_scopes()
RETURNS TABLE(reservation_ref text, apartment_ref text, guest_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  WITH active_stays AS (
    SELECT r->>'id' AS stay_ref, upper(r->'apartment'->>'unitNumber') AS unit,
      upper(r->'apartment'->>'unitNumber')||' - '||coalesce(r->'apartment'->>'name','Apartment') AS label,
      coalesce(nullif(r->'primaryGuest'->>'fullName',''),'Guest') AS name
    FROM guestcare.settings d CROSS JOIN LATERAL jsonb_array_elements(coalesce(d.value->'reservations','[]'::jsonb)) r
    WHERE d.key='building_apartments_stays' AND r->>'stayStatus'='checked_in'
      AND (r->>'checkInDate')::timestamptz<=now() AND (r->>'checkOutDate')::timestamptz>now()
  )
  SELECT a.stay_ref,a.label,a.name FROM active_stays a
    WHERE EXISTS (SELECT 1 FROM guestcare.portal_sessions p WHERE p.reservation_ref=a.stay_ref AND p.revoked_at IS NULL AND p.expires_at>now())
       OR EXISTS (SELECT 1 FROM guestcare.stay_messages m WHERE m.reservation_ref=a.stay_ref)
  UNION ALL
  SELECT d.scope_ref,a.label,p.guest_name::text
    FROM active_stays a JOIN guestcare.qr_guest_devices d ON d.stay_ref=a.stay_ref AND d.apartment_unit=a.unit
      JOIN guestcare.portal_sessions p ON p.id=d.session_id AND p.reservation_ref=d.scope_ref
    WHERE p.revoked_at IS NULL AND p.check_in_date<=now() AND p.expires_at>now()
      AND NOT EXISTS(SELECT 1 FROM guestcare.qr_paused_units q WHERE q.apartment_unit=d.apartment_unit)
$$;
REVOKE ALL ON FUNCTION guestcare.active_message_scopes() FROM PUBLIC,anon,authenticated;

-- A public link is not identity verification. Server-side throttles limit
-- unsolicited QR-device writes while leaving legacy and staff writes alone.
CREATE OR REPLACE FUNCTION guestcare.limit_qr_device_write()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE scope text; u text; total integer; own integer; unit_limit integer; device_limit integer;
BEGIN
  IF TG_TABLE_NAME='comments' THEN
    IF NEW.author_type<>'guest' THEN RETURN NEW; END IF;
    SELECT reservation_ref INTO scope FROM guestcare.requests WHERE id=NEW.request_id;
  ELSE
    scope:=NEW.reservation_ref;
    IF TG_TABLE_NAME='stay_messages' THEN
      IF NEW.author_type<>'guest' THEN RETURN NEW; END IF;
    END IF;
  END IF;
  SELECT apartment_unit INTO u FROM guestcare.qr_guest_devices WHERE scope_ref=scope;
  IF NOT FOUND THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('guestcare:qr-device-write:'||u||':'||TG_TABLE_NAME,0));
  IF TG_TABLE_NAME='requests' THEN
    -- A public link is not consent to enter a private apartment.
    NEW.room_access_permission:=false;
    unit_limit:=25; device_limit:=8;
    SELECT count(*),count(*) FILTER(WHERE r.reservation_ref=scope) INTO total,own
      FROM guestcare.requests r JOIN guestcare.qr_guest_devices d ON d.scope_ref=r.reservation_ref
      WHERE d.apartment_unit=u AND r.created_at>now()-interval '10 minutes';
  ELSIF TG_TABLE_NAME='stay_messages' THEN
    unit_limit:=100; device_limit:=30;
    SELECT count(*),count(*) FILTER(WHERE m.reservation_ref=scope) INTO total,own
      FROM guestcare.stay_messages m JOIN guestcare.qr_guest_devices d ON d.scope_ref=m.reservation_ref
      WHERE d.apartment_unit=u AND m.author_type='guest' AND m.created_at>now()-interval '10 minutes';
  ELSIF TG_TABLE_NAME='comments' THEN
    unit_limit:=100; device_limit:=30;
    SELECT count(*),count(*) FILTER(WHERE r.reservation_ref=scope) INTO total,own
      FROM guestcare.comments c JOIN guestcare.requests r ON r.id=c.request_id JOIN guestcare.qr_guest_devices d ON d.scope_ref=r.reservation_ref
      WHERE d.apartment_unit=u AND c.author_type='guest' AND c.created_at>now()-interval '10 minutes';
  ELSE
    unit_limit:=10; device_limit:=3;
    SELECT count(*),count(*) FILTER(WHERE f.reservation_ref=scope) INTO total,own
      FROM guestcare.feedback f JOIN guestcare.qr_guest_devices d ON d.scope_ref=f.reservation_ref
      WHERE d.apartment_unit=u AND f.created_at>now()-interval '10 minutes';
  END IF;
  IF total>=unit_limit OR own>=device_limit THEN RAISE EXCEPTION 'Too many requests. Please wait a few minutes or contact reception.'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION guestcare.limit_qr_device_write() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS qr_device_write_limit ON guestcare.requests;
CREATE TRIGGER qr_device_write_limit BEFORE INSERT ON guestcare.requests FOR EACH ROW EXECUTE FUNCTION guestcare.limit_qr_device_write();
DROP TRIGGER IF EXISTS qr_device_write_limit ON guestcare.comments;
CREATE TRIGGER qr_device_write_limit BEFORE INSERT ON guestcare.comments FOR EACH ROW EXECUTE FUNCTION guestcare.limit_qr_device_write();
DROP TRIGGER IF EXISTS qr_device_write_limit ON guestcare.stay_messages;
CREATE TRIGGER qr_device_write_limit BEFORE INSERT ON guestcare.stay_messages FOR EACH ROW EXECUTE FUNCTION guestcare.limit_qr_device_write();
DROP TRIGGER IF EXISTS qr_device_write_limit ON guestcare.feedback;
CREATE TRIGGER qr_device_write_limit BEFORE INSERT ON guestcare.feedback FOR EACH ROW EXECUTE FUNCTION guestcare.limit_qr_device_write();

CREATE OR REPLACE FUNCTION guestcare.staff_stay_threads()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT guestcare.is_staff() THEN RAISE EXCEPTION 'Staff access required'; END IF;
  RETURN coalesce((
    WITH active AS (SELECT * FROM guestcare.active_message_scopes()
    ), history AS (
      SELECT DISTINCT ON (reservation_ref) reservation_ref,apartment_ref,guest_name,content,author_type,created_at
      FROM guestcare.stay_messages ORDER BY reservation_ref,created_at DESC,id DESC
    ), unread AS (
      SELECT reservation_ref,count(*) AS unread_count FROM guestcare.stay_messages
      WHERE author_type='guest' AND staff_read_at IS NULL GROUP BY reservation_ref
    ), threads AS (
      SELECT coalesce(a.reservation_ref,h.reservation_ref) AS reservation_ref,
        coalesce(a.apartment_ref,h.apartment_ref) AS apartment_ref,
        coalesce(a.guest_name,h.guest_name) AS guest_name, a.reservation_ref IS NOT NULL AS active,
        h.content AS last_message,h.author_type AS last_author,h.created_at AS last_at,
        coalesce(u.unread_count,0) AS unread_count
      FROM active a FULL JOIN history h USING(reservation_ref)
      LEFT JOIN unread u ON u.reservation_ref=coalesce(a.reservation_ref,h.reservation_ref)
      ORDER BY (a.reservation_ref IS NOT NULL) DESC,coalesce(u.unread_count,0) DESC,h.created_at DESC NULLS LAST
      LIMIT 200
    ) SELECT jsonb_agg(to_jsonb(t) ORDER BY t.active DESC,t.unread_count DESC,t.last_at DESC NULLS LAST) FROM threads t
  ),'[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION guestcare.staff_send_stay_message(stay_ref text,message_text text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a record; m guestcare.stay_messages; staff_name text;
BEGIN
  IF NOT guestcare.is_staff() THEN RAISE EXCEPTION 'Staff access required'; END IF;
  IF length(trim(coalesce(message_text,''))) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'Enter a message of 1 to 4000 characters'; END IF;
  PERFORM 1 FROM guestcare.settings WHERE key='building_apartments_stays' FOR SHARE;
  SELECT * INTO a FROM guestcare.active_message_scopes() WHERE reservation_ref=stay_ref;
  IF NOT FOUND THEN RAISE EXCEPTION 'This stay is no longer active. Refresh the inbox.'; END IF;
  SELECT display_name INTO staff_name FROM guestcare.staff_directory WHERE user_id=auth.uid();
  INSERT INTO guestcare.stay_messages(reservation_ref,apartment_ref,guest_name,author_type,author_name,staff_author_id,content)
  VALUES(stay_ref,a.apartment_ref,a.guest_name,'staff',coalesce(staff_name,'Front Desk'),auth.uid(),trim(message_text))
  RETURNING * INTO m;
  RETURN to_jsonb(m)-'staff_author_id';
END $$;
REVOKE ALL ON FUNCTION guestcare.staff_stay_threads(),guestcare.staff_send_stay_message(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION guestcare.staff_stay_threads(),guestcare.staff_send_stay_message(text,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
