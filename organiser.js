import { dashboard } from "./dashboard.js";

// This preview never calls the booking database or the live scanner.
export async function demoDashboard({ show, bind, icons, back }) {
  const rows = [
    1, 2, 5, 6, 7, 12, 13, 24, 25, 36, 41, 42, 43, 50, 54, 55, 63, 75, 87, 98,
  ].map((seat, i) => ({
    seat,
    email: i < 2 ? "group@example.org" : "guest" + i + "@example.org",
    state: i < 2 ? "Held" : i % 3 ? "Paid" : "Checked in",
    hold_id: i < 2 ? "sample" : null,
    payment: i < 2 ? null : "DEMO-" + i,
    created: new Date().toISOString(),
  }));
  const refresh = dashboard({
    show,
    bind,
    icons,
    load: async () => rows,
    manage: async (id, seats) => {
      const template = rows.find((r) => r.hold_id === id);
      for (let i = rows.length - 1; i >= 0; i--)
        if (rows[i].hold_id === id) rows.splice(i, 1);
      for (const seat of seats) rows.push({ ...template, seat });
    },
    scan: back,
  });
  const root = document.getElementById("dashboard");
  root.querySelector("h2").textContent = "Organiser demo";
  root.querySelector(".dashHead p").textContent =
    "Sample bookings only · Changes reset on exit";
  root.querySelector("#openScan").textContent = "Exit demo";
  await refresh();
}
