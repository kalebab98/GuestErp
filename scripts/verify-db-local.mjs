import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../supabase', import.meta.url));
const db=new PGlite();
await db.exec(`
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticator NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid primary key);
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims', true),''),'{}')::jsonb $$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(auth.jwt()->>'sub','')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT coalesce(auth.jwt()->>'role',current_user) $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon,authenticated;
CREATE SCHEMA storage;
CREATE TABLE storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
CREATE TABLE storage.objects(id uuid default gen_random_uuid(), bucket_id text, name text);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE PUBLICATION supabase_realtime;
-- In-memory doubles for hosted Vault, pg_cron and pgsql-http. No network calls.
CREATE SCHEMA vault;
CREATE TABLE vault.decrypted_secrets(name text, decrypted_secret text, created_at timestamptz DEFAULT now());
CREATE SCHEMA cron;
CREATE TABLE cron.job(jobname text PRIMARY KEY,schedule text,command text,jobid bigint DEFAULT 1);
CREATE TABLE cron.job_run_details(jobid bigint,end_time timestamptz);
CREATE FUNCTION cron.schedule(name text,pattern text,command text) RETURNS bigint LANGUAGE plpgsql AS $$
BEGIN INSERT INTO cron.job(jobname,schedule,command) VALUES(name,pattern,command) ON CONFLICT(jobname) DO UPDATE SET schedule=excluded.schedule,command=excluded.command; RETURN 1; END $$;
CREATE SCHEMA extensions;
CREATE TABLE extensions.fake_telegram_calls(payload jsonb);
CREATE FUNCTION extensions.http_post(uri varchar,body varchar,content_type varchar)
RETURNS TABLE(status integer,content varchar) LANGUAGE plpgsql AS $$
BEGIN
  IF uri NOT LIKE 'https://api.telegram.org/bot%/sendMessage' THEN RAISE EXCEPTION 'Unexpected destination'; END IF;
  INSERT INTO extensions.fake_telegram_calls VALUES(body::jsonb);
  status:=coalesce(nullif(current_setting('qa.telegram_http_mode',true),''),'200')::integer;
  content:=CASE WHEN status=200 THEN '{"ok":true,"result":{"message_id":42}}'
    WHEN status=429 THEN '{"ok":false,"parameters":{"retry_after":45}}' ELSE '{"ok":false}' END;
  RETURN NEXT;
END $$;
`);
for (const filename of readdirSync(root+'/migrations').sort()) {
  let sql=readFileSync(root+'/migrations/'+filename,'utf8');
  // PGlite doesn't bundle these optional extensions; the project uses core
  // gen_random_uuid/sha256. Auth/storage and Realtime are simulated above.
  sql=sql.replace(/CREATE EXTENSION IF NOT EXISTS "[^"]+"(?: WITH SCHEMA [a-z_]+)?;/g,'');
  try { await db.exec(sql); } catch(e) { console.error('FAIL', filename,e.message,e.detail,e.where,e.code); process.exit(1); }
  console.log('PASS',filename);
}
await db.exec("INSERT INTO auth.users(id) VALUES ('abcde000-0000-4000-8000-000000000001'); INSERT INTO guestcare.staff_directory(user_id,display_name,department) VALUES ('abcde000-0000-4000-8000-000000000001','QA Staff','reception');");
try { await db.exec(readFileSync(root+'/tests/production_readiness.sql','utf8')); } catch(e) { console.error('FAIL test',e.message,e.detail,e.where,e.code); process.exit(1); }
console.log('PASS rollback-only guest isolation and persistence SQL test');
try { await db.exec(readFileSync(root+'/tests/permanent_apartment_qr.sql','utf8')); } catch(e) { console.error('FAIL permanent QR test',e.message,e.detail,e.where,e.code); process.exit(1); }
console.log('PASS permanent QR issuance, reuse, apartment isolation, rotation, checkout, replacement, direct messaging and unread isolation');
try { await db.exec(readFileSync(root+'/tests/short_codes_photo_attachments.sql','utf8')); } catch(e) { console.error('FAIL four-digit PIN and photo test',e.message,e.detail,e.where,e.code); process.exit(1); }
console.log('PASS four-digit PIN issuance, attempt lockout, token rotation, private photo persistence and isolation');
try { await db.exec(readFileSync(root+'/tests/passwordless_qr_devices.sql','utf8')); } catch(e) { console.error('FAIL passwordless QR test',e.message,e.detail,e.where,e.code); process.exit(1); }
console.log('PASS passwordless QR: independent devices, private requests/photos, chat replies, checkout/replacement, staff pause/resume and throttling');

