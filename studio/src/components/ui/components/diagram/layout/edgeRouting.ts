import type {
  Bounds,
  DiagramEdgeData,
  DiagramTextMetrics,
  Direction,
  Point,
  PositionedEdge,
} from "../types";
import {
  center,
  relationshipPort,
  connectionSides,
  nodeType,
  opposite,
  portStub,
  type Side,
} from "./nodeGeometry";
import {
  endpointLabelRun,
  labelSize,
  relationshipEndClearance,
  relationshipRun,
  segmentHits,
} from "./edgeLabelLayout";
import type { PortPlan } from "./portPlanning";
import {
  availablePortOffsets,
  portCrowding,
  properCrossing,
} from "./edgeGeometry";
const forward: Record<Direction, Side> = {
  TB: "bottom",
  BT: "top",
  LR: "right",
  RL: "left",
};
const gap = 18;
// Leave enough room for the rendered rounded corners and marker outlines.
const hits = (a: Point, b: Point, bounds: Bounds) =>
  segmentHits(a, b, bounds, 8);
function compact(points: Point[]) {
  const result: Point[] = [];
  for (const p of points) {
    const last = result.at(-1);
    if (last && last.x === p.x && last.y === p.y) continue;
    const first = result.at(-2);
    if (
      first &&
      last &&
      ((first.x === last.x &&
        last.x === p.x &&
        (last.y - first.y) * (p.y - last.y) >= 0) ||
        (first.y === last.y &&
          last.y === p.y &&
          (last.x - first.x) * (p.x - last.x) >= 0))
    ) {
      result[result.length - 1] = p;
    } else result.push(p);
  }
  return result;
}
function distance(a: Point, b: Point) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}
// Fractional font measurements can put nominally centered ports a fraction
// of a pixel apart. Keep the diamond tip fixed and slide a free flat port.
function alignFacingPorts(
  a: Point,
  b: Point,
  source: Bounds,
  target: Bounds,
  side: Side,
  edge: DiagramEdgeData,
  plan?: PortPlan,
) {
  const horizontal = side === "left" || side === "right";
  const main = horizontal ? "x" : "y";
  const cross = horizontal ? "y" : "x";
  const sign = side === "right" || side === "bottom" ? 1 : -1;
  if ((b[main] - a[main]) * sign <= 0) return false;
  const offset = Math.abs(a[cross] - b[cross]);
  if (offset < 0.001) {
    a[cross] = b[cross];
    return true;
  }
  if (offset > 24) return false;
  // Keep the ordered port on a busy face. Project its axis onto the
  // opposite outline, including the elliptical rim of a database.
  function project(
    box: Bounds,
    face: Side,
    point: Point,
    axis: number,
    marker: DiagramEdgeData["end"],
  ) {
    const type = nodeType(box);
    if (type === "decision" || type === "merge" || type === "actor")
      return false;
    const half = (horizontal ? box.height : box.width) / 2;
    const shift = axis - center(box)[cross];
    if (Math.abs(shift) > half - 14) return false;
    const port = relationshipPort(box, face, shift / half, marker);
    if (Math.abs(port[cross] - axis) > 0.001) return false;
    point[main] = port[main];
    point[cross] = axis;
    return true;
  }
  if (!plan?.start && project(source, side, a, b[cross], edge.start))
    return true;
  if (!plan?.end && project(target, opposite[side], b, a[cross], edge.end))
    return true;
  return false;
}

// An enclosing device is permeable. Prefer crossing it once, perpendicular
// to the face, over following its outline or leaving and re-entering it.
function boundaryCost(points: Point[], boundaries: readonly Bounds[]) {
  let cost = 0;
  for (const box of boundaries) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const vertical = a.x === b.x;
      const axis = vertical ? a.x : a.y;
      const low = vertical ? box.x : box.y;
      const high = low + (vertical ? box.width : box.height);
      if (axis < low - 8 || axis > high + 8) continue;
      const first = vertical ? box.y : box.x;
      const last = first + (vertical ? box.height : box.width);
      const start = vertical ? Math.min(a.y, b.y) : Math.min(a.x, b.x);
      const end = vertical ? Math.max(a.y, b.y) : Math.max(a.x, b.x);
      if (start >= last || end <= first) continue;
      if (axis < low + 8 || axis > high - 8) {
        cost += 8 * (Math.min(last, end) - Math.max(first, start));
      }
      if (start < first) {
        cost += 160;
      }
      if (end > last) {
        cost += 160;
      }
    }
  }
  return cost;
}

