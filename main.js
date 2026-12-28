import { toggleSheet, phone, phonePicker } from "./experience.js";
import { liveOverview } from "./organiser.js";
import "@fontsource-variable/instrument-sans";
import "@fontsource-variable/doto/full.css";
import "./style.css";
import "./phone.css";
import { mount } from "./venue.js";
import { seats, label, bestSeats, issueStatus } from "./seats.js";
import { dashboard } from "./dashboard.js";
import { renderPass, releasePass } from "./pass.js";
import {
  createIcons,
  Ticket,
  ScanLine,
  Download,
  LayoutDashboard,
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

const icons = () =>
  createIcons({
    icons: {
      Ticket,
      ScanLine,
      Download,
      LayoutDashboard,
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
icons();
const $ = (id) => document.getElementById(id),
  dialog = document.querySelector("dialog");
const url = import.meta.env.VITE_SUPABASE_URL,
  key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const db = url && key && createClient(url, key);
let user,
  mine,
  offset = 0,
  stream,
  remaining,
  temporary = [],
  position = null,
  queued = false,
  queueSize = 0;
const eventTitle = document.title;
const allowance = () => Math.max(0, 4 - tickets.length);
const waiting = () =>
  !active() &&
  (position || queued || (!remaining && temporary.length)) &&
  allowance() > 0;

const seconds = () =>
  Math.ceil((Date.parse(mine?.expires) - Date.now() - offset) / 1000);
const active = () => mine && !mine.ticket && seconds() > 0;
const lockedHold = () => active() && !!(mine.order_id || queued);
function stop() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
}
let refreshDesk,
  expiryTimer,
  lastStatus = 0,
  live = false,
  request = 0,
  orders = [];
dialog.onclose = () => {
  if (!dialog.open) {
    stop();
    releasePass();
    $("body").replaceChildren();
    refreshDesk = null;
    ++checkSequence;
  }
};
$("close").onclick = () => dialog.close();
function show(html) {
  stop();
  releasePass();
  refreshDesk = null;
  if (dialog.open && !document.body.classList.contains("paused"))
    $("body").animate(
      [
        { opacity: 0.2, transform: "translateY(4px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 200, easing: "ease-out" },
    );
  $("body").innerHTML = html;
  const title = dialog.querySelector("h2");
  if (title && !title.id) title.id = "dialogTitle";
  dialog.setAttribute("aria-labelledby", title?.id || "dialogTitle");
  dialog.scrollTop = 0;
  $("error").textContent = "";
  if (!dialog.open) dialog.showModal();
}
function fail(e) {
  if (!dialog.open) show("<h2>Unable to continue</h2>");
  $("error").textContent = /fetch|network|offline/i.test(e.message)
    ? "Connection interrupted. Check your network and try again."
    : e.message || "Connection lost. Please try again.";
  $("error").scrollIntoView({ block: "nearest" });
}
function bind(id, fn) {
  const el = $(id);
  el.onclick = async (e) => {
    e.preventDefault();
    if (el.getAttribute("aria-busy") === "true") return;
    el.disabled = true;
    el.setAttribute("aria-busy", "true");
    try {
      await fn();
    } catch (e) {
      fail(e);
    } finally {
      el.removeAttribute("aria-busy");
      if (id === "book") renderSeat(true);
      else el.disabled = false;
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
  const serial = ++request;
  const s = await unwrap(db.rpc("fest_status"));
  if (serial < lastStatus) return;
  lastStatus = serial;
  $("sheet").setAttribute("aria-busy", "false");
  $("connection").hidden = true;
  $("scene").removeAttribute("aria-busy");
  $("scene").inert = false;
  if (!$("sheet").classList.contains("collapsed")) {
    for (const id of ["finder", "manual", "preview"]) $(id).inert = false;
  }

  const walletOpen = dialog.open && $("wallet");
  const previous =
    walletOpen && JSON.stringify([mine, orders, tickets, position, queued]);
  const wasHeld = active();
  mine = s.mine;
  offset = Date.parse(s.now) - Date.now();
  remaining = s.remaining;
  temporary = s.held || [];
  position = s.position;
  queued = s.queued;
  queueSize = s.queue_size;
  $("heldCount").textContent = "Held " + temporary.length;
  $("soldCount").textContent =
    "Sold " + (s.sold?.length ?? s.taken.length - temporary.length);
  $("desk").hidden = !s.staff;
  if (
    !s.staff &&
    dialog.open &&
    ($("dashboard")?.hasAttribute("data-overview") === false || $("scan"))
  )
    dialog.close();
  taken = s.taken || [];
  $("count").textContent = position
    ? "Waiting · #" + position
    : active() && mine.offered
      ? "Seat offered · " + label(mine.seat)
      : remaining + " available";
  document.title =
    active() && mine.offered
      ? "Your seat is ready · Dibs"
      : position
        ? "Waiting #" + position + " · Dibs"
        : eventTitle;
  $("count").classList.toggle("online", live);
  $("count").title = live ? "Live availability" : "Checking periodically";
  tickets = s.tickets || [];
  orders = s.orders || (mine?.order_id && !mine.ticket ? [mine] : []);
  clearTimeout(expiryTimer);
  if (s.next_expiry)
    expiryTimer = setTimeout(
      update,
      Math.max(100, Date.parse(s.next_expiry) - Date.parse(s.now) + 100),
    );
  const editable = active() && !lockedHold();
  if (editable) taken = taken.filter((id) => !mine.seats.includes(id));
  if (editable && draftId !== mine.id) {
    restoreHold();
    notice();
  } else if (!editable && (draftId || active())) {
    draftId = null;
    chosen.clear();
  }
  const lost = [...chosen].filter((id) => taken.includes(id));
  for (const id of lost) chosen.delete(id);
  if (active() && mine.order_id) {
    if (!mine.seats.includes(selected)) selected = mine.seats[0];
    notice(
      holdMessage(results.get(mine.id)) ||
        "Checkout started. Check payment status in Review hold.",
    );
  } else if (taken.includes(selected) && taken.length < 100)
    selected = seats.find((id) => !taken.includes(id));
  if (lost.length)
    notice(
      seatNames(lost) + " just became unavailable. Review your selection.",
    );
  if (mine?.ticket && wasHeld) notice();
  if (lockedHold() && !mine.order_id) selected = mine.seats[0];
  if (active() && mine.offered && !mine.order_id)
    notice("Your waiting list seat is ready. Review your hold to pay.");
  if (!active() && (waiting() || chosen.size > allowance())) {
    chosen.clear();
    notice();
  }
  if (wasHeld && !active() && !mine?.ticket)
    notice("Your hold ended. Check My tickets if you paid.");
  renderSeat(true);
  if (
    dialog.open &&
    $("wallet") &&
    previous !== JSON.stringify([mine, orders, tickets, position, queued]) &&
    !$("pay")?.disabled
  )
    renderWallet();
}
function notice(message = "") {
  $("notice").hidden = !message;
  $("notice").textContent = message;
}
let size = 2,
  draftId = null;
function restoreHold() {
  draftId = mine.id;
  chosen.clear();
  for (const id of mine.seats) chosen.add(id);
  selected = mine.seats[0];
  setSize(chosen.size);
}
const changed = () =>
  active() &&
  !lockedHold() &&
  (chosen.size !== mine.seats.length ||
    mine.seats.some((id) => !chosen.has(id)));

function setSize(n) {
  size = n;
  $("party").textContent = n + (n === 1 ? " seat" : " seats");
  $("less").disabled = n <= 1;
  $("more").disabled = n >= Math.min(allowance(), 100 - taken.length);
  $("findLabel").textContent = "Find best seats";
}
function resizeParty(delta) {
  const n = size + delta;
  if (n > allowance()) return;
  if (!chosen.size || size !== chosen.size) {
    setSize(n);
    if (n <= 4 && (!phone.matches || chosen.size)) $("best").click();
    return;
  }
  if (delta < 0) {
    chosen.delete([...chosen].at(-1));
    focusSeat([...chosen].at(-1));
  } else {
    const ids = bestSeats(n, taken, [...chosen]);
    const adjacent = ids.find((id) => !chosen.has(id));
    const free = seats.filter((id) => !taken.includes(id) && !chosen.has(id));
    const distance = (id) =>
      Math.min(
        ...[...chosen].map(
          (other) =>
            Math.abs(Math.floor((other - 1) / 10) - Math.floor((id - 1) / 10)) *
              10 +
            Math.abs(((other - 1) % 10) - ((id - 1) % 10)),
        ),
      );
    const next =
      ids.length && [...chosen].every((id) => ids.includes(id))
        ? adjacent
        : free.sort((a, b) => distance(a) - distance(b))[0];
    if (next) focusSeat(next, true);
  }
}
$("less").onclick = () => resizeParty(-1);
$("more").onclick = () => resizeParty(1);
$("best").onclick = () => {
  const ids = bestSeats(size, taken, [...chosen]);
  if (!ids.length)
    return notice(
      "No block of " +
        size +
        " together is available. Try fewer seats or choose separately.",
    );
  notice();
  chosen.clear();
  for (const id of ids) chosen.add(id);
  focusSeat(ids[Math.floor((ids.length - 1) / 2)]);
  $("findLabel").textContent = "Try another";
};
let selected = 45,
  taken = [],
  tickets = [];
// The camera focus and the checkout selection are independent.
const chosen = new Set();
setSize(size);
const drawSeat = mount((id, toggle) => {
  focusSeat(id, toggle);
  if (
    toggle &&
    chosen.has(id) &&
    phone.matches &&
    !document.body.matches(".picking, .wide")
  ) {
    phonePicker(true);
    $("scene").focus({ preventScroll: true });
  }
});
function focusSeat(id, toggle = false) {
  if (lockedHold()) {
    if (mine.seats.includes(id)) {
      selected = id;
      renderSeat();
    }
    return;
  }
  if (taken.includes(id) || waiting()) return;
  notice();
  if (toggle) $("findLabel").textContent = "Find best seats";
  selected = id;
  if (toggle) {
    if (chosen.has(id)) chosen.delete(id);
    else if (chosen.size >= allowance())
      return notice(
        "Four tickets per account, including tickets you already have.",
      );
    else chosen.add(id);
  }
  renderSeat();
}
const seatNames = (ids) => ids.map(label).join(", ");
const total = (ids) => "₹" + (ids.length * 199).toLocaleString("en-IN");
function renderSeat(keepSize = false) {
  const basket = $("basket");
  const maximum = Math.min(allowance(), 100 - taken.length);
  if (size > maximum && maximum > 0) setSize(maximum);
  const lastSeats = new Set(
    [...basket.querySelectorAll("[data-seat]")].map((el) =>
      Number(el.dataset.seat),
    ),
  );
  const lastHeight = basket.scrollHeight;
  const scrollPosition = basket.scrollTop;
  basket.replaceChildren();
  if (lockedHold())
    basket.textContent = "Held for you · " + seatNames(mine.seats);
  else if (!chosen.size)
    basket.textContent =
      remaining == null
        ? "Waiting for seat availability…"
        : !allowance()
          ? "You have all four tickets allowed per account."
          : position
            ? "Stay here. The next available seat will be held for five minutes when it’s your turn."
            : waiting()
              ? "All seats are held or sold. Join the list for one seat."
              : taken.length === 100
                ? "All 100 tickets have been sold."
                : phone.matches
                  ? "Tap a seat or let us find seats together."
                  : "Pick on the map or find seats together.";
  for (const id of chosen) {
    const chip = document.createElement("button");
    chip.dataset.seat = id;
    chip.textContent = label(id) + " ×";
    if (!lastSeats.has(id)) chip.classList.add("added");
    chip.setAttribute("aria-label", "Remove " + label(id));
    chip.onclick = () => focusSeat(id, true);
    basket.append(chip);
  }
  if (changed()) {
    const undo = document.createElement("button");
    undo.textContent = "Undo edits";
    undo.onclick = () => {
      restoreHold();
      notice();
      renderSeat();
    };
    basket.append(undo);
  }
  if (chosen.size > 1) {
    const clear = document.createElement("button");
    clear.textContent = "Clear";
    clear.onclick = () => {
      chosen.clear();
      setSize(2);
      notice();
      $("findLabel").textContent = "Find best seats";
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
    el.disabled = taken.length === 100;
  }
  $("row").value = row;
  $("num").value = selected;
  $("addSeat").textContent = chosen.has(selected) ? "Remove" : "Add";
  $("addSeat").disabled = taken.length === 100;
  $("addSeat").setAttribute(
    "aria-label",
    $("addSeat").textContent + " seat " + label(selected),
  );
  $("addSeat").setAttribute("aria-pressed", String(chosen.has(selected)));
  const held = lockedHold();
  if (!keepSize && chosen.size && size !== chosen.size) setSize(chosen.size);
  $("more").disabled = size >= maximum;
  $("finder").hidden = $("manual").hidden =
    !!held || !!waiting() || !allowance() || taken.length === 100;
  $("best").disabled = size > maximum;
  const items = held ? mine.seats : [...chosen];
  const canPick = !$("finder").hidden;
  $("sheet").classList.toggle("selectable", canPick);
  $("sheet").classList.toggle("hasPicks", !!items.length);
  $("startPick").disabled = remaining == null;
  $("startPick").hidden =
    remaining != null && (!canPick || !!items.length || active());
  $("editPicks").hidden = !canPick || (!items.length && !active());
  $("byNumber").hidden = !canPick;
  $("summary").textContent = items.length
    ? items.length +
      (items.length === 1 ? " ticket" : " tickets") +
      (active() && !changed() ? " held" : "")
    : "Per ticket";
  $("pickedNames").textContent = items.length ? seatNames(items) : "";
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
  $("action").textContent = changed()
    ? "Update hold"
    : active()
      ? "Review hold"
      : taken.length === 100
        ? "Sold out"
        : items.length === 1
          ? "Reserve " + label(items[0])
          : "Reserve seats";
  if (waiting())
    $("action").textContent = position
      ? "Leave waiting list"
      : "Join waiting list";
  if (!allowance() && !active()) $("action").textContent = "My tickets";
  $("book").disabled =
    remaining == null ||
    $("book").getAttribute("aria-busy") === "true" ||
    (!waiting() &&
      !!allowance() &&
      !held &&
      (!items.length || taken.length === 100));
  $("hint").textContent = held
    ? "Complete your current hold first"
    : waiting()
      ? "One seat per offer · 5 minutes to pay"
      : "5-minute hold · 4 tickets per account";
  drawSeat(
    selected,
    held ? taken.filter((id) => !mine.seats.includes(id)) : taken,
    held ? new Set(mine.seats) : chosen,
    !!held,
    temporary,
  );
  tick();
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
function auth(next, register = false, organiser = false) {
  if (!db) throw Error("Booking service is not configured yet.");
  const title = organiser
    ? "Organiser sign in"
    : register
      ? "Create account"
      : "Sign in";
  show(`<h2>${title}</h2><form>
  ${organiser ? "" : "<label>Email<input type=email required id=email autocomplete=email></label>"}
  <label>Password<input type=password required id=password ${organiser ? 'placeholder="Live overview: 1234"' : "minlength=8"} autocomplete=${register ? "new-password" : "current-password"}></label>
  ${organiser ? "<p>Enter 1234 to view live bookings or your organiser password to manage them.</p>" : ""}
  <button class="primary" id=submit>${register ? "Create account" : "Sign in"}</button></form>
  ${!organiser && !register ? '<button class="outline" id=organiser>Are you an organiser?</button>' : ""}
  <button id=switch>${organiser ? "Back to attendee sign in" : register ? "Already registered? Sign in" : "New here? Create account"}</button>`);
  if ($("organiser")) bind("organiser", () => auth(next, false, true));
  bind("switch", () => auth(next, !register && !organiser));
  if (organiser) $("password").focus();
  document.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    $("submit").disabled = true;
    try {
      if (organiser && $("password").value === "1234") {
        refreshDesk = liveOverview({
          load: () => unwrap(db.rpc("fest_overview")),
          show,
          bind,
          icons,
          back: () => auth(next, false, true),
        });
        return await refreshDesk();
      }
      const credentials = {
        email: organiser
          ? import.meta.env.VITE_ORGANIZER_EMAIL
          : $("email").value.trim(),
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
      if (organiser) {
        if ($("desk").hidden)
          throw Error("This account does not have organiser access.");
        return await gate();
      }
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
  $("account").setAttribute("aria-label", $("accountText").textContent);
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
    `<h2>The Wildcards</h2>
    <p>The Wildcards headline Growling Loud at Campus Fest 2027. The band plays outdoors, surrounded by the audience on all sides.</p>
    <h3>Saturday, 20 February · IST</h3>
    <p>Open Ground, Main Campus</p>
    <dl class="schedule"><dt>6:30 PM</dt><dd>Doors open</dd><dt>7:00 PM</dt><dd>The Wildcards live</dd><dt>9:30 PM</dt><dd>Concert ends</dd></dl>
    <h3>Choosing seats</h3><p>All seats are on level ground. Rows A and B are closest to the stage, and I and J are farthest away. Each account can book up to four tickets. Find best seats keeps your group together. Seat views are simulated.</p>
    <h3>Tickets and entry</h3><p>Pay within five minutes using Cashfree Sandbox. Bring your college ID and the individual QR code from My tickets.</p>`,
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
const messages = {
  failed: "Payment failed.",
  cancelled: "Payment cancelled.",
  pending:
    "Payment pending. Don’t pay again. Use Check payment status for an update.",
  unpaid:
    "No successful payment found. If charged, wait and check again before retrying.",
  refund: "Refund requested. You can track the payment below.",
  refunded: "Your refund is complete.",
  review: "Refund needs review. Contact the organizer with your payment ID.",
  confirmed: "Payment confirmed. Your ticket is ready.",
};
function holdMessage(state) {
  if (state === "failed" || state === "cancelled")
    return (
      messages[state] +
      " Retry before the timer ends or your seats will be released automatically."
    );
  return messages[state];
}
const results = new Map();
let checkSequence = 0;
async function check(bid, initial) {
  const sequence = ++checkSequence;
  let state = initial;
  for (const delay of [0, 1500, 3000, 6000]) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    if (sequence !== checkSequence || !dialog.open || !$("wallet")) return;
    if (!state || delay) state = (await payment({ check: true }, bid)).state;
    if (sequence !== checkSequence) return;
    // The hosted checkout can return before the attempt appears at Cashfree.
    if (state === "unpaid" && delay < 3000 && mine?.id === bid && active())
      continue;
    results.set(bid, state);
    await refresh();
    if (sequence !== checkSequence || !dialog.open || !$("wallet")) return;
    renderWallet(
      mine?.id === bid && active() ? holdMessage(state) : messages[state],
    );
    if (state !== "pending") return;
  }
}
async function checkout() {
  ++checkSequence;
  const bid = mine.id;
  const order = await payment({}, bid);
  if (!dialog.open || !$("wallet")) return;
  if (order.state) return check(bid, order.state);
  // Prevent release after the server has already attached an order.
  $("editHold")?.remove();
  $("releaseHold")?.remove();
  if (!window.Cashfree)
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://sdk.cashfree.com/js/v3/cashfree.js";
      script.onload = resolve;
      script.onerror = () =>
        reject(Error("Checkout could not load. Try again."));
      document.head.append(script);
    });
  if (!dialog.open || !$("wallet")) return;
  if (mine?.id !== bid || !active()) return ticket();
  const cashfree = window.Cashfree({ mode: "sandbox" });
  results.delete(bid);
  dialog.close();
  // Cashfree orders outlive holds. Dismiss the hosted modal at the hold
  // deadline and reconcile on return, including after a browser reload.
  sessionStorage.setItem("encore-checkout", bid);
  const cutoff = setTimeout(
    () => location.reload(),
    Math.max(0, Date.parse(mine.expires) - Date.now() - offset),
  );
  try {
    await cashfree.checkout({
      paymentSessionId: order.session,
      redirectTarget: "_modal",
    });
  } catch {
    // Even when the SDK rejects, verify the outcome with the server.
  } finally {
    clearTimeout(cutoff);
    sessionStorage.removeItem("encore-checkout");
    renderWallet("Checking payment…");
    try {
      await check(bid);
    } catch (e) {
      await refresh().catch(() => {});
      renderWallet();
      throw e;
    }
  }
}
async function reserve(ids) {
  if (!ids.length || (active() && !changed()) || !allowance()) return ticket();
  if (ids.length > allowance()) {
    dialog.close();
    notice("You can book " + allowance() + " more. Select seats again.");
    return;
  }
  if (ids.some((id) => taken.includes(id))) {
    dialog.close();
    notice("Availability changed. Review your seats before reserving.");
    return;
  }
  try {
    await unwrap(
      active()
        ? db.rpc("change_hold", { bid: mine.id, requested: ids })
        : db.rpc("reserve_many", { requested: ids }),
    );
    notice();
  } catch (e) {
    await refresh();
    show("<h2>Review your seats</h2>");
    throw e;
  }
  await ticket();
}
function tick() {
  const held = active();
  const left = held ? seconds() : 0;
  const time = Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0");
  const urgent = held && left <= 60;
  document.body.classList.toggle("holding", !!held);
  document.body.classList.toggle("urgent", !!urgent);
  if (held)
    $("hint").textContent =
      (urgent ? "Last minute · " : "Seats held for ") + time;
  else if (draftId || $("action").textContent === "Review hold") {
    draftId = null;
    notice("Your hold expired. Check My tickets if you paid.");
    renderSeat();
    update();
  }
  if (!dialog.open || !$("timer")) return;
  $("timer").textContent = time;
  $("warning").hidden = !urgent;
  if (!held) renderWallet();
}
async function ticket() {
  await refresh();
  const needsCheck =
    mine?.order_id &&
    !mine.ticket &&
    (!results.has(mine.id) || results.get(mine.id) === "pending") &&
    !orders.find((o) => o.id === mine.id)?.issues?.length;
  renderWallet(needsCheck ? "Checking payment…" : "");
  if (needsCheck) {
    try {
      await check(mine.id);
    } catch (e) {
      if (dialog.open && $("wallet")) $("message").textContent = "";
      throw e;
    }
  }
}
function renderWallet(message = "") {
  const held = active() ? mine : null;
  const prior = tickets;
  const success = message === messages.confirmed && prior.length > 0 && !held;
  const oldPass = message === messages.confirmed ? null : $("pass")?.value;
  const status = held && results.get(held.id);
  const inReview =
    held &&
    (status === "pending" ||
      orders.find((o) => o.id === held.id)?.issues?.length);
  let html =
    '<section id="wallet"><h2>' +
    (success
      ? '<svg class="successMark" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18"/><path d="M12 20l5 5 11-11" pathLength="1"/></svg>Booking confirmed'
      : held
        ? "Review hold"
        : "My tickets") +
    '</h2><p role="status" id="message"></p>';
  if (held) {
    html +=
      '<div class="progress"><span>Seats</span><span>Review</span><span>Payment</span><span>Ticket</span></div><p class="reserved">Growling Loud · ' +
      seatNames(held.seats) +
      '</p><div class="countdown">Time left <time id="timer"></time></div><p role="alert" id="warning" hidden>Under a minute left on your hold.</p>';
    if (!inReview && message !== "Checking payment…")
      html +=
        '<button class="primary" id="pay">' +
        (status === "failed" || status === "cancelled"
          ? "Retry payment · "
          : "Pay ") +
        total(held.seats) +
        " · Cashfree Sandbox</button>";
    if (!held.order_id && message !== "Checking payment…")
      html +=
        (queued
          ? "<p>Seat changes pause while students are waiting.</p>"
          : '<button id="editHold">Edit seats</button>') +
        '<button id="releaseHold">Release hold</button>';
  } else if (position) {
    html +=
      "<p>Waiting list · #" +
      Number(position) +
      '</p><p>Keep this page open. You’ll have five minutes to pay when a seat becomes available.</p><button id="leaveQueue">Leave waiting list</button>';
  } else if (!prior.length) {
    html +=
      "<p>" +
      (mine ? "Your hold expired. " : "") +
      (orders.length
        ? "Check any recent payment before booking again."
        : "Your tickets will appear here after payment.") +
      '</p><button class="outline" id="chooseSeats">View seats</button>';
  }
  if (prior.length) {
    html +=
      '<label>Confirmed tickets<select id="pass"></select></label><div id="qr"></div>';
  }
  html += '<div id="history"></div></section>';
  show(html);
  $("wallet").classList.toggle("confirmed", success);
  $("message").textContent = success
    ? "Save your QR code for entry at Open Ground."
    : message || holdMessage(status) || "";
  $("message").classList.toggle("checking", message === "Checking payment…");
  if ($("chooseSeats"))
    $("chooseSeats").onclick = () => {
      dialog.close();
      toggleSheet(true);
      phonePicker(true);
      $("scene").focus({ preventScroll: true });
    };
  if ($("leaveQueue")) bind("leaveQueue", () => queueDialog(false));
  if (held) {
    if ($("pay"))
      bind("pay", () =>
        mine?.id === held.id && active() ? checkout() : ticket(),
      );
    tick();
    if ($("editHold"))
      bind("editHold", () => {
        dialog.close();
        phonePicker(true);
        notice(
          "Add or remove seats, then update your hold. Your original seats stay held until you save.",
        );
      });
    if ($("releaseHold"))
      bind("releaseHold", async () => {
        await unwrap(db.rpc("release_hold", { bid: held.id }));
        chosen.clear();
        await refresh();
        notice();

        dialog.close();
      });
  }
  if (prior.length) {
    const pass = $("pass");
    for (const t of prior)
      pass.add(
        new Option(
          "Growling Loud · " + label(t.seat) + (t.checked ? " · Used" : ""),
          t.seat,
        ),
      );
    if (prior.some((t) => String(t.seat) === oldPass)) pass.value = oldPass;
    pass.onchange = () => {
      const target = document.createElement("div");
      $("qr").replaceChildren(target);
      renderPass(
        { ...prior[pass.selectedIndex], email: user?.email },
        target,
        bind,
      ).catch(fail);
    };
    pass.onchange();
  }
  for (const [i, o] of orders.entries()) {
    const row = document.createElement("div");
    row.className = "paymentRow";
    const status = document.createElement("p");
    status.textContent =
      seatNames(o.seats) +
      " · " +
      new Date(o.created).toLocaleString("en-IN") +
      "\n" +
      (o.issues
        ?.map(
          (issue) =>
            issueStatus(issue) + " · " + (issue.refund || issue.payment),
        )
        .join("\n") ||
        messages[results.get(o.id)] ||
        "Payment under verification · Check before paying again") +
      "\n" +
      o.order_id;
    const button = document.createElement("button");
    button.id = "sync" + i;
    button.textContent = o.issues?.length
      ? "Check refund status"
      : "Check payment status";
    row.append(status, button);
    $("history").append(row);
    bind(button.id, () => check(o.id));
  }
}
bind("ticket", () => (user ? ticket() : auth(ticket)));
function queueDialog(joining) {
  if (active()) return ticket();
  if (!waiting() || Boolean(position) === joining) return ticket();
  show(
    joining
      ? '<h2>Join the waiting list</h2><p>Released seats go to students in order, one seat each. Keep this page open to see your offer. Your five minutes start when the seat is assigned.</p><button class="primary" id="queueConfirm">Join waiting list</button>'
      : '<h2>Leave the waiting list?</h2><p>You’ll lose your place and need to join again.</p><button class="primary" id="queueConfirm">Leave waiting list</button>',
  );
  bind("queueConfirm", async () => {
    await unwrap(db.rpc("waitlist", { joining }));
    await refresh();
    if (active() || position) renderWallet();
    else dialog.close();
  });
}
bind("book", () => {
  if (waiting())
    return user ? queueDialog(!position) : auth(() => queueDialog(true));
  if (!allowance()) return ticket();
  const ids = [...chosen];
  return user ? reserve(ids) : auth(() => reserve(ids));
});
async function gate() {
  refreshDesk = dashboard({
    show,
    bind,
    load: () => unwrap(db.rpc("gate")),
    queueSize: () => queueSize,
    reconcile: (bid) => payment({ organizer: true, check: true }, bid),
    manage: (bid, requested) =>
      unwrap(db.rpc("organizer_hold", { bid, requested })),
    scan,
    icons,
  });
  await refreshDesk();
}
function scan() {
  show(
    '<h2>Check in</h2><button class="outline" id="scan">Scan QR</button><video hidden playsinline muted></video><input aria-label="Ticket code" id="code" placeholder="Or paste ticket code"><button class="primary" id="admit">Check in</button><button id="returnDesk">Back to dashboard</button>',
  );
  bind("returnDesk", gate);
  bind("admit", async () => {
    const token = $("code").value.trim();
    if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(token))
      throw Error("Invalid ticket code");
    const result = await unwrap(db.rpc("gate", { token })).catch(() => {
      throw Error(
        "Check-in unconfirmed. Check the dashboard for the seat and entry time before deciding on admission.",
      );
    });
    show(
      "<h2 id=result></h2><p id=holder></p><button class=primary id=back>Next ticket</button><button id=returnDesk>Back to dashboard</button>",
    );
    $("result").textContent = result.result;
    $("holder").textContent = [
      result.email,
      result.seat && label(result.seat),
      result.checked &&
        new Date(result.checked).toLocaleString("en-IN", {
          timeZone: "Asia/Kolkata",
        }) + " IST",
    ]
      .filter(Boolean)
      .join(" · ");
    bind("back", scan);
    bind("returnDesk", gate);
  });
  bind("scan", async () => {
    stop();
    const source = $("scan");
    const { default: jsQR } = await import("jsqr");
    if (!source.isConnected || !dialog.open) return;
    const video = document.querySelector("video"),
      canvas = document.createElement("canvas"),
      ctx = canvas.getContext("2d", { willReadFrequently: true });
    const camera = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: "environment",
        width: { ideal: 960 },
        height: { ideal: 720 },
      },
    });
    if (!dialog.open || !video.isConnected) {
      camera.getTracks().forEach((track) => track.stop());
      return;
    }
    stream = camera;
    video.srcObject = camera;
    video.hidden = false;
    await video.play().catch((e) => {
      if (stream === camera) stop();
      throw e;
    });
    function read() {
      if (camera !== stream) return;
      // Bound jsQR's intermediate arrays even with a high-resolution phone camera.
      const ratio = Math.min(
        1,
        800 / Math.max(video.videoWidth, video.videoHeight),
      );
      const w = Math.round(video.videoWidth * ratio),
        h = Math.round(video.videoHeight * ratio);
      if (w && h) {
        if (canvas.width !== w) canvas.width = w;
        if (canvas.height !== h) canvas.height = h;
        ctx.drawImage(video, 0, 0, w, h);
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
function markStale() {
  $("sheet").setAttribute("aria-busy", "false");
  const firstFailure = $("connection").hidden;
  $("connection").hidden = false;
  $("connectionMessage").textContent = navigator.onLine
    ? "Availability couldn’t refresh."
    : "Offline. Reconnect to refresh seats.";
  if (remaining == null) $("count").textContent = "Not updated";
  $("count").title =
    remaining == null ? "Unavailable" : "Last known availability";
  $("count").classList.remove("online");
  if (firstFailure && $("sheet").classList.contains("collapsed"))
    toggleSheet(true);
}
async function update() {
  try {
    user = db && (await unwrap(db.auth.getSession())).session?.user;
    account();
    await refresh();
    if (dialog.open && refreshDesk)
      await refreshDesk().catch(() => {
        if ($("updated"))
          $("updated").textContent =
            "Refresh failed. Retry to see current bookings.";
      });
  } catch {
    markStale();
  }
}
bind("retry", async () => {
  $("sheet").setAttribute("aria-busy", "true");
  await update();
});
// Collapse bursts of live inventory events into one request and one follow-up.
let refreshTimer,
  refreshPending = false;
function queueUpdate() {
  if (document.hidden) return;
  refreshPending = true;
  if (refreshTimer) return;
  refreshTimer = setTimeout(async () => {
    refreshPending = false;
    if (!document.hidden) await update();
    refreshTimer = null;
    if (refreshPending) queueUpdate();
  }, 120);
}
if (db) {
  db.channel("festival")
    .on(
      "postgres_changes",
      { event: "UPDATE", schema: "public", table: "fest_revision" },
      queueUpdate,
    )
    .subscribe((status) => {
      live = status === "SUBSCRIBED";
      $("count").classList.toggle(
        "online",
        live && remaining != null && $("connection").hidden,
      );
      queueUpdate();
    });
  document.addEventListener("visibilitychange", queueUpdate);
  window.addEventListener("online", queueUpdate);
  window.addEventListener("offline", markStale);
}
update().then(async () => {
  const bid = sessionStorage.getItem("encore-checkout");
  if (!bid || dialog.open || !user) return;
  sessionStorage.removeItem("encore-checkout");
  if (mine?.id === bid || orders.some((o) => o.id === bid)) {
    renderWallet("Checking payment…");
    try {
      await check(bid);
    } catch (e) {
      renderWallet();
      fail(e);
    }
  }
});
let polls = 0;
setInterval(() => {
  if (
    !document.hidden &&
    (position || (dialog.open && refreshDesk) || !live || ++polls % 6 === 0)
  )
    queueUpdate();
}, 10000);
setInterval(tick, 1000);
