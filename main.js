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
  if (dialog.open && !document.body.classList.contains("paused"))
    $("body").animate(
      [
        { opacity: 0.2, transform: "translateY(4px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 200, easing: "ease-out" },
    );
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
  tickets = s.tickets || [];
  for (const id of chosen) if (taken.includes(id)) chosen.delete(id);
  if (taken.includes(selected) && remaining)
    selected = seats.find((id) => !taken.includes(id));
  renderSeat();
}
const seats = Array.from({ length: 100 }, (_, i) => i + 1);
let selected = 45,
  taken = [],
  tickets = [];
// The camera focus and the checkout selection are independent.
const chosen = new Set();
const drawSeat = mount(focusSeat);
function focusSeat(id, toggle = false) {
  if (taken.includes(id)) return;
  selected = id;
  if (toggle) {
    if (chosen.has(id)) chosen.delete(id);
    else chosen.add(id);
  }
  renderSeat();
}
const seatNames = (ids) => ids.map(label).join(", ");
const total = (ids) => "₹" + (ids.length * 199).toLocaleString("en-IN");
function renderSeat() {
  const basket = $("basket");
  const lastSeats = new Set(
    [...basket.querySelectorAll("[data-seat]")].map((el) =>
      Number(el.dataset.seat),
    ),
  );
  const lastHeight = basket.scrollHeight;
  const scrollPosition = basket.scrollTop;
  basket.replaceChildren();
  if (!chosen.size)
    basket.textContent =
      remaining === 0
        ? "All seats are currently taken."
        : "Select seats on the map or by row.";
  for (const id of chosen) {
    const chip = document.createElement("button");
    chip.dataset.seat = id;
    chip.textContent = label(id) + " ×";
    if (!lastSeats.has(id)) chip.classList.add("added");
    chip.setAttribute("aria-label", "Remove " + label(id));
    chip.onclick = () => focusSeat(id, true);
    basket.append(chip);
  }
  if (chosen.size > 1) {
    const clear = document.createElement("button");
    clear.textContent = "Clear";
    clear.onclick = () => {
      chosen.clear();
      renderSeat();
    };
    basket.append(clear);
  }
  basket.scrollTop =
    basket.scrollHeight > lastHeight ? basket.scrollHeight : scrollPosition;
  const row = Math.floor((selected - 1) / 10);
  for (const el of [$("row"), $("num")]) {
    const options =
      el === $("row")
        ? seats
            .slice(0, 10)
            .map((_, i) => [
              i,
              String.fromCharCode(65 + i),
              seats.slice(i * 10, i * 10 + 10).every((n) => taken.includes(n)),
            ])
        : seats
            .slice(row * 10, row * 10 + 10)
            .map((n) => [n, ((n - 1) % 10) + 1, taken.includes(n)]);
    // Leave an open native picker intact during availability polling.
    const signature = JSON.stringify(options);
    if (signature !== el.dataset.options) {
      el.dataset.options = signature;
      el.replaceChildren(
        ...options.map(([value, text, disabled]) => {
          const opt = new Option(text, value);
          opt.disabled = disabled;
          return opt;
        }),
      );
    }
    el.disabled = remaining === 0;
  }
  $("row").value = row;
  $("num").value = selected;
  $("addSeat").textContent = chosen.has(selected) ? "Remove" : "Add";
  $("addSeat").disabled = remaining === 0;
  $("addSeat").setAttribute(
    "aria-label",
    $("addSeat").textContent + " seat " + label(selected),
  );
  $("addSeat").setAttribute("aria-pressed", String(chosen.has(selected)));
  const held = active();
  const items = held ? mine.seats : [...chosen];
  $("summary").textContent = items.length
    ? items.length +
      (items.length === 1 ? " ticket" : " tickets") +
      (held ? " held" : "")
    : "Per ticket";
  const amount = items.length ? total(items) : "₹199";
  if (
    $("price").textContent !== amount &&
    !document.body.classList.contains("paused")
  ) {
    $("price").animate(
      [
        { opacity: 0.2, transform: "translateY(5px)" },
        { opacity: 1, transform: "translateY(0)" },
      ],
      { duration: 245, easing: "ease-out" },
    );
  }
  $("price").textContent = amount;
  $("book").classList.toggle("ready", items.length > 0);
  $("action").textContent = held
    ? "Review hold"
    : remaining === 0
      ? "Sold out"
      : items.length === 1
        ? "Reserve " + label(items[0])
        : "Reserve seats";
  $("book").disabled = !held && (!items.length || remaining === 0);
  $("hint").textContent = held
    ? "Complete your current hold first"
    : "5-minute hold at checkout";
  drawSeat(selected, taken, chosen);
}
$("addSeat").onclick = () => focusSeat(selected, true);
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
    "<h2>Growling Loud</h2><p>The Wildcards · Campus Fest 2027<br>20 Feb 2027 · 7:00–9:30 PM IST<br>Open Air Theatre, Main Campus</p><h3>At the door</h3><p>Doors open at 6:30 PM. Bring your college ID and the QR code under My tickets.</p><h3>Choosing seats</h3><p>Click a green seat to add it. Click again to remove it. Seat previews are simulated and actual sightlines may vary.</p><h3>Checkout</h3><p>Pay within five minutes using Cashfree Sandbox. Each seat gets its own QR code.</p>",
  ),
);
async function payment(body, bid = mine.id) {
  const { data, error } = await db.functions.invoke("payment", {
    body: { bid, ...body },
  });
  if (error)
    throw Error(
      (await error.context?.json?.().catch(() => null))?.message ||
        "Could not verify payment. Check My tickets before retrying.",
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
      "</h2><p>Check My tickets for updates. If you completed payment, do not pay again. Contact the organizer with your payment ID if needed.</p>",
  );
}
async function checkout() {
  const bid = mine.id;
  const order = await payment({}, bid);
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
  const { state } = await payment({ check: true }, bid);
  if (state === "unpaid" && result?.error) return ticket();
  await outcome(state);
}
async function reserve(ids) {
  if (!ids.length || active()) return ticket();
  try {
    await unwrap(db.rpc("reserve_many", { requested: ids }));
    for (const id of ids) chosen.delete(id);
  } catch (e) {
    await refresh();
    show("<h2>Review your seats</h2>");
    throw e;
  }
  await ticket();
}
function tick() {
  if (!dialog.open || !$("timer")) return;
  const s = Math.max(0, seconds() || 0);
  $("timer").textContent =
    Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  if (!s) {
    $("timer").remove();
    ticket().catch(fail);
  }
}
async function ticket() {
  await refresh();
  const held = active() ? mine : null;
  const prior = tickets;
  let html = "<h2>My tickets</h2>";
  if (held) {
    html +=
      "<p class=reserved>Growling Loud · " +
      seatNames(held.seats) +
      "</p><div class=countdown>Time left <time id=timer></time></div><button class=primary id=pay>Pay " +
      total(held.seats) +
      " · Cashfree Sandbox</button>";
    if (!held.order_id)
      html += "<button id=editHold>Release and edit seats</button>";
  } else if (!prior.length) {
    html +=
      "<p>" +
      (mine ? "Your hold expired. " : "") +
      "Select seats on the map and reserve them to start checkout.</p>";
  }
  if (mine?.order_id && !mine.ticket)
    html += "<button id=sync>Check payment status</button>";
  if (prior.length) {
    html +=
      "<label>Confirmed tickets<select id=pass>" +
      prior
        .map(
          (t, i) =>
            '<option value="' +
            i +
            '">Growling Loud · ' +
            label(t.seat) +
            (t.checked ? " · Used" : "") +
            "</option>",
        )
        .join("") +
      "</select></label><div id=qr></div>";
  }
  show(html);
  if (held) {
    bind("pay", async () => {
      if (mine?.id !== held.id || !active()) return ticket();
      await checkout();
    });
    tick();
    if ($("editHold"))
      bind("editHold", async () => {
        await unwrap(db.rpc("release_hold", { bid: held.id }));
        for (const id of held.seats) chosen.add(id);
        await refresh();
        if (chosen.has(held.seats[0])) focusSeat(held.seats[0]);
        dialog.close();
      });
  }
  if ($("sync")) {
    const bid = mine.id;
    bind("sync", async () =>
      outcome((await payment({ check: true }, bid)).state),
    );
  }
  if (prior.length) {
    const pass = $("pass");
    pass.onchange = async () => {
      const item = prior[pass.value],
        target = $("qr");
      target.replaceChildren();
      const qr = await QRCode.toDataURL(item.ticket, { width: 320 });
      if (item !== prior[pass.value]) return;
      target.innerHTML = `<div class="passPaper"><div class="passTop"><span>Encore</span><strong>${label(item.seat)}</strong></div><span class="passDate">20 Feb 2027 · 7 PM IST</span><img alt="Ticket QR for ${label(item.seat)}" src="${qr}"><code>${item.ticket}</code><p>${item.checked ? "Already checked in" : "Confirmed · ₹199"}</p></div><a class=primary download="Growling-Loud-${label(item.seat)}.png" href="${qr}">Download ${label(item.seat)} QR</a>`;
    };
    await pass.onchange();
  }
}
bind("ticket", () => (user ? ticket() : auth(ticket)));
bind("book", () => {
  const ids = [...chosen];
  return user ? reserve(ids) : auth(() => reserve(ids));
});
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
