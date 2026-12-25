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
`);
for (const filename of readdirSync(root+'/migrations').sort()) {
  let sql=readFileSync(root+'/migrations/'+filename,'utf8');
  // PGlite doesn't bundle these optional extensions; the project uses core
  // gen_random_uuid/sha256. Auth/storage and Realtime are simulated above.
  sql=sql.replace(/CREATE EXTENSION IF NOT EXISTS "[^"]+";/g,'');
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
await db.close();
