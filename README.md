# Tech stack

- **Frontend** — HTML, CSS, JavaScript, Canvas 2D, Vite
- **Backend** — Supabase Edge Functions (TypeScript, Deno)
- **Database** — PostgreSQL
- **Authentication** — Supabase Auth
- **Payments** — Cashfree Payments Sandbox
- **QR tickets** — qrcode, jsQR
- **Testing** — Node.js, Deno, PGlite, Playwright
- **Hosting** — GitHub Pages, Supabase

## Event rules

Growling Loud has 100 numbered seats at ₹199 each. The database allows one active hold per account and up to four tickets including confirmed seats. Creating or replacing a hold counts toward a limit of six per minute. An edit preserves the original five-minute deadline.

When all seats are taken and some are still on hold, students can join a FIFO waiting list. Each released seat becomes a five-minute hold for one eligible account. The timer starts at assignment. Students see their place and offer on the booking page and in My tickets. No email or push alerts are sent. Hold edits pause while the list is active. Students and staff can still release holds before checkout. The queue closes when all 100 tickets are confirmed.

## Supabase setup

1. Enable email confirmation in Supabase Auth and configure the site redirect URL. Configure the frontend values from `.env.example`. Keep all Cashfree and recovery secrets server-side.
2. Apply migrations in order with `supabase db push` against the intended project. The two latest migrations add the booking policy, queue, staff audit fields and recovery jobs. Give organizers access by adding their Auth UUIDs to `fest.staff`. The public overview has aggregate inventory only.
3. Students can book and join the waiting list with any confirmed email address. The cap is per Auth account.
4. Set the Edge Function secrets `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY` and a separate random `RECOVERY_KEY`. Deploy with `supabase functions deploy payment`. The endpoint checks Cashfree signatures, user sessions or the private scheduler key. Keep Cashfree in Sandbox and enable payment success webhooks.
5. In Supabase Vault, set `encore_payment_url` to the full project HTTPS URL ending in `/functions/v1/payment` and `encore_recovery_key` to the same value as `RECOVERY_KEY`. Check that both jobs below are active. The migration schedules them where pg_cron, pg_net and Vault are available. Without Vault settings no payment requests are sent.
6. Build with `npm run build` and publish the generated frontend after the backend is ready.

```sql
select jobname, active from cron.job where jobname in ('encore-queue','encore-payments');
```

Queue promotion also runs during availability checks. The payment job leases up to 20 orders per minute, checks unsettled orders for 24 hours after expiry and keeps following unresolved refunds. Verify HTTP results in the Edge Function logs. Staff can recheck orders and refunds from the dashboard. A failed or stalled refund requires follow-up in Cashfree. Never issue a replacement ticket solely from a payment screenshot.

At the gate, compare the ticket seat and booking details with the attendee's ID. Each group member has a separate QR. If a scan loses connectivity, verify the entry timestamp and operator in the staff ledger before admitting or turning anyone away. Downloaded passes work offline, but check-in needs a connection.

## Verification

- `npm test` runs the migration, fairness, inventory, refund, queue and ticket tests in PGlite.
- `npm run test:payment` uses Deno with mocked Cashfree and Supabase responses.
- `npm run test:ui` uses Chromium with an intercepted test origin and no live charges.
- `node scripts/performance.js <build-directory>` benchmarks a production build with mocked inventory in Chromium at 1440 × 900 and 2× pixel density. It samples CPU, canvas pixels, JavaScript heap and drag frame timing. Private renderer and GPU process memory requires Linux access to `/proc`. Compare builds on the same machine with other workloads idle.
- Run `node scripts/race.js` only with `EMPTY_TEST_DATABASE_URL` pointing at a fresh disposable local PostgreSQL cluster. It creates roles and tables. It runs 150 contenders per burst, using 30 connections by default. Use `RACE_CONNECTIONS=150` with sufficient PostgreSQL connection slots to test all 150 concurrently. Reported latency includes pool wait and excludes deployed network and payment services.
