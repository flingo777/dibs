import { gradient, poly } from "./art.js";
import { label, xPosition } from "./seats.js";

const { sin, cos, PI } = Math,
  tau = 2 * PI;
const mix = (a, b, t) => a + (b - a) * t;
const radius = (i) => 6.9 + 2.12 * i;
export const seats = Array.from({ length: 100 }, (_, i) => {
  const r = Math.floor(i / 10),
    n = i % 10,
    level = Math.floor(r / 2);
  // Opposing banks share a ring. Aisles split each half into 3/4/3 seats.
  const a = xPosition(n) * 0.245 + (r % 2) * PI;
  return { id: i + 1, r, n, a, radius: radius(level), y: 0 };
});
export const wrap = (a) => Math.atan2(sin(a), cos(a));

function halo(c, x, y, r, color, aspect = 1) {
  c.save();
  c.translate(x, y);
  c.scale(r, r * aspect);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, color);
  g.addColorStop(1, "#79bfff00");
  c.fillStyle = g;
  c.fillRect(-1, -1, 2, 2);
  c.restore();
}
function disc(c, x, y, r, color) {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, r, 0, tau);
  c.fill();
}
function line(c, pts, color, width = 1) {
  poly(c, null, pts, color, width);
}
const paths = [-PI / 2, -0.72, 0.72, PI / 2, PI - 0.72, PI + 0.72];
const lamp = "#d2f5ff";
const lights = Array.from({ length: 120 }, (_, i) => {
  const a = (i * tau) / 120;
  return { a, clear: !paths.some((path) => Math.abs(wrap(a - path)) < 0.04) };
});
// One reusable scratch area for the synchronously painted scene and thumbnail.
// No frame retains a projected point. Hit testing stores screen coordinates only.
const points = [];
const projectedSeats = seats.map((s) => ({ s, p: null, a: 0 }));
const farToNear = (a, b) => b.p[3] - a.p[3];

// Rendering and pointer targets use the same projection, even during a flight.
export function viewCamera({ w, h, angle, orbitAngle, lift, zoom, seat, q }) {
  // Keep the stage framed as the camera descends, including the last few metres.
  const yaw = angle * q;
  const turn = mix(q === 0 ? angle : orbitAngle, seat.a, q);
  const camera = 88 * ((seat.radius - 0.16) / 88) ** q;
  const elevation = mix(
    0.8 + lift * 0.58,
    Math.atan2(seat.y + 0.3, seat.radius - 0.16),
    q,
  );
  const cy = mix(0.6, 1.25, q) + camera * Math.tan(elevation);
  const pitch = elevation + lift * q;
  const f0 = Math.max(
    4,
    Math.min(w / 38.2, (h - (w < 550 || h < 460 ? 118 : 177)) / 26.4),
  );
  const closeScale = Math.min(w * 0.66, h * 1.18) / (seat.radius - 0.16);
  const focal =
    ((f0 * (closeScale / f0) ** q * camera) / cos(elevation)) * zoom;
  const mid = mix(h * 0.5 + (w < 550 || h < 460 ? -6 : -15), h * 0.55, q);
  const u = sin(pitch),
    v = cos(pitch),
    sa = sin(yaw),
    ca = cos(yaw);
  return { turn, camera, cy, f0, focal, mid, u, v, sa, ca };
}

