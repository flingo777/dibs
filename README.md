# Encore · College fest ticket booking

[Event page](https://flingo.is-a.dev/ticket_booking/) · [Razorpay Standard Checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/) · [Webhook verification](https://razorpay.com/docs/webhooks/validate-test/)

After Hours is a sample campus concert. The event name, date, venue, artist and entry rules are example content. The actual booking constraints are **100 general admission seats, ₹199 per ticket and five minutes per hold**. One account can have one active hold or confirmed ticket.

## How I would explain it in a club review

The browser displays the event and starts checkout. PostgreSQL decides who owns a seat. A Supabase Edge Function talks to Razorpay so that a visitor cannot change the price, declare a payment successful or read the gateway secret. GitHub Pages only serves the built HTML, CSS, JavaScript and poster.

1. **Sign in.** Supabase Auth handles email and password sessions. Everyone can see the available count. A signed-in user can read their own latest booking. Organizer privileges come from a private database table. Editing the page or signup metadata cannot grant access.
2. **Reserve.** The reserve function takes a PostgreSQL transaction advisory lock for this event. Think of two requests arriving for seat 100. The first checks the count and inserts a hold. The second waits for that transaction to finish, then counts again and sees 100. A repeated request from the same user returns the existing booking without extending its expiry. No payment network calls run inside this lock.
3. **Expire.** A booking counts if it has a ticket or the database clock is before its expiry. An expired row stops using capacity immediately without a cleanup job. We keep it to match delayed payments. The browser refreshes every ten seconds and displays a countdown adjusted to server time. A stale screen cannot allocate a seat.
4. **Pay.** The payment function checks the caller with Supabase Auth, checks ownership, and creates a Razorpay test order for 19,900 paise in INR. Concurrent attempts may create an unused provider order, but the database stores only the first ID and both callers get that same ID. Existing payments are checked before reopening checkout.
5. **Verify.** Checkout returns a payment ID and a signature. The server verifies HMAC-SHA256 using the stored order ID and payment ID. A signed payment.captured webhook provides a second path if the tab closes. It uses the exact raw request body and the separate webhook secret. Both paths fetch payment details from Razorpay. Only a matching captured payment can issue a ticket. An authorized payment still needs capture.
6. **Settle.** The same lock protects delayed confirmations. A late capture can still receive a ticket if capacity remains and the user has no replacement booking. Otherwise the service records an exception and requests a full refund. Duplicate notifications for a confirmed payment return the same ticket. An additional capture on a paid order or incorrect amount/currency goes to refund review. A refund ID means requested, not proof of bank settlement. Check pending refunds in Razorpay before retrying manually.
7. **Enter.** The ticket QR contains a random UUID. The organizer scans with the camera or pastes the code. A single conditional UPDATE records the organizer and timestamp only when the ticket has never been used. Concurrent scans can admit once. Compare the displayed email with the college ID because a screenshot can be copied. Inspect duplicate warnings before resolving a dispute. A network error is not evidence of a fake ticket.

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

### Razorpay Test Mode

1. Switch Razorpay to Test Mode. Generate test API keys and set automatic capture. Put RAZORPAY_KEY_ID (starts with rzp_test_), RAZORPAY_KEY_SECRET and an independently chosen random RAZORPAY_WEBHOOK_SECRET in .env. The handler refuses live keys.
2. Deploy the function and upload only the three server settings. The function accepts webhooks without a Supabase JWT, so it verifies the webhook signature itself. All browser requests require a valid user access token.

```sh
grep '^RAZORPAY_' .env > supabase/.env.payment
npx supabase secrets set --env-file supabase/.env.payment
npx supabase functions deploy payment --no-verify-jwt
npm run dev
```

3. Add a Test Mode webhook for payment.captured at https://YOUR_PROJECT_REF.supabase.co/functions/v1/payment using the same webhook secret. Use a dedicated test account for this event. No real money is required.
4. Sign up, reserve, pay with Razorpay test checkout and open My ticket. Download the QR before arriving. For an interrupted checkout use **Check payment status** before trying another payment. If both the callback and webhook fail, reconcile from the Razorpay dashboard using the order ID.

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

- Run `npm test` to execute the real migration in PGlite with a small mock auth schema. It exercises 101 accounts, repeated holds, expiry, late capture after resale, incorrect amount flag, repeated confirmation, access control and QR reuse. PGlite uses a single connection. This is a deterministic regression test, not a load test or a Razorpay integration test.
- With Deno installed, run `npm run test:payment`. It uses mock HTTP responses to check signed Razorpay Checkout callbacks, tampered webhook bodies and refund routing for a wrong amount. It never sends a payment.
- For concurrent testing on a disposable project, fill 99 seats and reserve in two signed-in browsers together. Only one new hold should succeed. Scan the same paid QR from two organizer sessions and check for a single admission. Test the five-minute cutoff, a cancelled checkout, invalid signatures, webhook redelivery and closing the browser after paying.
- Run `npm run build`. Publish the contents of dist/ to the gh-pages branch and select that branch's root in GitHub Pages settings. The relative asset base works in a repository subdirectory. Rebuild when changing the public Supabase settings. Keep .env files out of Git.
- Main files are index.html and style.css for layout, main.js for the UI, supabase/migrations for the database rules and supabase/functions/payment/index.ts for Razorpay.

## Tradeoffs

The lock serializes a short database operation for one small event. It does not guarantee strict queue order across the internet. For multiple shows use an event-specific lock and capacity. A verified account is not proof of a unique student. For a public launch restrict signups to college identities, add rate limiting and monitor provider quotas. Expired rows are retained for reconciliation. Archive them after the dispute period. There is no offline admission or automatic reconciliation of refunds initiated outside this app. The event schedule is display content and sales must be closed administratively after the fest.

### Reproduce the concurrency test

Use a fresh disposable **local PostgreSQL cluster** with an empty database and a role that can create test roles. This script installs a mock auth schema and the migration. It leaves test data in that cluster. Never use your Supabase database here.

```sh
EMPTY_TEST_DATABASE_URL=postgres://postgres:password@127.0.0.1:5432/postgres node scripts/race.js
```

The test submits 150 reservations through a pool of 30 connections and asserts exactly 100 successes. It then confirms a ticket and asserts exactly one admission across 150 check-ins.
