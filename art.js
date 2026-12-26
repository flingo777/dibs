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
export function makeStage() {
  const c = canvas(1600, 600);
  const wave = canvas(1280, 360);
  const letters = wordmark();
  const base = canvas(1600, 600);
  const rect = (x, y, w, h, col) => {
    base.fillStyle = col;
    base.fillRect(x, y, w, h);
  };
  // Steel lattice, gantries and line arrays
  rect(125, 118, 1350, 352, "#0a0a0b");
  for (const y of [108, 118]) {
    rect(89, y, 1422, 6, "#1c1c20");
    rect(89, y, 1422, 1, "#515155");
  }

  for (let side of [0, 1]) {
    base.save();
    if (side) {
      base.translate(1600, 0);
      base.scale(-1, 1);
    }
    for (let x of [100, 145, 343]) {
      rect(x, 108, 9, 368, "#1a1a1e");
      rect(x, 108, 2, 368, "#48484c");
    }
    for (let y = 108; y < 465; y += 34)
      poly(
        base,
        null,
        [
          [104, y],
          [146, y + 17],
          [104, y + 34],
        ],
        "#313135",
        5,
      );
    rect(50, 120, 58, 20, "#111113");
    for (let i = 0; i < 9; i++) {
      const x = 48 + Math.max(0, i - 5) ** 2,
        y = 141 + i * 25;
      rect(x, y, 64, 24, "#0f0f11");
      rect(x, y, 64, 2, "#505054");
      rect(x + 5, y + 4, 48, 15, "#1b1b1f");
      rect(x + 55, y, 4, 20, "#47474b");
    }
    for (let x of [163, 225, 287, 350]) rect(x, 147, 5, 312, "#5d5d61");
    base.restore();
  }
  rect(0, 473, 1600, 115, "#121215");
  rect(0, 475, 1600, 4, "#87878b");
  for (let i = 0; i < 5; i++) {
    const x = 22 + i * 8;
    rect(x, 481 + 22 * i, 1600 - x * 2, 18, "#141417");
    rect(x, 481 + 22 * i, 1600 - x * 2, 3, "#3d3d41");
  }

  // A continuous fabric of contour lines spans the whole LED wall.
  // Sample a single surface, so each side panel shows a different section.
  const panels = [
    [150, 144, 66, 316],
    [227, 144, 58, 316],
    [296, 144, 57, 316],
    [366, 144, 868, 316],
    [1247, 144, 57, 316],
    [1315, 144, 58, 316],
    [1384, 144, 66, 316],
  ];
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
  return (t) => {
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
    c.clearRect(0, 0, 1600, 600);
    c.drawImage(base.canvas, 0, 0);
    for (const [x, y, w, h] of panels)
      c.drawImage(wave.canvas, x * 0.8, 0, w * 0.8, 360, x, y, w, h);
    c.fillStyle = "#00000024";
    for (let i = 146; i < 459; i += 4) c.fillRect(150, i, 1300, 1);
    // The preview shows the projected screen without duplicating the title.
    return {
      screen: c.canvas,
      addTitle: () => c.drawImage(letters, 380, 202, 840, 200),
    };
  };
}

// Custom forward-leaning festival letters on a shared 100-unit cap height.
function wordmark() {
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
  const title = canvas(1680, 400);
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
  return title.canvas;
}
