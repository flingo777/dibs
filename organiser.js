import { label, seats } from "./seats.js";

export function liveOverview({ show, bind, icons, back, load }) {
  show(`<section id="dashboard" data-overview>
 <div class="dashHead"><div><h2>Live overview</h2><p>Growling Loud · 20 Feb 2027</p></div>
 <button id="openScan" class="outline">Staff sign in</button></div>
 <div class="overview"><div id="stats"></div><div class="occupancy"><div class="stageLine">Stage</div><div id="grid"></div></div></div>
 <div class="filters"><h3>Sales by row</h3><button id="reload" class="outline"><i data-lucide="rotate-ccw"></i>Refresh</button></div>
 <div class="ledger"><table><thead><tr><th>Row</th><th>Sold</th><th>Held</th><th>Available</th><th>Ticket value</th></tr></thead><tbody id="rows"></tbody></table></div>
 <div id="updated" role="status">Loading live bookings…</div></section>`);
  icons();
  const root = document.getElementById("dashboard");
  const el = (id) => root.querySelector("#" + id);
  const money = (n) => "₹" + (n * 199).toLocaleString("en-IN");
  let serial = 0;
  async function refresh() {
    const request = ++serial;
    const { sold, held, checked } = await load();
    if (!root.isConnected || request !== serial) return;
    const state = (id) =>
      sold.includes(id) ? "Paid" : held.includes(id) ? "Held" : "Free";
    el("stats").innerHTML =
      `<div>Ticket value<strong>${money(sold.length)}</strong></div>
   <div data-state="Paid">Sold<strong>${sold.length} <small>/ 100</small></strong></div>
   <div>Checked in<strong>${checked}</strong></div>
   <div>Awaiting entry<strong>${sold.length - checked}</strong></div>
   <div data-state="Held">Held<strong>${held.length}</strong></div>
   <div data-state="Free">Available<strong>${100 - sold.length - held.length}</strong></div>`;
    el("grid").replaceChildren(
      ...seats.map((id) => {
        const seat = document.createElement("button");
        seat.disabled = true;
        seat.dataset.state = state(id);
        seat.textContent = label(id);
        seat.title = label(id) + " · " + state(id);
        return seat;
      }),
    );
    el("rows").replaceChildren();
    for (let i = 0; i < 100; i += 10) {
      const row = seats.slice(i, i + 10);
      const paid = row.filter((id) => sold.includes(id)).length;
      const pending = row.filter((id) => held.includes(id)).length;
      const tr = el("rows").insertRow();
      for (const value of [
        label(i + 1)[0],
        paid,
        pending,
        10 - paid - pending,
        money(paid),
      ])
        tr.insertCell().textContent = value;
    }
    el("updated").textContent =
      "Updated " + new Date().toLocaleTimeString() + " · Cashfree Sandbox";
  }
  bind("openScan", back);
  bind("reload", refresh);
  return refresh;
}
