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

export const phone = matchMedia("(max-width: 600px)");
const back = document.getElementById("eventBack");
const manual = document.getElementById("byNumber");
const startPick = document.getElementById("startPick");
const edit = document.getElementById("editPicks");

// Use the same selection and checkout state for both steps. Switching views
// never reserves, resets or releases a seat.
export function phonePicker(open) {
  if (!phone.matches) return;
  document.body.classList.toggle("picking", open);
  manual.setAttribute("aria-expanded", "false");
  document.getElementById(open ? "plan" : "orbit").click();
  window.scrollTo({ top: 0, behavior: "instant" });
  (open
    ? back
    : startPick.offsetWidth
      ? startPick
      : edit.offsetWidth
        ? edit
        : document.getElementById("ticket")
  ).focus({ preventScroll: true });
}
startPick.onclick = edit.onclick = () => phonePicker(true);
back.onclick = () => phonePicker(false);
manual.onclick = () => {
  const open = manual.getAttribute("aria-expanded") !== "true";
  manual.setAttribute("aria-expanded", String(open));
  if (open)
    document.getElementById("manual").scrollIntoView({ block: "nearest" });
};
document.addEventListener("keydown", (e) => {
  if (
    e.key !== "Escape" ||
    !phone.matches ||
    !document.body.matches(".picking:not(.wide)") ||
    document.querySelector("dialog").open
  )
    return;
  if (manual.getAttribute("aria-expanded") === "true") {
    manual.click();
    manual.focus();
  } else phonePicker(false);
});

const mobile = matchMedia("(max-width: 900px)");

const compact = matchMedia(
  "(max-width: 900px) and (max-height: 829px), (min-width: 550px) and (max-width: 900px) and (max-height: 950px)",
);
function syncLayout() {
  if (!phone.matches) document.body.classList.remove("picking");
  toggleSheet(phone.matches || !compact.matches);
}
syncLayout();
mobile.onchange = compact.onchange = syncLayout;
phone.onchange = () => {
  syncLayout();
  if (phone.matches && !document.body.classList.contains("wide"))
    document.getElementById("orbit").click();
};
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
