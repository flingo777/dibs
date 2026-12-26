const start = Date.parse("2027-02-20T19:00:00+05:30");
const timer = document.getElementById("clock");
const digits = ["Days", "Hrs", "Min", "Sec"].map((label) => {
  const part = document.createElement("span"),
    unit = document.createElement("small");
  unit.textContent = label;
  const value = document.createTextNode("");
  part.append(value, unit);
  timer.append(part);
  return value;
});
function tick() {
  if (document.hidden) return;
  const left = Math.ceil((start - Date.now()) / 1000);
  if (left <= 0) {
    timer.textContent = left > -9000 ? "Live now" : "Show ended";
    return;
  }
  const values = [
    Math.floor(left / 86400),
    Math.floor(left / 3600) % 24,
    Math.floor(left / 60) % 60,
    left % 60,
  ];
  values.forEach((value, i) => {
    const text = String(value).padStart(2, "0");
    if (digits[i].data !== text) digits[i].data = text;
  });
}
document.addEventListener("visibilitychange", tick);
tick();
setInterval(tick, 1000);
const handle = document.getElementById("handle"),
  sheet = document.getElementById("sheet");
let drag;
export function toggleSheet(open) {
  if (!open) sheet.scrollTop = 0;
  handle.setAttribute(
    "aria-label",
    open ? "Collapse seat selection" : "Expand seat selection",
  );
  handle.setAttribute("aria-expanded", String(open));
  sheet.classList.toggle("collapsed", !open);
  const loading = document.getElementById("scene").hasAttribute("aria-busy");
  for (const el of sheet.children)
    if (el !== handle && !el.classList.contains("seatTitle"))
      el.inert =
        !open || (loading && ["finder", "manual", "preview"].includes(el.id));
  sheet.style.removeProperty("--slide");
  sheet.classList.remove("dragging");
}
handle.onpointerdown = (e) => {
  if (!e.isPrimary || e.button !== 0) return;
  handle.setPointerCapture(e.pointerId);
  drag = {
    start: e.clientY,
    time: e.timeStamp,
    open: !sheet.classList.contains("collapsed"),
    distance: sheet.offsetHeight - 60,
  };
  sheet.classList.add("dragging");
};
handle.onpointermove = (e) => {
  if (!drag) return;
  const d = e.clientY - drag.start;
  sheet.style.setProperty(
    "--slide",
    Math.min(drag.distance, Math.max(0, (drag.open ? 0 : drag.distance) + d)) +
      "px",
  );
};
handle.onpointerup = (e) => {
  if (!drag) return;
  const dy = e.clientY - drag.start;
  const speed = dy / Math.max(1, e.timeStamp - drag.time);
  toggleSheet(
    Math.abs(dy) < 6
      ? !drag.open
      : Math.abs(speed) > 0.45 || Math.abs(dy) > drag.distance * 0.26
        ? dy < 0
        : drag.open,
  );
  drag = null;
};
handle.onpointercancel = () => {
  if (drag) toggleSheet(drag.open);
  drag = null;
};
handle.onclick = (e) => {
  if (!e.detail) toggleSheet(sheet.classList.contains("collapsed"));
};
sheet.onfocusin = (e) => {
  if (e.target !== handle && sheet.classList.contains("collapsed"))
    toggleSheet(true);
};

const mobile = matchMedia("(max-width: 900px)");
mobile.onchange = () => toggleSheet(!compact.matches);
const compact = matchMedia("(max-width: 900px) and (max-height: 829px)");
toggleSheet(!compact.matches);
compact.onchange = () => toggleSheet(!compact.matches);
sheet.querySelector(".seatTitle").onclick = () => {
  if (handle.offsetWidth) toggleSheet(sheet.classList.contains("collapsed"));
};

sheet.addEventListener("keydown", (e) => {
  if (
    e.key === "Escape" &&
    handle.offsetWidth &&
    !sheet.classList.contains("collapsed")
  ) {
    toggleSheet(false);
    handle.focus();
  }
});

// Notices and selected seat chips can change the drawer height while it is open.
new ResizeObserver(() => {
  if (sheet.offsetHeight && mobile.matches)
    document.body.style.setProperty(
      "--drawer-height",
      sheet.offsetHeight + "px",
    );
}).observe(sheet);
