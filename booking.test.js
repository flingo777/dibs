import { bestSeats, seats } from "./seats.js";
import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
test("capacity, expiry, payment and entry invariants", async () => {
  const db = new PGlite();
  await db.exec(`create role anon;create role authenticated;create role service_role;
 create schema auth;create table auth.users(id uuid primary key,email text);
 create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
 insert into auth.users select gen_random_uuid(),n::text from generate_series(1,101)n;`);
  await db.exec(
    readdirSync("supabase/migrations")
      .filter((name) => name.endsWith(".sql"))
      .sort()
      .map((name) => readFileSync("supabase/migrations/" + name, "utf8"))
      .join("\n"),
  );
  const one = async (sql, args = []) =>
    Object.values((await db.query(sql, args)).rows[0])[0];
  const login = (n) =>
    one(
      "select set_config('test.uid',(select id::text from auth.users where email=$1),false)",
      [String(n)],
    );
  // PGlite lacks the safeupdate hook used by the hosted REST API.
  assert.match(
    await one(
      "select prosrc from pg_proc where oid='fest.signal_change()'::regprocedure",
    ),
    /update public\.fest_revision[^;]+where\s+singleton/i,
  );
  const reserve = () => one("select reserve()");
  await login(1);
  await assert.rejects(one("select reserve(101)"), /Invalid or duplicate/);
  const revision = () => one("select revision from public.fest_revision");
  const initial = await revision();
  const held = await one("select reserve(45)");
  assert.ok((await revision()) > initial);
  assert.ok((await one("select fest_status()")).next_expiry);
  await db.exec("set role anon");
  await revision();
  await assert.rejects(
    one("update public.fest_revision set revision=1 returning revision"),
    /permission denied/,
  );
  await db.exec("reset role");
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
  // A paid account can reserve more without disturbing the first QR.
  await db.exec("update fest.bookings set expires=now() where ticket is null");
  const group = (ids) => one("select reserve_many($1::integer[])", [ids]);
  await assert.rejects(group([3, 3]), /duplicate/);
  await assert.rejects(group([3, 100]), /just reserved/);
  assert.equal((await one("select fest_status()")).remaining, 99);
  const temp = await group([3, 4]);
  const change = (id, ids) =>
    one("select change_hold($1,$2::integer[])", [id, ids]);
  const deadline = (await one("select fest_status()")).mine.expires;
  await assert.rejects(change(temp, [3, 100]), /just reserved/);
  assert.deepEqual((await one("select fest_status()")).mine.seats, [3, 4]);
  const replacementGroup = await change(temp, [3, 4, 5]);
  const updated = (await one("select fest_status()")).mine;
  assert.equal(updated.expires, deadline);
  assert.deepEqual(updated.seats, [3, 4, 5]);
  await one("select release_hold($1)", [replacementGroup]);
  const groupId = await group([5, 6]);
  assert.equal(await group([6, 5]), groupId);
  await login(1);
  await assert.rejects(group([6, 7]), /just reserved/);
  await login(101);
  const record = await one("select payment_record($1,'pair')", [groupId]);
  assert.deepEqual(record.seats, [5, 6]);
  await assert.rejects(change(groupId, [6, 7]), /checkout started/);
  await assert.rejects(
    one("select release_hold($1)", [groupId]),
    /checkout started/,
  );
  for (let i = 0; i < 2; i++)
    assert.equal(
      await one("select settle('pair','payment2',true)"),
      "confirmed",
    );
  const passes = (await one("select fest_status()")).tickets;
  assert.equal(new Set(passes.map((t) => t.ticket)).size, 3);
  for (const t of passes.filter((p) => p.seat !== 100)) {
    assert.equal((await one("select gate($1)", [t.ticket])).result, "Admit");
    assert.equal(
      (await one("select gate($1)", [t.ticket])).result,
      "Already checked in",
    );
  }
  const stale = await group([7, 8]);
  await one("select payment_record($1,'expiredpair')", [stale]);
  await db.exec("update fest.bookings set expires=now() where ticket is null");
  await login(1);
  const attendeeHold = await group([8]);
  assert.equal(
    await one("select settle('expiredpair','latepair',true)"),
    "refund",
  );
  assert.deepEqual(
    (await one("select fest_status()")).taken.sort((a, b) => a - b),
    [5, 6, 8, 100],
  );
  assert.equal((await one("select fest_status()")).orders.length, 0);
  await login(101);
  await one("select track_refund('latepair','ref','SUCCESS')");
  await one("select track_refund('latepair','ref','PENDING')");
  const late = (await one("select fest_status()")).orders.find(
    (o) => o.id === stale,
  );
  assert.equal(late.issues[0].refund_status, "SUCCESS");
  assert.deepEqual(late.seats, [7, 8]);
  const manage = (id, ids) =>
    one("select organizer_hold($1,$2::integer[])", [id, ids]);
  await login(1);
  await assert.rejects(manage(attendeeHold, [8, 9]), /Organizer/);
  const expiry = (await one("select fest_status()")).mine.expires;
  await login(101);
  await assert.rejects(manage(groupId, []), /checkout/);
  await assert.rejects(manage(attendeeHold, [5, 8]), /taken/);
  const edited = await manage(attendeeHold, [8, 9]);
  await assert.rejects(manage(attendeeHold, []), /changed/);
  assert.equal(
    (await one("select gate()")).filter((r) => r.hold_id === edited).length,
    2,
  );
  await login(1);
  const editedHold = (await one("select fest_status()")).mine;
  assert.deepEqual(editedHold.seats, [8, 9]);
  assert.equal(editedHold.expires, expiry);
  await login(101);
  await manage(edited, []);
  assert.ok(!(await one("select fest_status()")).taken.includes(8));
  const checkoutHold = await group([10]);
  await one("select payment_record($1,'checking')", [checkoutHold]);
  await assert.rejects(manage(checkoutHold, [11]), /checkout/);
  await db.exec("set role anon");
  const summary = await one("select fest_overview()");
  assert.deepEqual(summary, { sold: [5, 6, 100], held: [10], checked: 3 });
  await db.exec("reset role");
  await db.close();
});

test("seat finder ranks central seats, respects aisles, and wraps around", () => {
  assert.deepEqual(bestSeats(2, []), [5, 6]);
  assert.deepEqual(bestSeats(4, []), [4, 5, 6, 7]);
  for (const available of [
    [3, 4],
    [7, 8],
    [10, 11],
    [20, 21],
    [1, 3],
  ]) {
    assert.deepEqual(
      bestSeats(
        2,
        seats.filter((id) => !available.includes(id)),
      ),
      [],
    );
  }
  const taken = seats.filter((id) => ![2, 3, 5, 6].includes(id));
  assert.deepEqual(bestSeats(2, taken, [5, 6]), [2, 3]);
  assert.deepEqual(bestSeats(2, taken, [2, 3]), [5, 6]);
  assert.deepEqual(bestSeats(1, seats), []);
  assert.deepEqual(bestSeats(5, []), []);
});
