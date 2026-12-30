import type {
  Bounds,
  DiagramData,
  Point,
  PositionedEdge,
  PositionedNode,
} from "../types";
import { edgePolyline, segmentHits, properCrossing } from "./edgeGeometry";

export interface LayoutLink {
  from: number;
  to: number;
  label?: Pick<Bounds, "width" | "height">;
}

export const crossing = properCrossing;

export function pathCrossings(a: Point[], b: Point[]) {
  let crossings = 0;
  for (let i = 1; i < a.length; i++) {
    for (let j = 1; j < b.length; j++) {
      if (crossing(a[i - 1], a[i], b[j - 1], b[j])) {
        crossings++;
      }
    }
  }
  return crossings;
}

export function connectorCrossings(edges: readonly PositionedEdge[]) {
  const paths = edges.map(edgePolyline);
  let crossings = 0;
  for (let i = 0; i < paths.length; i++) {
    for (let j = 0; j < i; j++) {
      crossings += pathCrossings(paths[i], paths[j]);
    }
  }
  return crossings;
}

/** Exact permutations for small graphs, without allocating a factorial array. */
export function visitPermutations(
  order: number[],
  visit: (order: number[]) => void,
  offset = 0,
) {
  if (offset === order.length) {
    visit(order);
    return;
  }
  for (let i = offset; i < order.length; i++) {
    [order[offset], order[i]] = [order[i], order[offset]];
    visitPermutations(order, visit, offset + 1);
    [order[offset], order[i]] = [order[i], order[offset]];
  }
}

/** Penalize hidden lines first, then overlapping and crossing relationships. */
export function relationshipCost(
  positions: Point[],
  boxes: Bounds[],
  links: LayoutLink[],
) {
  let cost = 0;
  for (const [i, link] of links.entries()) {
    const a = positions[link.from],
      b = positions[link.to];
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (!length) continue;
    cost += length * 0.18;
    for (const [index, box] of boxes.entries()) {
      if (index !== link.from && index !== link.to && segmentHits(a, b, box, 5))
        cost += 100000;
    }
    for (let j = 0; j < i; j++) {
      const prior = links[j];
      const c = positions[prior.from],
        d = positions[prior.to];
      if (crossing(a, b, c, d)) cost += 4500;
      const otherLength = Math.hypot(d.x - c.x, d.y - c.y);
      if (
        !otherLength ||
        Math.abs(dx * (d.y - c.y) - dy * (d.x - c.x)) / (length * otherLength) >
          0.06
      )
        continue;
      if (Math.abs(dx * (c.y - a.y) - dy * (c.x - a.x)) / length > 14) continue;
      const t1 = ((c.x - a.x) * dx + (c.y - a.y) * dy) / length;
      const t2 = ((d.x - a.x) * dx + (d.y - a.y) * dy) / length;
      // Shared actor endpoints are allowed to fan out, but collinear paths
      // that conceal another relationship are expensive.
      const overlap = Math.max(
        0,
        Math.min(length, Math.max(t1, t2)) - Math.max(0, Math.min(t1, t2)),
      );
      if (overlap > 16) cost += (overlap - 16) * 45;
    }
  }
  return cost;
}

