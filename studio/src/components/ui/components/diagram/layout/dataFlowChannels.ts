import type {
  DiagramEdgeData,
  DiagramTextMetrics,
  Point,
  PositionedEdge,
  PositionedNode,
} from "../types";
import { labelSize } from "./edgeLabelLayout";

const portPitch = 24;
const margin = 16;
const lanePadding = 24;

type Flow = {
  edge: DiagramEdgeData;
  top: PositionedNode;
  bottom: PositionedNode;
  a: number;
  b: number;
  lane: number;
};

export function channelPortWidth(count: number) {
  return margin * 2 + portPitch * Math.max(1, count);
}

// Allocate distinct vertical axes on alternating grids on either side
// of a corridor. Compact stores retain their natural width.
function ports(flows: Flow[], top: boolean) {
  const groups = new Map<PositionedNode, Flow[]>();
  for (const flow of flows) {
    const node = top ? flow.top : flow.bottom;
    const group = groups.get(node) ?? [];
    group.push(flow);
    groups.set(node, group);
  }
  const used: number[] = [];
  for (const [node, group] of groups) {
    group.sort((a, b) => {
      const peer = (f: Flow) => (top ? f.bottom : f.top);
      return (
        peer(a).x + peer(a).width / 2 - peer(b).x - peer(b).width / 2 ||
        a.edge.from.localeCompare(b.edge.from) ||
        (a.edge.label ?? "").localeCompare(b.edge.label ?? "")
      );
    });
    const inset = Math.min(margin, node.width / 4);
    const low = node.x + inset;
    const high = node.x + node.width - inset;
    const offset = top ? 0 : portPitch / 2;
    const slots: number[] = [];
    for (
      let x = Math.ceil((low - offset) / portPitch) * portPitch + offset;
      x <= high;
      x += portPitch
    )
      slots.push(x);
    // Store faces can be narrower than the ideal pitch. Distribute their
    // ports across the actual face instead of stretching the store.
    const selected =
      slots.length >= group.length
        ? slots.slice(
            Math.floor((slots.length - group.length) / 2),
            Math.floor((slots.length - group.length) / 2) + group.length,
          )
        : group.map(
            (_, i) => low + ((high - low) * (i + 1)) / (group.length + 1),
          );
    for (const [i, flow] of group.entries()) {
      let x = selected[i];
      while (used.some((value) => Math.abs(value - x) < 0.01)) x += 0.1;
      used.push(x);
      if (top) flow.a = x;
      else flow.b = x;
    }
  }
  return used;
}

