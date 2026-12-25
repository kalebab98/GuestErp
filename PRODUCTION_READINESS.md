# GuestCare production-readiness branch
**Status: implementation candidate — not approved for production yet.**

This branch replaces the silent browser-only persistence pattern with confirmed
Supabase writes, removes demo operational records from live mode, and adds
staff Auth and reservation-bound guest RPCs. Existing main and deployed
website are unchanged. The new SQL migrations and rollback-only acceptance tests passed against an isolated embedded PostgreSQL engine with simulated Supabase roles, Auth helpers, storage and publication. They have **not** yet been executed against the actual Supabase database, so the live integration is not certified.

## Staging cutover (required before production)
1. Back up the current guestcare schema and audit the existing data. Keep
   real stays, contacts, requests and settings. Review any sample/QA data;
   do not delete records automatically or import browser caches.
2. In a separate test Supabase project with the guestcare schema exposed
   through the API, apply migrations 01–06 (if not already applied), then
   `20261225000007_confirmed_persistence.sql` and
   `20261225000008_staff_guest_authorization.sql`, in order. On an existing
   database do **not** rerun the old seed migrations.
3. Provision named staff users using Supabase Auth, with strong passwords.
   An administrator must set trusted **app_metadata** `guestcare_staff: true`
   (not editable user_metadata), and add their corresponding Auth user UUID,
   display name and department to `guestcare.staff_directory`.
   The old hardcoded website credentials are removed; rotate them wherever
   reused. Do not expose the service-role key in the browser.
4. Verify catalog categories, each apartment and actual active stays, all
   contact numbers, Wi-Fi, FAQs, branding, service items, directory and
   presets. Seed migration 07 only creates the 16-unit directory if the key
   is absent (no fake guests); check the unit descriptions with the property.
   Existing recorded settings are kept. Empty catalogs remain empty until
   configured.
5. Connect the frontend preview to the staging URL and public anon/publishable
   key using `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Production
   never uses demo mode. For a local-only demo, set `VITE_DEMO_MODE=true`
   and run `npm run dev`. Demo login: demo@example.test / demo.
6. Run `supabase/tests/production_readiness.sql` in the staging SQL editor.
   It uses QA fixtures in a transaction that rolls back; verify no errors.
   The same tests can also be run on simulated PostgreSQL using `npm run test:db-local`.
7. Run the full browser acceptance matrix below with separate guest and staff
   browsers. Fix all failures before production. Confirm no policy exists in
   the actual database which grants excessive access through another schema or
   storage bucket. Apply security cutover and deploy the matching frontend
   together during an agreed window — older frontend will no longer work.

## Acceptance matrix
- Direct staff URL without sign-in redirects; an ordinary authenticated
  account without the trusted staff claim is denied; staff sign-in/out works.
- Generate an active-stay QR. Scan it on a second device. Invalid tokens,
  expired stays, revoked QR and room-only URLs must fail.
- Guest submits a uniquely labeled request with items and preferences.
  Confirm row + initial history in Supabase. Another guest must not see it.
- Staff sees the request without full page reload; assign a real roster
  member/department and notes; verify request and assignment records.
- Staff adds a public reply and internal note. Only public reply appears to
  the guest. Verify database comments and identity.
- Resolve and confirm/reopen. Check history and guest satisfaction in the
  database. Simultaneous edit conflict must not silently overwrite status.
- Guest submits private feedback; staff records follow-up; verify feedback,
  actions and health readouts. Verify in-app notifications from database.
- Change and restore each staff-controlled setting, check guest device and
  Supabase respectively. Reject/interrupt a write: show failure, no fake save.
- Update a stay, check out, and generate a new guest pass; old guest must not
  see the replacement guest's data.
- Verify empty database views, mobile responsiveness, loading/error states,
  actual reports and cross-device synchronization.
- Confirm production build and complete regression suite.

## Deliberate decisions and remaining limitations
- Guest photo uploading is intentionally disabled until token-scoped upload
  authorization and secure signed retrieval are implemented. No fake paths.
- The in-app notification feed is database-backed; clearing it dismisses the
  shared staff feed. External email/push delivery is not implemented.
- Apartment/stay data is currently a single JSON setting, not an integrated
  external PMS. JSON settings use compare-and-set to reject concurrent stale writes; normalize the data before high-concurrency operation.
- Staff queries read paginated history instead of silently limiting reports to the first page. For large multi-property deployments, replace client aggregation and polling with server-side reports and paginated views.
- Realtime subscriptions fall back to 10-second refresh; a staging test is
  mandatory. Browser-side QR recovery is only a staff-device cache; stored
  session validity is confirmed in the database.
- The migration is intentionally staged separately, not silently run against
  production. New staff accounts and real property data are prerequisites.

## Permanent apartment QR labels

Apply `20261225000009_permanent_apartment_qr.sql` after the authorization
cutover. It is additive and does not change existing stay or request records.
Use the deployed production URL to print the 16 apartment labels once. They
contain only the unit locator (`/portal?unit=1A`), never a guest name or secret.
At check-in, reception records the current stay in Apartments & QR Codes and
shares the displayed 12-character stay access code privately. The code is
retrieved from a staff-only Supabase RPC; refreshes and multiple staff devices
retrieve the same code for the same active stay. A new stay gets a new code.
Always mark a guest checked out before checking in another guest, even when
both guests have the same name. Reset code revokes the current stay's existing
passes, not the permanent printed QR. Guests already using an older secure QR
link can still use that link until checkout/revocation.

The SQL acceptance test `supabase/tests/permanent_apartment_qr.sql` checks
permission boundaries, code reuse, apartment isolation, reset, checkout and
replacement, in a transaction that rolls back. Run `npm run test:db-local` and
`npm run test:e2e` with an isolated demo server before changing production.
