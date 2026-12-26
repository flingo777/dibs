import pg from "pg";
import fs from "node:fs";
import assert from "node:assert/strict";
const connectionString = process.env.EMPTY_TEST_DATABASE_URL;
if (
  !connectionString ||
  !["127.0.0.1", "localhost"].includes(new URL(connectionString).hostname)
)
  throw Error("Use a fresh, disposable local PostgreSQL cluster");
const pool = new pg.Pool({
  connectionString,
  max: Number(process.env.RACE_CONNECTIONS || 30),
});
try {
  await pool.query(
    "create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz default now());create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$; insert into auth.users(id,email) select gen_random_uuid(),n::text from generate_series(1,150)n;",
  );
  await pool.query(
    fs
      .readdirSync("supabase/migrations")
      .filter((name) => name.endsWith(".sql"))
      .sort()
      .map((name) => fs.readFileSync("supabase/migrations/" + name, "utf8"))
      .join("\n"),
  );
  const { rows } = await pool.query("select id from auth.users");
  const timings = [];
  const race = async ({ id }, q) => {
    const started = performance.now();
    const c = await pool.connect();
    try {
      await c.query("select set_config('test.uid',$1,false)", [id]);
      return (await c.query(q)).rows[0];
    } catch (e) {
      if (!/All seats|just reserved/.test(e.message)) throw e;
      return null;
    } finally {
      timings.push(performance.now() - started);
      c.release();
    }
  };
  const groups = await Promise.all(
    rows.map((r) => race(r, "select reserve_many(array[3,4])")),
  );
  assert.equal(groups.filter(Boolean).length, 1);
  await pool.query("update fest.bookings set expires=now()");
  const contenders = await Promise.all(
    rows.map((r) => race(r, "select reserve(45)")),
  );
  assert.equal(contenders.filter(Boolean).length, 1);
  await pool.query("update fest.bookings set expires=now()");
  assert.equal(
    (await Promise.all(rows.map((r) => race(r, "select reserve()")))).filter(
      Boolean,
    ).length,
    100,
  );
  assert.equal(
    (
      await pool.query(
        "select count(distinct seat)::int as seats from fest.bookings where expires>now()",
      )
    ).rows[0].seats,
    100,
  );
  await pool.query(
    "insert into fest.staff select id from auth.users; update fest.bookings set order_id=id::text;select settle(order_id,'p',true) from fest.bookings where expires>now() limit 1",
  );
  assert.equal(
    (
      await Promise.all(
        rows.map((r) =>
          race(
            r,
            "select gate(ticket)->>'result' as state from fest.bookings where payment='p'",
          ),
        ),
      )
    ).filter((x) => x.state === "Admit").length,
    1,
  );
  const waiting = await pool.query(
    "select id from auth.users u where not exists(select from fest.bookings b where b.uid=u.id and (b.ticket is not null or b.expires>now()))",
  );
  assert.equal(waiting.rowCount, 50);
  await Promise.all(waiting.rows.map((r) => race(r, "select waitlist(true)")));
  const first = await pool.query(
    "select uid from fest.waitlist order by position limit 10",
  );
  await pool.query(
    "update fest.bookings set expires=now() where id in (select id from fest.bookings where ticket is null and expires>now() limit 10)",
  );
  await Promise.all(rows.map((r) => race(r, "select fest_status()")));
  const promoted = await pool.query(
    "select uid from fest.bookings where offered",
  );
  assert.deepEqual(
    promoted.rows.map((r) => r.uid).sort(),
    first.rows.map((r) => r.uid).sort(),
  );
  assert.equal(
    (
      await pool.query(
        "select count(distinct seat)::int as seats from fest.bookings where ticket is not null or expires>now()",
      )
    ).rows[0].seats,
    100,
  );
  timings.sort((a, b) => a - b);
  console.log(
    "10 releases offered to the first 10 of 50 waiting. Local p95 including connection wait",
    Math.round(timings[Math.floor(0.95 * timings.length)]),
    "ms across",
    timings.length,
    "requests.",
  );
  console.log(
    "150 contenders, 1 winner for E5. 150 attempts, 100 reservations. 150 scans, 1 admission.",
  );
} finally {
  await pool.end();
}
