export const seats = Array.from({ length: 100 }, (_, i) => i + 1);
export const label = (id) =>
  String.fromCharCode(65 + Math.floor((id - 1) / 10)) + (((id - 1) % 10) + 1);

// Each row has three blocks, separated by two aisles.
export const blocks = [
  [1, 3],
  [4, 7],
  [8, 10],
];
export const xPosition = (n) =>
  (n - 4.5) * 1.08 + (n < blocks[0][1] ? -0.84 : n >= blocks[1][1] ? 0.84 : 0);
export function bestSeats(count, taken, current = []) {
  if (!Number.isInteger(count) || count < 1 || count > 4) return [];
  const unavailable = new Set(taken);
  const options = [];
  for (let row = 0; row < 10; row++) {
    for (const [start, end] of blocks) {
      for (let n = start; n + count - 1 <= end; n++) {
        const ids = Array.from({ length: count }, (_, i) => row * 10 + n + i);
        if (ids.some((id) => unavailable.has(id))) continue;
        // Prefer central sightlines near the front. Break ties by row, then seat.
        const center = Math.abs(xPosition(n - 1) + (count - 1) * 0.54);
        const angle = Math.atan2(center, 5.6 + row * 1.14);
        options.push({ ids, score: row + angle * 10 });
      }
    }
  }
  options.sort((a, b) => a.score - b.score);
  const index = options.findIndex(
    ({ ids }) =>
      ids.length === current.length && ids.every((id) => current.includes(id)),
  );
  return options.length ? options[(index + 1) % options.length].ids : [];
}
export function issueStatus(issue) {
  if (issue.refund_status === "SUCCESS") return "Refunded";
  if (
    !issue.refund ||
    ["FAILED", "CANCELLED", "ONHOLD"].includes(issue.refund_status)
  )
    return "Refund needs review";
  return "Refund requested";
}
