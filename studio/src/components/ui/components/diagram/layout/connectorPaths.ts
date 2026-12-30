import type { Bounds, Point, PositionedEdge } from "../types";
import { markerContactInset } from "./nodeGeometry";

export const filledArrowInset = 9.5;

/** Use identical marker geometry for the layout samples and the SVG shaft. */
export function markerInsets(
  edge: PositionedEdge,
  bounds: ReadonlyMap<string, Bounds>,
  sequence = false,
  themeStroke = 1.5,
) {
  const width = edge.edge.style?.strokeWidth ?? themeStroke;
  function inset(start: boolean) {
    const marker = start ? edge.edge.start : edge.edge.end;
    if (!marker || edge.sharedBranch) return 0;
    if (sequence) return (1 + (marker === "arrow" ? 0 : width)) / 2;
    const node = bounds.get(start ? edge.edge.from : edge.edge.to);
    if (!node) return 0;
    const last = edge.points.length - 1;
    const point = edge.points[start ? 0 : last];
    const toward =
      edge.curve?.[start ? 0 : 1] ?? edge.points[start ? 1 : last - 1];
    return markerContactInset(node, point, toward, marker, width, themeStroke);
  }
  return { startInset: inset(true), endInset: inset(false) };
}

function insetEndpoint(point: Point, toward: Point, inset: number) {
  const length = Math.hypot(toward.x - point.x, toward.y - point.y);
  if (!length) return { x: 0, y: 0 };
  return {
    x: ((toward.x - point.x) * inset) / length,
    y: ((toward.y - point.y) * inset) / length,
  };
}

export function shaftGeometry(
  edge: PositionedEdge,
  startInset: number,
  endInset: number,
) {
  const points = edge.points.map((point) => ({ ...point }));
  const curve = edge.curve?.map((point) => ({ ...point })) as
    | [Point, Point]
    | undefined;
  if (points.length < 2) return { points, curve };
  const trim = (start: boolean, inset: number) => {
    if (!inset) return;
    const index = start ? 0 : points.length - 1;
    const handle = curve?.[start ? 0 : 1];
    const adjacent = handle ?? points[start ? 1 : index - 1];
    const shift = insetEndpoint(points[index], adjacent, inset);
    points[index].x += shift.x;
    points[index].y += shift.y;
    if (handle) {
      handle.x += shift.x;
      handle.y += shift.y;
    }
  };
  trim(true, startInset + (edge.edge.start === "arrow" ? filledArrowInset : 0));
  trim(false, endInset + (edge.edge.end === "arrow" ? filledArrowInset : 0));
  return { points, curve };
}
export function pathFor(
  points: Point[],
  curve?: [Point, Point],
  squareBends = false,
  maxRadius = 10,
) {
  if (!points.length) return "";
  let path = `M${points[0].x} ${points[0].y}`;
  if (squareBends)
    return (
      path +
      points
        .slice(1)
        .map((p) => `L${p.x} ${p.y}`)
        .join("")
    );
  if (curve) {
    const [p, q] = curve;
    const end = points.at(-1)!;
    return path + `C${p.x} ${p.y} ${q.x} ${q.y} ${end.x} ${end.y}`;
  }
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      c = points[i + 1];
    if (!c) {
      path += `L${b.x} ${b.y}`;
      break;
    }
    const corner = roundedCorner(a, b, c, maxRadius);
    if (!corner) {
      path += `L${b.x} ${b.y}`;
      continue;
    }
    const { p, q } = corner;
    path += `L${p.x} ${p.y}Q${b.x} ${b.y} ${q.x} ${q.y}`;
  }
  return path;
}
function roundedCorner(a: Point, b: Point, c: Point, maxRadius: number) {
  const before = Math.hypot(b.x - a.x, b.y - a.y);
  const after = Math.hypot(c.x - b.x, c.y - b.y);
  const radius = Math.min(maxRadius, before / 2, after / 2);
  if (!radius) return;
  const toward = (other: Point, length: number) => ({
    x: b.x + ((other.x - b.x) * radius) / length,
    y: b.y + ((other.y - b.y) * radius) / length,
  });
  return { p: toward(a, before), q: toward(c, after) };
}

// Use the same quadratic corner limits for collision tests and SVG output.
export function edgePolyline(
  edge: Pick<PositionedEdge, "points" | "curve">,
): Point[] {
  return sampledPath(edge, false);
}
export function sampledPath(
  edge: Pick<PositionedEdge, "points" | "curve">,
  rounded: boolean,
): Point[] {
  if (!edge.curve) {
    if (!rounded || edge.points.length < 3) return edge.points;
    const path = [edge.points[0]];
    for (let i = 1; i < edge.points.length - 1; i++) {
      const b = edge.points[i];
      const corner = roundedCorner(
        edge.points[i - 1],
        b,
        edge.points[i + 1],
        10,
      );
      if (!corner) continue;
      const { p, q } = corner;
      path.push(p);
      for (let step = 1; step < 5; step++) {
        const t = step / 5;
        const u = 1 - t;
        path.push({
          x: u * u * p.x + 2 * u * t * b.x + t * t * q.x,
          y: u * u * p.y + 2 * u * t * b.y + t * t * q.y,
        });
      }
      path.push(q);
    }
    path.push(edge.points[edge.points.length - 1]);
    return path;
  }
  const a = edge.points[0];
  const b = edge.points.at(-1)!;
  const [p, q] = edge.curve;
  return Array.from({ length: 33 }, (_, index) => {
    const t = index / 32;
    const u = 1 - t;
    return {
      x:
        u ** 3 * a.x + 3 * u * u * t * p.x + 3 * u * t * t * q.x + t ** 3 * b.x,
      y:
        u ** 3 * a.y + 3 * u * u * t * p.y + 3 * u * t * t * q.y + t ** 3 * b.y,
    };
  });
}
