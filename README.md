# Dibs

Dibs is a ticketing and check-in app for Growling Loud, the headline event of Campus Fest 2027. Attendees can browse a circular seat map, preview their view, reserve seats, pay in Cashfree Sandbox, and download one QR pass per seat. Organizers can review holds, transactions and refunds, then check attendees in at the gate.

[Open the live demo](https://flingo.is-a.dev/dibs/)

The event has **100 seats at ₹199 each**, a **five-minute hold**, and a **four-ticket limit per account** including confirmed tickets. Attendees can sign up with any confirmed email address.

## Local setup

### 1. Install and run the frontend

Use Node.js 22.12 or newer and npm. Install the Supabase CLI to configure your backend and Deno if you plan to run the payment tests.

```sh
git clone https://github.com/flingo777/dibs.git
cd dibs
npm ci
cp .env.example .env.local
```

Set these values in `.env.local` using a Supabase project you control.

| Variable | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | Project API URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Public publishable key |
| `VITE_ORGANIZER_EMAIL` | Email of the organizer account used by the organizer password form |

Vite exposes every `VITE_*` value in the browser. Keep the Supabase service-role key and all Cashfree and recovery secrets on the server.

```sh
npm run dev -- --strictPort
```

Open [http://localhost:5173/](http://localhost:5173/). The frontend needs the configured backend to load inventory and accept bookings.

### 2. Configure Supabase and organizer access

```sh
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
```

- In Supabase Auth, enable email and password sign-up and email confirmation. Set the Site URL to your deployed frontend and add the exact frontend URL and `http://localhost:5173/` to Redirect URLs. [Supabase Auth redirect settings](https://supabase.com/docs/guides/auth/redirect-urls)
- Create and confirm the organizer account in Supabase Auth, then grant access in the SQL Editor using that user's UUID.

```sql
insert into fest.staff (uid)
values ('REPLACE_WITH_ORGANIZER_AUTH_USER_UUID')
on conflict do nothing;
```

A staff member can sign in through the organizer password form or sign in with email and password and open **Organizer**. The demo code `1234` opens an aggregate availability overview. Staff access is checked against `fest.staff` in the database.

### 3. Configure Cashfree Sandbox and recovery

1. Set `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, and a separate random `RECOVERY_KEY` in Supabase Edge Function Secrets. Use Cashfree **Sandbox** credentials.
2. Run `supabase functions deploy payment`. Configure the Cashfree Sandbox payment success webhook to target `https://YOUR_PROJECT_REF.supabase.co/functions/v1/payment`. Whitelist your checkout domain in Cashfree as required. [Cashfree hosted checkout setup](https://www.cashfree.com/docs/payments/online/web/redirect)
3. In Supabase Vault, set `encore_payment_url` to the HTTPS function URL and `encore_recovery_key` to the same value as `RECOVERY_KEY`. These are the identifiers used by the existing migration.
4. Where pg_cron, pg_net and Vault are available, the recovery migration schedules the two jobs below. Confirm that both jobs are active and use the Edge Function logs to verify that scheduled requests reach the function.

```sql
select jobname, active
from cron.job
where jobname in ('encore-queue', 'encore-payments');
```

### 4. Publish the frontend

Set the same public Vite variables for the production build and run `npm run build`. The current deployment publishes the **contents** of `dist/` from the root of the `gh-pages` branch. Keep the full asset directory with `index.html` so that ticket and scanner modules can load on demand.

## Technical decisions

| Decision | Reason |
| --- | --- |
| Vanilla JavaScript, Vite and Canvas 2D | The circular map and seat previews share the same inventory. Canvas buffers are capped on high-density displays, and hidden or paused views stop repainting. |
| Supabase Auth and PostgreSQL RPCs | Booking and staff permissions live in the backend. A transaction-scoped advisory lock serializes inventory writes for this 100-seat event. Group holds are atomic and a unique index prevents two confirmed tickets for one seat. |
| Server timestamps and a FIFO waitlist | The database sets hold deadlines and promotes eligible accounts in join order. Released inventory goes to the queue first. Each offer starts its own five-minute hold. |
| Supabase Realtime with polling fallback | A public revision signal prompts clients to fetch fresh inventory without exposing attendee details. The server rechecks availability when a user reserves. |
| Cashfree verification in a Supabase Edge Function | One deterministic order ID per hold makes retries safe. The function checks the Cashfree order and payment records for the expected amount, INR, and the completion time before settlement. Signed webhooks, attendee status checks and scheduled reconciliation cover interrupted checkout. |
| One QR token per seat | PostgreSQL records check-in with a conditional update and stores the timestamp and organizer ID. Two scanners cannot both record the first admission. |

## Identified edge cases

| Scenario | Handling |
| --- | --- |
| Two attendees select the same seat or overlapping groups | The first valid hold wins. The conflicting transaction fails as a group and the UI refreshes availability. |
| Someone abandons a hold, edits it repeatedly or hits the account cap | The hold expires automatically. Edits preserve the original deadline. The database enforces one active hold and four seats per account, with a rate limit on hold changes. |
| Every seat is held or sold | If some seats are still held, attendees can join the waitlist and watch their position in the app. The queue closes when all 100 tickets are confirmed. |
| Checkout fails, is cancelled or is still pending | A failed or cancelled attempt can be retried while the hold and order allow it. Pending payments remain unconfirmed. My tickets lets the attendee recheck the outcome. |
| A webhook arrives after the booking deadline | A payment completed on time can settle if the seats are still free from competing holds or tickets and the account still qualifies. Payments completed late, mismatched charges, extra successful charges and conflicts enter the refund flow. |
| An attendee closes the tab or the webhook is delayed | Reconciliation leases up to 20 orders per minute. It rechecks unsettled orders for 24 hours after expiry and continues following unresolved refunds. Staff can also recheck orders. Failed or stalled refunds need follow-up in Cashfree. |
| The same QR is scanned twice, or the network drops during check-in | The gate reports **Already checked in** on subsequent scans. If the response is lost, staff can check the seat, timestamp and operator in the ledger before deciding admission. Downloaded passes can be shown offline. Gate validation needs a connection. |

## Tests

```sh
npm test
npm run test:payment
npx playwright install chromium
npm run test:ui
npm run build
```

- `npm test` exercises migrations, inventory, holds, the waitlist, settlement and check-in against a disposable PGlite database.
- `npm run test:payment` uses Deno with mocked Cashfree and Supabase responses. `npm run test:ui` uses Chromium with a mocked backend and checks booking, desktop and mobile seat selection, ticket generation and check-in.
- `node scripts/performance.js dist` benchmarks the built site with mocked inventory. Private browser memory measurements require Linux access to `/proc`.
- `node scripts/race.js` exercises concurrent bookings against PostgreSQL. Set `EMPTY_TEST_DATABASE_URL` to a fresh disposable local PostgreSQL database because the script creates test roles and tables.
