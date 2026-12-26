// All artwork is drawn locally. Cache the static parts of the stage.
export function canvas(w, h) {
  const layer = document.createElement("canvas");
  layer.width = w;
  layer.height = h;
  return layer.getContext("2d");
}
export function gradient(c, x, y, X, Y, ...colors) {
  const g = c.createLinearGradient(x, y, X, Y);
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
  return g;
}
export function poly(c, fill, points, stroke, width = 1) {
  c.beginPath();
  for (const [x, y] of points) c.lineTo(x, y);
  if (fill) {
    c.closePath();
    c.fillStyle = fill;
    c.fill();
  }
  if (stroke) {
    c.strokeStyle = stroke;
    c.lineWidth = width;
    c.stroke();
  }
}
// Only the centre LED panel appears on a ticket. Draw directly into its crop.
export function ticketBanner() {
  const wave = canvas(868, 316);
  wave.scale(1.25, 316 / 360);
  wave.translate(-366 * 0.8, 0);
  const background = gradient(
    wave,
    0,
    0,
    0,
    360,
    "#101013",
    "#050507",
    "#16161a",
  );
  const ink = gradient(
    wave,
    0,
    0,
    1280,
    0,
    "#e2e2ea",
    "#acacb4",
    "#55555c",
    "#28282d",
    "#444449",
    "#bbbbc5",
    "#ededf5",
  );
  const folds = new Float32Array(161);
  const crests = new Float32Array(161);
  const ease = (x) => x * x * (3 - 2 * x);
  const t = 3;
  wave.fillStyle = background;
  wave.fillRect(0, 0, 1280, 360);
  const phase = t * 0.65;
  for (let i = 0; i <= 160; i++) {
    const u = i / 160;
    folds[i] =
      Math.sin(u * 8.6 + phase) * 98 + Math.cos(u * 16.8 - phase * 0.7) * 34;
    crests[i] = Math.cos(u * 10.4 - phase * 0.85) * 128;
  }
  wave.strokeStyle = ink;
  for (let j = 0; j < 76; j++) {
    const v = j / 75;
    const rise = ease(v);
    wave.lineWidth = 1.45 + Math.sin(v * Math.PI) * 0.75;
    wave.globalAlpha =
      0.17 + 0.58 * Math.pow(0.5 + 0.5 * Math.cos(phase + v * 10), 2);
    wave.beginPath();
    for (let i = 0; i <= 160; i++) {
      const u = i / 160;
      const y =
        174 +
        folds[i] * (1 - rise) +
        crests[i] * rise +
        144 * (v - 0.5) +
        Math.sin(u * 19.5 + phase + 4 * v) * 33 * Math.sin(v * Math.PI);
      wave.lineTo(i * 8, y);
    }
    wave.stroke();
  }
  wave.globalAlpha = 1;
  wave.resetTransform();
  wave.fillStyle = "#00000024";
  for (let i = 2; i < 316; i += 4) wave.fillRect(0, i, 868, 1);
  wave.save();
  wave.translate(14, 58);
  wave.scale(0.5, 0.5);
  wordmark(wave);
  wave.restore();
  return wave.canvas;
}

// Custom forward-leaning festival letters on a shared 100-unit cap height.
function wordmark(title) {
  const glyphs = {
    G: [61, "M0 12 12 0H61V21H24V79H38V60H31V43H61V100H12L0 88Z"],
    R: [62, "M0 0H50L61 11V51L50 62 63 100H37L26 65H24V100H0ZM24 20V45H37V20Z"],
    O: [63, "M0 12 12 0H51L63 12V88L51 100H12L0 88ZM24 21V79H39V21Z"],
    W: [90, "M0 0H24L27 57 36 0H55L63 57 67 0H90L79 100H54L45 56 37 100H12Z"],
    L: [51, "M0 0H24V78H55L51 100H0Z"],
    I: [24, "M0 0H24V100H0Z"],
    N: [64, "M0 0H22L42 48V0H64V100H42L22 52V100H0Z"],
    U: [62, "M0 0H24V79H38V0H62V88L50 100H12L0 88Z"],
    D: [63, "M0 0H46L63 17V83L46 100H0ZM24 21V79H39V21Z"],
  };
  let x = 0;
  const path = new Path2D();
  for (const letter of "GROWLING LOUD") {
    if (letter === " ") {
      x += 23;
      continue;
    }
    const [width, shape] = glyphs[letter];
    path.addPath(new Path2D(shape), new DOMMatrix().translate(x, 0));
    x += width + 5;
  }
  const scale = 1510 / (x + 16);
  title.translate(119, 71);
  title.transform(scale, 0, -0.49, 2.58, 0, 0);
  title.fillStyle = gradient(
    title,
    0,
    0,
    0,
    100,
    "#ffffff",
    "#f9f9fc",
    "#c7c7cf",
  );
  title.lineJoin = "round";
  title.lineWidth = 4;
  title.strokeStyle = "#0a0a0b";
  title.stroke(path);
  title.fill(path, "evenodd");
}
