# Telegram staff notifications (GuestExpbot)

GuestCare queues committed guest direct messages, service requests and guest ticket comments in a private database schema. A Supabase cron worker delivers plain-text structured notifications to one explicitly configured staff group. It checks for work every 10 seconds when supported by the installed pg_cron version (otherwise every minute). Guest writes and the Vercel frontend do not depend on Telegram availability.

No frontend environment variable or bot credential belongs in Git. The Telegram token is read from Supabase Vault only by database-owner functions. Staff-only groups are required because the guest message/request content will be forwarded to Telegram. The alert omits booking names/contact information, session credentials, and raw photo files; long text is abbreviated with a dashboard link. A direct message is labeled Front Desk, not AI-classified. Staff continue to reply in GuestCare.

## Connect

1. Regenerate the bot token in @BotFather if it has been shared or exposed. Do not paste the replacement into chats, Git, frontend environment variables, or the SQL Editor.
2. Add the bot to a private staff-only Telegram group with permission to send messages. Post `/setup@GuestExpbot` there. Obtain the group's numeric (negative) chat ID using Telegram Bot API getUpdates. If a webhook is already configured, do not delete it automatically.
3. In the existing Guest Exp Supabase project's Vault UI, create a secret named `guestcare_telegram_bot_token` with the new token.
4. Run `supabase/migrations/20261229000015_telegram_staff_notifications.sql` in the project's SQL Editor. It creates private tables, triggers, the http and pg_cron extensions if needed, and the named scheduled job. The integration remains disabled.
5. Run `SELECT guestcare_telegram.enable(-1001234567890);` using the real group ID. It sends a test message and only enables the integration on a successful Telegram response. Confirm the intended staff group received the test; never activate for a public group.
6. Submit a test guest message and service request using an active apartment; verify the group's alerts and GuestCare records.

## Operate and troubleshoot

Run these queries in the SQL Editor as administrator (not exposed guest or staff APIs):

```sql
SELECT enabled, chat_id, paused_until FROM guestcare_telegram.config;
SELECT state, count(*) FROM guestcare_telegram.outbox GROUP BY state;
SELECT event_type,state,attempts,last_result,created_at
FROM guestcare_telegram.outbox ORDER BY created_at DESC LIMIT 20;
SELECT jobname,schedule,active FROM cron.job WHERE jobname='guestcare-telegram-notifications';
```

The worker retries errors up to six delivery attempts, respecting Telegram rate limits; an event pending for 24 hours is marked failed. Normal processing is at most two alerts per run. Backlogs and API outages can delay delivery. If the transport accepts a send but the connection times out before acknowledgement, a retry can occasionally duplicate an alert; use its stable alert ref to identify duplicates. Guest records remain authoritative in GuestCare.

To stop delivery and discard pending alerts, run `SELECT guestcare_telegram.disable();`. To rotate credentials, update the existing Vault secret (do not create another with the same name), then enable the same authorized group again to test. A group change skips pending events from the old activation; no historical records are backfilled. The worker cleans completed delivery metadata after 30 days and, if permitted, this job's cron logs after seven days.

## Test coverage

`npm run test:db-local` simulates the database, Vault, cron and HTTP transport without calling Telegram. Tests cover guest-only triggers, real QR guest RPCs, formatting, privacy, retries, duplicate prevention in normal successful processing, group switching and API access restrictions. Hosted extensions and Telegram connectivity must be verified during setup.
