import type { Bounds, DiagramData, DiagramEdgeData, Direction } from "../types";
import { center, nodeType, type Side } from "./nodeGeometry";

interface Attachment {
  side: Side;
  offset: number;
}

export interface PortPlan {
  direction?: Direction;
  start?: Attachment;
  end?: Attachment;
}

type End = {
  edge: DiagramEdgeData;
  at: "start" | "end";
  cross: number;
  distance: number;
};

/** Allocate the incident paths together. Incoming and outgoing links share
 * the same physical space, regardless of their declaration order. */
export function planPorts(
  data: DiagramData,
  positions: Map<string, Bounds>,
  direction: Direction,
) {
  const result = new Map<DiagramEdgeData, PortPlan>();
  if (data.kind === "dfd" || data.kind === "usecase") return result;
  const parents = new Map(data.nodes.map((n) => [n.id, n.group]));
  const directions = new Map(data.groups?.map((g) => [g.id, g.direction]));
  for (const group of data.groups ?? []) {
    parents.set(group.id, group.group);
  }
  // Resolve the direction where the branches meet. Sibling environments
  // often stack vertically inside a left-to-right deployment.
  function localDirection(edge: DiagramEdgeData) {
    let parent = parents.get(edge.from);
    let target = parents.get(edge.to);
    if (parent && parent === target) return directions.get(parent) ?? direction;
    if (data.kind !== "deployment") return direction;
    const ancestors = new Set<string>();
    while (parent) {
      ancestors.add(parent);
      parent = parents.get(parent);
    }
    while (target && !ancestors.has(target)) {
      target = parents.get(target);
    }
    return target ? (directions.get(target) ?? direction) : direction;
  }
  const faces = new Map<Bounds, Map<Side, End[]>>();
  const attach = (
    edge: DiagramEdgeData,
    at: End["at"],
    horizontal: boolean,
  ) => {
    const node = positions.get(at === "start" ? edge.from : edge.to)!;
    const other = positions.get(at === "start" ? edge.to : edge.from)!;
    const a = center(node);
    const b = center(other);
    const delta = horizontal ? b.x - a.x : b.y - a.y;
    const cross = horizontal ? b.y - a.y : b.x - a.x;
    const space = horizontal
      ? node.width + other.width
      : node.height + other.height;
    if (Math.abs(delta) < space / 2 + 28) return;
    let side: Side = delta > 0 ? "bottom" : "top";
    if (horizontal) {
      side = delta > 0 ? "right" : "left";
    }
    const groups = faces.get(node) ?? new Map<Side, End[]>();
    const ends = groups.get(side) ?? [];
    ends.push({ edge, at, cross, distance: Math.abs(delta) });
    groups.set(side, ends);
    faces.set(node, groups);
  };
  for (const edge of data.edges) {
    const dir = localDirection(edge);
    result.set(edge, { direction: dir });
    const horizontal = dir === "LR" || dir === "RL";
    const a = center(positions.get(edge.from)!);
    const b = center(positions.get(edge.to)!);
    const delta = horizontal ? b.x - a.x : b.y - a.y;
    const backwards = dir === "RL" || dir === "BT";
    if (data.kind !== "deployment" && (backwards ? delta >= 0 : delta <= 0))
      continue;
    attach(edge, "start", horizontal);
    attach(edge, "end", horizontal);
  }
  const assign = (end: End, side: Side, offset: number) => {
    const plan = result.get(end.edge) ?? {};
    plan[end.at] = { side, offset };
    result.set(end.edge, plan);
  };
  for (const [node, groups] of faces) {
    for (const [side, ends] of groups) {
      if (ends.length < 2) continue;
      ends.sort(
        (a, b) =>
          a.cross - b.cross ||
          a.distance - b.distance ||
          a.edge.from.localeCompare(b.edge.from) ||
          a.edge.to.localeCompare(b.edge.to) ||
          (a.edge.label ?? "").localeCompare(b.edge.label ?? ""),
      );
      const horizontal = side === "left" || side === "right";
      const size = horizontal ? node.height : node.width;
      const type = nodeType(node);
      // A diamond has four distinct tips. Keep a centered branch on the
      // main axis and send flanking branches to the corresponding side.
      if (type === "decision" || type === "merge") {
        const lateralSide = (cross: number): Side => {
          if (Math.abs(cross) < size / 2 + 16) return side;
          if (horizontal) return cross < 0 ? "top" : "bottom";
          return cross < 0 ? "left" : "right";
        };
        const tips = ends.map((end) => lateralSide(end.cross));
        if (new Set(tips).size === ends.length) {
          ends.forEach((end, i) => assign(end, tips[i], 0));
          continue;
        }
        if (data.kind === "activity") continue;
      }
      if (data.kind === "deployment" && ends.length === 2 && size >= 56) {
        // Keep even distant peers on their shared face. Two labeled paths
        // need enough pitch for a full line of rotated text between them.
        const pitch = Math.min(36, size - 24);
        assign(ends[0], side, -pitch / size);
        assign(ends[1], side, pitch / size);
        continue;
      }
      const aligned = ends.findIndex((end) => Math.abs(end.cross) < 0.01);
      const isBar = type === "fork" || type === "join";
      if (isBar && ends.every((end) => Math.abs(end.cross) <= size / 2 - 10)) {
        for (const end of ends) {
          assign(end, side, (2 * end.cross) / size);
        }
        continue;
      }
      const mainSign = side === "right" || side === "bottom" ? 1 : -1;
      const pitch = type === "entity" ? 22 : 16;
      const margin = type === "entity" ? 22 : 12;
      const capacity = Math.max(1, Math.floor((size - 2 * margin) / pitch) + 1);
      // Prefer the neighboring sides for outer branches of structural cards.
      // A distant branch must leave farther back than the inner one.
      let count = Math.min(capacity, ends.length);
      if ((data.kind === "class" || data.kind === "er") && ends.length >= 3) {
        count = Math.min(count, Math.max(1, ends.length - 2));
      }
      if (isBar || type === "decision") {
        count = ends.length;
      }
      const middle = (ends.length - 1) / 2;
      const start = Math.floor((ends.length - count) / 2);
      for (const [index, end] of ends.entries()) {
        const low = index < start;
        const high = index >= start + count;
        if ((low && end.cross < 0) || (high && end.cross > 0)) {
          const amount = low ? start : ends.length - start - count;
          const order = low ? index : ends.length - 1 - index;
          const offset =
            amount <= 1 ? 0 : mainSign * (order / (amount - 1) - 0.5) * 1.12;
          let outer: Side = low ? "left" : "right";
          if (horizontal) {
            outer = low ? "top" : "bottom";
          }
          assign(end, outer, offset);
          continue;
        }
        const step = Math.max(
          (2 * pitch) / size,
          Math.min(0.44, 1.52 / Math.max(1, count - 1)),
        );
        const origin = aligned < 0 ? start + (count - 1) / 2 : aligned;
        let offset = (index - origin) * step;
        if (isBar) {
          offset = ((index - middle) * 1.52) / (ends.length - 1);
        }
        if (type === "decision" && ends.length === 2)
          offset = (index - middle) * 0.96;
        assign(end, side, Math.max(-0.95, Math.min(0.95, offset)));
      }
    }
  }
  return result;
}
