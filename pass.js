import { canvas, ticketBanner } from "./art.js";
import { label } from "./seats.js";

const calendar = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//Dibs//Campus Fest//EN",
  "BEGIN:VEVENT",
  "UID:growling-loud-20270220@encore",
  "DTSTAMP:20261226T000000Z",
  "DTSTART:20270220T133000Z",
  "DTEND:20270220T160000Z",
  "SUMMARY:Growling Loud - The Wildcards",
  "LOCATION:Open Ground\\, Main Campus",
  "DESCRIPTION:Doors open at 6:30 PM IST. Bring your college ID and QR ticket.",
  "END:VEVENT",
  "END:VCALENDAR",
  "",
].join("\r\n");

let banner, imageURL;
export function releasePass() {
  if (imageURL) URL.revokeObjectURL(imageURL);
  imageURL = null;
  if (banner) banner.width = 0;
  banner = null;
}
function artwork(item, qr) {
  banner ??= ticketBanner();
  const c = canvas(960, 1250);
  // Transparent edge cuts are part of the downloaded PNG as well as the wallet.
  c.beginPath();
  c.roundRect(0, 0, 960, 1250, 42);
  c.clip();
  c.fillStyle = "#f5f8ff";
  c.fillRect(0, 0, 960, 1250);
  function text(
    value,
    x,
    y,
    size,
    weight = 500,
    color = "#111114",
    align = "left",
  ) {
    c.textAlign = align;
    c.fillStyle = color;
    c.font = weight + " " + size + 'px "Instrument Sans Variable", sans-serif';
    c.fillText(value, x, y, 880);
  }
  c.fillStyle = "#07090e";
  c.fillRect(0, 0, 960, 350);
  text("Dibs", 48, 68, 42, 750, "white");
  text("Campus Fest 2027", 912, 65, 32, 500, "#d0d0d6", "right");
  c.drawImage(banner, 0, 90, 960, 275);
  text("The Wildcards", 48, 436, 48, 700);
  text("20 Feb 2027  ·  7 PM IST", 48, 505, 38);
  text("Open Ground, Main Campus", 48, 560, 36);
  c.save();
  c.globalCompositeOperation = "destination-out";
  for (const x of [0, 960]) {
    c.beginPath();
    c.arc(x, 620, 34, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
  c.setLineDash([15, 12]);
  c.strokeStyle = "#acacb1";
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(48, 620);
  c.lineTo(912, 620);
  c.stroke();
  c.drawImage(qr, 32, 640);
  text("Seat", 554, 743, 38, 550, "#606065");
  text(label(item.seat), 546, 875, 142, 750);
  text(item.checked ? "Checked in" : "Admit one  ·  ₹199", 554, 946, 36, 600);
  text("Doors 6:30 PM", 554, 1006, 32);
  text(item.ticket, 480, 1100, 31, 500, "#48484a", "center");
  text(
    "Booked by " + (item.email || "Dibs attendee"),
    480,
    1160,
    30,
    600,
    "#111114",
    "center",
  );
  text(
    "Bring college ID · One entry per QR code",
    480,
    1210,
    28,
    500,
    "#48484a",
    "center",
  );
  return c.canvas;
}

export async function renderPass(item, target, bind) {
  target.innerHTML =
    '<p class="checking" role="status">Preparing your ticket…</p>';
  if (imageURL) URL.revokeObjectURL(imageURL);
  imageURL = null;
  const { default: QRCode } = await import("qrcode");
  if (!target.isConnected) return;
  const [qr] = await Promise.all([
    QRCode.toCanvas(item.ticket, { scale: 12, margin: 4 }),
    document.fonts.ready,
  ]);
  if (!target.isConnected) return;
  const image = artwork(item, qr);
  qr.width = 0;
  // One async PNG encoding for display, download and native sharing.
  const blob = await new Promise((resolve) => image.toBlob(resolve));
  image.width = 0;
  if (!blob)
    throw Error(
      "Your ticket could not be drawn. Reopen My tickets to try again.",
    );
  if (!target.isConnected) return;
  const seat = label(item.seat);
  const name = "Growling-Loud-" + seat + ".png";
  target.innerHTML = `<img alt="Growling Loud, The Wildcards. Seat ${seat}, 20 Feb 2027 at 7 PM IST. Open Ground, Main Campus. ${item.checked ? "Already checked in" : "Admit one"}. QR code for entry.">
 <a class="primary" download="${name}">Save ticket for offline use</a>
 <div class="passTools"><a download="Growling-Loud.ics">Add to calendar</a><button hidden id="sharePass">Share ${seat}</button></div>
 <p>Bring your college ID. Each code allows one entry.</p>`;
  target.querySelector("img").src =
    target.querySelector("a.primary").href =
    imageURL =
      URL.createObjectURL(blob);
  target.querySelector("[download$='.ics']").href =
    "data:text/calendar;charset=utf-8," + encodeURIComponent(calendar);
  if (navigator.canShare && !item.checked) {
    const files = [new File([blob], name, { type: "image/png" })];
    if (!target.isConnected || !navigator.canShare({ files })) return;
    target.querySelector("button").hidden = false;
    bind("sharePass", async () => {
      try {
        await navigator.share({ files, title: "Growling Loud · " + seat });
      } catch (e) {
        if (e.name !== "AbortError") throw e;
      }
    });
  }
}