function pathLength(points: Point[]) {
  return points
    .slice(1)
    .reduce((length, point, i) => length + distance(points[i], point), 0);
}
function collisionCount(points: Point[], obstacles: readonly Bounds[]) {
  let count = 0;
  for (let i = 1; i < points.length; i++) {
    for (const obstacle of obstacles)
      if (hits(points[i - 1], points[i], obstacle)) count++;
  }
  return count;
}
function reverses(points: Point[]) {
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1],
      b = points[i],
      c = points[i + 1];
    if ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) < 0) return true;
  }
  return false;
}

// Parallel shared segments obscure which label belongs to which branch.
// Crossings are less harmful than long overlapping or nearly touching lanes.
type LabelExtent = Pick<Bounds, "width" | "height">;
function congestion(
  points: Point[],
  routed: readonly PositionedEdge[],
  extent: LabelExtent | undefined,
  labelExtents: ReadonlyMap<PositionedEdge, LabelExtent>,
  paths?: ReadonlyMap<PositionedEdge, Point[]>,
  rotated = false,
) {
  let cost = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    const vertical = a.x === b.x;
    if (!vertical && a.y !== b.y) continue;
    for (const edge of routed) {
      const path = paths?.get(edge) ?? edge.points;
      for (let j = 1; j < path.length; j++) {
        const c = path[j - 1],
          d = path[j];
        const otherVertical = c.x === d.x;
        if (!otherVertical && c.y !== d.y) {
          if (properCrossing(a, b, c, d)) {
            cost += 900;
          }
          continue;
        }
        if (vertical === otherVertical) {
          const separation = Math.abs(vertical ? a.x - c.x : a.y - c.y);
          const prior = labelExtents.get(edge);
          const crossSize = (label: LabelExtent | undefined) =>
            label ? (vertical && !rotated ? label.width : label.height) : 0;
          const required = Math.max(
            14,
            (crossSize(extent) + crossSize(prior)) / 2 + 10,
          );
          if (separation >= required) continue;
          const [a1, a2, c1, c2] = vertical
            ? [a.y, b.y, c.y, d.y]
            : [a.x, b.x, c.x, d.x];
          const overlap =
            Math.min(Math.max(a1, a2), Math.max(c1, c2)) -
            Math.max(Math.min(a1, a2), Math.min(c1, c2));
          // A shared origin may fan out from the same attachment point.
          const sharedOrigin = i === 1 && j === 1 && a.x === c.x && a.y === c.y;
          const crowdedLength = sharedOrigin
            ? Math.max(0, overlap - 64)
            : overlap;
          if (crowdedLength > 1 && separation < 2) {
            cost += 1500;
          }
          if (crowdedLength > 0)
            cost +=
              (crowdedLength * (extent || prior ? 10 : 5) + 36) *
              (1 - separation / required);
        } else {
          const v = vertical ? a : c,
            vEnd = vertical ? b : d;
          const h = vertical ? c : a,
            hEnd = vertical ? d : b;
          if (
            v.x > Math.min(h.x, hEnd.x) + 1 &&
            v.x < Math.max(h.x, hEnd.x) - 1 &&
            h.y > Math.min(v.y, vEnd.y) + 1 &&
            h.y < Math.max(v.y, vEnd.y) - 1
          )
            cost += 900;
        }
      }
    }
  }
  return cost;
}
function gridRoute(
  a: Point,
  b: Point,
  obstacles: readonly Bounds[],
  xRails: number[],
  yRails: number[],
) {
  // Sparse Manhattan visibility grid: obstacle boundaries and endpoint axes.
  const xs = [...new Set([a.x, b.x, ...xRails])].sort((m, n) => m - n);
  const ys = [...new Set([a.y, b.y, ...yRails])].sort((m, n) => m - n);
  const width = xs.length;
  const height = ys.length;
  const start = ys.indexOf(a.y) * width + xs.indexOf(a.x);
  const end = ys.indexOf(b.y) * width + xs.indexOf(b.x);
  const costs = new Map<number, number>([[start, 0]]);
  const previous = new Map<number, number>();
  const open = new Set<number>([start]);
  const point = (id: number): Point => ({
    x: xs[id % width],
    y: ys[Math.floor(id / width)],
  });
  let visited = 0;
  while (open.size && visited++ < 5000) {
    let current = -1;
    let best = Infinity;
    for (const id of open) {
      const score = costs.get(id)! + distance(point(id), b);
      if (score < best) {
        best = score;
        current = id;
      }
    }
    if (current === end) {
      const points = [b];
      let id = end;
      while (id !== start) {
        id = previous.get(id)!;
        points.push(point(id));
      }
      return compact(points.reverse());
    }
    open.delete(current);
    const x = current % width,
      y = Math.floor(current / width),
      p = point(current);
    for (const [nx, ny] of [
      [x - 1, y],
      [x + 1, y],
      [x, y - 1],
      [x, y + 1],
    ]) {
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      const id = ny * width + nx,
        next = point(id);
      if (obstacles.some((r) => hits(p, next, r))) continue;
      const cost = costs.get(current)! + distance(p, next);
      if (cost >= (costs.get(id) ?? Infinity)) continue;
      costs.set(id, cost);
      previous.set(id, current);
      open.add(id);
    }
  }
  return undefined;
}

