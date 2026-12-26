import pg from "pg";
import fs from "node:fs";
import assert from "node:assert/strict";
const connectionString = process.env.EMPTY_TEST_DATABASE_URL;
if (
  !connectionString ||
  !["127.0.0.1", "localhost"].includes(new URL(connectionString).hostname)
)
  throw Error("Use a fresh, disposable local PostgreSQL cluster");
const pool = new pg.Pool({ connectionString, max: 30 });
try {
  await pool.query(
    "create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key,email text);create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$; insert into auth.users select gen_random_uuid(),n::text from generate_series(1,150)n;",
  );
  await pool.query(
    fs.readFileSync("supabase/migrations/20261226000000_booking.sql", "utf8") +
      "\n" +
      fs.readFileSync("supabase/migrations/20261226010000_seats.sql", "utf8") +
      "\n" +
      fs.readFileSync("supabase/migrations/20261226020000_group.sql", "utf8") +
      "\n" +
      fs.readFileSync("supabase/migrations/20261226030000_live.sql", "utf8") +
      "\n" +
      fs.readFileSync("supabase/migrations/20261226040000_edit.sql", "utf8") +
      "\n" +
      fs.readFileSync(
        "supabase/migrations/20261226050000_revision_filter.sql",
        "utf8",
      ),
  );
  const { rows } = await pool.query("select id from auth.users");
  const race = async ({ id }, q) => {
    const c = await pool.connect();
    try {
      await c.query("select set_config('test.uid',$1,false)", [id]);
      return (await c.query(q)).rows[0];
    } catch (e) {
      if (!/All seats|just reserved/.test(e.message)) throw e;
      return null;
    } finally {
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
  console.log(
    "150 contenders, 1 winner for E5. 150 attempts, 100 reservations. 150 scans, 1 admission.",
  );
} finally {
  await pool.end();
}
