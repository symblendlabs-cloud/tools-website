import type { Graph, GraphEdge, GraphNode, ModelDef, Relation } from "./types";

const NODE_WIDTH = 200;
const NODE_HEIGHT = 84;
const COL_GAP = 60;
const ROW_GAP = 48;
const PADDING = 24;

function nodeHeight(model: ModelDef): number {
  return NODE_HEIGHT;
}

export function layoutGraph(models: ModelDef[], relations: Relation[]): Graph {
  const nodes: GraphNode[] = [];
  const count = models.length;
  const perRow = Math.max(1, Math.ceil(Math.sqrt(count)));

  models.forEach((model, i) => {
    const col = i % perRow;
    const row = Math.floor(i / perRow);
    const h = nodeHeight(model);
    const x = PADDING + col * (NODE_WIDTH + COL_GAP);
    const y = PADDING + row * (NODE_HEIGHT + ROW_GAP);
    nodes.push({
      id: model.name,
      label: model.name,
      x,
      y,
      width: NODE_WIDTH,
      height: h,
      fieldCount: model.fields.length,
      model,
    });
  });

  const byId = new Map<string, GraphNode>(nodes.map((n) => [n.id, n]));

  const edges: GraphEdge[] = [];
  for (const rel of relations) {
    const from = byId.get(rel.fromModel);
    const to = byId.get(rel.toModel);
    if (!from || !to) continue;

    if (rel.isSelf) {
      const cx = from.x + from.width;
      const cy = from.y + from.height / 2;
      edges.push({
        from: from.id,
        to: to.id,
        label: rel.label,
        isSelf: true,
        points: [
          { x: cx, y: cy - 12 },
          { x: cx + 32, y: cy - 12 },
          { x: cx + 32, y: cy + 12 },
          { x: cx, y: cy + 12 },
        ],
      });
      continue;
    }

    const fx = from.x + from.width / 2;
    const fy = from.y + from.height;
    const tx = to.x + to.width / 2;
    const ty = to.y;
    const midY = (fy + ty) / 2;
    edges.push({
      from: from.id,
      to: to.id,
      label: rel.label,
      isSelf: false,
      points: [
        { x: fx, y: fy },
        { x: fx, y: midY },
        { x: tx, y: midY },
        { x: tx, y: ty },
      ],
    });
  }

  const maxX = nodes.reduce((m, n) => Math.max(m, n.x + n.width), 0);
  const maxY = nodes.reduce((m, n) => Math.max(m, n.y + n.height), 0);

  return {
    nodes,
    edges,
    width: maxX + PADDING,
    height: maxY + PADDING,
  };
}