/** Reserve common face coordinates for a straight DFD connector or parallel pair. */
function straightDataFlow(
  edge: DiagramEdgeData,
  source: Bounds,
  target: Bounds,
  obstacles: readonly Bounds[],
  routed: readonly PositionedEdge[],
  flows: readonly DiagramEdgeData[],
  metrics?: DiagramTextMetrics,
): PositionedEdge | undefined {
  const sc = center(source),
    tc = center(target);
  const store =
    nodeType(source) === "dfd-store"
      ? source
      : nodeType(target) === "dfd-store"
        ? target
        : undefined;
  const process = store === source ? target : source;
  const below = store && store.y >= process.y + process.height;
  const horizontal = !below && Math.abs(tc.x - sc.x) >= Math.abs(tc.y - sc.y);
  const startSide: Side = horizontal
    ? tc.x > sc.x
      ? "right"
      : "left"
    : tc.y > sc.y
      ? "bottom"
      : "top";
  const endSide = opposite[startSide];
  if (
    !connectionSides(source).includes(startSide) ||
    !connectionSides(target).includes(endSide)
  )
    return;
  const face = (bounds: Bounds) => {
    const margin = nodeType(bounds) === "dfd-process" ? 14 : 6;
    const low = horizontal ? bounds.y : bounds.x;
    const size = horizontal ? bounds.height : bounds.width;
    return { low: low + margin, high: low + size - margin };
  };
  const a = face(source),
    b = face(target);
  const low = Math.max(a.low, b.low),
    high = Math.min(a.high, b.high);
  if (high < low) return;
  const related = flows.filter(
    (e) =>
      (e.from === edge.from && e.to === edge.to) ||
      (e.from === edge.to && e.to === edge.from),
  );
  const first = (horizontal ? sc.x < tc.x : sc.y < tc.y) ? edge.from : edge.to;
  related.sort((a, b) => Number(a.from !== first) - Number(b.from !== first));
  const lane = related.indexOf(edge);
  const spacing = 24;
  if ((related.length - 1) * spacing > high - low + 0.001) return;
  const coordinate =
    (low + high) / 2 + (lane - (related.length - 1) / 2) * spacing;
  const port = (bounds: Bounds, side: Side) => {
    const c = center(bounds);
    const half = (horizontal ? bounds.height : bounds.width) / 2;
    return relationshipPort(
      bounds,
      side,
      (coordinate - (horizontal ? c.y : c.x)) / half,
    );
  };
  const p = port(source, startSide),
    q = port(target, endSide);
  const separation = distance(p, q);
  const minimum =
    metrics && edge.label
      ? horizontal
        ? relationshipRun(edge, metrics, true)
        : labelSize(edge.label, metrics, true).height + 40
      : 24;
  if (
    separation < minimum ||
    (horizontal ? Math.abs(p.y - q.y) : Math.abs(p.x - q.x)) > 0.001
  )
    return;
  if (
    (horizontal ? (q.x - p.x) * (tc.x - sc.x) : (q.y - p.y) * (tc.y - sc.y)) <=
    0
  )
    return;
  if (
    collisionCount([p, q], obstacles) ||
    portCrowding(edge.from, p, routed) ||
    portCrowding(edge.to, q, routed)
  )
    return;
  if (congestion([p, q], routed, undefined, new Map()) > 0) return;
  return { edge, points: [p, q] };
}

