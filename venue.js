import { canvas, gradient, makeStage, poly } from "./art.js";
const $ = (s) => document.getElementById(s);
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const { cos, sin } = Math;
const mix = (a, b, k) => a + (b - a) * k;
const smooth = (value) => {
  const u = clamp(value, 0, 1);
  return u * u * (3 - 2 * u);
};
export const label = (id) =>
  String.fromCharCode(65 + Math.floor((id - 1) / 10)) + (((id - 1) % 10) + 1);
const seats = Array.from({ length: 100 }, (_, i) => {
  const r = Math.floor(i / 10),
    n = i % 10;
  const x = (n - 4.5) * 1.08 + (n < 3 ? -0.84 : n > 6 ? 0.84 : 0);
  return { r, n, id: i + 1, x, y: r * 0.19, z: 5.6 + r * 1.14 - 0.021 * x * x };
});
// Perspective projection in metres. The inspector and full screen share the seat camera.
function projection(w, h, angle, lift, zoom, seat, travel) {
  // Descend along an arc without taking the camera through the seats.
  const q = travel,
    arc = 4 * q * (1 - q);
  const x = mix(24 * sin(angle), seat.x, q);
  const y = mix(21 + 17 * lift, seat.y + 1.35, q) + arc * 1.6;
  const z = mix(10 + 24 * cos(angle), seat.z - 0.19, q);
  const yaw = mix(
    Math.atan2(x, z - 10 * (1 - q)),
    Math.atan2(x, z) + angle,
    smooth((q - 0.8) * 5),
  );
  const pitch =
    Math.atan2(y - mix(2, 2.65, q), Math.hypot(x, z - 10 * (1 - q))) + lift * q;
  const focal = Math.min(w * 0.69, h * 1.18);
  const fx = mix(Math.min(1.51 * w, h * 2.22), focal, q) * zoom;
  const fy = mix(h * (w < 530 ? 1.8 : 2.05), focal, q) * zoom;
  const cx = w * 0.5,
    cy = h * mix(w < 530 ? 0.584 : 0.564, 0.55, q);
  const u = sin(yaw),
    v = cos(yaw),
    s = sin(pitch),
    c = cos(pitch);
  return (X, Y, Z) => {
    const d = (z - Z) * v + (x - X) * u,
      down = y - Y,
      depth = Math.max(0.04, d * c + down * s);
    return [
      cx + (((X - x) * v + (z - Z) * u) * fx) / depth,
      cy + ((down * c - d * s) * fy) / depth,
      depth,
    ];
  };
}
// Small reusable upholstered chair textures, including a rear view for the seat camera.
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
const chairs = [
  makeChair("#51bf84", "#258555", "#12422e", "#78dca1"),
  makeChair("#caf0ff", "#86ceff", "#438dc9", "#dcf6ff"),
  makeChair("#777982", "#505159", "#2d2e34", "#90919a"),
  makeChair("#aefac8", "#70d398", "#399367", "#c7f6d7"),
  makeChair("#5a5a5e", "#303034", "#161619", "#747478", true),
];
const $scene = $("scene"),
  mini = $("mini");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
