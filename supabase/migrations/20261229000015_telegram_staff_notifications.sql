-- GuestCare: Telegram alerts for committed guest events.
-- No tokens, chat IDs, guest records, or network calls are embedded in this migration.
-- Install first, then add a Vault secret named guestcare_telegram_bot_token and
-- explicitly enable one private staff group with guestcare_telegram.enable(chat_id).
BEGIN;

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS "http" WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS "pg_cron" WITH SCHEMA pg_catalog;
-- Hosted Supabase already provides Vault. Fail safely if absent.
DO $$ BEGIN
  IF to_regclass('vault.decrypted_secrets') IS NULL THEN
    RAISE EXCEPTION 'Supabase Vault must be available before installing Telegram notifications.';
  END IF;
END $$;
REVOKE ALL ON vault.decrypted_secrets FROM PUBLIC, anon, authenticated;
DO $$ BEGIN
  IF has_table_privilege('anon','vault.decrypted_secrets','SELECT') OR
     has_table_privilege('authenticated','vault.decrypted_secrets','SELECT') THEN
    RAISE EXCEPTION 'Vault secret view must not be accessible to API roles.';
  END IF;
END $$;

-- Never expose this schema in Supabase API settings.
CREATE SCHEMA IF NOT EXISTS guestcare_telegram;
REVOKE ALL ON SCHEMA guestcare_telegram FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS guestcare_telegram.config (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false,
  chat_id bigint CHECK (chat_id < 0),
  activation_id uuid NOT NULL DEFAULT gen_random_uuid(),
  paused_until timestamptz NOT NULL DEFAULT '-infinity',
  last_cleanup_on date,
  CHECK (NOT enabled OR chat_id IS NOT NULL)
);
INSERT INTO guestcare_telegram.config(singleton) VALUES(true) ON CONFLICT DO NOTHING;

-- Store pointers rather than copies of private guest messages or attachments.
CREATE TABLE IF NOT EXISTS guestcare_telegram.outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL CHECK (event_type IN ('request','message','reply')),
  source_id uuid NOT NULL,
  activation_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','delivered','failed','skipped')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  telegram_message_id bigint,
  last_result text,
  UNIQUE(event_type,source_id)
);
CREATE INDEX IF NOT EXISTS telegram_outbox_due_idx ON guestcare_telegram.outbox(next_attempt_at,created_at) WHERE state='pending';
ALTER TABLE guestcare_telegram.outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE guestcare_telegram.config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA guestcare_telegram FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION guestcare_telegram.enqueue_guest_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE kind text; activation uuid;
BEGIN
  IF TG_TABLE_NAME='requests' THEN
    kind:='request';
  ELSIF TG_TABLE_NAME='stay_messages' THEN
    IF NEW.author_type <> 'guest' THEN RETURN NEW; END IF;
    kind:='message';
  ELSIF TG_TABLE_NAME='comments' THEN
    IF NEW.author_type <> 'guest' OR NEW.is_internal THEN RETURN NEW; END IF;
    kind:='reply';
  ELSE
    RETURN NEW;
  END IF;
  -- Do not backfill old events or queue events while deliberately disabled.
  SELECT activation_id INTO activation FROM guestcare_telegram.config WHERE singleton AND enabled;
  IF FOUND THEN
    INSERT INTO guestcare_telegram.outbox(event_type,source_id,activation_id,created_at)
      VALUES(kind,NEW.id,activation,NEW.created_at) ON CONFLICT(event_type,source_id) DO NOTHING;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Notifications must never stop a guest from saving a message/request.
  -- Log only a generic error code, not guest details or credentials.
  RAISE WARNING 'GuestCare Telegram queue failed (SQLSTATE %)', SQLSTATE;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS guestcare_telegram_new_request ON guestcare.requests;
CREATE TRIGGER guestcare_telegram_new_request AFTER INSERT ON guestcare.requests
FOR EACH ROW EXECUTE FUNCTION guestcare_telegram.enqueue_guest_event();
DROP TRIGGER IF EXISTS guestcare_telegram_new_message ON guestcare.stay_messages;
CREATE TRIGGER guestcare_telegram_new_message AFTER INSERT ON guestcare.stay_messages
FOR EACH ROW EXECUTE FUNCTION guestcare_telegram.enqueue_guest_event();
DROP TRIGGER IF EXISTS guestcare_telegram_new_reply ON guestcare.comments;
CREATE TRIGGER guestcare_telegram_new_reply AFTER INSERT ON guestcare.comments
FOR EACH ROW EXECUTE FUNCTION guestcare_telegram.enqueue_guest_event();