interface RoutingContext {
  obstacles: readonly Bounds[];
  direction: Direction;
  routed: readonly PositionedEdge[];
  index: number;
  metrics: DiagramTextMetrics;
  plain: boolean;
  dataFlows?: readonly DiagramEdgeData[];
  plan?: PortPlan;
  paths: ReadonlyMap<PositionedEdge, Point[]>;
  labelExtents: ReadonlyMap<PositionedEdge, LabelExtent>;
  boundaries: readonly Bounds[];
}

export function routeEdge(
  edge: DiagramEdgeData,
  source: Bounds,
  target: Bounds,
  context: RoutingContext,
): PositionedEdge {
  const {
    obstacles,
    direction,
    routed,
    index,
    metrics,
    plain,
    dataFlows,
    plan,
    paths,
    labelExtents,
    boundaries,
  } = context;
  if (dataFlows) {
    const direct = straightDataFlow(
      edge,
      source,
      target,
      obstacles,
      routed,
      dataFlows,
      metrics,
    );
    if (direct) return direct;
  }
  const extent = edge.label ? labelSize(edge.label, metrics, plain) : undefined;
  const startRun = edge.startLabel ? endpointLabelRun(edge, false, metrics) : 0;
  const endRun = edge.endLabel ? endpointLabelRun(edge, true, metrics) : 0;
  const rotateLabels =
    plain && !dataFlows && !edge.startLabel && !edge.endLabel;
  const labelStartSpace = extent
    ? endpointLabelRun(edge, false, metrics) + relationshipEndClearance
    : 0;
  const labelEndSpace = extent
    ? endpointLabelRun(edge, true, metrics) + relationshipEndClearance
    : 0;

  const preferred = forward[direction];
  const straightStart = plan?.start?.side ?? preferred;
  const straightEnd = plan?.end?.side ?? opposite[preferred];
  const from = relationshipPort(
    source,
    straightStart,
    plan?.start?.offset ?? 0,
    edge.start,
  );
  const to = relationshipPort(
    target,
    straightEnd,
    plan?.end?.offset ?? 0,
    edge.end,
  );
  const minimum = relationshipRun(
    edge,
    metrics,
    plain,
    straightStart === "left" || straightStart === "right",
  );
  if (
    !dataFlows &&
    straightEnd === opposite[straightStart] &&
    alignFacingPorts(from, to, source, target, straightStart, edge, plan) &&
    distance(from, to) >= Math.max(minimum, 44) &&
    !portCrowding(edge.from, from, routed) &&
    !portCrowding(edge.to, to, routed) &&
    !collisionCount([from, to], obstacles) &&
    !congestion([from, to], routed, extent, labelExtents, paths, rotateLabels)
  ) {
    return { edge, points: [from, to] };
  }
  const all = [...obstacles, source, target];
  const lane = 30 + (index % 5) * 12;
  const left = Math.min(...all.map((b) => b.x)) - lane;
  const right = Math.max(...all.map((b) => b.x + b.width)) + lane;
  const top = Math.min(...all.map((b) => b.y)) - lane;
  const bottom = Math.max(...all.map((b) => b.y + b.height)) + lane;
  const xs = [
    ...new Set([
      left,
      right,
      ...all.flatMap((b) => [b.x - gap, b.x + b.width + gap]),
      ...routed.flatMap((e) => e.points.flatMap((p) => [p.x - 16, p.x + 16])),
    ]),
  ];
  const ys = [
    ...new Set([
      top,
      bottom,
      ...all.flatMap((b) => [b.y - gap, b.y + b.height + gap]),
      ...routed.flatMap((e) => e.points.flatMap((p) => [p.y - 16, p.y + 16])),
    ]),
  ];
  const sc = center(source),
    tc = center(target);
  const horizontal = direction === "LR" || direction === "RL";
  const deltaMain = horizontal ? tc.x - sc.x : tc.y - sc.y;
  const deltaCross = horizontal ? tc.y - sc.y : tc.x - sc.x;
  const isForward =
    direction === "TB" || direction === "LR" ? deltaMain > 0 : deltaMain < 0;
  let preferredStart: Side = isForward ? preferred : opposite[preferred];
  let preferredEnd: Side = opposite[preferredStart];
  if (Math.abs(deltaMain) < 1) {
    preferredStart = horizontal
      ? deltaCross < 0
        ? "top"
        : "bottom"
      : deltaCross < 0
        ? "left"
        : "right";
    preferredEnd = opposite[preferredStart];
  }
  if (
    nodeType(source) === "decision" &&
    Math.abs(deltaCross) > 12 &&
    isForward
  ) {
    preferredStart = horizontal
      ? deltaCross < 0
        ? "top"
        : "bottom"
      : deltaCross < 0
        ? "left"
        : "right";
  }
  // A return edge from an outer branch should run around the graph,
  // rather than crowding the incoming branch and its label.
  if (
    !isForward &&
    Math.abs(deltaMain) > 12 &&
    Math.abs(deltaCross) > 12 &&
    nodeType(source) === "process" &&
    ["process", "decision", "terminal"].includes(nodeType(target) ?? "")
  ) {
    preferredStart = horizontal
      ? deltaCross < 0
        ? "bottom"
        : "top"
      : deltaCross < 0
        ? "right"
        : "left";
    preferredEnd = preferredStart;
  }
  // A return from an outside branch should enter the nearby side. Landing
  // underneath a capsule here creates an unnecessary pair of tight turns.
  if (
    !isForward &&
    Math.abs(deltaMain) > 12 &&
    Math.abs(deltaCross) >
      (horizontal ? target.height : target.width) / 2 + 12 &&
    ["terminal", "process", "decision", "merge"].includes(
      nodeType(target) ?? "",
    )
  ) {
    if (horizontal) {
      preferredEnd = deltaCross < 0 ? "bottom" : "top";
    } else {
      preferredEnd = deltaCross < 0 ? "right" : "left";
    }
  }
  if (nodeType(source) === "actor")
    preferredStart = tc.x < sc.x ? "left" : "right";
  if (nodeType(target) === "actor")
    preferredEnd = sc.x < tc.x ? "left" : "right";
  if (dataFlows && horizontal) {
    if (nodeType(target) === "dfd-store" && tc.y > sc.y) {
      preferredStart = "bottom";
      preferredEnd = "top";
    } else if (nodeType(source) === "dfd-store" && tc.y < sc.y) {
      preferredStart = "top";
      preferredEnd = "bottom";
    }
  }
  preferredStart = plan?.start?.side ?? preferredStart;
  preferredEnd = plan?.end?.side ?? preferredEnd;
  function sidePenalty(node: Bounds, planned: boolean, fallback: number) {
    if (nodeType(node) === "actor") return 1400;
    if (planned) return 500;
    return dataFlows ? 220 : fallback;
  }
  const startPenalty = sidePenalty(source, !!plan?.start, 110);
  const endPenalty = sidePenalty(target, !!plan?.end, 100);
  const sides = (bounds: Bounds, preferred: Side) =>
    connectionSides(bounds)
      .slice()
      .sort((a, b) => Number(b === preferred) - Number(a === preferred));
  let best: Point[] = [];
  let bestScore = Infinity;
  const fallbackPorts: {
    a: Point;
    b: Point;
    ap: Point;
    bp: Point;
    score: number;
  }[] = [];
  const same = source === target;
  const inner = [...obstacles, source, ...(same ? [] : [target])];
  for (const startSide of sides(source, preferredStart)) {
    for (const endSide of sides(target, preferredEnd)) {
      if (same && startSide === endSide) continue;
      const sourceOffsets = availablePortOffsets(
        source,
        edge.from,
        startSide,
        edge.start,
        routed,
        plan?.start?.side === startSide ? plan.start.offset : 0,
      );
      const targetOffsets = availablePortOffsets(
        target,
        edge.to,
        endSide,
        edge.end,
        routed,
        plan?.end?.side === endSide ? plan.end.offset : 0,
      );
      for (const sourceOffset of sourceOffsets) {
        for (const targetOffset of targetOffsets) {
          const a = relationshipPort(
              source,
              startSide,
              sourceOffset,
              edge.start,
            ),
            b = relationshipPort(target, endSide, targetOffset, edge.end);
          const ap = portStub(
              source,
              startSide,
              a,
              Math.max(22, startRun + 10),
            ),
            bp = portStub(target, endSide, b, Math.max(22, endRun + 10));
          const preference =
            (startSide === preferredStart ? 0 : startPenalty) +
            (endSide === preferredEnd ? 0 : endPenalty) +
            (Math.abs(sourceOffset) + Math.abs(targetOffset)) * 12 +
            (nodeType(source) === "actor"
              ? 0
              : portCrowding(edge.from, a, routed)) +
            (nodeType(target) === "actor"
              ? 0
              : portCrowding(edge.to, b, routed));
          // Even a straight segment cannot improve this score.
          if (preference + distance(a, b) + 32 >= bestScore) continue;
          const midX = (ap.x + bp.x) / 2,
            midY = (ap.y + bp.y) / 2;
          const near = (rails: number[], mid: number) =>
            [...rails]
              .sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))
              .slice(0, 48);
          const routes: Point[][] = [
            [ap, { x: ap.x, y: bp.y }, bp],
            [ap, { x: bp.x, y: ap.y }, bp],
            ...[midX, ...near(xs, midX)].map((x) => [
              ap,
              { x, y: ap.y },
              { x, y: bp.y },
              bp,
            ]),
            ...[midY, ...near(ys, midY)].map((y) => [
              ap,
              { x: ap.x, y },
              { x: bp.x, y },
              bp,
            ]),
            [
              ap,
              { x: ap.x, y: top },
              { x: right, y: top },
              { x: right, y: bp.y },
              bp,
            ],
            [
              ap,
              { x: left, y: ap.y },
              { x: left, y: bottom },
              { x: bp.x, y: bottom },
              bp,
            ],
          ];
          // Source/target interiors are also obstacles after leaving their ports.

          const stubCollisions =
            collisionCount([a, ap], obstacles) +
            collisionCount([bp, b], obstacles);
          if (!stubCollisions)
            fallbackPorts.push({
              a,
              b,
              ap,
              bp,
              score: preference + distance(ap, bp),
            });
          for (const route of routes) {
            const middle = compact(route);
            const points = compact([a, ...middle, b]);
            if (reverses(points)) continue;
            const shortBends = points
              .slice(2, -1)
              .reduce(
                (sum, p, i) =>
                  sum + Math.max(0, 20 - distance(points[i + 1], p)) * 14,
                0,
              );
            let labelPenalty = 0;
            if (extent) {
              let bestRoom = -Infinity;
              for (let j = 1; j < points.length; j++) {
                const a = points[j - 1],
                  b = points[j];
                const required =
                  plain || a.y === b.y ? extent.width : extent.height;
                const startSpace = j === 1 ? labelStartSpace : 12;
                const endSpace = j === points.length - 1 ? labelEndSpace : 12;
                bestRoom = Math.max(
                  bestRoom,
                  distance(a, b) - required - startSpace - endSpace,
                );
              }
              labelPenalty = Math.max(0, -bestRoom) * 8;
            }
            const baseScore =
              pathLength(points) +
              points.length * (dataFlows ? 60 : 16) +
              preference +
              shortBends +
              labelPenalty;
            if (baseScore >= bestScore) continue;
            const collisions = collisionCount(middle, inner) + stubCollisions;
            const score =
              collisions * 1_000_000 +
              baseScore +
              boundaryCost(points, boundaries) +
              congestion(
                points,
                routed,
                extent,
                labelExtents,
                paths,
                rotateLabels,
              );
            if (score < bestScore) {
              bestScore = score;
              best = points;
            }
          }
        }
      }
    }
  }
  if (bestScore >= 1_000_000) {
    // The shortest candidate's stubs may be blocked. Try alternative clear
    // ports instead of accepting a route through a card.
    fallbackPorts.sort((a, b) => a.score - b.score);
    for (const { a, b, ap, bp } of fallbackPorts.slice(0, 16)) {
      const route = gridRoute(ap, bp, inner, xs, ys);
      if (!route || collisionCount(route, inner)) continue;
      const candidate = compact([a, ...route, b]);
      if (!reverses(candidate)) {
        best = candidate;
        break;
      }
    }
  }
  if (!best.length) best = [center(source), center(target)];
  return { edge, points: best };
}
