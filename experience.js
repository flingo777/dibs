const start = Date.parse("2027-02-20T19:00:00+05:30");
const timer = document.getElementById("clock");
function tick() {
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
  timer.innerHTML = values
    .map(
      (value, i) =>
        `<span>${String(value).padStart(2, "0")}<small>${["Days", "Hrs", "Min", "Sec"][i]}</small></span>`,
    )
    .join("");
}
tick();
setInterval(tick, 1000);
const handle = document.getElementById("handle"),
  sheet = document.getElementById("sheet");
let drag;
function toggle(open) {
  handle.setAttribute("aria-expanded", String(open));
  sheet.classList.toggle("collapsed", !open);
  for (const el of sheet.children)
    if (el !== handle && !el.classList.contains("seatTitle")) el.inert = !open;
  sheet.style.removeProperty("--slide");
  sheet.classList.remove("dragging");
}
handle.onpointerdown = (e) => {
  if (!e.isPrimary || e.button !== 0) return;
  handle.setPointerCapture(e.pointerId);
  drag = {
    start: e.clientY,
    open: !sheet.classList.contains("collapsed"),
    distance: sheet.offsetHeight - 54,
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
  toggle(Math.abs(dy) < 6 ? !drag.open : dy < 0);
  drag = null;
};
handle.onpointercancel = () => {
  if (drag) toggle(drag.open);
  drag = null;
};
handle.onclick = (e) => {
  if (!e.detail) toggle(sheet.classList.contains("collapsed"));
};
sheet.onfocusin = (e) => {
  if (e.target !== handle && sheet.classList.contains("collapsed"))
    toggle(true);
};

const compact = matchMedia("(max-width: 900px) and (max-height: 829px)");
if (compact.matches) toggle(false);
compact.onchange = () => toggle(!compact.matches);
sheet.querySelector(".seatTitle").onclick = () => {
  if (sheet.classList.contains("collapsed")) toggle(true);
};