export function paintArena({
  c,
  w,
  h,
  t,
  angle,
  orbitAngle,
  lift,
  zoom,
  seat,
  q,
  hits,
  chairs,
  style,
  small,
}) {
  if (!w || !h) return;
  const eye = q > 0.96;
  const { turn, camera, cy, f0, focal, mid, u, v, sa, ca } = viewCamera({
    w,
    h,
    angle,
    orbitAngle,
    lift,
    zoom,
    seat,
    q,
  });
  let used = 0;
  const project = (r, a, y) => {
    const x = r * sin(a - turn),
      z = camera - r * cos(a - turn);
    const d = z * ca - x * sa,
      down = cy - y,
      depth = d * v + down * u;
    const k = focal / Math.max(0.14, depth);
    const p = (points[used++] ??= [0, 0, 0, 0]);
    p[0] = w / 2 + (x * ca + z * sa) * k;
    p[1] = mid + (down * v - d * u) * k;
    p[2] = k;
    p[3] = depth;
    return p;
  };
  const steps = small ? 48 : 96;
  const arc = (r, y, from = 0, to = tau, n = steps) => {
    const result = [];
    for (let i = 0; i <= n; i++)
      result.push(project(r, from + (i * (to - from)) / n, y));
    return result;
  };
  const visible = (pts) => pts.every((p) => p[3] > 0.15);
  // Build one path per band, including near-plane clipping in seat view.
  function strip(r, y, R, Y, fill, from = 0, to = tau, n = steps) {
    let left = project(r, from, y),
      right = project(R, from, Y);
    c.beginPath();
    if (q === 0) {
      c.moveTo(left[0], left[1]);
      for (let i = 1; i <= n; i++) {
        const p = project(r, from + (i * (to - from)) / n, y);
        c.lineTo(p[0], p[1]);
      }
      for (let i = n; i >= 0; i--) {
        const p = project(R, from + (i * (to - from)) / n, Y);
        c.lineTo(p[0], p[1]);
      }
    } else {
      for (let i = 1; i <= n; i++) {
        const a = from + (i * (to - from)) / n;
        const l = project(r, a, y),
          d = project(R, a, Y);
        if (Math.min(left[3], right[3], l[3], d[3]) > 0.15) {
          c.moveTo(left[0], left[1]);
          c.lineTo(l[0], l[1]);
          c.lineTo(d[0], d[1]);
          c.lineTo(right[0], right[1]);
          c.closePath();
        }
        left = l;
        right = d;
      }
    }
    c.fillStyle = fill;
    c.fill();
  }
  function rim(r, y, color, width = 1) {
    c.beginPath();
    let connected = false;
    for (let i = 0; i <= steps; i++) {
      const p = project(r, (i * tau) / steps, y);
      if (p[3] <= 0.15) {
        connected = false;
        continue;
      }
      if (connected) c.lineTo(p[0], p[1]);
      else c.moveTo(p[0], p[1]);
      connected = true;
    }
    c.lineWidth = width;
    c.strokeStyle = color;
    c.stroke();
  }
  c.fillStyle = gradient(c, 0, 0, 0, h, "#07090e", "#141e2b", "#07090e");
  c.fillRect(0, 0, w, h);
  const scale = Math.max(1, f0 * zoom);
  const center = project(0, 0, 0);
  if (!eye) halo(c, w / 2, mid, scale * 21, "#51789f36", 0.72);
  // Flat lawn with alternating mowing bands and illuminated access paths.
  const floor = arc(18.3, 0);
  if (visible(floor)) poly(c, "#141e2b", floor);
  else {
    c.fillStyle = "#141e2b";
    c.fillRect(0, Math.min(h, Math.max(0, center[1])), w, h);
  }
  for (let j = 0; j < 5; j++) {
    const r = radius(j),
      y = 0;
    strip(r - 1.06, y, r + 1.06, y, j % 2 ? "#192434" : "#162031");
    rim(r - 1.06, y, "#a4d6ff3d", Math.max(0.7, scale * 0.038));
    for (const a of paths) {
      const half = 0.58 / r;
      strip(r - 1.06, y, r + 1.04, y, "#090e15", a - half, a + half, 3);
      for (let step = 0; step < 5; step++) {
        const rr = r - 0.96 + step * 0.42;
        for (const side of [-1, 1]) {
          const [x, Y, k, d] = project(rr, a + side * half, y + 0.02);
          if (d > 0.3)
            disc(c, x, Y, Math.min(3, Math.max(0.6, k * 0.033)), "#cbe4ff");
        }
      }
    }
  }
  function lineIfVisible(points, col, width) {
    if (visible(points)) line(c, points, col, width);
  }
  // Low LED strips follow the grass edge. Leave the six access paths clear.
  for (const [i, start] of paths.entries()) {
    const end = paths[i + 1] ?? paths[0] + tau;
    const left = start + 0.042,
      right = end - 0.042;
    strip(16.65, 0.04, 17.14, 0.04, "#86cfeb20", left, right, 18);
    strip(16.82, 0.07, 16.91, 0.07, "#98daf5bb", left, right, 18);
  }
  const lightPoints = [];
  for (let i = 0; i < lights.length; i++) {
    const { a, clear } = lights[i];
    const [x, Y, k, d] = project(16.78, a, 0.1);
    if (d < 0.35) continue;
    if (x >= 0 && x <= w && clear) {
      if (i % 3 === 0 && !small) {
        const strength = 0.72 + 0.24 * cos(3 * a - t * 0.85);
        halo(c, x, Y, Math.min(65, k * 1.03) * strength, "#77caff80", 0.72);
      }
      disc(c, x, Y, Math.min(4, k * (i % 3 ? 0.043 : 0.083)), lamp);
    }

    if (i % 15 === 0) {
      const top = project(17, a, 5.9);
      if (top[3] < 1) continue;
      const [tx, ty, K] = top;
      if (!eye && (cos(a - turn) > 0.1 || Math.abs(x - w / 2) < scale * 4))
        continue;
      line(c, [[x, Y], top], "#424955", K * 0.13);
      c.fillStyle = "#272c37";
      c.fillRect(tx - K * 0.82, ty - K * 0.3, K * 1.64, K * 0.6);
      for (let l = -2; l <= 2; l++)
        for (const j of [-1, 1])
          disc(
            c,
            tx + l * K * 0.3,
            ty + j * K * 0.13,
            Math.min(6, K * 0.095),
            lamp,
          );
      halo(c, tx, ty, K * 2.4, "#a2d4ff66", 0.69);
      lightPoints.push(top);
    }
  }
  for (const row of projectedSeats) {
    const s = row.s;
    row.p = project(s.radius, s.a, s.y + 0.56);
    row.a = s.a - turn;
  }
  projectedSeats.sort(farToNear);
  function drawSeats(front) {
    for (const {
      s,
      p: [x, y, k, depth],
      a,
    } of projectedSeats) {
      const inFront = cos(a) > 0;
      if (inFront !== front || (eye && s.id === seat.id) || depth <= 0.6)
        continue;
      const { state, emphasis, bounce, offset, tag } = style(s);
      const width = k * (1.19 + s.radius * 0.023),
        size = width * (1 + 0.08 * emphasis + bounce * 0.09);
      if (x < -size || x > w + size || y < -size || y > h + size) continue;
      const yy = y - offset * width;
      c.save();
      c.translate(x, yy);
      c.fillStyle = "#0008";
      c.beginPath();
      c.ellipse(0, width * 0.29, width * 0.56, width * 0.26, 0, 0, tau);
      c.fill();
      // The backrest follows the radial direction of the ring.
      const facing = Math.atan2(-sin(a), cos(a) * 0.86);
      c.rotate(facing * (1 - q));
      c.drawImage(
        chairs[eye && cos(a) > 0.35 ? 4 : state],
        -size * 0.5,
        -size * 0.44,
        size,
        size * 0.88,
      );
      if (state === 0 && emphasis > 0.01) {
        c.globalAlpha = emphasis;
        c.drawImage(chairs[3], -size * 0.5, -size * 0.44, size, size * 0.88);
      }
      c.restore();
      if (q < 0.05 && hits) {
        hits.push({
          id: s.id,
          u: x,
          v: y,
          w: Math.max(16, width * 1.14),
          h: Math.max(15, width * 1.06),
        });
        if (tag) {
          const font = Math.max(9, Math.min(15, width * 0.31));
          c.fillStyle = "#0a121bee";
          c.beginPath();
          c.roundRect(
            x - font * 1.21,
            yy - font * 0.72,
            font * 2.42,
            font * 1.44,
            4,
          );
          c.fill();
          c.fillStyle = "white";
          c.font = "600 " + font + 'px "Instrument Sans Variable"';
          c.textAlign = "center";
          c.fillText(label(s.id), x, yy + font * 0.35);
        }
      }
    }
  }
  drawSeats(false);
  // A cylindrical LED ribbon with its lettering mapped onto the visible tangent.
  const R = 4.95,
    H = 1.48;
  strip(5.38, 0, 5.38, 0.24, "#242936", turn - PI / 2, turn + PI / 2);
  rim(5.38, 0.24, "#86a8ce", 1.3);
  strip(R, 0.24, R, H, "#101925", turn - PI / 2, turn + PI / 2);
  const deck = arc(R, H);
  if (visible(deck)) {
    const [x, y, k] = project(0, 0, H);
    const g = c.createRadialGradient(x, y, 0, x, y, k * R);
    g.addColorStop(0, "#526578");
    g.addColorStop(0.55, "#223143");
    g.addColorStop(1, "#111a28");
    poly(c, g, deck);
  } else {
    strip(0.001, H, R, H, "#243445");
  }
  lineIfVisible(arc(R, 0.33, turn - PI / 2, turn + PI / 2), "#729bc5", 1.3);
  for (let j = 0; j < 4; j++) {
    const text = "GROWLING LOUD  •  ";
    for (let i = 0; i < text.length; i++) {
      const a = wrap(
        (j * PI) / 2 + (i * PI) / 2 / text.length - t * 0.24 - 0.55 - turn,
      );
      if (text[i] === " " || Math.cos(a) < R / camera) continue;
      const p = project(R, turn + a, 0.89),
        right = project(R, turn + a + 0.03, 0.89),
        bottom = project(R, turn + a, 0.68);
      if (!visible([p, right, bottom])) continue;
      c.save();
      c.translate(p[0], p[1]);
      c.transform(
        (right[0] - p[0]) / 0.15,
        (right[1] - p[1]) / 0.15,
        (bottom[0] - p[0]) / 0.21,
        (bottom[1] - p[1]) / 0.21,
        0,
        0,
      );
      c.scale(0.01, 0.01);
      c.font = '900 75px "Instrument Sans Variable",sans-serif';
      c.textAlign = "center";
      c.fillStyle = lamp;
      c.fillText(text[i], 0, 27, 39);
      c.restore();
    }
  }
  // Narrow translucent strokes avoid blurring a full-size surface per ring.
  if (!small) {
    rim(R, H, "#75c3ff20", 10);
    rim(R, H, "#75c3ff40", 5);
  }
  rim(R, H, "#d6f7ff", 2.4);
  rim(R - 0.24, H, "#7ebde4", 1.2);
  rim(3.56, H, "#9cdcff", 1.3);
  for (let i = 0; i < 64; i++) {
    const a = (i * tau) / 64;
    const [x, y, k, d] = project(4.56, a, H + 0.05);
    if (d > 0.18 && (cy >= H || cos(a - turn) > R / camera)) {
      disc(c, x, y, k * 0.042, lamp);
      if (i % 4 === 0) halo(c, x, y, k * 0.62, "#a4e1ff9c", 0.5);
    }
  }
  // Back line, drums, floor monitors and the lead mic.
  function instrument(x, z, y) {
    return project(Math.hypot(x, z), Math.atan2(x, z), H + y);
  }
  function stand(x, z, h, mic = false) {
    const [u, v, k, d] = instrument(x, z, h),
      foot = instrument(x, z, 0);
    if (d < 0.3 || foot[3] < 0.3) return;
    line(c, [foot, [u, v]], "#bcc8d4", Math.max(1, k * 0.026));
    for (let i = -1; i < 2; i++)
      line(
        c,
        [instrument(x, z, 0.15), instrument(x + 0.22 * i, z + 0.16, 0)],
        "#98a8ba",
        1,
      );
    if (mic)
      line(
        c,
        [
          [u - k * 0.09, v + k * 0.03],
          [u + k * 0.2, v - k * 0.04],
        ],
        "#e4e8ed",
        k * 0.083,
      );
    else {
      c.beginPath();
      c.ellipse(u, v, k * 0.33, k * 0.1, -0.08, 0, tau);
      c.fillStyle = "#efc48d";
      c.fill();
    }
  }
  function drum(x, z, y, r) {
    const [u, v, k, d] = instrument(x, z, y);
    if (d < 0.3) return;
    disc(c, u, v, r * k, "#88929d");
    disc(c, u, v, r * k * 0.91, "#080d17");
    disc(
      c,
      u,
      v,
      r * k * 0.8,
      gradient(c, u, v - r * k, u, v + r * k, "#444e60", "#0a0e15"),
    );
    for (let i = 0; i < 10; i++)
      disc(
        c,
        u + cos((i * tau) / 10) * r * k * 0.9,
        v + sin((i * tau) / 10) * r * k * 0.9,
        k * 0.022,
        "#d3dae7",
      );
    if (r > 0.5) {
      c.fillStyle = "#fff";
      c.font = "800 " + k * 0.122 + 'px "Instrument Sans Variable"';
      c.textAlign = "center";
      c.fillText("WILDCARDS", u, v + k * 0.04);
    }
  }
  for (const side of [-1, 1]) {
    const [x, y, k, d] = instrument(side * 2.67, -0.43, 0.32);
    if (d > 0.4) {
      c.fillStyle = "#06090d";
      c.fillRect(x - k * 0.46, y - k * 0.45, k * 0.92, k * 0.74);
      c.strokeStyle = "#637182";
      c.strokeRect(x - k * 0.46, y - k * 0.45, k * 0.92, k * 0.74);
      c.fillStyle = "#b59861";
      c.fillRect(x - k * 0.39, y - k * 0.39, k * 0.78, k * 0.07);
      for (const j of [-1, 1]) {
        disc(c, x + j * k * 0.2, y - k * 0.01, k * 0.18, "#323948");
        disc(c, x + j * k * 0.2, y - k * 0.01, k * 0.14, "#11161e");
        disc(c, x + j * k * 0.2, y - k * 0.01, k * 0.06, "#272d39");
      }
    }
    stand(side * 1.12, -1.2, 1.46);
    drum(side * 0.5, -1.35, 0.95, 0.31);
  }
  drum(0, -1.12, 0.49, 0.56);
  stand(0, 1.53, 1.72, true);
  c.save();
  // Normal alpha blending keeps beams on the same surface as the stage.
  c.globalAlpha = 0.85;
  for (const [i, top] of lightPoints.entries()) {
    const a = i * 2.11 + t * 0.36 + 0.32 * sin(t * 0.61 + i);
    const b = project(2.96, a, H),
      l = project(2.96, a - 0.43, H),
      r = project(2.96, a + 0.43, H);
    if (!visible([b, l, r]) || top[1] >= b[1]) continue;
    const beam = gradient(
      c,
      top[0],
      top[1],
      b[0],
      b[1],
      "#c1e3ff99",
      "#89beff21",
      "#a0cfff40",
    );
    poly(c, beam, [
      top,
      [b[0] - b[2] * 1.12, b[1]],
      [b[0] + b[2] * 1.12, b[1]],
    ]);
    halo(c, b[0], b[1], b[2] * 1.5, "#addaff70", 0.38);
  }
  c.restore();
  drawSeats(true);
}