/** Bounded bidirectional rank ordering. Never change rank or edge direction. */
export function optimizeLayers<T extends { id: string }>(
  layers: T[][],
  adjacent: ReadonlyMap<string, readonly string[] | ReadonlySet<string>>,
) {
  const links = [...adjacent].flatMap(([from, targets]) =>
    [...targets].map((to) => ({ from, to })),
  );
  if (links.length > 400 || layers.every((layer) => layer.length <= 1)) return;
  const positions = (candidate: T[][]) =>
    new Map(
      candidate.flatMap((layer, rank) =>
        layer.map(
          (block, index) =>
            [block.id, { x: rank, y: index - (layer.length - 1) / 2 }] as const,
        ),
      ),
    );
  const cost = (candidate: T[][]) => {
    const p = positions(candidate);
    let score = 0;
    const segments = links.flatMap(({ from, to }) =>
      p.has(from) && p.has(to) ? [[p.get(from)!, p.get(to)!]] : [],
    );
    for (const [i, [a, b]] of segments.entries()) {
      score += Math.abs(a.y - b.y) * 0.25;
      for (let j = 0; j < i; j++) {
        const [c, d] = segments[j];
        if (crossing(a, b, c, d)) {
          score += 100;
        }
      }
    }
    return score;
  };
  let best = layers.map((layer) => [...layer]);
  let bestCost = cost(best);
  const current = best.map((layer) => [...layer]);
  const neighbors = new Map(
    [...adjacent.keys()].map((id) => [id, [] as string[]]),
  );
  for (const { from, to } of links) {
    neighbors.get(from)?.push(to);
    neighbors.get(to)?.push(from);
  }
  const p = positions(current);
  for (let pass = 0; pass < 6; pass++) {
    const indices = current.map((_, i) => i);
    if (pass % 2) indices.reverse();
    for (const index of indices) {
      const layer = current[index];
      if (layer.length < 2) continue;
      const scores = new Map<T, number>();
      for (const block of layer) {
        let sum = 0;
        let count = 0;
        for (const id of neighbors.get(block.id) ?? []) {
          const point = p.get(id);
          if (point && (pass % 2 ? point.x > index : point.x < index)) {
            sum += point.y;
            count++;
          }
        }
        scores.set(block, count ? sum / count : p.get(block.id)!.y);
      }
      layer.sort((a, b) => scores.get(a)! - scores.get(b)!);
      layer.forEach((block, i) => {
        p.set(block.id, { x: index, y: i - (layer.length - 1) / 2 });
      });
    }
    const value = cost(current);
    if (value < bestCost - 0.001) {
      bestCost = value;
      best = current.map((layer) => [...layer]);
    }
  }
  // Retain the original order on ties, including conventional Yes/No branches.
  layers.splice(0, layers.length, ...best);
}

// A leaf environment can have no local links at all, yet still form a busy
// row of destinations. Order those artifacts by where their cables originate.
export function orderDeploymentRows(
  data: DiagramData,
  nodes: PositionedNode[],
) {
  const positions = new Map(nodes.map((node) => [node.node.id, node]));
  const neighbors = new Map(
    nodes.map((node) => [node, [] as PositionedNode[]]),
  );
  for (const edge of data.edges) {
    const a = positions.get(edge.from);
    const b = positions.get(edge.to);
    if (!a || !b) continue;
    neighbors.get(a)!.push(b);
    neighbors.get(b)!.push(a);
  }
  for (const group of data.groups ?? []) {
    if (data.groups?.some((child) => child.group === group.id)) continue;
    const row = nodes.filter((n) => n.node.group === group.id);
    if (row.length < 2) continue;
    const dir = group.direction ?? data.direction;
    const horizontal = dir === "LR" || dir === "RL";
    const axis = horizontal ? "y" : "x";
    const extent = horizontal ? "height" : "width";
    const main = (n: PositionedNode) =>
      horizontal ? n.x + n.width / 2 : n.y + n.height / 2;
    if (row.some((n) => Math.abs(main(n) - main(row[0])) > 0.01)) continue;
    const mid = (n: PositionedNode) => n[axis] + n[extent] / 2;
    const scores = new Map<PositionedNode, number>();
    for (const n of row) {
      const peers = neighbors.get(n)!;
      if (peers.length) {
        scores.set(
          n,
          peers.reduce((sum, peer) => sum + mid(peer), 0) / peers.length,
        );
      } else {
        scores.set(n, mid(n));
      }
    }
    row.sort((a, b) => a[axis] - b[axis]);
    let cursor = row[0][axis];
    const gap = row[1][axis] - cursor - row[0][extent];
    row.sort((a, b) => scores.get(a)! - scores.get(b)!);
    for (const node of row) {
      node[axis] = cursor;
      cursor += node[extent] + gap;
    }
  }
}