export function planDataFlowChannel(
  edges: readonly DiagramEdgeData[],
  top: PositionedNode[],
  bottom: PositionedNode[],
  metrics: DiagramTextMetrics,
) {
  const tops = new Map(top.map((node) => [node.node.id, node]));
  const bottoms = new Map(bottom.map((node) => [node.node.id, node]));
  const flows: Flow[] = [];
  for (const edge of edges) {
    const a = tops.get(edge.from) ?? tops.get(edge.to);
    const b = bottoms.get(edge.from) ?? bottoms.get(edge.to);
    if (a && b) flows.push({ edge, top: a, bottom: b, a: 0, b: 0, lane: 0 });
  }
  if (!flows.length)
    return { height: 148, routes: () => [] as PositionedEdge[] };
  ports(flows, true);
  ports(flows, false);
  // The alternating grid normally guarantees different vertical axes.
  // Check the compact-face fallback against the opposite face as well.
  const used = flows.map((flow) => flow.a);
  for (const flow of flows) {
    while (used.some((x) => Math.abs(x - flow.b) < 0.01)) flow.b += 0.1;
    used.push(flow.b);
  }
  // Nearly aligned endpoints can use one vertical segment rather than
  // a tiny dogleg, provided the shared axis is free of every other flow.
  for (const flow of flows) {
    const inset = Math.min(margin, flow.bottom.width / 4);
    if (
      Math.abs(flow.a - flow.b) > portPitch / 2 + 0.01 ||
      flow.a < flow.bottom.x + inset ||
      flow.a > flow.bottom.x + flow.bottom.width - inset ||
      flows.some(
        (other) =>
          other !== flow &&
          (Math.abs(other.a - flow.a) < portPitch / 2 - 0.01 ||
            Math.abs(other.b - flow.a) < portPitch / 2 - 0.01),
      )
    )
      continue;
    flow.b = flow.a;
  }
  const span = (flow: Flow) => Math.abs(flow.a - flow.b);
  const low = (flow: Flow) => Math.min(flow.a, flow.b);
  const high = (flow: Flow) => Math.max(flow.a, flow.b);
  const laneHeight = Math.max(
    36,
    ...flows.map(
      ({ edge }) => labelSize(edge.label ?? "", metrics, true).height + 16,
    ),
  );
  // Two runs going right must turn in right-to-left order. Going left
  // reverses that constraint. Assign each run independently, so disjoint
  // pairs can choose opposite orders even when they share the same tracks.
  const turns = flows.filter((flow) => span(flow) > 0.01);
  const costs = new Map<Flow, Map<Flow, number>>();
  for (const flow of turns) {
    const row = new Map<Flow, number>();
    for (const peer of turns) {
      if (
        flow === peer ||
        high(flow) + 16 < low(peer) ||
        high(peer) + 16 < low(flow)
      )
        continue;
      const throughTop = peer.a > low(flow) && peer.a < high(flow);
      const throughBottom = flow.b > low(peer) && flow.b < high(peer);
      row.set(peer, Number(throughTop) + Number(throughBottom));
    }
    costs.set(flow, row);
  }
  // Insert long constrained spans first, then minimize crossings with all
  // already occupied tracks. Open a new track only if the run won't fit.
  turns.sort((a, b) => span(b) - span(a) || low(a) - low(b));
  const lanes: Flow[][] = [];
  for (const flow of turns) {
    const peers = costs.get(flow)!;
    let best = Infinity;
    let slot = 0;
    let insert = false;
    let below = 0;
    let above = 0;
    for (const lane of lanes) {
      for (const other of lane) above += peers.get(other) ?? 0;
    }
    for (let i = 0; i <= lanes.length; i++) {
      const lane = lanes[i] ?? [];
      const occupied = lane.some((other) => peers.has(other));
      const needsLane = occupied || i === lanes.length;
      const score = (below + above) * 3 + Number(needsLane);
      if (score < best) {
        best = score;
        slot = i;
        insert = needsLane;
      }
      for (const other of lane) {
        above -= peers.get(other) ?? 0;
        below += costs.get(other)!.get(flow) ?? 0;
      }
    }
    if (insert) {
      lanes.splice(slot, 0, []);
    }
    lanes[slot].push(flow);
  }
  // Consolidate disjoint turns left behind by independent insertions.
  for (let i = 1; i < lanes.length; i++) {
    const prior = lanes[i - 1];
    if (
      lanes[i].every((flow) =>
        prior.every((peer) => !costs.get(flow)!.has(peer)),
      )
    ) {
      prior.push(...lanes[i]);
      lanes.splice(i, 1);
      i--;
    }
  }
  for (const [index, lane] of lanes.entries()) {
    for (const flow of lane) flow.lane = index;
  }
  return {
    height: lanePadding * 2 + lanes.length * laneHeight,
    routes: (): PositionedEdge[] => {
      const ceiling = Math.max(...top.map((n) => n.y + n.height));
      const floor = Math.min(...bottom.map((n) => n.y));
      const spare = Math.max(
        0,
        floor - ceiling - lanePadding * 2 - lanes.length * laneHeight,
      );
      return flows.map((flow) => {
        const y =
          ceiling +
          lanePadding +
          laneHeight / 2 +
          flow.lane * laneHeight +
          spare / 2;
        const points: Point[] = [
          { x: flow.a, y: flow.top.y + flow.top.height },
        ];
        if (span(flow) > 0.01) {
          points.push({ x: flow.a, y }, { x: flow.b, y });
        }
        points.push({ x: flow.b, y: flow.bottom.y });
        return {
          edge: flow.edge,
          points:
            flow.edge.from === flow.top.node.id ? points : points.reverse(),
        };
      });
    },
  };
}
