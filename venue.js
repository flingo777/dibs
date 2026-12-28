import { createVenueRenderer } from "./depth.js";
import { label } from "./seats.js";
import { canvas, gradient } from "./art.js";
import { seats, paintArena, wrap } from "./arena.js";
const $ = (s) => document.getElementById(s);
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const { cos, sin } = Math;
const mix = (a, b, k) => a + (b - a) * k;
const smooth = (value) => {
  const u = clamp(value, 0, 1);
  return u * u * (3 - 2 * u);
};
function makeChair(high, mid, shade, rim, rear = false) {
  const c = canvas(160, 158);
  function round(x, y, w, h, r, fill, stroke, width = 2) {
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    c.fillStyle = fill;
    c.fill();
    if (stroke) {
      c.lineWidth = width;
      c.strokeStyle = stroke;
      c.stroke();
    }
  }
  const leather = (y, h) => gradient(c, 0, y, 0, y + h, high, mid, shade);
  round(20, 86, 120, 64, 24, "#030303");
  for (const x of [29, 111]) round(x, 113, 20, 40, 6, "#111113");
  if (rear) {
    round(22, 7, 116, 111, [31, 31, 16, 16], leather(7, 92), rim, 3);
    round(28, 35, 104, 95, [21, 21, 12, 12], leather(25, 100), shade);
    round(42, 56, 76, 8, 3, shade);
  } else {
    // The cushion extends towards the stage, with the backrest nearest the viewer.
    round(23, 12, 114, 103, 22, shade, "#080809", 3);
    round(27, 10, 106, 92, 21, leather(9, 68), rim, 3);
    round(35, 18, 90, 60, 16, leather(16, 84), mid, 2);
  }
  for (const x of [3, 134]) {
    round(x, 34, 23, 95, 10, shade, "#070708", 4);
    round(x, 33, 23, 68, 10, leather(33, 98), rim, 2);
    round(x + 4, 37, 15, 18, 7, high);
  }
  if (!rear) {
    round(20, 62, 120, 82, [24, 24, 14, 14], shade, "#09090a", 4);
    round(21, 62, 118, 73, [21, 21, 13, 13], leather(61, 84), rim, 3);
    round(29, 74, 102, 55, [16, 16, 10, 10], leather(70, 90), mid, 2);
  }
  return c.canvas;
}
const makeChairs = () => [
  makeChair("#70ccb8", "#338876", "#14463f", "#a7e6d6"),
  makeChair("#caf0ff", "#86ceff", "#438dc9", "#dcf6ff"),
  makeChair("#777982", "#505159", "#2d2e34", "#90919a"),
  makeChair("#aefac8", "#70d398", "#399367", "#c7f6d7"),
  makeChair("#5a5a5e", "#303034", "#161619", "#747478", true),
  makeChair("#ffcf8b", "#c1792c", "#6f3914", "#ffdb9b"),
];
const $scene = $("scene"),
  mini = $("mini");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
