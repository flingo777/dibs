import { seats } from "./arena.js";
import { label } from "./seats.js";

export const occupancy = `<div class="occupancy">
  <div class="mapWindow"><div class="seatRing">
    <div class="stageDisc"><span>Stage</span><strong id="soldPercent"></strong><span>sold</span></div>
    <div id="grid" role="group" aria-label="Circular seating plan"></div>
  </div></div>
  <button class="outline" id="mapZoom" aria-pressed="false" aria-label="Zoom seating plan"><i data-lucide="plus"></i><i data-lucide="minus"></i></button>
</div>`;

// Keep the same buttons through live refreshes so keyboard focus and zoom survive.
export function mountOccupancy(root) {
  const grid = root.querySelector("#grid");
  const viewport = root.querySelector(".mapWindow");
  const zoom = root.querySelector("#mapZoom");
  zoom.onclick = () => {
    const large = viewport.classList.toggle("magnified");
    zoom.setAttribute("aria-pressed", String(large));
    viewport.scrollLeft = (viewport.scrollWidth - viewport.clientWidth) / 2;
    viewport.scrollTop = (viewport.scrollHeight - viewport.clientHeight) / 2;
  };
  const scale = 3.02;
  for (const radius of new Set(seats.map((seat) => seat.radius))) {
    const track = document.createElement("div");
    track.className = "tierTrack";
    track.style.inset = 50 - radius * scale + "%";
    grid.before(track);
  }
  const dots = seats.map(({ id, radius, a }) => {
    const dot = document.createElement("button");
    const distance = radius * scale;
    dot.style.left = 50 + distance * Math.sin(a) + "%";
    dot.style.top = 50 + distance * Math.cos(a) + "%";
    dot.textContent = label(id);
    grid.append(dot);
    return dot;
  });
  return (sold, state, configure) => {
    root.querySelector(".stageDisc").style.setProperty("--sold", sold + "%");
    root.querySelector("#soldPercent").textContent = sold + "%";
    for (const [index, dot] of dots.entries()) {
      const id = index + 1;
      const status = state(id);
      dot.dataset.state = status;
      dot.title =
        label(id) + " · " + (status === "Free" ? "Available" : status);
      dot.setAttribute("aria-label", dot.title);
      if (!configure) dot.disabled = true;
      dot.removeAttribute("aria-pressed");
      configure?.(dot, id);
    }
  };
}
