import { createClient } from "npm:@supabase/supabase-js@2";
const env = (name: string) => Deno.env.get(name) || "";
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
const key = env("RAZORPAY_KEY_ID"),
  secret = env("RAZORPAY_KEY_SECRET"),
  hook = env("RAZORPAY_WEBHOOK_SECRET");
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
async function verify(message: string, signature: string, password: string) {
  if (!/^[a-f0-9]{64}$/.test(signature)) return false;
  const encoder = new TextEncoder();
  const k = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    "HMAC",
    k,
    Uint8Array.from(signature.match(/../g)!, (s) => parseInt(s, 16)),
    encoder.encode(message),
  );
}
async function razor(path: string, body?: object) {
  const response = await fetch("https://api.razorpay.com/v1/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Basic " + btoa(key + ":" + secret),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw Error("Gateway " + response.status);
  return response.json();
}
async function reconcile(oid: string, pid: string) {
  if (!/^pay_[a-zA-Z0-9]+$/.test(pid)) throw Error("Invalid payment");
  const p = await razor("payments/" + pid);
  if (p.order_id !== oid || p.id !== pid) throw Error("Order mismatch");
  if (p.status !== "captured" || p.amount_refunded) return "pending";
  const state = await rpc("settle", {
    oid,
    pid,
    valid: p.amount === 19900 && p.currency === "INR",
  });
  if (state === "refund") {
    const refund = await razor("payments/" + pid + "/refund", {
      amount: p.amount,
    });
    await rpc("log_refund", { pid, ref: refund.id });
  }
  return state;
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (!key.startsWith("rzp_test_") || !secret || !hook)
    return reply({ message: "Razorpay Test Mode needs configuration." }, 503);
  try {
    const raw = await req.text(),
      signature = req.headers.get("x-razorpay-signature");
    if (signature) {
      if (!(await verify(raw, signature, hook))) return reply({}, 401);
      const event = JSON.parse(raw);
      if (event.event === "payment.captured") {
        const p = event.payload.payment.entity;
        await reconcile(p.order_id, p.id);
      }
      return reply({ ok: true });
    }
    if (!req.headers.get("authorization")?.startsWith("Bearer "))
      return reply({}, 401);
    const {
      data: { user },
    } = await db.auth.getUser(
      (req.headers.get("authorization") || "").replace(/^Bearer /, ""),
    );
    if (!user) return reply({}, 401);
    const { bid, proof, check } = JSON.parse(raw);
    let b = await rpc("payment_record", { bid });
    if (!b || b.uid !== user.id) return reply({}, 403);
    if (b.ticket) return reply({ state: "confirmed" });
    if (proof) {
      const pid = proof.razorpay_payment_id;
      if (
        !(await verify(
          b.order_id + "|" + pid,
          proof.razorpay_signature,
          secret,
        ))
      )
        return reply({}, 403);
      return reply({ state: await reconcile(b.order_id, pid) });
    }
    if (b.order_id) {
      const payments = await razor("orders/" + b.order_id + "/payments");
      for (const p of payments.items) {
        if (p.status === "captured")
          return reply({ state: await reconcile(b.order_id, p.id) });
        if (p.status === "authorized") return reply({ state: "pending" });
      }
    }
    if (check || Date.parse(b.expires) <= Date.now())
      return reply({ state: "unpaid" });
    if (!b.order_id) {
      const order = await razor("orders", {
        amount: 19900,
        currency: "INR",
        receipt: bid,
      });
      b = await rpc("payment_record", { bid, oid: order.id });
    }
    if (!b.order_id || Date.parse(b.expires) <= Date.now())
      return reply({ state: "unpaid" });
    return reply({ key, order_id: b.order_id, expires: b.expires });
  } catch (e) {
    console.error((e as Error).message);
    return reply(
      {
        message:
          "Payment verification unavailable. Check My ticket before retrying.",
      },
      502,
    );
  }
});