// Rehearse the idempotent, nested guide seed against existing branding.
const guideSql=readFileSync(root+'/migrations/20261226000012_stadium_stay_guide.sql','utf8');
const initialGuide=(await db.query("SELECT value->'stayGuide' AS guide FROM guestcare.settings WHERE key='portal_branding'")).rows[0]?.guide;
if(initialGuide?.sections?.length!==14) throw new Error('Stay guide seed must contain all fourteen sections');
await db.exec("UPDATE guestcare.settings SET value=jsonb_build_object('portalBrandName','QA existing property','heroHeadline','Do not overwrite') WHERE key='portal_branding'");
await db.exec(guideSql);
const first=(await db.query("SELECT value FROM guestcare.settings WHERE key='portal_branding'")).rows[0].value;
if(first.heroHeadline!=='Do not overwrite'||first.portalBrandName!=='QA existing property'||first.stayGuide?.sections?.length!==14)throw new Error('Guide seed did not preserve branding');
await db.exec("UPDATE guestcare.settings SET value=jsonb_set(value,'{stayGuide,website}',to_jsonb('https://example.test/'::text)) WHERE key='portal_branding'");
await db.exec(guideSql);
const second=(await db.query("SELECT value FROM guestcare.settings WHERE key='portal_branding'")).rows[0].value;
if(second.stayGuide.website!=='https://example.test/'||second.heroHeadline!=='Do not overwrite')throw new Error('Guide seed is not idempotent');
console.log('PASS stay guide seed preserves staff branding and existing guide edits');


const languagesSql=readFileSync(root+'/migrations/20261226000013_expand_stay_guide_languages.sql','utf8');
const langs=['zh-CN','es','de','ru','pt','tr','hi','ja'];
for(const section of initialGuide.sections) {
  if(Object.keys(section.text).length!==12||langs.some(lang=>!section.text[lang]?.title||!section.text[lang]?.body))throw new Error('Missing guide translations for '+section.id);
}
// Change English in one section, provide a custom Chinese translation in another,
// and add a service-fee mapping. The seed must not overwrite these edits.
const customized=second;
customized.stayGuide.sections.find(s=>s.id==='housekeeping').text.en.body='Custom fee $8';
customized.stayGuide.sections.find(s=>s.id==='arrival').text['zh-CN']={title:'自定义',body:'自定义时间'};
customized.stayGuide.serviceFees={laundry:{enabled:true,sectionIds:['housekeeping'],note:{en:{title:'Laundry',body:'Custom note'}},showReminder:false}};
await db.query("UPDATE guestcare.settings SET value=$1::jsonb WHERE key='portal_branding'",[JSON.stringify(customized)]);
await db.exec(languagesSql);
const after=(await db.query("SELECT value FROM guestcare.settings WHERE key='portal_branding'")).rows[0].value;
if(after.stayGuide.sections.find(s=>s.id==='housekeeping').text.en.body!=='Custom fee $8'||after.stayGuide.sections.find(s=>s.id==='housekeeping').text['zh-CN'])throw new Error('Language seed reused stale fee text');
if(after.stayGuide.sections.find(s=>s.id==='arrival').text['zh-CN'].body!=='自定义时间'||!after.stayGuide.sections.find(s=>s.id==='arrival').text.ja)throw new Error('Language seed overwrote an existing translation or failed to add missing ones');
if(after.stayGuide.serviceFees.laundry.note.en.body!=='Custom note'||after.heroHeadline!=='Do not overwrite'||after.stayGuide.website!=='https://example.test/')throw new Error('Language seed modified unrelated config');
await db.exec(languagesSql);
const again=(await db.query("SELECT value FROM guestcare.settings WHERE key='portal_branding'")).rows[0].value;
if(JSON.stringify(again)!==JSON.stringify(after))throw new Error('Language expansion not idempotent');
console.log('PASS language seed adds eight locales to fourteen sections, preserves custom translations, changed fees and service mappings');
try { await db.exec(readFileSync(root+'/tests/telegram_staff_notifications.sql','utf8')); }
catch(e) { console.error('FAIL Telegram notification test',e.message,e.detail,e.where,e.code); process.exit(1); }
console.log('PASS Telegram: guest-only events, disabled mode, committed queue, formatting, mock delivery/retry, group switching, and API privilege isolation');
await db.close();