function pausedByUser() {
  try {
    return localStorage.getItem("dibs-pause") === "true";
  } catch {
    return false;
  }
}
export function mount(change) {
  let selected = 45,
    taken = new Set(),
    temporary = new Set(),
    picks = new Set(),
    hover = 0,
    mode = "orbit",
    previous = "orbit",
    locked = false;

  let angle = 0,
    lift = 0,
    zoom = 1,
    target = 0,
    tilt = 0,
    scale = 1,
    drag = null,
    hits = [],
    paused = reduced.matches || pausedByUser(),
    dirty = true;
  // A single frame request handles input, idle animation and wake-up.
  const dialog = document.querySelector("dialog");
  let frameId = 0,
    inView = true,
    miniVisible = true,
    miniDirty = true;
  function wake() {
    dirty = true;
    if (!frameId && !document.hidden && inView && !dialog.open)
      frameId = requestAnimationFrame(frame);
  }
  let drawDepth, chairs;
  function refreshRenderer() {
    miniDirty = true;
    wake();
  }
  try {
    drawDepth = createVenueRenderer(refreshRenderer);
  } catch (error) {
    console.warn("Using the canvas venue", error);
  }
  let last = 0,
    t = 0,
    previewSeat = { ...seats[selected - 1] };
  let activeUntil = 0;
  const emphasis = new Float32Array(101);
  const pop = new Float32Array(101);
  let travel = 0,
    flight = null,
    glide = null,
    orbitAngle = 0;
  function pulse(id) {
    if (paused || mode !== "plan") return;
    activeUntil = t + 0.4;
    pop[id] = 1;
  }
  // Keep the same pixel buffer while the drawer animates the venue height.
  let resizing = false;
  const venue = $("venue");
  for (const type of ["transitionrun", "transitioncancel", "transitionend"]) {
    venue.addEventListener(type, (event) => {
      if (event.target !== venue || event.propertyName !== "height") return;
      resizing = type === "transitionrun";
      wake();
    });
  }
  function size(el) {
    const w = el.clientWidth,
      h = el.clientHeight;
    // Limit backing-store and compositor memory on Retina and 4K displays.
    const budget = el === mini ? 105000 : mode === "plan" ? 1550000 : 1080000;
    const ratio = Math.min(
      2,
      devicePixelRatio,
      Math.sqrt(budget / Math.max(1, w * h)),
    );
    const width = Math.round(w * ratio),
      height = Math.round(h * ratio);
    if (el !== $scene || !resizing) {
      if (el.width !== width) el.width = width;
      if (el.height !== height) el.height = height;
    }
    const c = el.getContext("2d", { alpha: false });
    c.setTransform(el.width / (w || 1), 0, 0, el.height / (h || 1), 0, 0);
    return [c, w, h];
  }
  function paint(el, small, inTransit = false) {
    const [c, w, h] = size(el);
    const view = {
      c,
      w,
      h,
      t,
      angle: small ? 0 : angle,
      orbitAngle: small ? 0 : orbitAngle,
      lift: small ? 0 : lift,
      zoom: small ? 1 : zoom,
      seat: previewSeat,
      q: small ? 1 : travel,
      hits: small || flight ? null : hits,
      inTransit,
      small,
      style: ({ id }) => ({
        state: picks.has(id)
          ? 1
          : temporary.has(id)
            ? 5
            : taken.has(id)
              ? 2
              : 0,
        emphasis: emphasis[id],
        bounce: 0,
        offset: small ? 0 : 0.06 * emphasis[id],
        tag:
          hover === id ||
          picks.has(id) ||
          (id === selected && $scene.matches(":focus-visible")),
      }),
    };
    if (drawDepth?.render(view)) return;
    chairs ??= makeChairs();
    paintArena({ ...view, chairs });
  }
  let mapOpened = -Infinity;
  function drawStage(c, x, y, radius) {
    c.save();
    c.translate(x, y);
    const tau = Math.PI * 2;
    const glow = c.createRadialGradient(0, 0, 0, 0, 0, radius * 1.16);
    glow.addColorStop(0, "#14212d");
    glow.addColorStop(0.84, "#101923");
    glow.addColorStop(1, "#07090e00");
    c.fillStyle = glow;
    c.fillRect(-radius * 1.16, -radius * 1.16, radius * 2.32, radius * 2.32);
    c.lineCap = "round";
    c.strokeStyle = "#6595b8";
    c.lineWidth = 1.25;
    c.beginPath();
    c.arc(0, 0, radius, 0, tau);
    c.stroke();
    // Two running lights on the inner edge, clear of the front row.
    for (const offset of [0, Math.PI]) {
      const angle = offset + t * 0.48;
      c.beginPath();
      c.arc(0, 0, radius, angle - 0.67, angle);
      c.strokeStyle = "#bce7ff";
      c.lineWidth = clamp(radius * 0.024, 1.6, 3);
      c.shadowColor = "#74caff";
      c.shadowBlur = 8;
      c.stroke();
    }
    c.shadowBlur = 0;
    const unit = clamp(radius / 11, 3, 10);
    c.fillStyle = "#95d7ff";
    for (let i = -4; i <= 4; i++) {
      const beat =
        0.72 + 0.18 * sin(t * 3.6 + i * 1.7) + 0.1 * sin(t * 5.2 - i);
      const height = unit * (1.2 + 3.3 * cos(i * 0.34) ** 2) * beat;
      c.beginPath();
      const dots = Math.ceil(height / unit);
      for (let j = -dots; j <= dots; j++) {
        c.moveTo(i * unit, -radius * 0.16 + j * unit * 0.55);
        c.arc(i * unit, -radius * 0.16 + j * unit * 0.55, unit * 0.21, 0, tau);
      }
      c.fill();
    }
    c.fillStyle = "#d6edff";
    c.font =
      "600 " + clamp(radius * 0.23, 9, 16) + 'px "Instrument Sans Variable"';
    c.fillText("STAGE", 0, radius * 0.24);
    c.restore();
  }
  function drawMap(locator = false, stageOnly = false) {
    const oldWidth = $scene.width,
      oldHeight = $scene.height;
    const [c, w, h] = size(locator ? mini : $scene);
    const scale = locator
      ? Math.min(w / 34, h / 40)
      : Math.min(w / 33, Math.max(60, h - 114) / 32) * zoom;
    const x = w / 2,
      y = h * (locator ? 0.43 : 0.51);
    c.fillStyle = "#07090e";
    // Preserve the seat layer between interactions. Only the centre animates.
    // A monitor or pixel-density change can clear the buffer before resize fires.
    if (stageOnly && oldWidth === $scene.width && oldHeight === $scene.height) {
      const radius = scale * 5.8;
      c.save();
      c.beginPath();
      c.arc(x, y, radius, 0, Math.PI * 2);
      c.clip();
      c.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
      c.textBaseline = "middle";
      drawStage(c, x, y, 4.9 * scale);
      c.restore();
      return;
    }
    if (!locator) hits.length = 0;
    c.fillRect(0, 0, w, h);
    c.textAlign = "center";
    c.textBaseline = "middle";
    const elapsed = paused || locator ? Infinity : t - mapOpened;
    const keyboard = !locator && $scene.matches(":focus-visible");
    c.save();
    for (let tier = 0; tier < 5; tier++) {
      const radius = seats[tier * 20].radius;
      c.globalAlpha = 0.32 + 0.68 * smooth((elapsed - tier * 0.052) / 0.32);
      c.beginPath();
      c.arc(x, y, scale * radius, 0, Math.PI * 2);
      c.lineWidth = 1;
      c.strokeStyle = "#2a3038";
      c.stroke();
    }
    c.globalAlpha = 1;
    if (!locator) drawStage(c, x, y, 4.9 * scale);
    for (const { id, a, radius, r } of seats) {
      const u = x + scale * radius * sin(a),
        v = y + scale * radius * cos(a);
      const s = scale * (locator ? 1.3 : 1.54);
      const picked = picks.has(id);
      const hot = locator || !canSelect(id) ? 0 : emphasis[id];
      const reveal = smooth((elapsed - Math.floor(r / 2) * 0.052) / 0.32);
      const side = s * (0.82 + 0.18 * reveal + 0.055 * hot);
      // The animation only changes the paint. The picking area stays fixed.
      if (!locator && pop[id] > 0 && picked) {
        const spread = s * (1.7 - 0.65 * pop[id]);
        c.globalAlpha = pop[id] ** 2;
        c.strokeStyle = "#a9e1ff";
        c.lineWidth = 1.5;
        c.beginPath();
        c.roundRect(
          u - spread / 2,
          v - spread / 2,
          spread,
          spread,
          spread * 0.32,
        );
        c.stroke();
      }
      c.globalAlpha = 0.45 + 0.55 * reveal;
      c.fillStyle =
        locator && id === selected
          ? "#fff"
          : picked
            ? "#a4d6ff"
            : temporary.has(id)
              ? "#89561e"
              : taken.has(id)
                ? "#3b4557"
                : "#205a50";
      c.beginPath();
      c.roundRect(u - side / 2, v - side / 2, side, side, side * 0.29);
      c.fill();
      if (locator) continue;
      c.lineWidth = 0.9;
      c.strokeStyle = picked
        ? "#c5edff"
        : temporary.has(id)
          ? "#deaf57"
          : taken.has(id)
            ? "#76849b"
            : "#53b69c";
      c.stroke();
      if (hot > 0.01 || (keyboard && selected === id)) {
        c.globalAlpha = keyboard && selected === id ? 1 : hot;
        c.fillStyle = "#ffffff19";
        c.fill();
        c.lineWidth = 1.6;
        c.strokeStyle = picked ? "#e4f6ff" : "#a1f3c3";
        c.stroke();
      }
      c.globalAlpha = 1;
      c.fillStyle = picked ? "#14222c" : "white";
      c.font =
        "550 " + clamp(s * 0.43, 8, 15) + 'px "Instrument Sans Variable"';
      c.fillText(label(id), u, v + 0.5, s * 0.94);
      hits.push({ id, u, v, w: s * 1.25, h: s * 1.25 });
    }
    c.restore();
    c.textBaseline = "alphabetic";
  }
  function frame(now) {
    frameId = 0;
    if (document.hidden || !inView || dialog.open || (paused && !dirty)) return;
    const ambient = mode === "plan" || drawDepth?.available();
    if (!paused && (ambient || dirty)) frameId = requestAnimationFrame(frame);
    const moving =
      flight ||
      glide ||
      (mode === "plan" && t < activeUntil) ||
      Math.abs(target - angle) +
        Math.abs(tilt - lift) +
        Math.abs(zoom - scale) >
        0.002;
    if (!paused && !ambient && moving && !frameId)
      frameId = requestAnimationFrame(frame);
    // Reserve the full refresh rate for interaction. Idle lights need fewer frames.
    if (!dirty && !moving && now - last < 48) return;
    const stageOnly = mode === "plan" && !dirty && !moving;
    const dt = Math.min(90, now - last);
    last = now;
    if (!paused) t += dt / 1000;
    if (stageOnly) {
      drawMap(false, true);
      return;
    }
    if (mode !== "plan" && !dirty && !moving && drawDepth?.animate(t)) return;
    for (const { id } of seats) {
      pop[id] = Math.max(0, pop[id] - dt / 360);
      const hot = hover === id && !taken.has(id) ? 1 : 0;
      emphasis[id] = mix(
        emphasis[id],
        hot,
        paused || mode !== "plan" ? 1 : 1 - Math.exp(-dt / 78),
      );
    }
    if (flight) {
      const progress = paused ? 1 : (t - flight.start) / flight.duration;
      const u = clamp(progress, 0, 1);
      travel = mix(
        flight.from,
        flight.to,
        u * u * u * (10 + u * (-15 + 6 * u)),
      );
      if (progress >= 1) {
        if (mode === "orbit") angle = target = orbitAngle;
        flight = null;
      }
    }
    const follow = paused ? 1 : 1 - Math.exp(-dt / 93);
    angle += (target - angle) * follow;
    lift += (tilt - lift) * follow;
    zoom += (scale - zoom) * follow;
    const to = seats[selected - 1];
    if (glide && !paused) {
      const progress = clamp((t - glide.start) / glide.duration, 0, 1);
      const u = smooth(progress);
      previewSeat.a = glide.a + wrap(to.a - glide.a) * u;
      previewSeat.radius = mix(glide.radius, to.radius, u);
      previewSeat.id = progress < 0.5 ? glide.id : to.id;
      if (progress === 1) {
        glide = null;
        miniDirty = true;
      }
    } else {
      previewSeat.a += wrap(to.a - previewSeat.a) * follow;
      previewSeat.id = to.id;
      previewSeat.radius = mix(previewSeat.radius, to.radius, follow);
    }
    // Rebase only outside a flight to avoid a full turn across the ±π seam.
    if (!flight && mode !== "eye") previewSeat.a = wrap(previewSeat.a);
    hits.length = 0;
    if (
      miniVisible &&
      !document.body.classList.contains("wide") &&
      (miniDirty || glide)
    ) {
      if (mode === "eye") drawMap(true);
      else paint(mini, true);
      miniDirty = false;
    }
    if (mode === "plan") drawMap();
    else {
      const inTransit = !!(
        flight ||
        glide ||
        drag?.moved ||
        (!paused &&
          Math.abs(target - angle) +
            Math.abs(tilt - lift) +
            Math.abs(zoom - scale) >
            0.002)
      );
      paint($scene, false, inTransit);
    }
    dirty = false;
  }
  const resize = new ResizeObserver((entries) => {
    if (entries.some((e) => e.target === mini)) miniDirty = true;
    wake();
  });
  resize.observe($scene);
  resize.observe(mini);
  const visibility = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.target === $scene) {
        inView = entry.isIntersecting;
        venue.toggleAttribute("data-suspended", !inView);
      } else miniVisible = entry.isIntersecting;
    }
    wake();
  });
  visibility.observe($scene);
  visibility.observe(mini);
  dialog.addEventListener("close", wake);
  document.addEventListener("visibilitychange", wake);
  document.fonts.ready.then(() => {
    miniDirty = true;
    wake();
  });
  function reset() {
    tilt = target = 0;
    scale = 1;
    wake();
  }
  function setMode(next) {
    if (next === mode) return;
    if (next === "eye" && !canSelect(selected)) return;
    const focusPreview =
      mode === "eye" &&
      previous !== "eye" &&
      !document.querySelector("dialog").open;
    const leavingEye = mode === "eye";
    if (next === "eye" || leavingEye) {
      if (!flight && next === "eye") {
        orbitAngle = wrap(angle);
        angle = 0;
      }
      glide = null;
      previewSeat.a = orbitAngle + wrap(previewSeat.a - orbitAngle);
    }
    const cameraMove = mode !== "plan" && next !== "plan";
    const to = next === "eye" ? 1 : 0;
    if (cameraMove && !paused) {
      flight = {
        from: travel,
        to,
        start: t,
        duration: (to ? 0.88 : 0.68) * Math.max(0.32, Math.abs(to - travel)),
      };
    } else {
      travel = to;
      flight = null;
    }
    hover = 0;
    if (mode !== "eye") previous = mode;
    mode = next;
    if (mode === "plan") drawDepth?.hide();
    miniDirty = true;
    if (next === "plan" && !paused) {
      mapOpened = t;
      activeUntil = t + 0.56;
    }
    reset();
    if (!flight && next === "orbit" && leavingEye) angle = target = orbitAngle;
    if (!cameraMove) {
      angle = lift = 0;
      zoom = 1;
    }
    for (const id of ["orbit", "plan"])
      $(id).setAttribute("aria-pressed", String(mode === id));
    const pov = mode === "eye";
    $("backView").hidden = !pov;
    $("air").hidden = next !== "orbit";
    if (
      (pov && !document.body.classList.contains("wide")) ||
      (leavingEye && document.body.classList.contains("wide"))
    )
      wide();
    if (focusPreview && !$("preview").closest(".collapsed"))
      $("preview").focus({ preventScroll: true });
    $("preview").classList.toggle("locator", pov);
    $("preview").setAttribute(
      "aria-label",
      pov ? "Back to all seats" : "Explore view from seat",
    );
    if (!paused)
      mini.animate([{ opacity: 0.2 }, { opacity: 1 }], {
        duration: 360,
        easing: "ease-out",
      });
    document.querySelector(".toggle").hidden = pov;
    $("povInfo").hidden = !pov;
    document.querySelector(".legend").hidden = pov;
    $("help").hidden = mode === "plan";
    $("help").querySelector("span").textContent = pov
      ? "Drag to look around"
      : "Drag to rotate";
    $("peek").textContent = pov
      ? "Back to seats"
      : "View from " + label(selected);
    if (!paused && !cameraMove && next !== "plan")
      $scene.animate(
        [
          { opacity: 0.4, transform: "scale(1.025)" },
          { opacity: 1, transform: "scale(1)" },
        ],
        { duration: 370, easing: "ease-out" },
      );
  }
  const canSelect = (id) => (locked ? picks.has(id) : !taken.has(id));
  function choose(id, toggle = false) {
    if (!canSelect(id)) return;
    wake();
    change(id, toggle);
  }
  function step(by) {
    for (let i = 1; i <= 100; i++) {
      const id = ((((selected - 1 + i * by) % 100) + 100) % 100) + 1;
      if (id !== selected && canSelect(id)) {
        choose(id);
        break;
      }
    }
  }
  function wide() {
    const full = document.body.classList.toggle("wide");
    miniDirty = true;
    wake();
    document.querySelector("aside").inert = full;
    document.querySelector("header").inert = full;
    $("expand").title = full ? "Exit expanded view" : "Expand venue";
    $("expand").setAttribute("aria-label", $("expand").title);
    $("expand").innerHTML = full ? minIcon : maxIcon;
    if (full) $scene.focus({ preventScroll: true });
  }
  const icon = (d) =>
    '<svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" fill="none"><path d="' +
    d +
    '"/></svg>';
  const maxIcon = $("expand").innerHTML,
    minIcon = icon("M3 9h6V3M15 3v6h6M3 15h6v6M15 21v-6h6");
  const pause = $("motion").innerHTML;
  function motion() {
    $("motion").title = paused ? "Play animation" : "Pause animation";
    $("motion").setAttribute("aria-label", $("motion").title);
    $("motion").innerHTML = paused ? icon("M6 4L20 12 6 20Z") : pause;
    if (paused) {
      mapOpened = -Infinity;
      glide = null;
      pop.fill(0);
    }
    document.body.classList.toggle("paused", paused);
    wake();
  }
  motion();
  $("motion").onclick = () => {
    paused = !paused;
    try {
      localStorage.setItem("dibs-pause", String(paused));
    } catch {
      /* Storage may be disabled. The toggle still works in this tab. */
    }
    motion();
  };
  reduced.onchange = () => {
    paused = reduced.matches || pausedByUser();
    motion();
  };
  $("expand").onclick = wide;
  $("backView").onclick = () => setMode(previous);
  $("viewLabel").onclick = () => choose(selected, true);
  $("prev").onclick = () => step(-1);
  $("next").onclick = () => step(1);
  $("preview").onclick = () => {
    setMode(mode === "eye" ? previous : "eye");
    if (!document.body.classList.contains("wide"))
      $("venue").scrollIntoView({
        behavior: paused ? "instant" : "smooth",
        block: "start",
      });
  };
  $("orbit").onclick = () => setMode("orbit");
  $("plan").onclick = () => setMode("plan");
  $("reset").onclick = reset;
  function adjust(direction) {
    scale = clamp(
      scale + direction * 0.12,
      0.76,
      mode === "eye" ? 2 : mode === "plan" ? 1.05 : 1.36,
    );
    wake();
  }
  $("in").onclick = () => adjust(1);
  $("out").onclick = () => adjust(-1);
  function hit(e) {
    const rect = $scene.getBoundingClientRect();
    const { clientX: x, clientY: y } = e;
    let best,
      distance = Infinity;
    for (const seat of hits) {
      const dx = (x - rect.left - seat.u) / seat.w,
        dy = (y - rect.top - seat.v) / seat.h;
      if (Math.abs(dx) > 0.53 || Math.abs(dy) > 0.55) continue;
      const score = dx * dx + dy * dy;
      if (score < distance) {
        best = seat;
        distance = score;
      }
    }
    return best;
  }
  $scene.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0 || flight) return;
    $scene.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, a: target, b: tilt, id: hit(e)?.id };
  };
  $scene.onpointermove = (e) => {
    if (!e.isPrimary) return;
    if (drag) {
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y;
      if (Math.hypot(dx, dy) > 5) drag.moved = true;
      if (mode !== "plan" && drag.moved) {
        const pov = mode === "eye";
        target = drag.a + (dx / $scene.clientWidth) * (pov ? 2.6 : -4);
        tilt = clamp(
          drag.b + (dy / $scene.clientHeight) * (pov ? 1 : -1),
          pov ? -0.48 : -0.16,
          pov ? 0.38 : 0.34,
        );
        wake();
      }
      return;
    }
    const next = hit(e)?.id ?? 0;
    if (next !== hover) {
      hover = next;
      activeUntil = t + 0.4;
      wake();
    }
    $scene.style.cursor =
      hover && canSelect(hover)
        ? "pointer"
        : mode === "plan"
          ? "default"
          : "grab";
  };
  $scene.onpointerup = (e) => {
    if (!drag || !e.isPrimary) return;
    if (!drag.moved && drag.id) {
      choose(drag.id, true);
    }
    if (drag.moved || e.pointerType !== "mouse") hover = 0;
    drag = null;
    wake();
  };
  $scene.onpointercancel = () => {
    drag = null;
    wake();
  };
  $scene.onpointerleave = () => {
    hover = 0;
    activeUntil = t + 0.4;
    wake();
  };
  $scene.onfocus = $scene.onblur = () => {
    wake();
  };
  $scene.onkeydown = (e) => {
    const delta = { ArrowUp: -10, ArrowDown: 10, ArrowLeft: -1, ArrowRight: 1 }[
      e.key
    ];
    if (delta) {
      e.preventDefault();
      step(delta);
    }
    if (e.key === " ") {
      e.preventDefault();
      if (!e.repeat) choose(selected, true);
    }
    if (e.key === "Enter") setMode(mode === "eye" ? previous : "eye");
  };
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !document.querySelector("dialog").open) {
      if (mode === "eye") setMode(previous);
      else if (document.body.classList.contains("wide")) wide();
    }
  });
  function changedSeats(ids, previous) {
    if ((ids.size ?? ids.length) !== previous.size) return true;
    for (const id of ids) if (!previous.has(id)) return true;
    return false;
  }
  let initialized = false;
  return (id, unavailable, chosen, held, holds = []) => {
    if (
      initialized &&
      selected === id &&
      locked === held &&
      !changedSeats(holds, temporary) &&
      !changedSeats(unavailable, taken) &&
      !changedSeats(chosen, picks)
    )
      return;
    initialized = true;
    if (selected !== id && !paused) {
      const destination = seats[id - 1];
      const distance = Math.abs(wrap(destination.a - previewSeat.a));
      if (mode === "eye" && !flight && distance > 1.1) {
        // Dissolve between opposite banks instead of spinning around the stage.
        const still = document.createElement("canvas");
        const ratio = Math.min(
          1,
          Math.sqrt(480000 / ($scene.width * $scene.height)),
        );
        still.width = Math.round($scene.width * ratio);
        still.height = Math.round($scene.height * ratio);
        still
          .getContext("2d", { alpha: false })
          .drawImage($scene, 0, 0, still.width, still.height);
        still.className = "viewStill";
        still.setAttribute("aria-hidden", "true");
        $scene.parentElement.querySelector(".viewStill")?.remove();
        $scene.after(still);
        still.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: 280,
          easing: "ease-out",
        }).onfinish = () => still.remove();
        previewSeat = { ...destination };
        glide = null;
      } else if (mode !== "eye") {
        previewSeat = { ...destination };
        if (miniVisible)
          mini.animate([{ opacity: 0.5 }, { opacity: 1 }], { duration: 200 });
      } else if (!flight) {
        glide = {
          ...previewSeat,
          start: t,
          duration: 0.42,
        };
      }
    }
    miniDirty = true;
    temporary = new Set(holds);
    selected = id;
    locked = held;
    taken = new Set(unavailable);
    for (const seat of chosen) if (!picks.has(seat)) pulse(seat);
    for (const seat of picks)
      if (!chosen.has(seat) && !paused) {
        pop[seat] = 1;
        activeUntil = t + 0.4;
      }
    picks = new Set(chosen);
    wake();
    $("viewLabel").textContent =
      (held ? "View " : picks.has(id) ? "Remove " : "Add ") + label(id);
    $("viewLabel").disabled = held || taken.has(id);
    $("preview").disabled = !canSelect(id);
    if (!paused && mode === "eye" && glide)
      $("viewLabel").animate([{ opacity: 0.5 }, { opacity: 1 }], {
        duration: 230,
      });
    $("peek").textContent =
      mode === "eye" ? "Back to seats" : "View from " + label(id);
    $("prev").disabled = $("next").disabled = held
      ? picks.size <= 1
      : taken.size >= 99;
  };
}
