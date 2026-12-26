import "@fontsource-variable/inter";
import "@fontsource/jetbrains-mono/400.css";
import "./style.css";
import { mount, label } from "./venue.js";
import {
  createIcons,
  Ticket,
  ArrowRight,
  CalendarDays,
  MapPin,
  Timer,
  X,
  UserRound,
  Box,
  Grid2x2,
  ArrowLeft,
  Pause,
  Maximize,
  Move3d,
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  RotateCcw,
  Info,
  ChevronDown,
  Eye,
  Expand,
} from "lucide";
import { createClient } from "@supabase/supabase-js";
import QRCode from "qrcode";
import jsQR from "jsqr";
createIcons({
  icons: {
    Ticket,
    ArrowRight,
    CalendarDays,
    MapPin,
    Timer,
    X,
    UserRound,
    Box,
    Grid2x2,
    ArrowLeft,
    Pause,
    Maximize,
    Move3d,
    ChevronLeft,
    ChevronRight,
    Minus,
    Plus,
    RotateCcw,
    Info,
    ChevronDown,
    Eye,
    Expand,
  },
});
const $ = (id) => document.getElementById(id),
  dialog = document.querySelector("dialog");
const url = import.meta.env.VITE_SUPABASE_URL,
  key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const db = url && key && createClient(url, key);
let user,
  mine,
  offset = 0,
  stream,
  remaining;
const seconds = () =>
  Math.ceil((Date.parse(mine?.expires) - Date.now() - offset) / 1000);
const active = () => mine && !mine.ticket && seconds() > 0;
function stop() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
}
dialog.onclose = stop;
$("close").onclick = () => dialog.close();
function show(html) {
  stop();
  $("body").innerHTML = html;
  $("error").textContent = "";
  if (!dialog.open) dialog.showModal();
}
function fail(e) {
  if (!dialog.open) show("<h2>Unable to continue</h2>");
  $("error").textContent = e.message || "Connection lost. Please try again.";
}
function bind(id, fn) {
  const el = $(id);
  el.onclick = async (e) => {
    e.preventDefault();
    el.disabled = true;
    try {
      await fn();
    } catch (e) {
      fail(e);
    } finally {
      el.disabled = false;
    }
  };
}
async function unwrap(request) {
  const { data, error } = await request;
  if (error) throw error;
  return data;
}
async function refresh() {
  if (!db) throw Error("Booking service is not configured yet.");
  const s = await unwrap(db.rpc("fest_status"));
  mine = s.mine;
  offset = Date.parse(s.now) - Date.now();
  remaining = s.remaining;
  $("desk").hidden = !s.staff;
  taken = s.taken || [];
  $("count").textContent = remaining + " available";
  $("count").classList.add("online");
  if (active() || mine?.ticket) selected = mine.seat || selected;
  else if (taken.includes(selected) && remaining)
    selected = seats.find((id) => !taken.includes(id));
  renderSeat();
}
const seats = Array.from({ length: 100 }, (_, i) => i + 1);
let selected = 45,
  taken = [];
