# Encore · College fest ticket booking

[Event page](https://flingo.is-a.dev/ticket_booking/) · [Cashfree web checkout](https://www.cashfree.com/docs/payments/online/web/redirect) · [Order API](https://www.cashfree.com/docs/api-reference/payments/latest/orders/create)

This version uses Cashfree Sandbox. The original club brief specifies Razorpay Test Mode, so confirm that the substitution is acceptable before submission.

Growling Loud is a sample campus concert. The event name, date, venue, artist and entry rules are example content. The actual booking constraints are **100 assigned seats, ₹199 per ticket and five minutes per hold**. One account can have multiple tickets and one active group hold at a time.

## Picking a seat

Drag the 3D venue to orbit, or use Seat map for a flat layout. Click any green chair to select it. Selected seats are light blue, and taken seats are gray. Click again to remove a seat. The row and seat controls move the preview, then Add or Remove changes the selection. With the canvas focused, use arrow keys to move and Space to toggle. Open the preview or press Enter to look around from the selected position. Use the arrows in that view to compare nearby seats. Escape goes back. Pause freezes ambient motion. The app also follows the system reduced motion setting.

The ten rows A–J, stage dimensions, rake and aisles are illustrative. A view is a simulation without other attendees or temporary obstructions. In `venue.js`, one set of 100 world positions drives the overview, seat hit testing, and a camera at a seated eye height of 1.35 m. The renderer projects 3D points onto a Canvas 2D surface. Chair cushions, armrests, acoustic panels and the moving monochrome waves are drawn in code across `venue.js` and `art.js`. No generated photos or downloaded scene assets are used.

Opening a seat preview moves the virtual camera along an arc to that row. The small preview then becomes a locator map. The rolling entrance, hover lift and ripple after selecting a seat are visual offsets. Click targets stay in place so another seat can still be picked accurately. The stage lettering uses custom vector outlines over a continuous animated mesh of lines. The checkout price shows the unit price before selection and switches to the group total when a seat is added.

There is no default selection. The camera can show a seat without adding it to checkout. Reserve sends the selected integer IDs to PostgreSQL. Row A is 1–10, row B is 11–20, and so on. A unique index prevents two tickets for the same seat. The public feed lists occupied IDs without attendee details. A reservation is checked again on the server because another person can book between refreshes. The seat migration assigns older valid bookings from the centre outward and keeps their QR codes.

## How I would explain it in a club review

The browser displays the event and starts checkout. PostgreSQL decides who owns a seat. A Supabase Edge Function talks to Cashfree so that a visitor cannot change the price, declare a payment successful or read the gateway secret. GitHub Pages only serves the built HTML, CSS, JavaScript and fonts.

1. **Sign in.** Supabase Auth handles email and password sessions. Everyone can see the available count. Signed-in users can read their own latest booking and all of their confirmed tickets. Organizer privileges come from a private database table. Editing the page or signup metadata cannot grant access.
2. **Reserve.** The reserve_many function takes a PostgreSQL transaction advisory lock for this event. Think of two requests arriving for seat 100. The first verifies that the requested seat is free and inserts a hold. The second waits for that transaction to finish and sees that the seat is taken. The database validates all IDs together. If any are unavailable, no seats are held. Retrying the same set returns the original booking without extending the timer. The first seat holds the order ID, and the other seats reference that parent row. Release and edit seats is available until the Cashfree order has been created. No payment network calls run inside this lock.
3. **Expire.** A booking counts if it has a ticket or the database clock is before its expiry. An expired row stops using capacity immediately without a cleanup job. We keep it to match delayed payments. The browser refreshes every ten seconds and displays a countdown adjusted to server time. A stale screen cannot allocate a seat.
4. **Pay.** The Edge Function checks the caller and booking owner, then creates a Cashfree Sandbox order for ₹199 times the number of seats read from PostgreSQL. Two seats cost ₹398. The reservation UUID determines the merchant order ID and idempotency key. Retrying reuses the same order. The browser receives a payment session ID for the Cashfree v3 checkout modal. The integration uses a sample phone number for sandbox testing.
5. **Verify.** The browser requests a status check when checkout returns. A PAYMENT_SUCCESS_WEBHOOK notification also works when the tab closes. The server verifies the Base64 HMAC-SHA256 of the timestamp followed by the untouched webhook body using the Cashfree secret. Both paths fetch the order and payment list from Cashfree. A ticket requires a PAID order, a matching SUCCESS payment, the expected price and currency, and a completion time within the hold.
6. **Settle.** Cashfree Sandbox rejected order expiry under 15 minutes. The provider order therefore expires 16 minutes after the five-minute booking deadline. The page reloads if checkout is open at the deadline. The server checks the payment completion time independently, falling back to the payment timestamp if completion time is unavailable. A late payment triggers a refund request. An on-time payment reported late can still receive a ticket if all seats in the original group remain free. Otherwise it goes to refund review. The same database lock protects both paths. Repeated confirmations return the same ticket. A refund ID records a request. Check final settlement in Cashfree. The database groups late payments and amount mismatches under the same validation error.
7. **Enter.** Each seat gets a separate random QR UUID, even when several seats share one payment. My tickets lets you switch between QR codes and download each one. The organizer scans with the camera or pastes the code. A single conditional UPDATE records the organizer and timestamp only when the ticket has never been used. Concurrent scans can admit once. Compare the displayed email with the college ID because a screenshot can be copied. Inspect duplicate warnings before resolving a dispute. A network error is not evidence of a fake ticket.

## Run locally

Use Node 22.12+ and npm. Use a new Supabase project with email/password auth enabled. The Supabase CLI needs Docker only if running the entire backend locally.

```sh
npm ci
cp .env.example .env
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push
```

Fill in the two VITE variables in .env from the project's Connect dialog. Use the project URL and public publishable key. Never put the service role or payment secrets in a VITE variable. In Supabase Authentication → URL Configuration set Site URL to your deployed page and allow that URL and http://localhost:5173/ for confirmation redirects. Confirm email before signing in. Configure SMTP for a real audience since the built-in email sender has restrictions.

### Cashfree Sandbox

1. Generate Payment Gateway sandbox credentials in Cashfree. Set CASHFREE_APP_ID and CASHFREE_SECRET_KEY in .env. Only the server uses them. The app calls sandbox.cashfree.com exclusively.
2. Deploy the function and upload only the three server settings. The function accepts webhooks without a Supabase JWT, so it verifies the webhook signature itself. All browser requests require a valid user access token.

```sh
grep '^CASHFREE_' .env > supabase/.env.payment
npx supabase secrets set --env-file supabase/.env.payment
npx supabase functions deploy payment --no-verify-jwt
npm run dev
```

3. The order includes the notification URL https://YOUR_PROJECT_REF.supabase.co/functions/v1/payment. Verify payment success events in the Cashfree dashboard. If domain whitelisting is required, allow the HTTPS site. Cashfree signs notifications with the Payment Gateway secret.
4. Sign in, reserve, open Cashfree Sandbox and use test payment details. Open My tickets and download each QR before arriving. For interrupted checkout use **Check payment status** before trying another payment. If both verification paths fail, reconcile the order ID in Cashfree.

### Give an organizer access

Register and verify a separate organizer account. Run this in the Supabase SQL editor after replacing the sample email. Only a project administrator should do this.

```sql
insert into fest.staff(uid)
select id from auth.users
where email='organizer@example.edu' and email_confirmed_at is not null
on conflict do nothing;
```

Refresh the page. Organizer shows holds, expirations, payment and order IDs, refund issues, confirmed revenue and check-ins. Camera access requires HTTPS or localhost. Use the text code if camera access fails. To revoke access delete that user's row from fest.staff.

## Testing and deployment

- Run `npm test` to execute the real migration in PGlite with a small mock auth schema. It exercises 101 accounts, repeated holds, expiry, late capture after resale, incorrect amount flag, repeated confirmation, access control and QR reuse. PGlite uses a single connection. This is a deterministic regression test, not a load test or a Cashfree integration test.
- Run `npm run test:payment` with Deno installed. Mock responses exercise ownership, order creation, server-side confirmation, webhook signature validation, amount mismatch and late payment refunds.
- For concurrent testing on a disposable project, fill 99 seats and reserve in two signed-in browsers together. Only one new hold should succeed. Scan the same paid QR from two organizer sessions and check for a single admission. Test the five-minute cutoff, a cancelled checkout, invalid signatures, webhook redelivery and closing the browser after paying.
- Run `npm run build`. Publish the contents of dist/ to the gh-pages branch and select that branch's root in GitHub Pages settings. The relative asset base works in a repository subdirectory. Rebuild when changing the public Supabase settings. Keep .env files out of Git.
- Main files are index.html and style.css for layout, main.js for the UI, supabase/migrations for the database rules and supabase/functions/payment/index.ts for Cashfree.

## Tradeoffs

The lock serializes a short database operation for one small event. It does not guarantee strict queue order across the internet. For multiple shows use an event-specific lock and capacity. A verified account is not proof of a unique student. For a public launch restrict signups to college identities, add rate limiting and monitor provider quotas. Expired rows are retained for reconciliation. Archive them after the dispute period. There is no offline admission or automatic reconciliation of refunds initiated outside this app. The event schedule is display content and sales must be closed administratively after the fest.

### Reproduce the concurrency test

Use a fresh disposable **local PostgreSQL cluster** with an empty database and a role that can create test roles. This script installs a mock auth schema and the migration. It leaves test data in that cluster. Never use your Supabase database here.

```sh
EMPTY_TEST_DATABASE_URL=postgres://postgres:password@127.0.0.1:5432/postgres node scripts/race.js
```

The test races 150 requests for the same pair, then sends 150 requests for seat E5 and asserts that one succeeds. After expiring that hold, it submits 150 reservations through a pool of 30 connections and asserts exactly 100 successes. It then confirms a ticket and asserts exactly one admission across 150 check-ins.