export function mount(change) {
  let selected = 45,
    taken = new Set(),
    picks = new Set(),
    hover = 0,
    mode = "orbit",
    previous = "orbit";
  const stage = makeStage();
  let angle = 0,
    lift = 0,
    zoom = 1,
    target = 0,
    tilt = 0,
    scale = 1,
    drag = null,
    hits = [],
    paused = reduced.matches,
    dirty = true;
  let last = 0,
    t = 0,
    previewSeat = { ...seats[selected - 1] };
  let activeUntil = 0,
    stageScreen,
    lastStage = -Infinity;
  const ripple = [];
  const emphasis = new Float32Array(101);
  const pop = new Float32Array(101);
  let travel = 0,
    flight = null,
    arrivedAt = 0;
  function pulse(id) {
    if (paused) return;
    ripple.push({ from: seats[id - 1], at: t });
    if (ripple.length > 4) ripple.shift();
    pop[id] = 1;
  }
  // The wave affects the upholstery, never the underlying hit rectangles.
  function chairMotion(id, r, n) {
    if (paused) return 0;
    const intro = smooth(
      (t - arrivedAt - 0.038 * r - 0.018 * Math.abs(n - 4.5)) / 0.46,
    );
    let sway = 0;
    for (const { at, from } of ripple) {
      const delay = Math.hypot(from.r - r, from.n - n) * 0.038;
      const u = clamp((t - at - delay) / 0.46, 0, 1);
      sway += (sin(u * Math.PI) ** 2 * 0.105) / (1 + delay * 4);
    }
    const phase = t * 1.4 - r * 0.57 - n * 0.28;
    const drift =
      0.045 *
      Math.sin(phase) *
      Math.pow(0.5 + 0.5 * cos(t * 0.76 - 0.4 * r), 2);
    return (intro - 1) * 0.48 + Math.min(0.16, sway) + drift;
  }
  function size(el) {
    const w = el.clientWidth,
      h = el.clientHeight;
    const ratio = Math.min(2, devicePixelRatio);
    if (
      el.width !== Math.round(w * ratio) ||
      el.height !== Math.round(h * ratio)
    ) {
      el.width = Math.round(w * ratio);
      el.height = Math.round(h * ratio);
    }
    const c = el.getContext("2d");
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    return [c, w, h];
  }
  function paint(el, screen, small) {
    const [c, w, h] = size(el);
    if (!w || !h) return;
    const flightProgress = small ? 1 : travel;
    const rear = smooth((flightProgress - 0.4) / 0.44);
    const pov = rear === 1;
    const labels = 1 - smooth(flightProgress / 0.43);
    const a = small ? 0 : angle,
      b = small ? 0 : lift;
    const p = projection(
      w,
      h,
      a,
      b,
      small ? 1 : zoom,
      previewSeat,
      flightProgress,
    );
    const center = p(0, 0, 0);

    c.fillStyle = gradient(c, 0, 0, 0, h, "#070708", "#0c0c0e", "#050506");
    c.fillRect(0, 0, w, h);
    // Matte acoustic walls surround the stage.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 15; i++) {
        const x = side * 9.2,
          z = -1 + i * 1.32;
        const points = [
          p(x, 6.9, z),
          p(x, 6.9, z + 1.24),
          p(x, 0, z + 1.24),
          p(x, 0, z),
        ];
        if (points.some((pt) => pt[2] < 0.2)) continue;
        poly(
          c,
          gradient(c, 0, 0, 0, h * 0.58, "#080809", "#161619", "#0a0a0b"),
          points,
        );
        poly(c, null, [points[0], points[3]], "#212125", 1);
      }
    }
    const floor = (x, z) => [
      x,
      Math.max(0, (z + 0.021 * x * x - 5.6) * 0.167),
      z,
    ];
    const pt = (x, z) => p(...floor(x, z));
    const ground = [
      p(-40, 0, -0.6),
      p(40, 0, -0.6),
      p(40, 0, 22),
      p(-40, 0, 22),
    ];
    poly(
      c,
      gradient(c, 0, h * 0.25, 0, h, "#18181b", "#111113", "#0a0a0b"),
      ground,
    );

    // Side aisles and reflected edge lights
    for (const sign of [-1, 1]) {
      for (let i = 0; i < 14; i++) {
        const z = i * 1.14 + 2;
        const path = [];
        for (let j = -6; j <= 6; j += 0.5) path.push(pt(j, z - 0.021 * j * j));
        if (sign === 1) poly(c, null, path, "#b2b2b60e", 1);
        for (const x of [2.94]) {
          if (z < 4) continue;
          const at = (j, k) => pt(j * sign, z + k - 0.021 * j * j);
          poly(c, "#0e0e10", [
            at(x - 0.33, 0),
            at(x + 0.33, 0),
            at(x + 0.33, 0.98),
            at(x - 0.33, 0.98),
          ]);
          for (const k of [0.04, 0.58])
            poly(
              c,
              null,
              [at(x - 0.26, k), at(x + 0.26, k)],
              "#404044",
              Math.max(1, w / 740),
            );
        }
      }
      for (const edge of [7.48]) {
        const edgePath = [];
        for (let j = 0; j <= 18; j++) edgePath.push(pt(edge * sign, j));
        poly(c, null, edgePath, "#353539", 1);
      }
    }
    // Warp the LED/truss artwork across the stage plane in vertical strips.
    const top = 5.08;
    const l = p(-8.4, top, 0),
      r = p(8.4, top, 0);
    if (r[0] > l[0]) {
      const straight = Math.abs(l[2] - r[2]) < 0.015;
      if (straight) {
        const [x, y] = p(-8.4, 0.2, 0);
        c.drawImage(screen, x, l[1], w - 2 * x, y - l[1]);
      }
      const slices = straight ? 0 : Math.min(590, Math.ceil(w * 0.53));
      for (let i = 0; i < slices; i++) {
        const X = (i * 16.8) / slices - 8.4,
          L = p(X, top, 0),
          R = p(X + 16.8 / slices, top, 0),
          B = p(X, 0.2, 0);
        if (
          (R[0] < 0 && B[0] < 0) ||
          (L[0] > w && B[0] > w) ||
          L[2] < 0.1 ||
          R[0] <= L[0]
        )
          continue;
        const BR = p(X + 16.8 / slices, 0.2, 0);
        const dx = (R[0] - L[0] + BR[0] - B[0]) * 0.5;
        c.save();
        c.transform(
          dx + 0.55,
          R[1] - L[1],
          B[0] - L[0],
          B[1] - L[1],
          L[0],
          L[1],
        );
        c.drawImage(
          screen,
          (i * 1600) / slices,
          0,
          1600 / slices,
          600,
          0,
          0,
          1,
          1,
        );
        c.restore();
      }
    }
    // Raised apron and inlaid stage lights
    const z = 1.1;
    poly(
      c,
      gradient(c, 0, center[1] - 30, 0, center[1] + 45, "#27272b", "#111113"),
      [
        p(-8.48, 0.59, 0),
        p(8.48, 0.59, 0),
        p(8.48, 0.59, z),
        p(-8.48, 0.59, z),
      ],
    );
    poly(c, "#0b0b0d", [
      p(-8.48, 0.59, z),
      p(8.48, 0.59, z),
      p(8.48, 0, z),
      p(-8.48, 0, z),
    ]);
    for (const y of [0.59])
      poly(c, null, [p(-8.47, y, z), p(8.47, y, z)], "#5d5d61", 1.2);
    c.globalAlpha = labels;
    if (labels) {
      const [x, y] = p(0, 0, 2.76);
      c.textAlign = "center";
      c.fillStyle = "#9c9ca0";
      c.font =
        "500 " + clamp(w * 0.013, 9, 16) + 'px "JetBrains Mono",monospace';
      c.fillText("S T A G E", x, y);
    }
    c.globalAlpha = 1;
    const rendered = [];
    for (const seat of seats) {
      const { x, y, z, r, n, id } = seat;
      const [u, v, d] = p(x, y + 0.52, z);
      if (d < 0.55) continue;
      const rearWidth =
        rear > 0 ? clamp(p(x, y, z)[1] - p(x, y + 1, z)[1], 2, w * 0.59) : 0;
      const spacing = pov
        ? 0
        : Math.max(1, p(x, y + 0.19, z + 1.14)[1] - p(x, y, z)[1]);
      const topWidth = pov
        ? 0
        : Math.min(
            p(x + 0.49, y + 0.52, z)[0] - p(x - 0.49, y + 0.52, z)[0],
            spacing * 1.27,
          );
      const cw = mix(topWidth, rearWidth, rear);
      const ch = mix(
        Math.min(topWidth * 1.03, spacing * 0.98),
        rearWidth * 0.97,
        rear,
      );
      if (
        cw <= 0 ||
        ch <= 0 ||
        u + cw < 0 ||
        u - cw > w ||
        v - ch > h ||
        v + ch < 0
      )
        continue;
      rendered.push({ u, v, d, cw, ch, id, r, n });
    }
    rendered.sort((m, n) => n.d - m.d);
    for (const { u, v, d, cw, ch, id, r, n } of rendered) {
      const own = picks.has(id);
      const state = taken.has(id) ? 2 : own ? 1 : 0;
      const k = emphasis[id];
      const bump = paused ? 0 : sin(pop[id] * Math.PI) ** 2;
      const flow = pov ? 0 : chairMotion(id, r, n);
      const enter = paused
        ? 1
        : smooth(
            (t - arrivedAt - 0.038 * r - 0.018 * Math.abs(n - 4.5)) / 0.46,
          );
      const dy = -(1 - rear) * ch * (flow + 0.12 * k + 0.065 * own);
      const grow =
        1 + (1 - rear) * (0.06 * k + 0.095 * bump - 0.24 * (1 - enter));
      if (labels && (n === 0 || n === 9)) {
        c.globalAlpha = labels;
        c.textAlign = "center";
        c.fillStyle = "#a3a3a7";
        c.font =
          "500 " + clamp(cw * 0.32, 9, 15) + 'px "JetBrains Mono",monospace';
        c.fillText(
          String.fromCharCode(65 + r),
          u + cw * (n === 0 ? -1.07 : 1.07),
          v + 4,
        );
        c.globalAlpha = 1;
      }

      c.save();
      c.translate(u, v + dy);
      c.scale(grow, grow);
      if (!pov) {
        c.globalAlpha = 0.22 + 0.78 * enter;
        c.fillStyle = "#00000085";
        c.beginPath();
        c.ellipse(0, ch * 0.43, cw * 0.45, ch * 0.105, 0, 0, Math.PI * 2);
        c.fill();
      }
      if (!pov) {
        c.rotate(((n - 4.5) * -0.027 + angle * 0.35) * (1 - rear));
        c.globalAlpha *= 1 - rear;
        c.drawImage(chairs[state], -cw * 0.5, -ch * 0.5, cw, ch);
        if (k > 0.01 && state === 0) {
          c.globalAlpha = k * 0.88 * (1 - rear);
          c.drawImage(chairs[3], -cw * 0.5, -ch * 0.5, cw, ch);
        }
      }
      if (rear > 0) {
        const ahead = clamp((previewSeat.y / 0.19 - r) * 1.8, 0, 1);
        c.globalAlpha =
          rear * mix(1, ahead, smooth((flightProgress - 0.79) / 0.19));
        c.drawImage(chairs[4], -cw * 0.5, -ch * 0.5, cw, ch);
      }
      c.restore();
      if (labels && (state === 1 || hover === id)) {
        c.globalAlpha = labels;
        c.textAlign = "center";
        c.fillStyle = state === 2 ? "#fff" : "#111113";
        c.font =
          "600 " +
          clamp(Math.min(cw * 0.34, ch * 0.34), 8, 16) +
          'px "JetBrains Mono",monospace';
        c.fillText(label(id), u, v + dy + ch * 0.26, cw * 0.84);
        c.globalAlpha = 1;
      }
      if (!pov && !flight) {
        hits.push({ u, v, w: cw * 1.24, h: ch * 1.12, id });
      }
    }
    if (labels) {
      c.globalAlpha = labels;
      c.fillStyle = gradient(c, 0, h * 0.88, 0, h, "#0a0a0b00", "#0a0a0b");
      c.fillRect(0, h * 0.88, w, h * 0.12);
      c.globalAlpha = 1;
    }
  }
  // In first person the preview becomes a locator rather than a second copy of the stage.
  function drawLocator() {
    const [c, w, h] = size(mini);
    const dx = Math.min(w / 15, h * 0.118),
      dy = h * 0.064,
      top = h * 0.19;
    c.fillStyle = "#111114";
    c.fillRect(0, 0, w, h);
    c.beginPath();
    c.moveTo(w / 2 - dx * 5, top - dy);
    c.quadraticCurveTo(w / 2, top - dy * 2, w / 2 + dx * 5, top - dy);
    c.strokeStyle = "#afb2b9";
    c.lineWidth = 2;
    c.stroke();
    for (const { id, r, x } of seats) {
      const u = w / 2 + x * dx,
        v = top + r * dy;
      if (id === selected) {
        c.beginPath();
        c.arc(u, v, dy * (1.06 + sin(t * 3) * 0.14), 0, Math.PI * 2);
        c.strokeStyle = "#93d5ff";
        c.lineWidth = 1.2;
        c.stroke();
      }
      c.fillStyle =
        id === selected
          ? "#ffffff"
          : picks.has(id)
            ? "#93d5ff"
            : taken.has(id)
              ? "#323237"
              : "#606169";
      const s = dy * 0.67;
      c.beginPath();
      c.roundRect(u - s * 0.65, v - s / 2, s * 1.3, s, 1.5);
      c.fill();
    }
  }
  function drawMap() {
    const [c, w, h] = size($scene);
    c.fillStyle = "#0d0d0f";
    c.fillRect(0, 0, w, h);
    const gap = Math.min((h - 170) / 11, w / 15) * Math.min(zoom, 1.05);
    const dx = Math.min((w / 14.8) * Math.min(zoom, 1.05), gap * 1.32);
    const top = h * 0.52 - gap * 4.3;
    c.textAlign = "center";
    c.font = '13px "JetBrains Mono"';
    c.fillStyle = "#ceced2";
    c.fillText("S T A G E", w / 2, top - gap - 12);
    c.beginPath();
    c.moveTo(w / 2 - dx * 5, top - gap * 0.87);
    c.quadraticCurveTo(
      w / 2,
      top - gap * 1.43,
      w / 2 + dx * 5,
      top - gap * 0.87,
    );
    c.strokeStyle = "#bebec2";
    c.lineWidth = 3;
    c.stroke();
    for (const { r, x, n, id } of seats) {
      const u = w / 2 + x * dx,
        v = top + r * gap,
        s =
          Math.min(dx * 0.86, gap * 0.8) *
          (1 +
            0.065 * emphasis[id] +
            (paused ? 0 : 0.12 * sin(pop[id] * Math.PI)));
      if (n === 0) {
        c.fillStyle = "#c8c8cc";
        c.fillText(label(id)[0], w / 2 - dx * 6.8, v + 4);
      }
      c.beginPath();
      c.roundRect(u - s / 2, v - s / 2, s, s, s * 0.23);
      c.fillStyle = picks.has(id)
        ? "#93d5ff"
        : taken.has(id)
          ? "#505159"
          : hover === id
            ? "#8ae5ad"
            : "#26774d";
      c.fill();
      c.fillStyle = taken.has(id)
        ? "#c0c1c7"
        : picks.has(id) || hover === id
          ? "#1e1e22"
          : "#ececf0";
      c.fillText(n + 1, u, v + 4);
      hits.push({ id, u, v, w: dx, h: gap });
    }
  }
  function frame(now) {
    requestAnimationFrame(frame);
    const moving =
      flight ||
      drag ||
      ripple.length > 0 ||
      t < activeUntil ||
      Math.abs(target - angle) +
        Math.abs(tilt - lift) +
        Math.abs(zoom - scale) >
        0.002 ||
      t - arrivedAt < 1;
    if (
      document.hidden ||
      document.querySelector("dialog").open ||
      (!dirty && (paused || (!moving && now - last < 32)))
    )
      return;
    const dt = Math.min(90, now - last);
    last = now;
    if (!paused) t += dt / 1000;
    while (ripple.length && t - ripple[0].at > 0.95) ripple.shift();
    for (const { id } of seats) {
      pop[id] = Math.max(0, pop[id] - dt / 360);
      const hot = hover === id && !taken.has(id) ? 1 : 0;
      emphasis[id] = mix(
        emphasis[id],
        hot,
        paused ? 1 : 1 - Math.exp(-dt / 78),
      );
    }
    if (flight) {
      const progress = paused ? 1 : (t - flight.start) / flight.duration;
      travel = mix(flight.from, flight.to, smooth(progress));
      if (progress >= 1) {
        flight = null;
        arrivedAt = t - 2;
      }
    }
    const follow = paused ? 1 : 1 - Math.exp(-dt / 93);
    angle += (target - angle) * follow;
    lift += (tilt - lift) * follow;
    zoom += (scale - zoom) * follow;
    const to = seats[selected - 1];
    for (const key of ["x", "y", "z"])
      previewSeat[key] += (to[key] - previewSeat[key]) * follow;

    hits = [];
    // Let chair motion run at display refresh rate independently of the LED art.
    if (!stageScreen || paused || now - lastStage >= 32) {
      const { screen, addTitle } = stage(t);
      if (!document.body.classList.contains("wide")) {
        if (mode === "eye") drawLocator();
        else paint(mini, screen, true);
      }
      addTitle();
      stageScreen = screen;
      lastStage = now;
    }
    if (mode === "plan") drawMap();
    else paint($scene, stageScreen, false);

    dirty = false;
  }
  const resize = new ResizeObserver(() => (dirty = true));
  resize.observe($scene);
  resize.observe(mini);
  document.fonts.ready.then(() => (dirty = true));
  function reset() {
    tilt = target = 0;
    scale = 1;
    dirty = true;
  }
  function setMode(next) {
    if (next === mode) return;
    const cameraMove = mode !== "plan" && next !== "plan";
    const to = next === "eye" ? 1 : 0;
    if (cameraMove && !paused) {
      flight = { from: travel, to, start: t, duration: 0.76 };
    } else {
      travel = to;
      flight = null;
      if (next === "orbit") arrivedAt = t - 0.12;
    }
    hover = 0;
    if (mode !== "eye") previous = mode;
    mode = next;
    reset();
    if (!cameraMove) {
      angle = lift = 0;
      zoom = 1;
    }
    for (const id of ["orbit", "plan"])
      $(id).setAttribute("aria-pressed", String(mode === id));
    const pov = mode === "eye";
    $("backView").hidden = !pov;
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
    if (!paused && !cameraMove)
      $scene.animate(
        [
          { opacity: 0.4, transform: "scale(1.025)" },
          { opacity: 1, transform: "scale(1)" },
        ],
        { duration: 370, easing: "ease-out" },
      );
  }
  const canSelect = (id) => !taken.has(id);
  function choose(id, toggle = false) {
    if (!canSelect(id)) return;
    selected = id;
    dirty = true;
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
    $("expand").title = full ? "Exit expanded view" : "Expand venue";
    $("expand").setAttribute("aria-label", $("expand").title);
    $("expand").innerHTML = full ? minIcon : maxIcon;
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
      ripple.length = 0;
      pop.fill(0);
      arrivedAt = t - 2;
    }
    document.body.classList.toggle("paused", paused);
    dirty = true;
  }
  motion();
  $("motion").onclick = () => {
    paused = !paused;
    motion();
  };
  reduced.onchange = () => {
    paused = reduced.matches;
    motion();
  };
  $("expand").onclick = wide;
  $("backView").onclick = () => setMode(previous);
  $("viewLabel").onclick = () => choose(selected, true);
  $("prev").onclick = () => step(-1);
  $("next").onclick = () => step(1);
  $("preview").onclick = () => {
    setMode(mode === "eye" ? previous : "eye");
    $("venue").scrollIntoView({
      behavior: reduced.matches ? "instant" : "smooth",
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
    dirty = true;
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
        const pov = mode === "eye",
          max = pov ? 0.9 : 0.43;
        target = clamp(
          drag.a + (dx / $scene.clientWidth) * (pov ? 2 : 1.3),
          -max,
          max,
        );
        tilt = clamp(
          drag.b + (dy / $scene.clientHeight) * (pov ? 1 : -1),
          pov ? -0.36 : -0.3,
          pov ? 0.38 : 0.34,
        );
        dirty = true;
      }
      return;
    }
    const next = hit(e)?.id ?? 0;
    if (next !== hover) {
      hover = next;
      activeUntil = t + 0.4;
      dirty = true;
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
    dirty = true;
  };
  $scene.onpointercancel = () => {
    drag = null;
  };
  $scene.onpointerleave = () => {
    hover = 0;
    activeUntil = t + 0.4;
    dirty = true;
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
      if (document.body.classList.contains("wide")) wide();
      else if (mode === "eye") setMode(previous);
    }
  });
  requestAnimationFrame(frame);
  return (id, unavailable, chosen) => {
    selected = id;
    taken = new Set(unavailable);
    for (const seat of chosen) if (!picks.has(seat)) pulse(seat);
    for (const seat of picks)
      if (!chosen.has(seat) && !paused) {
        pop[seat] = 1;
        activeUntil = t + 0.4;
      }
    picks = new Set(chosen);
    dirty = true;
    $("viewLabel").textContent =
      (picks.has(id) ? "Remove " : "Add ") + label(id);
    $("viewLabel").disabled = taken.has(id);
    $("peek").textContent =
      mode === "eye" ? "Back to seats" : "View from " + label(id);
    $("prev").disabled = $("next").disabled = taken.size >= 99;
  };
}
