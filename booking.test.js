import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
test("capacity, expiry, payment and entry invariants", async () => {
  const db = new PGlite();
  await db.exec(`create role anon;create role authenticated;create role service_role;
 create schema auth;create table auth.users(id uuid primary key,email text);
 create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
 insert into auth.users select gen_random_uuid(),n::text from generate_series(1,101)n;`);
  await db.exec(
    readFileSync("supabase/migrations/20261226000000_booking.sql", "utf8") +
      "\n" +
      readFileSync("supabase/migrations/20261226010000_seats.sql", "utf8"),
  );
  const one = async (sql, args = []) =>
    Object.values((await db.query(sql, args)).rows[0])[0];
  const login = (n) =>
    one(
      "select set_config('test.uid',(select id::text from auth.users where email=$1),false)",
      [String(n)],
    );
  const reserve = () => one("select reserve()");
  await login(1);
  await assert.rejects(one("select reserve(101)"), /Invalid seat/);
  const held = await one("select reserve(45)");
  assert.equal(held, await one("select reserve(45)"));
  await assert.rejects(one("select reserve(44)"), /already have/);
  await login(2);
  assert.deepEqual((await one("select fest_status()")).taken, [45]);
  await assert.rejects(one("select reserve(45)"), /just reserved/);
  for (let i = 1; i <= 100; i++) {
    await login(i);
    await reserve();
  }
  const last = await reserve();
  assert.equal(last, await reserve());
  await one("select payment_record($1,'order1')", [last]);
  await login(101);
  await assert.rejects(reserve, /All seats/);
  await db.exec(
    "update fest.bookings set expires=now() where order_id='order1'",
  );
  const replacement = await reserve();
  assert.equal(await one("select settle('order1','late',true)"), "refund");
  await one("select payment_record($1,'order2')", [replacement]);
  assert.equal(await one("select settle('order2','wrong',false)"), "refund");
  for (let i = 0; i < 2; i++)
    assert.equal(await one("select settle('order2','paid',true)"), "confirmed");
  const status = await one("select fest_status()");
  assert.equal(status.remaining, 0);
  assert.equal(new Set(status.taken).size, 100);
  assert.equal(status.mine.seat, 100);
  await assert.rejects(one("select gate()"), /Organizer/);
  await db.exec("insert into fest.staff values(auth.uid())");
  assert.equal((await one("select gate()")).length, 101);
  const scan = () => one("select gate($1)", [status.mine.ticket]);
  assert.equal((await scan()).result, "Admit");
  assert.equal((await scan()).result, "Already checked in");
  await db.close();
});
