import { strict as assert } from "node:assert";
import { createHmac } from "node:crypto";
Deno.test(
  "Cashfree sandbox order, ownership, verification and refund",
  async () => {
    const env = {
      SUPABASE_URL: "https://project.invalid",
      SUPABASE_SERVICE_ROLE_KEY: "mock",
      CASHFREE_APP_ID: "mock",
      CASHFREE_SECRET_KEY: "secret",
      RECOVERY_KEY: "test-only",
    };
    for (const [k, v] of Object.entries(env)) Deno.env.set(k, v);
    const originalFetch = globalThis.fetch,
      originalServe = Deno.serve;
    const bid = crypto.randomUUID(),
      oid = "encore_" + bid;
    const booking = {
      id: bid,
      uid: "owner",
      seats: [4, 5],
      order_id: "",
      expires: new Date(Date.now() + 300000).toISOString(),
    };
    const order = {
      order_id: oid,
      order_amount: 398,
      order_currency: "INR",
      order_status: "ACTIVE",
      payment_session_id: "session",
    };
    const payment = {
      order_id: oid,
      cf_payment_id: "12345",
      payment_amount: 398,
      payment_currency: "INR",
      payment_status: "SUCCESS",
      payment_time: new Date().toISOString(),
      payment_completion_time: new Date().toISOString(),
    };
    let confirmations = 0,
      refunds = 0;
    let refundStatus = "PENDING";
    let attempted = false, organizer = false;
    const previous: { payment_status: string; payment_time: string }[] = [];
    const mock = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = JSON.parse(String(init?.body || "{}"));
      if (url.endsWith("/auth/v1/user")) return Response.json({ id: "owner" });
      if (url.endsWith("/recovery_batch")) return Response.json([oid]);
      if (url.endsWith("/is_organizer")) return Response.json(organizer);
      if (url.endsWith("/refund_key_for")) return Response.json(bid);
      if (url.endsWith("/payment_record")) {
        if (body.oid) booking.order_id = body.oid;
        return Response.json(booking);
      }
      if (url.endsWith("/settle")) {
        if (body.valid) confirmations++;
        return Response.json(body.valid ? "confirmed" : "refund");
      }
      if (url.endsWith("/track_refund")) {
        assert.equal(body.status, refundStatus);
        return Response.json(null);
      }
      assert.ok(url.startsWith("https://sandbox.cashfree.com/pg/orders"));
      if (url.endsWith("/orders")) {
        assert.equal(body.order_amount, 398);
        assert.equal(body.order_id, oid);
        assert.equal(new Headers(init?.headers).get("x-idempotency-key"), bid);
        return Response.json(order);
      }
      if (url.endsWith("/" + oid)) return Response.json(order);
      if (url.endsWith("/payments")) {
        return Response.json(attempted ? [payment, ...previous] : []);
      }
      if (url.endsWith("/refunds/refund_12345")) {
        return refunds
          ? Response.json({
            refund_id: "refund_12345",
            order_id: oid,
            refund_status: refundStatus,
          })
          : new Response(null, { status: 404 });
      }
      if (url.endsWith("/refunds")) {
        assert.equal(body.refund_amount, payment.payment_amount);
        refunds++;
        return Response.json({
          refund_id: body.refund_id,
          order_id: oid,
          refund_status: refundStatus,
        });
      }
      throw Error("Unexpected request");
    };
    globalThis.fetch = mock as typeof fetch;
    let handle!: (r: Request) => Promise<Response>;
    Object.assign(Deno, {
      serve: (handler: typeof handle) => {
        handle = handler;
      },
    });
    try {
      await import("../supabase/functions/payment/index.ts");
      const post = (body: string, headers: Record<string, string>) =>
        handle(
          new Request("https://mock.invalid", {
            method: "POST",
            headers,
            body,
          }),
        );
      const invoke = (check = false) =>
        post(JSON.stringify({ bid, check, order_status: "PAID" }), {
          authorization: "Bearer token",
        });
      assert.equal((await post("{}", { "x-recovery-key": "bad" })).status, 401);
      assert.equal(
        (await post(JSON.stringify({ bid, organizer: true }), {
          authorization: "Bearer token",
        })).status,
        403,
      );
      booking.uid = "someone else";
      assert.equal((await invoke()).status, 403);
      booking.uid = "owner";
      assert.equal((await (await invoke()).json()).session, "session");
      assert.equal((await (await invoke(true)).json()).state, "unpaid");
      attempted = true;
      payment.payment_status = "FAILED";
      assert.equal((await (await invoke(true)).json()).state, "failed");
      assert.equal((await (await invoke()).json()).session, "session");
      previous.push({ payment_status: "PENDING", payment_time: "2025-01-01" });
      assert.equal((await (await invoke(true)).json()).state, "pending");
      previous[0].payment_status = "FAILED";
      payment.payment_status = "USER_DROPPED";
      assert.equal((await (await invoke(true)).json()).state, "cancelled");
      payment.payment_status = "PENDING";
      assert.equal((await (await invoke()).json()).state, "pending");
      payment.payment_status = "SUCCESS";
      const raw = JSON.stringify({
        type: "PAYMENT_SUCCESS_WEBHOOK",
        data: { order: { order_id: oid } },
      });
      const time = String(Date.now());
      const headers = {
        "x-webhook-timestamp": time,
        "x-webhook-signature": createHmac("sha256", env.CASHFREE_SECRET_KEY)
          .update(time + raw)
          .digest("base64"),
      };
      assert.equal((await post(raw + " ", headers)).status, 401);
      assert.equal(confirmations, 0);
      order.order_status = "PAID";
      assert.equal((await (await invoke(true)).json()).state, "confirmed");
      assert.equal(confirmations, 1);
      payment.payment_amount = 199;
      assert.equal((await post(raw, headers)).status, 200);
      assert.equal(refunds, 1);
      payment.payment_amount = 398;
      payment.payment_completion_time = new Date(
        Date.now() + 600000,
      ).toISOString();
      assert.equal((await post(raw, headers)).status, 200);
      assert.equal(refunds, 1);
      refundStatus = "SUCCESS";
      assert.deepEqual(
        await (await post("{}", { "x-recovery-key": "test-only" })).json(),
        { count: 1, failed: 0 },
      );
      assert.equal((await (await invoke(true)).json()).state, "refunded");
      assert.equal(refunds, 1);
      assert.equal(confirmations, 1);
      // A valid second attempt must be considered even when the first one was late.
      previous.push(
        {
          ...payment,
          cf_payment_id: "9876",
          payment_completion_time: new Date().toISOString(),
        } as typeof payment,
      );
      organizer = true;
      booking.uid = "another-attendee";
      const verified = await post(JSON.stringify({ bid, organizer: true }), {
        authorization: "Bearer token",
      });
      assert.equal((await verified.json()).state, "confirmed");
      assert.equal(confirmations, 2);
      assert.equal(refunds, 1);
    } finally {
      globalThis.fetch = originalFetch;
      Object.assign(Deno, { serve: originalServe });
    }
  },
);
