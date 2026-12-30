import type {
  DiagramData,
  DiagramLayout,
  DiagramTextMetrics,
  Point,
  PositionedNode,
} from "../types";
import { sizeNode } from "./textMetrics";
import { center, connectionPort, opposite, type Side } from "./nodeGeometry";

/** Each child owns the full span of its descendants, including empty levels. */
export function layoutMindmap(
  data: DiagramData,
  metrics: DiagramTextMetrics,
): DiagramLayout | undefined {
  if (data.groups?.length || data.edges.length !== data.nodes.length - 1)
    return;
  const direction = data.direction ?? "LR";
  const horizontal = direction === "LR" || direction === "RL";
  const reverse = direction === "RL" || direction === "BT";
  const face: Record<typeof direction, Side> = {
    LR: "right",
    RL: "left",
    TB: "bottom",
    BT: "top",
  };
  const side = face[direction];
  const nodes = data.nodes.map((node) => ({
    node,
    ...sizeNode(node, metrics),
    x: 0,
    y: 0,
  }));
  const byId = new Map(nodes.map((n) => [n.node.id, n]));
  const children = new Map(
    nodes.map((n) => [n.node.id, [] as PositionedNode[]]),
  );
  const parents = new Set<string>();
  for (const edge of data.edges) {
    // Typed graphs can contain non-tree relationships and relationship text.
    if (
      parents.has(edge.to) ||
      edge.label ||
      edge.startLabel ||
      edge.endLabel ||
      edge.start ||
      edge.end
    )
      return;
    parents.add(edge.to);
    children.get(edge.from)!.push(byId.get(edge.to)!);
  }
  const root = nodes.find((n) => !parents.has(n.node.id));
  if (!root) return;
  const sizes: number[] = [];
  const spans = new Map<PositionedNode, number>();
  function measure(node: PositionedNode, depth: number) {
    const group = children.get(node.node.id)!;
    if (group.length > 2) {
      const minSize = Math.ceil(((group.length - 1) * 14) / 0.82);
      if (node.node.type === "circle") {
        node.width = Math.max(node.width, minSize);
        node.height = node.width;
      } else if (horizontal) {
        node.height = Math.max(node.height, minSize);
      } else {
        node.width = Math.max(node.width, minSize);
      }
    }
    sizes[depth] = Math.max(
      sizes[depth] ?? 0,
      horizontal ? node.width : node.height,
    );
    let span = Math.max(0, group.length - 1) * 32;
    for (const child of group) span += measure(child, depth + 1);
    span = Math.max(span, horizontal ? node.height : node.width);
    spans.set(node, span);
    return span;
  }
  const across = measure(root, 0);
  if (spans.size !== nodes.length) return;
  let length = 0;
  const axes = sizes.map((size, depth) => {
    if (depth) {
      length += 104;
    }
    length += size;
    return length - size / 2;
  });
  const point = (main: number, cross: number): Point =>
    horizontal ? { x: main, y: cross } : { x: cross, y: main };
  function place(node: PositionedNode, depth: number, mid: number) {
    const axis = reverse ? length - axes[depth] : axes[depth];
    const p = point(axis + 24, mid + 24);
    node.x = p.x - node.width / 2;
    node.y = p.y - node.height / 2;
    const group = children.get(node.node.id)!;
    const total = group.reduce(
      (sum, child) => sum + spans.get(child)! + 32,
      -32,
    );
    let start = mid - total / 2;
    for (const child of group) {
      const span = spans.get(child)!;
      place(child, depth + 1, start + span / 2);
      start += span + 32;
    }
  }
  place(root, 0, across / 2);
  const edges = data.edges.map((edge) => {
    const parent = byId.get(edge.from)!;
    const child = byId.get(edge.to)!;
    const siblings = children.get(edge.from)!;
    const index = siblings.indexOf(child);
    const offset =
      siblings.length === 1 ? 0 : (index / (siblings.length - 1) - 0.5) * 1.64;
    const a = connectionPort(parent, side, offset);
    const b = connectionPort(child, opposite[side]);
    const points = [a, b];
    if (horizontal ? a.y === b.y : a.x === b.x) return { edge, points };
    const main = (p: Point) => (horizontal ? p.x : p.y);
    const cross = (p: Point) => (horizontal ? p.y : p.x);
    const gapCenter =
      main(center(parent)) +
      (reverse ? -1 : 1) *
        ((horizontal ? parent.width : parent.height) / 2 + 52);
    const curve: [Point, Point] = [
      point(gapCenter, cross(a)),
      point(gapCenter, cross(b)),
    ];
    return { edge, points, curve };
  });
  const extent = point(length + 48, across + 48);
  return { nodes, edges, groups: [], width: extent.x, height: extent.y };
}
