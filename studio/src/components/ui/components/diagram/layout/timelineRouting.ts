import type { Point } from "../types";
import type { layoutTimeline } from "./timelineLayout";
import { filledArrowInset, pathFor } from "./connectorPaths";

type Timeline = ReturnType<typeof layoutTimeline>;
type Row = Timeline["rows"][number];

function bar(row: Row) {
  if (row.task.status === "milestone") {
    return { left: row.x - 9, right: row.x + 9, half: 9 };
  }
  return { left: row.x, right: Math.max(row.endX, row.x + 2), half: 11 };
}

/** Travel between rows in a clear column, turning only in the gutters. */
export function timelineDependencies(layout: Timeline) {
  const indices = new Map(layout.rows.map((row, i) => [row.task.id, i]));
  const bars = layout.rows.map(bar);
  const tracks: { x: number; first: number; last: number }[] = [];
  const paths = new Map<string, string>();
  for (const [index, row] of layout.rows.entries()) {
    if (!row.task.after) continue;
    const source = indices.get(row.task.after);
    if (source === undefined || source === index) continue;
    const prior = layout.rows[source];
    const first = Math.min(source, index);
    const last = Math.max(source, index);
    const sign = Math.sign(index - source);
    const from = bars[source];
    const end = bars[index].left - 0.5 - filledArrowInset;
    const x =
      prior.task.status === "milestone"
        ? prior.x
        : Math.max(prior.x + 1, from.right - 8);
    const startY = prior.centerY + sign * from.half;
    const exitY = prior.centerY + sign * (prior.height / 2);
    const entryY = row.centerY - sign * (row.height / 2);
    const approach = end - 12;
    const middle = bars.slice(first + 1, last);
    const active = tracks.filter((t) => t.first < last && first < t.last);
    const candidates = [
      approach,
      x,
      layout.startX - 10,
      layout.width - 12,
      ...middle.flatMap((b) => [b.left - 9, b.right + 9]),
      ...active.flatMap((t) => [t.x - 8, t.x + 8]),
    ];
    let lane = layout.width - 12;
    let best = Infinity;
    for (const axis of candidates) {
      if (axis < layout.startX - 12 || axis > layout.width - 10) continue;
      if (middle.some((b) => axis > b.left - 8 && axis < b.right + 8)) continue;
      const crowded = active.some((t) => Math.abs(t.x - axis) < 7);
      const cost =
        Math.abs(axis - x) +
        Math.abs(axis - approach) +
        (axis > approach ? 24 : 0) +
        (crowded ? 120 : 0);
      if (cost < best) {
        lane = axis;
        best = cost;
      }
    }
    const points: Point[] = [
      { x, y: startY },
      { x, y: exitY },
    ];
    if (last === first + 1) {
      lane = Math.min(x - 10, approach);
    }
    tracks.push({ x: lane, first, last });
    if (lane !== x) {
      points.push({ x: lane, y: exitY });
    }
    if (lane > approach) {
      points.push({ x: lane, y: entryY }, { x: approach, y: entryY });
      lane = approach;
    }
    points.push({ x: lane, y: row.centerY }, { x: end, y: row.centerY });
    paths.set(row.task.id, pathFor(points, undefined, false, 5));
  }
  return paths;
}
