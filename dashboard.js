import { occupancy, mountOccupancy } from "./occupancy.js";
import { label, issueStatus } from "./seats.js";
const $ = (id) => document.getElementById(id);
const money = (n) => "₹" + (199 * n).toLocaleString("en-IN");
const stamp = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});
function fields(r) {
  return [
    r.email,
    r.seat ? label(r.seat) : "—",
    r.state,
    stamp.format(new Date(r.created)),
    r.checked ? stamp.format(new Date(r.checked)) : "",
    r.checked_by || "",
    r.order || "",
    r.payment || "",
    ...(r.issues || []).map((i) =>
      [issueStatus(i), i.reason, i.payment, i.refund]
        .filter(Boolean)
        .join(" · "),
    ),
  ];
}
function download(rows) {
  const escape = (value) =>
    '"' +
    String(value)
      .replace(/^[\s]*[=+@-]/, "'$&")
      .replaceAll('"', '""') +
    '"';
  const lines = [
    [
      "Attendee",
      "Seat",
      "Status",
      "Booked (IST)",
      "Check-in (IST)",
      "Checked by",
      "Order",
      "Payment",
      "Refunds",
    ],
    ...rows.map((r) => {
      const values = fields(r);
      return [...values.slice(0, 8), values.slice(8).join(" / ")];
    }),
  ];
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([lines.map((row) => row.map(escape).join(",")).join("\r\n")], {
      type: "text/csv;charset=utf-8",
    }),
  );
  link.download = "Growling-Loud-bookings.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
