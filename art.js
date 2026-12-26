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
  const base = canvas(1600, 600);
  const rect = (x, y, w, h, col) => {
    base.fillStyle = col;
    base.fillRect(x, y, w, h);
  };
  // steel lattice, gantries, line arrays and moving heads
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
  return (t) => {
    const bg = gradient(
      wave,
      0,
      0,
      1280,
      0,
      "#252529",
      "#1d1d21",
      "#0f0f11",
      "#1c1c20",
      "#2b2b2f",
    );
    wave.fillStyle = bg;
    wave.fillRect(0, 0, 1280, 360);

    wave.globalCompositeOperation = "lighter";
    for (let j = 0; j < 3; j++) {
      const g = gradient(
        wave,
        0,
        0,
        1280,
        0,
        ...[
          ["#b4b4b8", "#959599", "#a5a5a9", "#c3c3c7"],
          ["#a3a3a7", "#7a7a7e", "#9a9a9e", "#8c8c90"],
          ["#a3a3a7", "#86868a", "#a8a8ac", "#96969a"],
        ][j],
      );
      wave.strokeStyle = g;
      for (let i = 0; i < 43; i++) {
        const a = i / 42;
        wave.beginPath();
        for (let x = 0; x <= 1280; x += 8) {
          const y =
            175 +
            (65 + a * 58) *
              Math.sin(0.007 * x + t * 0.43 + j * 1.6 + a * 0.82) +
            30 * Math.cos(0.016 * x + t + j + a * 1.8) +
            45 * (a - 0.5);
          wave.lineTo(x, y);
        }
        wave.lineWidth = i % 9 === 0 ? 2.1 : 1.1;
        wave.globalAlpha = i % 9 === 0 ? 0.31 : 0.13;
        wave.stroke();
      }
    }
    wave.globalCompositeOperation = "source-over";
    wave.globalAlpha = 1;
    c.clearRect(0, 0, 1600, 600);
    c.drawImage(base.canvas, 0, 0);
    c.drawImage(wave.canvas, 370, 145, 860, 314);
    for (let x of [172, 234, 296, 1254, 1316, 1378])
      c.drawImage(
        wave.canvas,
        x < 800 ? 40 : 980,
        0,
        220,
        360,
        x,
        145,
        50,
        314,
      );
    c.fillStyle = "#18181b29";
    for (let i = 146; i < 459; i += 4) c.fillRect(160, i, 1280, 1);
    c.save();
    c.textAlign = "center";
    c.font = 'italic 900 93px "Inter Variable",sans-serif';
    c.letterSpacing = "-3px";
    c.wordSpacing = "16px";
    c.fillStyle = "#ffffff";
    c.shadowColor = "#0d0d0f";
    c.shadowBlur = 16;
    c.fillText("AFTER HOURS", 800, 334);
    c.restore();
    return c.canvas;
  };
}