const drawSeat = mount((id) => {
  selected = id;
  renderSeat();
});
function renderSeat() {
  const fixed = !!(mine?.ticket || active());
  const row = Math.floor((selected - 1) / 10);
  $("row").innerHTML = seats
    .slice(0, 10)
    .map(
      (_, i) =>
        '<option value="' +
        i +
        '" ' +
        (seats.slice(i * 10, i * 10 + 10).every((n) => taken.includes(n)) &&
        !fixed
          ? "disabled"
          : "") +
        ">" +
        String.fromCharCode(65 + i) +
        "</option>",
    )
    .join("");
  $("row").value = row;
  $("num").innerHTML = seats
    .slice(row * 10, row * 10 + 10)
    .map(
      (id) =>
        '<option value="' +
        id +
        '" ' +
        (taken.includes(id) && !fixed ? "disabled" : "") +
        ">" +
        (((id - 1) % 10) + 1) +
        "</option>",
    )
    .join("");
  $("num").value = selected;
  $("row").disabled = $("num").disabled = fixed || remaining === 0;
  $("summary").textContent = "1 ticket · " + label(selected);
  $("action").textContent = mine?.ticket
    ? "View ticket"
    : active()
      ? "Continue booking"
      : remaining === 0
        ? "Sold out"
        : "Reserve " + label(selected);
  $("book").disabled = !fixed && remaining === 0;
  $("hint").textContent = mine?.ticket
    ? "Booking confirmed"
    : active()
      ? "Your seat is reserved"
      : "Seat held for 5 minutes at checkout";
  drawSeat(selected, taken, fixed);
}
$("row").onchange = () => {
  const first = Number($("row").value) * 10;
  const desired = first + ((selected - 1) % 10) + 1;
  selected = taken.includes(desired)
    ? seats.slice(first, first + 10).find((id) => !taken.includes(id))
    : desired;
  renderSeat();
};
$("num").onchange = () => {
  selected = Number($("num").value);
  renderSeat();
};
renderSeat();
function auth(next, register = false) {
  if (!db) throw Error("Booking service is not configured yet.");
  show(
    `<h2>${register ? "Create account" : "Sign in"}</h2><form><label>Email<input type=email required id=email autocomplete=email></label><label>Password<input type=password minlength=8 required id=password autocomplete=${register ? "new-password" : "current-password"}></label><button class="primary" id=submit>${register ? "Create account" : "Sign in"}</button></form><button id=switch>${register ? "Already registered? Sign in" : "New here? Create account"}</button>`,
  );
  bind("switch", () => auth(next, !register));
  document.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    $("submit").disabled = true;
    try {
      const credentials = {
        email: $("email").value.trim(),
        password: $("password").value,
      };
      const data = await unwrap(
        register
          ? db.auth.signUp({
              ...credentials,
              options: { emailRedirectTo: location.href.split("#")[0] },
            })
          : db.auth.signInWithPassword(credentials),
      );
      if (!data.session)
        return show(
          "<h2>Check your email</h2><p>Confirm your address, then return here to sign in.</p>",
        );
      user = data.user;
      account();
      await refresh();
      next ? await next() : dialog.close();
    } catch (e) {
      fail(e);
    } finally {
      if ($("submit")) $("submit").disabled = false;
    }
  };
}
function account() {
  $("accountText").textContent = user ? "Account" : "Sign in";
}
bind("account", () => {
  if (!user) return auth();
  show(
    "<h2>Account</h2><p id=who></p><button class=primary id=logout>Sign out</button>",
  );
  $("who").textContent = user.email;
  bind("logout", async () => {
    await unwrap(db.auth.signOut({ scope: "local" }));
    location.reload();
  });
});
bind("info", () =>
  show(
    "<h2>After Hours</h2><p>The Wildcards · Campus Fest 2027<br>20 February · 7:00–9:30 PM IST<br>Open Air Theatre, Main Campus</p><p>Doors open at 6:30 PM. Bring your college ID and the QR code under My ticket.</p><p>Select one seat and open the preview to look around. The 3D theatre is a simulation. Actual sightlines may vary.</p><p>Complete Cashfree Sandbox checkout within five minutes. One ticket per account.</p>",
  ),
);
async function payment(body) {
  const { data, error } = await db.functions.invoke("payment", {
    body: { bid: mine.id, ...body },
  });
  if (error)
    throw Error(
      (await error.context?.json?.().catch(() => null))?.message ||
        "Could not verify payment. Check My ticket before retrying.",
    );
  return data;
}
async function outcome(state) {
  await refresh();
  if (mine?.ticket) return ticket();
  show(
    "<h2>" +
      ({
        refund: "Refund requested",
        pending: "Payment pending",
        unpaid: "No successful payment",
      }[state] || "Checking payment") +
      "</h2><p>Check My ticket for updates. If you completed payment, do not pay again. Contact the organizer with your payment ID if needed.</p>",
  );
}
async function checkout() {
  const order = await payment({});
  if (order.state) return outcome(order.state);
  if (!window.Cashfree)
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://sdk.cashfree.com/js/v3/cashfree.js";
      script.onload = resolve;
      script.onerror = () =>
        reject(Error("Checkout could not load. Try again."));
      document.head.append(script);
    });
  if (seconds() < 1) return ticket();
  const cashfree = window.Cashfree({ mode: "sandbox" });
  dialog.close();
  // Reset the hosted modal at our deadline even though Cashfree orders last longer.
  const cutoff = setTimeout(
    () => location.reload(),
    Math.max(0, Date.parse(mine.expires) - Date.now() - offset),
  );
  let result;
  try {
    result = await cashfree.checkout({
      paymentSessionId: order.session,
      redirectTarget: "_modal",
    });
  } finally {
    clearTimeout(cutoff);
  }
  const { state } = await payment({ check: true });
  if (state === "unpaid" && result?.error) return ticket();
  await outcome(state);
}
async function reserve(requested = selected) {
  if (!db) throw Error("Booking service is not configured yet.");
  try {
    await unwrap(db.rpc("reserve", { requested }));
  } catch (e) {
    await refresh();
    if ($("reserve"))
      show(
        "<h2>Seat unavailable</h2><p>Close this window and select another seat.</p>",
      );
    throw e;
  }
  await ticket();
}
function tick() {
  if (!dialog.open || !$("timer")) return;
  const s = Math.max(0, seconds() || 0);
  $("timer").textContent =
    Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  if (!s) ticket().catch(fail);
}
async function ticket() {
  await refresh();
  if (mine?.ticket) {
    const qr = await QRCode.toDataURL(mine.ticket, { width: 320 });
    return show(
      `<h2>After Hours · ${label(mine.seat)}</h2>${mine.checked ? "Already checked in" : "Confirmed · ₹199"}<img alt="Entry QR code" src="${qr}"><code>${mine.ticket}</code><a class=primary style="display:block;text-align:center;border-radius:30px" download="After-Hours.png" href="${qr}">Download QR</a>`,
    );
  }
  show(
    active()
      ? "<h2>Seat reserved</h2><p>After Hours · Seat " +
          label(mine.seat) +
          "</p>Time left<br><time id=timer></time><button class=primary id=pay>Pay ₹199 · Cashfree Sandbox</button>"
      : "<h2>" +
          (mine ? "Reservation expired" : "My ticket") +
          "</h2><p>" +
          (remaining
            ? "Reserve seat " +
              label(selected) +
              " for ₹199. You’ll have five minutes to pay."
            : "All seats are currently taken.") +
          "</p>" +
          (remaining
            ? "<button class=primary id=reserve>Reserve a seat</button>"
            : ""),
  );
  if ($("reserve")) {
    const seatShown = selected;
    bind("reserve", () => reserve(seatShown));
  }
  if ($("pay")) {
    bind("pay", checkout);
    tick();
  }
  if (mine?.order_id) {
    $("body").insertAdjacentHTML(
      "beforeend",
      "<button id=sync>Check payment status</button>",
    );
    bind("sync", async () => outcome((await payment({ check: true })).state));
  }
}
bind("ticket", () => (user ? ticket() : auth(ticket)));
bind("book", () =>
  !user
    ? auth(ticket)
    : active() || mine?.ticket || !remaining
      ? ticket()
      : reserve(),
);
async function gate() {
  const rows = await unwrap(db.rpc("gate"));
  const paid = rows.filter((r) => r.payment).length;
  show(
    `<h2>Organizer</h2><p>${paid} paid · ₹${paid * 199} · ${rows.filter((r) => r.state === "Checked in").length} checked in</p><button class=outline id=scan>Scan QR</button><video hidden playsinline muted></video><input aria-label="Ticket code" id=code placeholder="Or paste ticket code"><button class=primary id=admit>Check in</button><button id=reload>Refresh transactions</button><div id=rows></div>`,
  );
  for (const r of rows) {
    const p = document.createElement("p");
    p.textContent = [
      r.email,
      r.seat ? label(r.seat) : null,
      r.state,
      new Date(r.created).toLocaleString(),
      r.order,
      r.payment,
      ...(r.issues || []).map(
        (i) =>
          i.payment +
          " " +
          i.reason +
          " " +
          (i.refund || "Refund needs review"),
      ),
    ]
      .filter(Boolean)
      .join(" · ");
    $("rows").append(document.createElement("hr"), p);
  }
  bind("reload", gate);
  bind("admit", async () => {
    const token = $("code").value.trim();
    if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(token))
      throw Error("Invalid ticket code");
    const result = await unwrap(db.rpc("gate", { token }));
    show(
      "<h2 id=result></h2><p id=holder></p><button class=primary id=back>Next ticket</button>",
    );
    $("result").textContent = result.result;
    $("holder").textContent = result.email || "";
    bind("back", gate);
  });
  bind("scan", async () => {
    stop();
    const video = document.querySelector("video"),
      canvas = document.createElement("canvas"),
      ctx = canvas.getContext("2d", { willReadFrequently: true });
    const camera = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" },
    });
    stream = camera;
    if (!dialog.open || !video.isConnected) return stop();
    video.srcObject = camera;
    video.hidden = false;
    await video.play();
    function read() {
      if (camera !== stream) return;
      const w = (canvas.width = video.videoWidth),
        h = (canvas.height = video.videoHeight);
      if (w && h) {
        ctx.drawImage(video, 0, 0);
        const qr = jsQR(ctx.getImageData(0, 0, w, h).data, w, h);
        if (qr) {
          stop();
          video.hidden = true;
          $("code").value = qr.data;
          $("admit").click();
          return;
        }
      }
      setTimeout(read, 200);
    }
    read();
  });
}
bind("desk", gate);
async function update() {
  try {
    user = db && (await unwrap(db.auth.getSession())).session?.user;
    account();
    await refresh();
  } catch {
    $("count").textContent = "Seat count unavailable";
    $("count").classList.remove("online");
  }
}
update();
setInterval(() => {
  if (!document.hidden) update();
}, 10000);
setInterval(tick, 1000);