export function dashboard({
  show,
  bind,
  load,
  manage,
  scan,
  icons,
  reconcile,
  queueSize,
}) {
  show(`<section id="dashboard">
 <div class="dashHead"><div><h2>Organizer</h2><p>Growling Loud · 20 Feb 2027</p></div>
 <button class="primary" id="openScan"><i data-lucide="scan-line"></i>Check in</button></div>
 <div class="overview"><div id="stats"></div>
 <div id="editor" hidden><h3>Edit hold</h3><p id="orgOwner"></p><p id="orgSeats" aria-live="polite"></p><p id="orgHint"></p>
 <button class="primary" id="saveSeats">Update hold</button>
 <div class="editActions"><button id="cancelEdit">Cancel</button><button id="releaseSeats">Release hold</button></div></div>
 ${occupancy}</div>
 <p id="orgResult" role="status">Select a booked seat to find its record, or a hold to edit it.</p><div class="filters"><h3>Bookings <span id="matches"></span></h3>
 <input type="search" id="search" aria-label="Search bookings" placeholder="Search email, seat or ID">
 <select id="filter" aria-label="Filter bookings"><option>All states</option><option>Held</option><option>Paid</option><option>Checked in</option><option>Expired</option><option>Refunds</option></select>
 <button class="outline" id="csv"><i data-lucide="download"></i>CSV</button>
 <button id="reload" title="Refresh bookings" aria-label="Refresh bookings"><i data-lucide="rotate-ccw"></i></button></div>
 <div class="ledger"><table><thead><tr><th>Attendee</th><th>Seat</th><th>Status</th><th>Booked (IST)</th><th>Entry (IST)</th><th>Payment details</th></tr></thead><tbody id="rows"></tbody></table></div>
 <div id="updated" role="status">Loading bookings…</div></section>`);
  icons();
  const drawMap = mountOccupancy(document.getElementById("dashboard"));
  const root = $("dashboard");
  let rows = [],
    filtered = [],
    request = 0;
  let editing = null,
    draft = new Set(),
    saving = false;
  const editable = (r) => r?.state === "Held" && r.hold_id && !r.order;
  function start(row) {
    if (saving) return;
    editing = row;
    draft = new Set(
      rows.filter((r) => r.hold_id === row.hold_id).map((r) => r.seat),
    );
    $("orgResult").textContent = "";
    $("error").textContent = "";
    paint();
    $("editor").scrollIntoView({ block: "nearest" });
  }
  function paint() {
    const occupied = new Map(
      rows.filter((r) => r.state !== "Expired").map((r) => [r.seat, r]),
    );
    const current =
      editing &&
      rows.filter((r) => r.hold_id === editing.hold_id && editable(r));
    if (editing && !current.length && !saving) {
      editing = null;
      $("orgResult").textContent =
        "This hold changed or expired. Select a current hold.";
    }
    $("editor").hidden = !editing;
    $("stats").hidden = !!editing;
    const blocked = (id) =>
      occupied.has(id) && occupied.get(id).hold_id !== editing?.hold_id;
    if (editing) {
      $("orgOwner").textContent = editing.email;
      const ids = [...draft].sort((a, b) => a - b);
      const conflicts = ids.filter(blocked);
      $("orgSeats").textContent = ids.length
        ? ids.map(label).join(", ") + " · " + money(ids.length)
        : "Select at least one seat";
      $("orgHint").textContent = conflicts.length
        ? "Now unavailable: " +
          conflicts.map(label).join(", ") +
          ". Deselect to continue."
        : "Select seats on the map to add or remove them. The original deadline stays the same.";
      if (queueSize())
        $("orgHint").textContent =
          "Students are waiting. You can release this hold, but seat changes are paused.";
      $("saveSeats").disabled =
        saving ||
        !!queueSize() ||
        !ids.length ||
        ids.length > 4 ||
        conflicts.length > 0 ||
        (ids.length === current.length &&
          current.every((r) => draft.has(r.seat)));
      $("cancelEdit").disabled = $("releaseSeats").disabled = saving;
    }
    drawMap(
      rows.filter((r) => r.payment).length,
      (id) => occupied.get(id)?.state || "Free",
      (dot, id) => {
        const r = occupied.get(id);
        dot.disabled =
          saving ||
          (editing && !!queueSize()) ||
          (editing ? blocked(id) && !draft.has(id) : !r);
        if (editing) dot.setAttribute("aria-pressed", String(draft.has(id)));
        dot.onclick = () => {
          if (!editing) {
            if (editable(r)) return start(r);
            $("search").value = label(id);
            $("filter").value = r.state;
            list();
            $("rows").scrollIntoView({ block: "nearest" });
            return;
          }
          if (draft.has(id)) draft.delete(id);
          else if (draft.size < 4) draft.add(id);
          else {
            $("orgHint").textContent = "Maximum four tickets per account.";
            return;
          }
          paint();
          $("grid").children[id - 1].focus({ preventScroll: true });
        };
      },
    );
  }
  async function save(release) {
    if (!editing || saving) return;
    if (
      release &&
      !confirm("Release the entire hold for " + editing.email + "?")
    )
      return;
    saving = true;
    paint();
    $("error").textContent = "";
    try {
      await manage(editing.hold_id, release ? [] : [...draft]);
      if (!root.isConnected) return;
      editing = null;
      $("orgResult").textContent = release
        ? "Hold released."
        : "Seats updated.";
    } finally {
      saving = false;
      if (root.isConnected) {
        paint();
        await refresh();
      }
    }
  }
  $("cancelEdit").onclick = () => {
    editing = null;
    $("error").textContent = "";
    paint();
  };
  bind("saveSeats", () => save(false));
  bind("releaseSeats", () => save(true));
  function list() {
    const query = $("search").value.trim().toLowerCase(),
      state = $("filter").value;
    filtered = rows.filter(
      (r) =>
        (state === "All states" ||
          (state === "Refunds" ? r.issues?.length : r.state === state)) &&
        (/^[a-j](10|[1-9])$/.test(query)
          ? r.seat && label(r.seat).toLowerCase() === query
          : fields(r).join(" ").toLowerCase().includes(query)),
    );
    if (state === "Checked in")
      filtered.sort((a, b) => Date.parse(b.checked) - Date.parse(a.checked));
    $("matches").textContent = filtered.length + " of " + rows.length;
    $("csv").disabled = !filtered.length;
    const body = $("rows");
    body.replaceChildren();
    for (const r of filtered) {
      const row = body.insertRow(),
        data = fields(r);
      for (const value of data.slice(0, 4))
        row.insertCell().textContent = value;
      row.cells[2].dataset.state = r.state;
      if (editable(r)) {
        const edit = document.createElement("button");
        edit.textContent = "Edit seats";
        edit.onclick = () => start(r);
        row.cells[2].append(edit);
      } else if (r.state === "Held") row.cells[2].textContent = "In checkout";
      const entry = row.insertCell();
      entry.textContent = data[4] || "—";
      if (r.checked_by) entry.title = "Checked by " + r.checked_by;
      const detail = row.insertCell();
      detail.textContent = data.slice(6).filter(Boolean).join("\n") || "—";
      if (r.issues?.length) detail.className = "issue";
      if (
        r.hold_id &&
        r.order &&
        (!r.payment || r.issues?.some((i) => i.refund_status !== "SUCCESS"))
      ) {
        const button = document.createElement("button");
        button.textContent = r.issues?.length
          ? "Recheck refund"
          : "Verify payment";
        button.className = "verifyOrder";
        detail.append(button);
        button.onclick = async () => {
          button.disabled = true;
          try {
            const { state } = await reconcile(r.hold_id);
            if (!root.isConnected) return;
            $("orgResult").textContent =
              label(r.seat) + " · Cashfree status · " + state;
            await refresh();
          } catch (e) {
            if (root.isConnected)
              $("orgResult").textContent =
                e.message || "Verification unavailable. Try again.";
          } finally {
            button.disabled = false;
          }
        };
      }
    }
    if (!filtered.length) {
      const cell = body.insertRow().insertCell();
      cell.colSpan = 6;
      cell.textContent = rows.length
        ? "No matching bookings"
        : "No bookings yet";
    }
  }
  async function refresh() {
    const serial = ++request;
    const result = await load();
    if (!root.isConnected || serial !== request) return;
    rows = result;
    const unresolved = rows
      .flatMap((r) => r.issues || [])
      .filter((i) => i.refund_status !== "SUCCESS").length;
    const sold = rows.filter((r) => r.payment).length;
    const occupied = new Map(
      rows.filter((r) => r.state !== "Expired").map((r) => [r.seat, r.state]),
    );
    const count = (state) => rows.filter((r) => r.state === state).length;
    $("stats").innerHTML =
      `<div>Ticket revenue<strong>${money(sold)}</strong></div>
   <div>Tickets sold<strong>${sold} <small>/ 100</small></strong></div>
   <div data-state="Checked in">Checked in<strong>${count("Checked in")}</strong></div>
   <div data-state="Paid">Awaiting entry<strong>${count("Paid")}</strong></div>
   <div data-state="Held">Held<strong>${count("Held")}</strong></div>
   <div data-state="Free">Available<strong>${100 - occupied.size}</strong></div>
   <div>Waiting list<strong>${Number(queueSize() || 0)}</strong></div>
   <div>Open refunds<strong>${unresolved}</strong></div>`;
    paint();
    list();
    $("updated").textContent =
      "Updated " +
      new Date().toLocaleTimeString() +
      " · Totals cover the whole event";
  }
  $("filter").onchange = $("search").oninput = list;
  $("csv").onclick = () => download(filtered);
  bind("openScan", scan);
  bind("reload", refresh);
  return refresh;
}
