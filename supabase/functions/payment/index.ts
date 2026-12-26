import { createClient } from "npm:@supabase/supabase-js@2";
const env = (name: string) => Deno.env.get(name) || "";
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
const appId = env("CASHFREE_APP_ID"),
  secret = env("CASHFREE_SECRET_KEY");
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, apikey, content-type, x-client-info",
};
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers });
async function rpc(name: string, args: Record<string, unknown>) {
  const { data, error } = await db.rpc(name, args);
  if (error) throw error;
  return data;
}
async function verify(raw: string, signature: string, time: string) {
  if (!time || !/^[A-Za-z0-9+/]{43}=$/.test(signature)) return false;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    "HMAC",
    key,
    Uint8Array.from(atob(signature), (c) => c.charCodeAt(0)),
    encoder.encode(time + raw),
  );
}
async function cashfree(
  path: string,
  body?: object,
  idempotency?: string,
  allowMissing = false,
) {
  const res = await fetch("https://sandbox.cashfree.com/pg/orders" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "x-client-id": appId,
      "x-client-secret": secret,
      "x-api-version": "2025-01-01",
      "Content-Type": "application/json",
      ...(idempotency ? { "x-idempotency-key": idempotency } : {}),
    },
    body: JSON.stringify(body),
  });
  if (allowMissing && res.status === 404) return null;
  if (!res.ok) throw Error("Cashfree HTTP " + res.status);
  return res.json();
}
async function reconcile(oid: string) {
  const order = await cashfree("/" + oid);
  if (order.order_id !== oid) throw Error("Wrong order");
  const payments = await cashfree("/" + oid + "/payments");
  type Attempt = { payment_status: string };
  const p = payments.find((item: Attempt) => item.payment_status === "SUCCESS");
  if (order.order_status !== "PAID" || !p) {
    // An active order can already have a bank transfer in progress.
    if (
      p || order.order_status === "PAID" ||
      payments.some((item: Attempt) => item.payment_status === "PENDING")
    ) {
      return { state: "pending", order };
    }
    return {
      state: order.order_status === "ACTIVE" ? "active" : "unpaid",
      order,
    };
  }
  const pid = String(p.cf_payment_id);
  if (p.order_id !== oid || !/^\d+$/.test(pid)) throw Error("Wrong payment");
  const booking = await rpc("payment_record", { bid: oid.slice(7) });
  if (!booking || booking.order_id !== oid) {
    throw Error("Unmatched reservation");
  }
  const completed = Date.parse(p.payment_completion_time || p.payment_time);
  if (!Number.isFinite(completed)) throw Error("Missing payment time");
  const total = 199 * booking.seats.length;
  const valid = completed <= Date.parse(booking.expires) &&
    order.order_amount === total &&
    order.order_currency === "INR" &&
    p.payment_amount === total &&
    p.payment_currency === "INR";
  const state = await rpc("settle", { oid, pid, valid });
  if (state === "refund") {
    // A webhook and a manual check can race, including after a lost response.
    const ref = "refund_" + pid;
    const path = "/" + oid + "/refunds";
    const lookup = () => cashfree(path + "/" + ref, undefined, undefined, true);
    let refund = await lookup();
    if (!refund) {
      try {
        refund = await cashfree(path, {
          refund_id: ref,
          refund_amount: p.payment_amount,
        }, booking.id);
      } catch (e) {
        refund = await lookup();
        if (!refund) throw e;
      }
    }
    if (refund.refund_id !== ref || refund.order_id !== oid) {
      throw Error("Wrong refund");
    }
    const status = refund.refund_status || "PENDING";
    await rpc("track_refund", { pid, ref, status });
    return {
      state: status === "SUCCESS"
        ? "refunded"
        : ["FAILED", "CANCELLED", "ONHOLD"].includes(status)
        ? "review"
        : "refund",
      order,
    };
  }
  return { state, order };
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (!appId || !secret) {
    return reply({ message: "Cashfree Sandbox needs configuration." }, 503);
  }
  try {
    const raw = await req.text(),
      sig = req.headers.get("x-webhook-signature");
    if (sig !== null) {
      if (
        !(await verify(raw, sig, req.headers.get("x-webhook-timestamp") || ""))
      ) {
        return reply({}, 401);
      }
      const event = JSON.parse(raw);
      if (event.type === "PAYMENT_SUCCESS_WEBHOOK") {
        const oid = event.data.order.order_id;
        if (/^encore_[a-f0-9-]{36}$/.test(oid)) {
          const { state } = await reconcile(oid);
          if (state === "active" || state === "pending" || state === "unpaid") {
            return reply({}, 503);
          }
        }
      }
      return reply({ ok: true });
    }
    const auth = req.headers.get("authorization");
    if (!auth?.startsWith("Bearer ")) return reply({}, 401);
    const {
      data: { user },
    } = await db.auth.getUser(auth.slice(7));
    if (!user) return reply({}, 401);
    const { bid, check } = JSON.parse(raw);
    let b = await rpc("payment_record", { bid });
    if (!b || b.uid !== user.id) return reply({}, 403);
    if (b.ticket) return reply({ state: "confirmed" });
    let order;
    if (b.order_id) {
      const result = await reconcile(b.order_id);
      if (result.state !== "active") return reply({ state: result.state });
      order = result.order;
    }
    if (check || Date.parse(b.expires) <= Date.now()) {
      return reply({ state: "unpaid" });
    }
    if (!b.order_id) {
      // One deterministic order per hold, including retries after a network timeout.
      const oid = "encore_" + b.id;
      order = await cashfree(
        "",
        {
          order_id: oid,
          order_amount: 199 * b.seats.length,
          order_currency: "INR",
          order_expiry_time: new Date(
            Date.parse(b.expires) + 16 * 60000,
          ).toISOString(),
          customer_details: {
            customer_id: user.id,
            customer_phone: "9898989898",
          },
          order_meta: {
            notify_url: env("SUPABASE_URL") + "/functions/v1/payment",
          },
        },
        b.id,
      );
      if (order.order_id !== oid) throw Error("Wrong order");
      b = await rpc("payment_record", { bid, oid });
    }
    if (!b.order_id || Date.parse(b.expires) <= Date.now()) {
      return reply({ state: "unpaid" });
    }
    if (
      order.order_id !== b.order_id ||
      !order.payment_session_id ||
      order.order_status !== "ACTIVE"
    ) {
      throw Error("Invalid session");
    }
    return reply({ session: order.payment_session_id });
  } catch (e) {
    console.error((e as Error).message);
    return reply(
      { message: "Cashfree unavailable. Check My tickets before retrying." },
      502,
    );
  }
});
