import { chromium, expect } from "@playwright/test";
import jsQR from "jsqr";
import { existsSync } from "node:fs";
import { build } from "vite";

// Serve the compiled app through an intercepted origin. No external requests or real payments.
const { output } = await build({
  logLevel: "error",
  define: {
    "import.meta.env.VITE_SUPABASE_URL": JSON.stringify("https://db.test"),
    "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": JSON.stringify("test"),
  },
  build: { write: false },
  base: "./",
});
const browser = await chromium.launch({
  executablePath: existsSync("/usr/bin/chromium")
    ? "/usr/bin/chromium"
    : undefined,
});
try {
  const page = await browser.newPage({
    viewport: { width: 1420, height: 900 },
    reducedMotion: "reduce",
  });
  const errors = [];
  const loadedModules = new Set();
  page.on("pageerror", (e) => errors.push(e.message));
  let mine = null,
    staff = false,
    checks = 0;
  const token = "aaaaaaaa-bbbb-cccc-dddd-ffffffffffff";
  const taken = [5, 6, 7];
  const rows = taken.map((seat) => ({
    seat,
    email: "guest@example.org",
    state: "Paid",
    payment: "123",
    created: new Date(),
  }));
  let position = null;
  const status = () => ({
    position,
    queued: !!position,
    held: taken.slice(0, 1),
    sold: taken.slice(1),
    now: new Date(),
    staff,
    remaining: 100 - taken.length,
    taken,
    mine,
    tickets: mine?.ticket
      ? mine.seats.map((seat, i) => ({
          seat,
          ticket: i ? token.replace("bbbb", "dddd") : token,
        }))
      : [],
    orders: mine?.order_id && !mine.ticket ? [mine] : [],
  });
  let signal,
    availabilityFailure = false;
  await page.routeWebSocket(/.*/, (ws) => {
    ws.onMessage((m) => {
      const [join, ref, topic, event, payload] = JSON.parse(m);
      if (event === "phx_join") {
        ws.send(
          JSON.stringify([
            join,
            ref,
            topic,
            "phx_reply",
            {
              status: "ok",
              response: {
                postgres_changes: [
                  { ...payload.config.postgres_changes[0], id: 1 },
                ],
              },
            },
          ]),
        );
        signal = () =>
          ws.send(
            JSON.stringify([
              join,
              null,
              topic,
              "postgres_changes",
              {
                ids: [1],
                data: {
                  schema: "public",
                  table: "fest_revision",
                  type: "UPDATE",
                  columns: [],
                  record: { revision: 2 },
                  old_record: {},
                },
              },
            ]),
          );
      }
    });
  });
  await page.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.host === "encore.test") {
      const file = output.find(
        (f) =>
          f.fileName ===
          (u.pathname === "/" ? "index.html" : u.pathname.slice(1)),
      );
      if (!file) return r.fulfill({ status: 404 });
      if (file.type === "chunk")
        for (const id of file.moduleIds) loadedModules.add(id);
      const type = {
        js: "text/javascript",
        css: "text/css",
        html: "text/html",
        woff2: "font/woff2",
      }[file.fileName.split(".").pop()];
      return r.fulfill({
        body: Buffer.from(file.code || file.source),
        contentType: type,
      });
    }
    if (u.host === "sdk.cashfree.com")
      return r.fulfill({
        body: "window.Cashfree=()=>({checkout:async()=>({})})",
        contentType: "text/javascript",
      });
    if (r.request().method() === "OPTIONS")
      return r.fulfill({
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Headers": "*",
        },
      });
    const rpc = u.pathname.split("/").pop();
    if (rpc === "fest_status" && availabilityFailure)
      return r.fulfill({
        status: 400,
        json: { message: "Availability unavailable" },
        headers: { "Access-Control-Allow-Origin": "*" },
      });
    let json = status();
    if (rpc === "waitlist") {
      position = r.request().postDataJSON().joining ? 1 : null;
      json = null;
    }
    if (rpc === "organizer_hold") {
      const { bid, requested } = r.request().postDataJSON();
      expect(bid).toBe("hold");
      expect(requested).toEqual([1, 2]);
      rows.push({ ...rows.at(-1), seat: 2 });
      json = "saved";
    }
    if (rpc === "fest_overview")
      json = { sold: [5, 6, 7], held: [1], checked: 1 };
    if (rpc === "gate")
      json = r.request().postDataJSON()?.token
        ? { result: "Admit", email: "guest@example.org" }
        : rows;
    if (rpc === "payment") {
      if (r.request().postDataJSON().organizer) {
        expect(r.request().postDataJSON().bid).toBe("refundOrder");
        json = { state: "refunded" };
        rows.find((r) => r.hold_id === "refundOrder").issues[0].refund_status =
          "SUCCESS";
      } else if (!r.request().postDataJSON().check) {
        mine.order_id = "encore_abc";
        json = { session: "sandbox" };
      } else if (++checks === 1) json = { state: "unpaid" };
      else if (checks === 2) json = { state: "failed" };
      else if (checks === 3) json = { state: "pending" };
      else {
        mine.ticket = token;
        staff = true;
        json = { state: "confirmed" };
      }
    }
    if (rpc === "token")
      json = {
        access_token: "dummy",
        token_type: "bearer",
        refresh_token: "refresh",
        expires_in: 3600,
        user: { id: "1", email: "test@example.org" },
      };
    if (rpc === "reserve_many" || rpc === "change_hold") {
      if (rpc === "change_hold") {
        expect(r.request().postDataJSON().bid).toBe(mine.id);
        taken.splice(-mine.seats.length);
      }
      const chosen = r.request().postDataJSON().requested;
      taken.push(...chosen);
      mine = {
        id: rpc === "change_hold" ? "edited" : "abc",
        created: new Date(),
        expires: new Date(Date.now() + 282000),
        seats: chosen,
      };
      json = "abc";
    }
    if (rpc === "release_hold") {
      taken.splice(-mine.seats.length);
      mine = null;
      json = null;
    }
    return r.fulfill({ json, headers: { "Access-Control-Allow-Origin": "*" } });
  });
  page.setDefaultTimeout(4000);
  await page.goto("https://encore.test/");
  const el = (selector) => page.locator(selector);
  await expect(el("#count.online")).toHaveText("97 available");
  await expect(el("#heldCount")).toHaveText("Held 1");
  await expect(el("#soldCount")).toHaveText("Sold 2");
  const loaded = (name) =>
    [...loadedModules].some((id) => id.includes("/node_modules/" + name + "/"));
  expect(loaded("qrcode")).toBe(false);
  expect(loaded("jsqr")).toBe(false);
  availabilityFailure = true;
  signal();
  await expect(el("#connection")).toBeVisible();
  await expect(el("#count")).toHaveText("97 available");
  await expect(el("#count")).not.toHaveClass(/online/);
  availabilityFailure = false;
  await page.click("#retry");
  await expect(el("#connection")).toBeHidden();
  await expect(el("#clock")).toHaveText(
    /Days.*Hrs.*Min.*Sec|Live now|Show ended/,
  );
  await page.click("#account");
  await page.click("#organiser");
  await page.fill("#password", "1234");
  await page.click("#submit");
  await expect(el("[data-overview] #grid button:disabled")).toHaveCount(100);
  await expect(el("#soldPercent")).toHaveText("3%");
  await page.click("#close");
  await page.click("#info");
  await expect(el(".schedule")).toContainText("7:00 PM");
  await expect(el("#body")).toContainText("Open Ground, Main Campus");
  await expect(el(".event")).toContainText("Open Ground, Main Campus");
  await page.click("#close");
  await page.setViewportSize({ width: 390, height: 790 });
  await expect(el(".event .meta:last-child")).toBeVisible();
  await expect(el("#startPick")).toBeVisible();
  await expect(el("#manual")).toBeHidden();
  await expect(el("#finder")).toBeHidden();
  await expect(el("#book")).toBeHidden();
  await page.click("#startPick");
  await expect(el("#plan")).toHaveAttribute("aria-pressed", "true");
  await page.click("#less");
  await expect(el("#party")).toHaveText("1 seat");
  await expect(el("[data-seat]")).toHaveCount(0);
  await page.click("#more");
  await page.click("#best");
  await expect(el("#price")).toHaveText("₹398");
  await page.click("#byNumber");
  await expect(el("#manual")).toBeVisible();
  await page.click("#preview");
  await expect(el("body")).toHaveClass(/wide/);
  await page.click("#backView");
  await page.click("#eventBack");
  await expect(el("#book")).toBeVisible();
  await page.click("#editPicks");
  await expect(el("[data-seat]")).toHaveCount(2);
  await expect(el("#manual")).toBeHidden();
  await page.click("#eventBack");
  await page.setViewportSize({ width: 720, height: 790 });
  await expect(el("#handle")).toHaveAttribute("aria-expanded", "false");
  const handle = await el("#handle").boundingBox();
  await page.mouse.move(handle.x + 80, handle.y + 12);
  await page.mouse.down();
  await page.mouse.move(handle.x + 80, handle.y - 120, { steps: 6 });
  await page.mouse.up();
  await expect(el("#handle")).toHaveAttribute("aria-expanded", "true");
  await expect
    .poll(
      async () =>
        await el("#scene").evaluate(
          (scene) =>
            scene.getBoundingClientRect().bottom -
            document.getElementById("sheet").getBoundingClientRect().top,
        ),
    )
    .toBeLessThanOrEqual(1);
  await page.click("#best");
  await page.click(".seatTitle");
  await expect(el("#pickedNames")).toBeVisible();
  await expect(el("#handle")).toHaveAttribute("aria-expanded", "false");
  await page.setViewportSize({ width: 1420, height: 900 });
  await page.click("#best");
  await expect(el("#price")).toHaveText("₹398");
  const lost = Number(
    await el("[data-seat]").first().getAttribute("data-seat"),
  );
  taken.push(lost);
  signal();
  await expect(el("#notice")).toContainText("unavailable");
  await page.click("#best");
  await page.click("#plan");
  await page.click("#preview");
  await expect(el("body")).toHaveClass(/wide/);
  await page.click("#next");
  await page.click("#prev");
  await page.click("#backView");
  await expect(el("body")).not.toHaveClass(/wide/);
  await expect(el("#plan")).toHaveAttribute("aria-pressed", "true");
  await page.click("#orbit");
  await page.click("#preview");
  await page.keyboard.press("Escape");
  await expect(el("#orbit")).toHaveAttribute("aria-pressed", "true");
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.body.scrollWidth)).toBe(width);
    if (width <= 600) {
      await expect(el("#editPicks")).toBeVisible();
      await expect(el("#book")).toBeInViewport();
      await page.click("#editPicks");
      await expect(el("#best")).toBeInViewport();
      await expect(el("#book")).toBeInViewport();
      await page.click("#eventBack");
      continue;
    }
    const legend = await el(".legend").boundingBox();
    const tools = await el(".zoom").boundingBox();
    expect(legend.x + legend.width).toBeLessThanOrEqual(tools.x + 1);
    const venue = await el(".event .meta:last-child").boundingBox();
    const scene = await el("#scene").boundingBox();
    if (width <= 900)
      expect(venue.y + venue.height).toBeLessThanOrEqual(scene.y + 1);
  }
  await page.click("#book");
  await page.fill("#email", "guest@example.org");
  await page.fill("#password", "password");
  await page.click("#submit");
  await expect(el("#pay")).toBeVisible();
  await page.click("#editHold");
  await expect(el("[data-seat]")).toHaveCount(2);
  await page.click("#more");
  await expect(el("[data-seat]")).toHaveCount(3);
  await page.click("#more");
  await expect(el("#more")).toBeDisabled();
  await page.click("#less");
  await expect(el("#action")).toHaveText("Update hold");
  signal();
  await page.waitForTimeout(300);
  await expect(el("[data-seat]")).toHaveCount(3);
  await page.click("[data-seat]");
  await expect(el("[data-seat]")).toHaveCount(2);
  await page.click("#addSeat");
  await expect(el("[data-seat]")).toHaveCount(3);
  await page.click("#book");
  await expect(el("#pay")).toBeVisible();
  expect(mine.seats.length).toBe(3);
  mine.expires = new Date(Date.now() + 54000);
  signal();
  await expect(el("#warning")).toBeVisible();
  await page.reload();
  await expect(el("#action")).toHaveText("Review hold");
  await page.click("#book");
  await page.click("#pay");
  await expect(el("#message")).toContainText("Payment failed.");
  await expect(el("#pay")).toContainText("Retry payment");
  await page.click("#close");
  signal();
  await expect(el("#notice")).toContainText("Payment failed.");
  await page.click("#book");
  await expect(el("#message")).toContainText("released automatically");
  await page.click("#pay");
  await expect(el("#message")).toContainText("pending");
  await expect(el("#pay")).toHaveCount(0);
  await expect(el("#qr img")).toBeVisible();
  expect(loaded("qrcode")).toBe(true);
  expect(loaded("jsqr")).toBe(false);
  await expect(el("#qr img")).toHaveAttribute("src", /^blob:/);
  await expect(el("#wallet h2")).toHaveText("Booking confirmed");
  await expect(el("#qr img")).toHaveAttribute(
    "alt",
    /Open Ground, Main Campus/,
  );
  const calendarLink = await el("#qr a[download$='.ics']").getAttribute("href");
  expect(decodeURIComponent(calendarLink)).toContain(
    "LOCATION:Open Ground\\, Main Campus",
  );
  const qr = await el("#qr img").evaluate((img) => {
    const canvas = document.createElement("canvas");
    const w = (canvas.width = img.naturalWidth),
      h = (canvas.height = img.naturalHeight);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);
    // Feed the actual ticket through the downsized gate camera path later.
    navigator.mediaDevices.getUserMedia = async () => {
      const camera = canvas.captureStream(5);
      window.cameraTrack = camera.getVideoTracks()[0];
      ctx.drawImage(canvas, 0, 0);
      return camera;
    };
    if (ctx.getImageData(2, 620, 1, 1).data[3] !== 0)
      throw Error("Missing ticket notch");
    return {
      w,
      h,
      bytes: Array.from(
        ctx.getImageData(0, 0, w, h).data.filter((_, i) => i % 4 === 0),
      ),
    };
  });
  const rgba = new Uint8ClampedArray(qr.w * qr.h * 4);
  qr.bytes.forEach((b, i) => rgba.fill(b, 4 * i, 4 * i + 4));
  expect(jsQR(rgba, qr.w, qr.h)?.data).toBe(token);
  await page.selectOption("#pass", { index: 1 });
  await expect(el("#qr a.primary")).toHaveAttribute("download", /\.png$/);
  await page.click("#close");
  await expect(el("#qr img")).toHaveCount(0);
  rows.push({
    seat: 1,
    hold_id: "hold",
    state: "Held",
    email: "other@example.org",
    created: new Date(),
  });
  rows.unshift({
    seat: 10,
    hold_id: "refundOrder",
    state: "Expired",
    order: "encore_refund",
    email: "expired@example.org",
    created: new Date(),
    issues: [
      { payment: "485", refund: "refund_485", refund_status: "PENDING" },
    ],
  });
  await page.click("#desk");
  await expect(el("#stats")).toContainText("Open refunds1");
  await page.click(".verifyOrder");
  await expect(el("#orgResult")).toContainText("refunded");
  await expect(el("#stats")).toContainText("Open refunds0");
  await expect(el("#grid button")).toHaveCount(100);
  await expect(el("#soldPercent")).toHaveText("3%");
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(el("#grid button")).toHaveCount(100);
    expect(
      await el("#grid").evaluate((grid) => {
        const rects = [...grid.children].map((dot) =>
          dot.getBoundingClientRect(),
        );
        return (
          rects.every((r, i) =>
            rects
              .slice(i + 1)
              .every((q) => Math.hypot(q.x - r.x, q.y - r.y) >= r.width - 0.5),
          ) &&
          grid.closest("dialog").scrollWidth <=
            grid.closest("dialog").clientWidth + 1
        );
      }),
    ).toBe(true);
    if (process.env.CAPTURE && [390, 1440].includes(width))
      await page.screenshot({ path: "/tmp/organizer-" + width + ".png" });
  }
  await page.click("#mapZoom");
  await expect(el("#mapZoom")).toHaveAttribute("aria-pressed", "true");
  await page.click("#mapZoom");
  await el("#grid button:nth-child(5)").focus();
  await page.keyboard.press("Enter");
  await expect(el("#rows tr")).toHaveCount(1);
  await page.selectOption("#filter", "All states");
  await page.fill("#search", "");
  await page.click("#grid button:first-child");
  await page.click("#grid button:nth-child(2)");
  await expect(el("#orgSeats")).toContainText("₹398");
  await expect(el("#grid button:nth-child(5)")).toBeDisabled();
  await page.click("#saveSeats");
  await expect(el("#orgResult")).toHaveText("Seats updated.");
  await page.fill("#search", "nobody");
  await expect(el("#csv")).toBeDisabled();
  await page.fill("#search", "guest");
  await expect(el("#rows tr")).toHaveCount(3);
  const exported = page.waitForEvent("download");
  await page.click("#csv");
  expect((await exported).suggestedFilename()).toMatch(/csv$/);
  await page.click("#openScan");
  await page.fill("#code", token);
  await page.click("#admit");
  await expect(el("#result")).toHaveText("Admit");
  await page.click("#back");
  await page.click("#scan");
  await expect(el("#result")).toHaveText("Admit");
  expect(loaded("jsqr")).toBe(true);
  expect(await page.evaluate(() => window.cameraTrack.readyState)).toBe(
    "ended",
  );
  await page.click("#close");
  taken.splice(
    0,
    taken.length,
    ...Array.from({ length: 100 }, (_, i) => i + 1),
  );
  signal();
  await expect(el("#action")).toHaveText("Join waiting list");
  await page.click("#book");
  await page.click("#queueConfirm");
  await expect(el("#wallet")).toContainText("Waiting list · #1");
  await page.click("#leaveQueue");
  await page.click("#queueConfirm");
  await expect(el("dialog")).not.toBeVisible();
  await page.click("#book");
  await page.click("#queueConfirm");
  await expect(el("#wallet")).toContainText("Waiting list · #1");
  position = null;
  mine = {
    id: "offer",
    offered: true,
    seat: 1,
    seats: [1],
    expires: new Date(Date.now() + 300000),
  };
  signal();
  await expect(el("#wallet #pay")).toContainText("₹199");
  expect(errors).toEqual([]);
  console.log(
    "Live availability, responsive layouts, holds, failed and pending payments, QR pass, organizer refund checks, entry and waiting list passed.",
  );
} finally {
  await browser.close();
}
