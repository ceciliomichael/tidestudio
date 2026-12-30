import type {
  Bounds,
  DiagramData,
  DiagramGroupData,
  DiagramLayout,
  DiagramTextMetrics,
  Direction,
  Point,
  PositionedGroup,
  PositionedNode,
  PositionedEdge,
} from "../types";
import { sizeNode, groupTextLines, groupHeaderHeight } from "./textMetrics";
import { planPorts } from "./portPlanning";
import { markerInsets, sampledPath, shaftGeometry } from "./connectorPaths";
import { center } from "./nodeGeometry";
import { layoutMindmap } from "./mindmapLayout";
import { layoutActivityLanes, alignParallelBars } from "./activityLayout";
import { routeEdge } from "./edgeRouting";
import { layoutDataFlowNodes } from "./dataFlowLayout";
import {
  labelSize,
  relationshipRun,
  placeEdgeLabel,
  placeMultiplicity,
} from "./edgeLabelLayout";
import { smoothForwardEdge, straightUseCaseEdge } from "./edgeGeometry";
import { actorGeneralizationRoutes } from "./actorGeneralization";
import {
  layoutUseCaseBoundary,
  layoutUseCaseColumns,
  placeUseCaseHeadings,
} from "./useCaseLayout";
import { normalizeUseCaseEdge } from "../parser/useCase";
import {
  optimizeLayers,
  orderDeploymentRows,
  pathCrossings,
} from "./layoutOptimization";
import {
  usesPlainRelationshipLabels,
  activityDecisionText,
} from "../utilities/umlNotation";