-- Limit untrusted labels to one line. Never use Telegram HTML/Markdown parsing.
CREATE OR REPLACE FUNCTION guestcare_telegram.label(value text,max_chars integer)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$
  SELECT left(regexp_replace(coalesce(value,''),'[[:cntrl:]]',' ','g'),max_chars)
$$;

-- Format from the DB after the original transaction commits; photo counts are
-- complete and never include the image itself. No booking identity or token.
CREATE OR REPLACE FUNCTION guestcare_telegram.render_event(kind text,source uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE r guestcare.requests; m guestcare.stay_messages; c guestcare.comments;
  cat text; items text; photos integer; header text; details text; footer text;
  received timestamptz; device text:=''; apt text; ticket text;
BEGIN
  IF kind='message' THEN
    SELECT * INTO m FROM guestcare.stay_messages WHERE id=source AND author_type='guest';
    IF NOT FOUND THEN RETURN NULL; END IF;
    apt:=m.apartment_ref; received:=m.created_at; details:=m.content;
    IF m.reservation_ref LIKE 'qr-device:%' THEN
      device:=E'\nDevice: '||guestcare_telegram.label(m.guest_name,100);
    END IF;
    header:=E'💬 NEW GUEST MESSAGE\nApartment: '||guestcare_telegram.label(apt,100)||device||E'\nDepartment: Front Desk';
    footer:=E'\n\nOpen staff messages: https://guest-erp.vercel.app/staff/messages';
  ELSIF kind='request' OR kind='reply' THEN
    IF kind='reply' THEN
      SELECT * INTO c FROM guestcare.comments WHERE id=source AND author_type='guest' AND NOT is_internal;
      IF NOT FOUND THEN RETURN NULL; END IF;
      SELECT * INTO r FROM guestcare.requests WHERE id=c.request_id;
    ELSE
      SELECT * INTO r FROM guestcare.requests WHERE id=source;
    END IF;
    IF NOT FOUND THEN RETURN NULL; END IF;
    SELECT name INTO cat FROM guestcare.categories WHERE id=r.category_id;
    apt:=r.apartment_ref; ticket:=r.ticket_number;
    header:=(CASE WHEN kind='request' THEN '📋 NEW SERVICE REQUEST' ELSE '↩️ GUEST REQUEST FOLLOW-UP' END)
      ||E'\nApartment: '||guestcare_telegram.label(apt,100)
      ||E'\nTicket: '||guestcare_telegram.label(ticket,30)
      ||E'\nCategory: '||guestcare_telegram.label(coalesce(cat,'Other'),100)
      ||E'\nDepartment: '||initcap(r.assigned_department)
      ||E'\nPriority: '||upper(r.priority)
      ||E'\nSubject: '||guestcare_telegram.label(r.title,255);
    IF kind='request' THEN
      received:=r.created_at; details:=r.description;
      IF jsonb_typeof(r.requested_items)='array' THEN
        SELECT string_agg(guestcare_telegram.label(x->>'quantity',12)||' × '||guestcare_telegram.label(x->>'name',80),', ')
          INTO items FROM (SELECT value x FROM jsonb_array_elements(r.requested_items) LIMIT 8) q;
        IF nullif(items,'') IS NOT NULL THEN header:=header||E'\nItems: '||left(items,300); END IF;
      END IF;
      IF nullif(r.preferred_time_window,'') IS NOT NULL THEN
        header:=header||E'\nPreferred time: '||guestcare_telegram.label(r.preferred_time_window,100);
      END IF;
      SELECT count(*) INTO photos FROM guestcare.attachments WHERE request_id=r.id AND uploaded_by='guest';
      IF photos>0 THEN header:=header||E'\nPhotos: '||photos||' (view in dashboard)'; END IF;
    ELSE
      received:=c.created_at; details:=c.content;
    END IF;
    footer:=E'\n\nOpen staff requests: https://guest-erp.vercel.app/staff/requests';
  ELSE RETURN NULL;
  END IF;
  header:=header||E'\nReceived: '||to_char(received AT TIME ZONE 'Africa/Addis_Ababa','YYYY-MM-DD HH24:MI')||' EAT'
    ||E'\nAlert ref: '||left(source::text,8)||E'\n\nGuest details:\n';
  -- Telegram accepts at most 4096 characters. Use a conservative total length
  -- budget for Unicode/surrogate pairs, preserving the full original in GuestCare.
  IF length(coalesce(details,''))>greatest(0,1900-length(header)-length(footer)-60) THEN
    details:=left(details,greatest(0,1900-length(header)-length(footer)-60))||E'\n[Long message — read the rest in GuestCare]';
  END IF;
  RETURN header||coalesce(nullif(details,''),'(No additional details)')||footer;
END $$;

-- Secret only read inside owner-only functions. Never include it in error
-- messages, SQL job text, API response, source code, or any outbox field.
CREATE OR REPLACE FUNCTION guestcare_telegram.bot_token()
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE secret text;
BEGIN
  SELECT decrypted_secret INTO secret FROM vault.decrypted_secrets
    WHERE name='guestcare_telegram_bot_token' ORDER BY created_at DESC LIMIT 1;
  IF secret IS NULL OR secret !~ '^[0-9]+:[A-Za-z0-9_-]{20,100}$' THEN RETURN NULL; END IF;
  RETURN secret;
END $$;

-- HTTP is called only from SQL owner setup or the background cron worker,
-- not from guest transactions. Bound outbound time, disable link previews
-- and prevent forwarding/saving via normal Telegram controls.
CREATE OR REPLACE FUNCTION guestcare_telegram.send_text(token text,destination bigint,body text)
RETURNS TABLE(http_status integer,delivered boolean,message_id bigint,retry_seconds integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE response_text text; response_json jsonb; delay_text text;
BEGIN
  PERFORM set_config('http.curlopt_timeout_ms','4000',true);
  PERFORM set_config('http.curlopt_connecttimeout_ms','2000',true);
  BEGIN
    SELECT h.status,h.content INTO http_status,response_text
    FROM extensions.http_post('https://api.telegram.org/bot'||token||'/sendMessage',
      jsonb_build_object('chat_id',destination,'text',body,
        'link_preview_options',jsonb_build_object('is_disabled',true),
        'protect_content',true)::text,'application/json') h;
    response_json:=response_text::jsonb;
    delivered:=coalesce(http_status=200 AND response_json->>'ok'='true',false);
    IF delivered AND (response_json->'result'->>'message_id') ~ '^[0-9]{1,18}$' THEN
      message_id:=(response_json->'result'->>'message_id')::bigint;
    END IF;
    delay_text:=response_json->'parameters'->>'retry_after';
    IF delay_text ~ '^[0-9]{1,7}$' THEN retry_seconds:=least(86400,greatest(1,delay_text::integer)); END IF;
  EXCEPTION WHEN OTHERS THEN
    -- Do not expose response text or raw HTTP error (could contain token).
    http_status:=NULL; delivered:=false; message_id:=NULL; retry_seconds:=NULL;
  END;
  RETURN NEXT;
END $$;

-- Activation is explicit and sends a harmless test into the selected group.
-- A failed test leaves the previous config unchanged. Group must be private
-- and staff-only; a numeric negative Telegram group/supergroup ID is required.
CREATE OR REPLACE FUNCTION guestcare_telegram.enable(destination bigint)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE token text; result record; previous guestcare_telegram.config;
BEGIN
  IF destination IS NULL OR destination>=0 THEN RAISE EXCEPTION 'Enter a negative Telegram group chat ID.'; END IF;
  PERFORM pg_advisory_xact_lock(781235901507);
  token:=guestcare_telegram.bot_token();
  IF token IS NULL THEN RAISE EXCEPTION 'Create the guestcare_telegram_bot_token secret in Supabase Vault first.'; END IF;
  SELECT * INTO result FROM guestcare_telegram.send_text(token,destination,
    E'✅ GuestCare connected\nThe staff group will receive new guest messages, requests and follow-ups.\nhttps://guest-erp.vercel.app/staff');
  IF NOT result.delivered THEN
    RAISE EXCEPTION 'Telegram test failed (HTTP %). Check the bot token, group chat ID, bot membership, and send permission.',coalesce(result.http_status::text,'unavailable');
  END IF;
  SELECT * INTO previous FROM guestcare_telegram.config WHERE singleton;
  IF NOT previous.enabled OR previous.chat_id IS DISTINCT FROM destination THEN
    UPDATE guestcare_telegram.outbox SET state='skipped',completed_at=now(),last_result='destination changed' WHERE state='pending';
  END IF;
  UPDATE guestcare_telegram.config SET enabled=true,chat_id=destination,paused_until='-infinity',
    activation_id=CASE WHEN NOT previous.enabled OR previous.chat_id IS DISTINCT FROM destination
      THEN gen_random_uuid() ELSE previous.activation_id END WHERE singleton;
  RETURN 'Telegram connected. Confirm the test appeared in your intended staff group.';
END $$;

CREATE OR REPLACE FUNCTION guestcare_telegram.disable()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(781235901507);
  UPDATE guestcare_telegram.config SET enabled=false WHERE singleton;
  UPDATE guestcare_telegram.outbox SET state='skipped',completed_at=now(),last_result='disabled by administrator' WHERE state='pending';
END $$;

CREATE OR REPLACE FUNCTION guestcare_telegram.deliver_pending()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg guestcare_telegram.config; job guestcare_telegram.outbox; token text;
  body text; result record; sent integer:=0; attempt integer; backoff integer;
BEGIN
  -- Avoid overlapping manual/cron runs and changing destination mid-send.
  IF NOT pg_try_advisory_xact_lock(781235901507) THEN RETURN 0; END IF;
  SELECT * INTO cfg FROM guestcare_telegram.config WHERE singleton;
  -- Ten-second schedules produce many cron log rows. Prune only this job's
  -- old logs once per day, leaving other jobs and guest records untouched.
  IF cfg.last_cleanup_on IS DISTINCT FROM current_date THEN
    BEGIN
      DELETE FROM cron.job_run_details d USING cron.job j
      WHERE d.jobid=j.jobid AND j.jobname='guestcare-telegram-notifications'
        AND d.end_time<now()-interval '7 days';
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'GuestCare Telegram cron log cleanup unavailable (SQLSTATE %)',SQLSTATE;
    END;
    DELETE FROM guestcare_telegram.outbox WHERE state<>'pending' AND completed_at<now()-interval '30 days';
    UPDATE guestcare_telegram.config SET last_cleanup_on=current_date WHERE singleton;
  END IF;
  IF NOT cfg.enabled OR cfg.paused_until>now() THEN RETURN 0; END IF;
  token:=guestcare_telegram.bot_token();
  IF token IS NULL THEN RETURN 0; END IF;
  UPDATE guestcare_telegram.outbox SET state='skipped',completed_at=now(),last_result='previous activation'
    WHERE state='pending' AND activation_id<>cfg.activation_id;
  UPDATE guestcare_telegram.outbox SET state='failed',completed_at=now(),last_result='expired after 24 hours'
    WHERE state='pending' AND created_at<now()-interval '24 hours';
  -- At most two deliveries per 10-second run (12/minute), below Telegram's
  -- ordinary group bot rate guidance. Transient failures get bounded retries.
  FOR job IN SELECT * FROM guestcare_telegram.outbox
    WHERE state='pending' AND activation_id=cfg.activation_id AND next_attempt_at<=now() ORDER BY created_at,id LIMIT 2 FOR UPDATE SKIP LOCKED
  LOOP
    body:=guestcare_telegram.render_event(job.event_type,job.source_id);
    IF body IS NULL THEN
      UPDATE guestcare_telegram.outbox SET state='skipped',completed_at=now(),last_result='source missing' WHERE id=job.id;
      CONTINUE;
    END IF;
    attempt:=job.attempts+1;
    SELECT * INTO result FROM guestcare_telegram.send_text(token,cfg.chat_id,body);
    IF result.delivered THEN
      UPDATE guestcare_telegram.outbox SET state='delivered',attempts=attempt,completed_at=now(),
        telegram_message_id=result.message_id,last_result='sent' WHERE id=job.id;
      sent:=sent+1;
    ELSIF attempt>=6 THEN
      UPDATE guestcare_telegram.outbox SET state='failed',attempts=attempt,completed_at=now(),
        last_result=coalesce('HTTP '||result.http_status,'transport error') WHERE id=job.id;
    ELSE
      backoff:=greatest(coalesce(result.retry_seconds,0),30*(2^(attempt-1))::integer);
      UPDATE guestcare_telegram.outbox SET attempts=attempt,next_attempt_at=now()+make_interval(secs=>backoff),
        last_result=coalesce('HTTP '||result.http_status,'transport error') WHERE id=job.id;
    END IF;
    IF result.http_status=429 OR result.http_status IN (401,403) THEN
      UPDATE guestcare_telegram.config SET paused_until=now()+make_interval(secs=>greatest(coalesce(result.retry_seconds,60),10)) WHERE singleton;
      EXIT;
    END IF;
  END LOOP;
  RETURN sent;
END $$;

-- Owner-only administrative helpers; never grant guest or staff JWT access.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA guestcare_telegram FROM PUBLIC,anon,authenticated,service_role;
-- Named cron.schedule updates an existing job on reinstall instead of duplicating it.
DO $$ BEGIN
  BEGIN
    PERFORM cron.schedule('guestcare-telegram-notifications','10 seconds','SELECT guestcare_telegram.deliver_pending();');
  EXCEPTION WHEN OTHERS THEN
    -- Older pg_cron releases may not support second-based scheduling.
    PERFORM cron.schedule('guestcare-telegram-notifications','* * * * *','SELECT guestcare_telegram.deliver_pending();');
  END;
END $$;
COMMIT;
