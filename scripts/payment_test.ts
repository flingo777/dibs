// Run with deno test --allow-env scripts/payment_test.ts. No external requests.
import { strict as assert } from "node:assert";
import { createHmac } from "node:crypto";
Deno.test(
  "checkout and webhook signatures plus server-side amount validation",
  async () => {
    const env = {
      SUPABASE_URL: "https://project.invalid",
      SUPABASE_SERVICE_ROLE_KEY: "mock",
      RAZORPAY_KEY_ID: "rzp_test_sample",
      RAZORPAY_KEY_SECRET: "mock-checkout",
      RAZORPAY_WEBHOOK_SECRET: "mock-hook",
    };
    for (const [name, value] of Object.entries(env)) Deno.env.set(name, value);
    const originalFetch = globalThis.fetch;
    let amount = 19900;
    let confirmations = 0,
      refunds = 0;
    const mock = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/auth/v1/user")) return Response.json({ id: "owner" });
      if (url.endsWith("/payment_record"))
        return Response.json({ uid: "owner", order_id: "order_1" });
      if (url.endsWith("/payments/pay_1"))
        return Response.json({
          order_id: "order_1",
          amount,
          currency: "INR",
          status: "captured",
          id: "pay_1",
        });
      if (url.endsWith("/settle")) {
        const valid = JSON.parse(String(init?.body)).valid;
        if (valid) confirmations++;
        return Response.json(valid ? "confirmed" : "refund");
      }
      if (url.endsWith("/refund")) {
        refunds++;
        return Response.json({ id: "rfnd_1" });
      }
      if (url.endsWith("/log_refund")) return Response.json(null);
      throw Error("Unexpected request " + url);
    };
    globalThis.fetch = mock as typeof fetch;
    const originalServe = Deno.serve;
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
      const sign = (data: string, key: string) =>
        createHmac("sha256", key).update(data).digest("hex");
      const proof = (signature: string) =>
        post(
          JSON.stringify({
            bid: "booking",
            proof: {
              razorpay_signature: signature,
              razorpay_payment_id: "pay_1",
            },
          }),
          { authorization: "Bearer token" },
        );
      assert.equal((await proof("0".repeat(64))).status, 403);
      const webhook = JSON.stringify({
        event: "payment.captured",
        payload: { payment: { entity: { id: "pay_1", order_id: "order_1" } } },
      });
      const headers = {
        "x-razorpay-signature": sign(webhook, env.RAZORPAY_WEBHOOK_SECRET),
      };
      assert.equal((await post(webhook + " ", headers)).status, 401);
      assert.equal(confirmations, 0);
      assert.equal(
        (await proof(sign("order_1|pay_1", env.RAZORPAY_KEY_SECRET))).status,
        200,
      );
      assert.equal(confirmations, 1);
      amount = 100;
      assert.equal((await post(webhook, headers)).status, 200);
      assert.equal(confirmations, 1);
      assert.equal(refunds, 1);
    } finally {
      globalThis.fetch = originalFetch;
      Object.assign(Deno, { serve: originalServe });
    }
  },
);