interface Block {
  id: string;
  width: number;
  height: number;
  nodes: PositionedNode[];
  groups: PositionedGroup[];
}
const spacing = 112;
const crossGap = 76;
function shift(block: Block, x: number, y: number) {
  for (const item of [...block.nodes, ...block.groups]) {
    item.x += x;
    item.y += y;
  }
}
export function layoutGraph(
  data: DiagramData,
  metrics: DiagramTextMetrics,
): DiagramLayout {
  if (data.kind === "mindmap") {
    const tree = layoutMindmap(data, metrics);
    if (tree) return tree;
  }
  const nodeMap = new Map(data.nodes.map((node) => [node.id, node]));
  const groupMap = new Map(
    (data.groups ?? []).map((group) => [group.id, group]),
  );
  const direction = data.direction ?? (data.kind === "dfd" ? "LR" : "TB");
  function immediate(id: string, parent?: string): string | undefined {
    if (data.kind === "activity") return id;
    if (id === parent) return undefined;
    let current = id;
    let group = nodeMap.get(id)?.group ?? groupMap.get(id)?.group;
    while (group !== parent) {
      if (!group) return undefined;
      current = group;
      group = groupMap.get(current)?.group;
    }
    return current;
  }
  function build(
    group?: DiagramGroupData,
    inherited: Direction = direction,
  ): Block {
    const useCase = data.kind === "usecase";
    const nestedColumns =
      useCase &&
      group &&
      !data.nodes.some(
        (node) => node.group === group.id && node.type !== "actor",
      ) &&
      [...groupMap.values()].filter((child) => child.group === group.id)
        .length > 1;
    const dir =
      group?.direction ??
      (nestedColumns ? "LR" : useCase && group ? "TB" : inherited);
    const blocks: Block[] = data.nodes
      .filter(
        (node) =>
          (data.kind === "activity" || node.group === group?.id) &&
          !(data.kind === "usecase" && node.type === "actor"),
      )
      .map((node) => {
        const size = sizeNode(node, metrics);
        if (
          (!data.kind || data.kind === "flowchart") &&
          (node.type === "process" || node.type === "terminal")
        ) {
          const degree = Math.max(
            data.edges.filter((edge) => edge.from === node.id).length,
            data.edges.filter((edge) => edge.to === node.id).length,
          );
          // Enough straight border to spread a large fan at 16-unit pitch.
          if (degree > 2) {
            const extent =
              (degree - 1) * 16 + 2 * (node.type === "terminal" ? 22 : 14);
            if (dir === "LR" || dir === "RL") {
              size.height = Math.max(size.height, extent);
              if (node.type === "terminal") {
                size.width = Math.max(size.width, size.height);
              }
            } else {
              size.width = Math.max(size.width, extent);
            }
          }
        }
        if (
          data.kind === "activity" &&
          (node.type === "fork" || node.type === "join")
        ) {
          size.width = 144;
        }
        if (
          (node.type === "fork" || node.type === "join") &&
          (dir === "LR" || dir === "RL")
        )
          [size.width, size.height] = [size.height, size.width];
        return {
          id: node.id,
          ...size,
          nodes: [{ node, ...size, x: 0, y: 0 }],
          groups: [],
        };
      });
    for (const child of groupMap.values())
      if (data.kind !== "activity" && child.group === group?.id)
        blocks.push(build(child, dir));
    if (data.kind === "usecase" && !group) {
      const actors = data.nodes
        .filter((node) => node.type === "actor")
        .map((node) => ({
          node,
          ...sizeNode(node, metrics),
          x: 0,
          y: 0,
        }));
      return layoutUseCaseColumns(
        blocks,
        actors,
        data.edges,
        metrics,
        data.actorGeneralization,
      );
    }
    const ids = new Set(blocks.map((block) => block.id));
    const adjacent = new Map(
      blocks.map((block) => [block.id, new Set<string>()]),
    );
    for (const edge of data.edges) {
      const from = immediate(edge.from, group?.id),
        to = immediate(edge.to, group?.id);
      if (from && to && from !== to && ids.has(from) && ids.has(to))
        adjacent.get(from)!.add(to);
    }
    if (
      useCase &&
      group &&
      blocks.every((block) => block.nodes.length === 1 && !block.groups.length)
    ) {
      if (blocks.length > 1) {
        return layoutUseCaseBoundary(
          group,
          blocks.flatMap((block) => block.nodes),
          data.edges,
          data.nodes,
          metrics,
          data.actorGeneralization,
        );
      }
    }
    // Remove DFS back-edges from ranking only; every original edge is rendered.
    const active = new Set<string>(),
      visited = new Set<string>(),
      order: string[] = [];
    const forward = new Map(blocks.map((block) => [block.id, [] as string[]]));
    function visit(id: string) {
      if (visited.has(id)) return;
      active.add(id);
      for (const to of adjacent.get(id) ?? []) {
        if (active.has(to)) continue;
        forward.get(id)!.push(to);
        visit(to);
      }
      active.delete(id);
      visited.add(id);
      order.push(id);
    }
    for (const block of blocks) visit(block.id);
    const rank = new Map(blocks.map((block) => [block.id, 0]));
    for (const id of order.reverse()) {
      for (const to of forward.get(id) ?? [])
        rank.set(to, Math.max(rank.get(to)!, rank.get(id)! + 1));
    }
    // Small boundaries can stay compact and vertical. Complex leaf boundaries
    // use the dedicated two-dimensional layout above.
    if (useCase && group) {
      const branches = [...adjacent.values()].some(
        (targets) => targets.size > 1,
      );
      if (nestedColumns || !group.group || !branches) {
        blocks.forEach((block, index) => rank.set(block.id, index));
      }
    }
    const layers: Block[][] = [];
    for (const block of blocks)
      (layers[rank.get(block.id)!] ??= []).push(block);
    // Barycentric ordering keeps sibling branches close to their predecessors.
    for (let i = 1; i < layers.length; i++) {
      const previous = layers[i - 1];
      const score = (block: Block) => {
        const parents = previous
          .map((candidate, index) =>
            forward.get(candidate.id)?.includes(block.id) ? index : -1,
          )
          .filter((index) => index >= 0);
        return parents.length
          ? parents.reduce((a, b) => a + b, 0) / parents.length
          : blocks.indexOf(block);
      };
      layers[i].sort((a, b) => score(a) - score(b));
    }
    if (!useCase) optimizeLayers(layers, adjacent);
    const horizontal = dir === "LR" || dir === "RL";
    const localEdges = data.edges.filter((edge) => {
      const from = immediate(edge.from, group?.id),
        to = immediate(edge.to, group?.id);
      return (
        (edge.label || edge.startLabel || edge.endLabel) &&
        from &&
        to &&
        from !== to &&
        ids.has(from) &&
        ids.has(to)
      );
    });
    const plainLabel = (edge: (typeof localEdges)[number]) =>
      usesPlainRelationshipLabels(data.kind) &&
      !(data.kind === "activity" && activityDecisionText(edge.label));
    const baseLayerGap =
      data.kind === "dfd"
        ? 128
        : data.kind === "activity"
          ? 76
          : data.kind === "usecase" && group
            ? 64
            : spacing;
    const rankGaps = layers.slice(1).map((_, index) =>
      Math.max(
        baseLayerGap,
        ...localEdges
          .filter((edge) => {
            const from = rank.get(immediate(edge.from, group?.id)!)!;
            const to = rank.get(immediate(edge.to, group?.id)!)!;
            return Math.min(from, to) <= index && Math.max(from, to) > index;
          })
          .map((edge) =>
            relationshipRun(edge, metrics, plainLabel(edge), horizontal),
          ),
      ),
    );
    const main = (block: Block) => (horizontal ? block.width : block.height);
    const cross = (block: Block) => (horizontal ? block.height : block.width);
    // Reserve enough room for decision branches to enter the next row at
    // the target centers without a corrective bend near the arrowhead.
    const layerGaps = layers.map((layer) => {
      let gap = crossGap;
      const layerIds = new Set(layer.map((block) => block.id));
      for (const edge of localEdges) {
        if (
          layerIds.has(immediate(edge.from, group?.id)!) &&
          layerIds.has(immediate(edge.to, group?.id)!)
        ) {
          gap = Math.max(
            gap,
            relationshipRun(edge, metrics, plainLabel(edge), !horizontal),
          );
        } else if (
          edge.label &&
          (layerIds.has(immediate(edge.from, group?.id)!) ||
            layerIds.has(immediate(edge.to, group?.id)!))
        ) {
          const size = labelSize(edge.label, metrics, plainLabel(edge));
          gap = Math.max(
            gap,
            (plainLabel(edge) || horizontal ? size.height : size.width) + 28,
          );
        }
      }
      if ((!data.kind || data.kind === "flowchart") && layer.length >= 2) {
        // Leave room to turn into (or out of) the two side tips, including
        // the full arrowhead. Otherwise a wide diamond hides those tips.
        for (const diamond of blocks) {
          if (diamond.nodes[0]?.node.type !== "decision") continue;
          const peers = layer.filter(
            (peer) =>
              forward.get(diamond.id)?.includes(peer.id) ||
              forward.get(peer.id)?.includes(diamond.id),
          );
          if (peers.length === 2) {
            gap = Math.max(
              gap,
              cross(diamond) + 88 - Math.min(...peers.map(cross)),
            );
          }
        }
      }
      if (data.kind !== "activity" || horizontal) return gap;
      for (const decision of blocks) {
        if (decision.nodes[0].node.type !== "decision") continue;
        const targets = layer.filter((target) =>
          forward.get(decision.id)?.includes(target.id),
        );
        if (targets.length !== 2) continue;
        gap = Math.max(
          gap,
          decision.width + 64 - Math.min(...targets.map(cross)),
        );
      }
      return gap;
    });
    const extents = layers.map(
      (layer, index) =>
        layer.reduce((sum, block) => sum + cross(block), 0) +
        Math.max(0, layer.length - 1) * layerGaps[index],
    );
    const maxCross = Math.max(0, ...extents);
    const maxMain =
      layers.reduce((sum, layer) => sum + Math.max(0, ...layer.map(main)), 0) +
      rankGaps.reduce((sum, gap) => sum + gap, 0);
    const contentWidth = horizontal ? maxMain : maxCross,
      contentHeight = horizontal ? maxCross : maxMain;
    const padding = group ? 34 : 0;
    const header = group ? groupHeaderHeight(group, metrics) : 0;
    const width = Math.max(
      contentWidth + padding * 2,
      group
        ? Math.max(
            ...groupTextLines(group, metrics).map((line) =>
              metrics.width(line, 600),
            ),
          ) +
            padding * 2
        : 0,
      group ? 110 : 1,
    );
    const height = Math.max(
      contentHeight + padding * 2 + header,
      group ? 72 : 1,
    );
    let mainOffset = 0;
    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i];
      const mainSize = Math.max(0, ...layer.map(main));
      let crossOffset = (maxCross - extents[i]) / 2;
      for (const block of layer) {
        let m = mainOffset + (mainSize - main(block)) / 2;
        if (dir === "BT" || dir === "RL") m = maxMain - m - main(block);
        const x = (horizontal ? m : crossOffset) + (width - contentWidth) / 2;
        const y =
          (horizontal ? (nestedColumns ? 0 : crossOffset) : m) +
          padding +
          header;
        shift(block, x, y);
        crossOffset += cross(block) + layerGaps[i];
      }
      mainOffset += mainSize + (rankGaps[i] ?? 0);
    }
    const nodes = blocks.flatMap((block) => block.nodes);
    const groups = blocks.flatMap((block) => block.groups);
    if (group) groups.unshift({ group, x: 0, y: 0, width, height });
    return { id: group?.id ?? "$root", width, height, nodes, groups };
  }
  const dataFlowBlock =
    data.kind === "dfd" && (direction === "LR" || direction === "RL")
      ? layoutDataFlowNodes(data, metrics, direction)
      : undefined;
  const initial = dataFlowBlock ?? build();
  const block =
    data.kind === "activity" && data.groups?.length
      ? layoutActivityLanes(
          initial.nodes,
          data.groups,
          initial.height,
          metrics,
          data.edges,
        )
      : initial;
  if (data.kind === "activity" || data.kind === "state") {
    alignParallelBars(block.nodes, block.groups, data.edges, direction);
  }
  if (data.kind === "deployment") {
    orderDeploymentRows(data, block.nodes);
  }
  const positions = new Map<string, Bounds>();
  for (const node of block.nodes) positions.set(node.node.id, node);
  for (const group of block.groups) positions.set(group.group.id, group);
  const actorRoutes =
    data.kind === "usecase"
      ? actorGeneralizationRoutes(
          data.edges,
          positions,
          data.actorGeneralization,
        )
      : undefined;
  const labels: Bounds[] = [];
  const edges: PositionedEdge[] = [];
  let headers = block.groups.map((group) => {
    const height =
      group.headerHeight ?? groupHeaderHeight(group.group, metrics);
    if (data.kind === "usecase" || data.kind === "deployment") {
      // Keep open space beside a centered heading available for vertical entry.
      const width =
        Math.max(
          ...groupTextLines(group.group, metrics).map((line) =>
            metrics.width(line, 600),
          ),
        ) + 16;
      const deployment = data.kind === "deployment";
      return {
        x: group.x + (group.width - width) / 2 - (deployment ? 6 : 0),
        y: group.y + (deployment ? 0 : 5),
        width,
        height: height + (deployment ? 6 : 0),
      };
    }
    return { x: group.x, y: group.y, width: group.width, height };
  });
  const edgeOrder = data.edges.map((edge, index) => ({ edge, index }));
  if (data.kind === "usecase")
    edgeOrder.sort(
      (a, b) =>
        a.edge.from.localeCompare(b.edge.from) ||
        a.edge.to.localeCompare(b.edge.to) ||
        (a.edge.label ?? "").localeCompare(b.edge.label ?? "") ||
        a.index - b.index,
    );
  if (data.kind === "dfd") {
    const isStoreFlow = (edge: (typeof edgeOrder)[number]["edge"]) =>
      nodeMap.get(edge.from)?.type === "dfd-store" ||
      nodeMap.get(edge.to)?.type === "dfd-store";
    // Reserve paired store ports before routing longer, unpaired flows.
    const paired = (edge: (typeof edgeOrder)[number]["edge"]) =>
      isStoreFlow(edge) &&
      data.edges.some(
        (other) => other.from === edge.to && other.to === edge.from,
      );
    edgeOrder.sort(
      (a, b) =>
        Number(isStoreFlow(a.edge)) - Number(isStoreFlow(b.edge)) ||
        Number(paired(b.edge)) - Number(paired(a.edge)) ||
        a.index - b.index,
    );
  }
  const plans = planPorts(data, positions, direction);
  const paths = new Map<PositionedEdge, ReturnType<typeof sampledPath>>();
  const measured = new Map<PositionedEdge, ReturnType<typeof labelSize>>();
  if (data.kind !== "usecase" && data.kind !== "dfd") {
    const priority = (edge: DiagramData["edges"][number]) => {
      const a = center(positions.get(edge.from)!);
      const b = center(positions.get(edge.to)!);
      const domains = Number(!!edge.startLabel) + Number(!!edge.endLabel);
      const distance = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
      return distance - domains * 100000;
    };
    edgeOrder.sort(
      (a, b) =>
        priority(a.edge) - priority(b.edge) ||
        a.edge.from.localeCompare(b.edge.from) ||
        a.edge.to.localeCompare(b.edge.to) ||
        (a.edge.label ?? "").localeCompare(b.edge.label ?? ""),
    );
  }
  const originalOrder = new Map<PositionedEdge, number>();
  function connect(index: number, routed: PositionedEdge[], repair = false) {
    const originalEdge = data.edges[index];
    const edge =
      data.kind === "usecase"
        ? normalizeUseCaseEdge(
            originalEdge,
            nodeMap.get(originalEdge.from),
            nodeMap.get(originalEdge.to),
          )
        : data.kind === "activity" && activityDecisionText(originalEdge.label)
          ? { ...originalEdge, label: activityDecisionText(originalEdge.label) }
          : originalEdge;
    const source = positions.get(edge.from)!,
      target = positions.get(edge.to)!;
    const contained = (node: Bounds, b: Bounds) =>
      node.x >= b.x &&
      node.y >= b.y &&
      node.x + node.width <= b.x + b.width &&
      node.y + node.height <= b.y + b.height;
    const boundaries: Bounds[] = [];
    const obstacles: Bounds[] = block.nodes.filter(
      (node) =>
        node !== source &&
        node !== target &&
        !contained(node, source) &&
        !contained(node, target),
    );
    for (const [i, header] of headers.entries()) {
      const group = block.groups[i];
      if (group === source || group === target) continue;
      if (
        data.kind === "deployment" &&
        (contained(source, group) || contained(target, group))
      ) {
        boundaries.push(group);
      }
      if (
        data.kind === "deployment" &&
        !contained(source, group) &&
        !contained(target, group) &&
        !contained(group, source) &&
        !contained(group, target)
      ) {
        obstacles.push(group);
      } else if (!contained(group, source) && !contained(group, target))
        obstacles.push(header);
    }
    const plan = plans.get(originalEdge);
    const localDirection = plan?.direction ?? direction;
    let result: PositionedEdge;
    if (data.kind === "usecase") {
      result =
        actorRoutes?.get(originalEdge) ??
        straightUseCaseEdge(edge, source, target, obstacles, routed);
    } else {
      const smooth =
        !repair && (data.kind === "flowchart" || !data.kind)
          ? smoothForwardEdge(
              edge,
              source,
              target,
              obstacles,
              localDirection,
              routed,
              paths,
              plan,
            )
          : undefined;
      result =
        dataFlowBlock?.routes.get(originalEdge) ??
        smooth ??
        routeEdge(edge, source, target, {
          obstacles,
          direction: localDirection,
          routed: dataFlowBlock
            ? [
                ...dataFlowBlock.routes.values(),
                ...routed.filter((r) => !dataFlowBlock.routes.has(r.edge)),
              ]
            : routed,
          index,
          metrics,
          plain:
            usesPlainRelationshipLabels(data.kind) &&
            !(data.kind === "activity" && activityDecisionText(edge.label)),
          dataFlows: data.kind === "dfd" ? data.edges : undefined,
          plan,
          paths,
          labelExtents: measured,
          boundaries,
        });
    }
    const { startInset, endInset } = markerInsets(result, positions);
    const shaft = shaftGeometry(result, startInset, endInset);
    const path = sampledPath(
      shaft,
      data.kind !== "dfd" && data.kind !== "usecase",
    );
    return { result, path };
  }
  for (const { index } of edgeOrder) {
    const { result, path } = connect(index, edges);
    const edge = result.edge;
    paths.set(result, path);
    if (edge.label) {
      const plain =
        usesPlainRelationshipLabels(data.kind) &&
        !(data.kind === "activity" && activityDecisionText(edge.label));
      measured.set(result, labelSize(edge.label, metrics, plain));
    }
    edges.push(result);
    originalOrder.set(result, index);
  }
  // Earlier routes cannot see later traffic. Give the busiest paths a
  // bounded second chance, with the rest of the drawing held fixed.
  if (data.kind !== "usecase" && !dataFlowBlock && edges.length <= 100) {
    const intersections = (path: Point[], others: PositionedEdge[]) =>
      others.reduce(
        (total, other) => total + pathCrossings(path, paths.get(other)!),
        0,
      );
    const conflicts = edges.map((_, index) => ({ index, count: 0 }));
    for (let i = 0; i < edges.length; i++) {
      // Cubics were tested against every earlier route before acceptance.
      if (edges[i].curve) continue;
      for (let j = 0; j < i; j++) {
        const count = pathCrossings(paths.get(edges[i])!, paths.get(edges[j])!);
        conflicts[i].count += count;
        conflicts[j].count += count;
      }
    }
    conflicts.sort((a, b) => b.count - a.count);
    for (const { index, count } of conflicts.slice(0, 6)) {
      if (!count) break;
      const prior = edges[index];
      const others = edges.filter((edge) => edge !== prior);
      const before = intersections(paths.get(prior)!, others);
      if (!before) continue;
      const order = originalOrder.get(prior)!;
      const { result, path } = connect(order, others, true);
      if (intersections(path, others) >= before) continue;
      edges[index] = result;
      paths.delete(prior);
      paths.set(result, path);
      const size = measured.get(prior);
      if (size) {
        measured.delete(prior);
        measured.set(result, size);
      }
      originalOrder.set(result, order);
    }
  }
  if (data.kind === "usecase") {
    headers = placeUseCaseHeadings(block.groups, edges, metrics);
  }
  // A connector may cross an enclosure, but its label must stay on one
  // side of the border and outside the full height of the header band.
  const labelObstacles: Bounds[] = [...block.nodes, ...headers];
  if (data.kind === "deployment") {
    for (const [index, group] of block.groups.entries()) {
      const { x, y, width, height } = group;
      labelObstacles.push(
        { x, y, width, height: headers[index].height },
        { x, y, width: 1, height },
        { x: x + width - 12, y, width: 12, height },
        { x, y: y + height - 1, width, height: 1 },
      );
    }
  }
  const labelOrder =
    data.kind === "usecase"
      ? [...edges].sort((a, b) => {
          const length = (edge: PositionedEdge) =>
            Math.hypot(
              edge.points.at(-1)!.x - edge.points[0].x,
              edge.points.at(-1)!.y - edge.points[0].y,
            );
          return length(a) - length(b);
        })
      : edges;
  for (const edge of edges) {
    edge.startLabel = placeMultiplicity(
      edge,
      false,
      labelObstacles,
      edges,
      labels,
      metrics,
      usesPlainRelationshipLabels(data.kind),
      paths,
    );
    if (edge.startLabel) labels.push(edge.startLabel);
    edge.endLabel = placeMultiplicity(
      edge,
      true,
      labelObstacles,
      edges,
      labels,
      metrics,
      usesPlainRelationshipLabels(data.kind),
      paths,
    );
    if (edge.endLabel) labels.push(edge.endLabel);
  }
  for (const edge of labelOrder) {
    edge.label = placeEdgeLabel(
      edge,
      labelObstacles,
      edges.filter((other) => other !== edge),
      labels,
      metrics,
      data.kind === "usecase",
      usesPlainRelationshipLabels(data.kind) &&
        !(data.kind === "activity" && activityDecisionText(edge.edge.label)),
      data.kind === "dfd",
      paths,
    );
    if (edge.label) labels.push(edge.label);
  }
  edges.sort((a, b) => originalOrder.get(a)! - originalOrder.get(b)!);
  const bounds = [
    ...block.nodes,
    ...block.groups,
    ...labels.map((label) => {
      const radians = ((label.angle ?? 0) * Math.PI) / 180;
      const width =
        Math.abs(Math.cos(radians)) * label.width +
        Math.abs(Math.sin(radians)) * label.height;
      const height =
        Math.abs(Math.sin(radians)) * label.width +
        Math.abs(Math.cos(radians)) * label.height;
      return {
        x: label.x + (label.width - width) / 2,
        y: label.y + (label.height - height) / 2,
        width,
        height,
      };
    }),
    ...edges.flatMap((edge) =>
      [...edge.points, ...(edge.curve ?? [])].map((p) => ({
        ...p,
        width: 0,
        height: 0,
      })),
    ),
  ];
  const minX = Math.min(0, ...bounds.map((b) => b.x)) - 24,
    minY = Math.min(0, ...bounds.map((b) => b.y)) - 24;
  const maxX = Math.max(block.width, ...bounds.map((b) => b.x + b.width)) + 24,
    maxY = Math.max(block.height, ...bounds.map((b) => b.y + b.height)) + 24;
  shift(block, -minX, -minY);
  for (const edge of edges) {
    for (const point of [...edge.points, ...(edge.curve ?? [])]) {
      point.x -= minX;
      point.y -= minY;
    }
    for (const label of [edge.label, edge.startLabel, edge.endLabel])
      if (label) {
        label.x -= minX;
        label.y -= minY;
      }
  }
  return {
    nodes: block.nodes,
    groups: block.groups,
    edges,
    width: maxX - minX,
    height: maxY - minY,
  };
}
