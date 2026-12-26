// Measure a built site in Chromium with local inventory and no live requests.
import { chromium } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
const root = resolve(process.argv[2] || "dist");
const browser = await chromium.launch({
  executablePath: existsSync("/usr/bin/chromium")
    ? "/usr/bin/chromium"
    : undefined,
});
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
  });
  page.on("pageerror", (e) => {
    throw e;
  });
  let js = 0;
  await page.routeWebSocket(/.*/, () => {});
  await page.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.hostname !== "encore.test")
      return r.fulfill({
        json: {
          now: new Date(),
          taken: [],
          remaining: 100,
          held: [],
          sold: [],
        },
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Headers": "*",
        },
      });
    const path = u.pathname === "/" ? "/index.html" : u.pathname;
    if (path.endsWith(".js")) js += readFileSync(root + path).length;
    return r.fulfill({ path: root + path });
  });
  const client = await page.context().newCDPSession(page);
  const system = await browser.newBrowserCDPSession();
  await client.send("Performance.enable");
  const metrics = async () =>
    Object.fromEntries(
      (await client.send("Performance.getMetrics")).metrics.map((m) => [
        m.name,
        m.value,
      ]),
    );
  const processes = async () =>
    (await system.send("SystemInfo.getProcessInfo")).processInfo;
  await page.goto("https://encore.test/");
  await page.waitForSelector("#scene:not([aria-busy=true])");
  console.log("Initial JS bytes", js);
  for (const mode of ["orbit", "plan", "preview", "motion"]) {
    if (mode !== "orbit") await page.click("#" + mode);
    await page.waitForTimeout(1400);
    await client.send("HeapProfiler.collectGarbage");
    const before = await metrics(),
      start = await processes();
    await page.waitForTimeout(3000);
    const after = await metrics(),
      end = await processes();
    const seconds = after.Timestamp - before.Timestamp;
    let privateKB = 0;
    for (const p of end) {
      if (!["renderer", "GPU"].includes(p.type)) continue;
      try {
        const mem = readFileSync("/proc/" + p.id + "/smaps_rollup", "utf8");
        for (const m of mem.matchAll(/^Private_(?:Clean|Dirty):\s+(\d+)/gm))
          privateKB += Number(m[1]);
      } catch {
        privateKB = NaN;
        break;
      }
    }
    const cpu = (ps) => ps.reduce((n, p) => n + p.cpuTime, 0);
    const pixels = await page.evaluate(() =>
      [...document.querySelectorAll("canvas")].reduce(
        (n, c) => n + c.width * c.height,
        0,
      ),
    );
    console.log(mode, {
      pixels,
      privateMiB: Math.round(privateKB / 1024),
      heapMiB: +(after.JSHeapUsedSize / 1048576).toFixed(1),
      scriptMsPerSec: Math.round(
        (1000 * (after.ScriptDuration - before.ScriptDuration)) / seconds,
      ),
      cpuMsPerSec: Math.round((1000 * (cpu(end) - cpu(start))) / seconds),
    });
  }
  await page.click("#backView");
  await page.click("#orbit");
  await page.click("#motion");
  await page.waitForTimeout(1200);
  const box = await page.locator("#scene").boundingBox();
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.evaluate(() => {
    window.samples = [];
    function sample(t) {
      window.samples.push(t);
      window.raf = requestAnimationFrame(sample);
    }
    window.raf = requestAnimationFrame(sample);
  });
  for (const dx of [0.35, -0.35, 0])
    await page.mouse.move(x + dx * box.width, y, { steps: 36 });
  await page.mouse.up();
  const times = await page.evaluate(() => {
    cancelAnimationFrame(window.raf);
    return window.samples;
  });
  const gaps = times
    .slice(1)
    .map((t, i) => t - times[i])
    .sort((a, b) => a - b);
  console.log("Orbit drag", {
    frameCallbacksPerSec: Math.round(
      (1000 * gaps.length) / (times.at(-1) - times[0]),
    ),
    p95IntervalMs: Math.round(gaps[Math.floor(gaps.length * 0.95)]),
  });
} finally {
  await browser.close();
}
