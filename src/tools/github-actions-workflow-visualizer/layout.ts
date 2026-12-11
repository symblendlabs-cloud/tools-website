import type { Graph, GraphEdge, GraphNode } from "./types";
import type { BuildResult } from "./types";
import { computeLayers } from "./build-graph";

const NODE_W = 200;
const NODE_H = 56;
const H_GAP = 80;
const V_GAP = 40;
const PADDING = 24;

export function layoutGraph(build: BuildResult): Graph {
  const ids = build.nodes.map((n) => n.id);
  const layers = computeLayers(build.edges, ids);

  const byLayer = new Map<number, string[]>();
  for (const id of ids) {
    const l = layers.get(id) ?? 0;
    if (!byLayer.has(l)) byLayer.set(l, []);
    byLayer.get(l)!.push(id);
  }
  for (const arr of byLayer.values()) arr.sort();

  const layerKeys = [...byLayer.keys()].sort((a, b) => a - b);
  const maxRows = Math.max(1, ...layerKeys.map((k) => byLayer.get(k)!.length));

  const pos = new Map<string, { x: number; y: number }>();
  layerKeys.forEach((lk, col) => {
    const arr = byLayer.get(lk)!;
    const colHeight = arr.length * NODE_H + (arr.length - 1) * V_GAP;
    const totalHeight = maxRows * NODE_H + (maxRows - 1) * V_GAP;
    const offsetY = PADDING + (totalHeight - colHeight) / 2;
    arr.forEach((id, row) => {
      const x = PADDING + col * (NODE_W + H_GAP);
      const y = offsetY + row * (NODE_H + V_GAP);
      pos.set(id, { x, y });
    });
  });

  const nodes: GraphNode[] = build.nodes.map((n) => {
    const p = pos.get(n.id) ?? { x: PADDING, y: PADDING };
    return {
      id: n.id,
      label: n.label,
      layer: layers.get(n.id) ?? 0,
      x: p.x,
      y: p.y,
      width: NODE_W,
      height: NODE_H,
      job: n.job,
    };
  });

  const edges: GraphEdge[] = build.edges
    .map((e) => {
      const a = pos.get(e.from);
      const b = pos.get(e.to);
      if (!a || !b) return null;
      const x1 = a.x + NODE_W;
      const y1 = a.y + NODE_H / 2;
      const x2 = b.x;
      const y2 = b.y + NODE_H / 2;
      const midX = (x1 + x2) / 2;
      return {
        from: e.from,
        to: e.to,
        points: [
          { x: x1, y: y1 },
          { x: midX, y: y1 },
          { x: midX, y: y2 },
          { x: x2, y: y2 },
        ],
      };
    })
    .filter((e): e is GraphEdge => e !== null);

  const width = PADDING * 2 + Math.max(1, layerKeys.length) * NODE_W + Math.max(0, layerKeys.length - 1) * H_GAP;
  const height = PADDING * 2 + maxRows * NODE_H + Math.max(0, maxRows - 1) * V_GAP;

  return { nodes, edges, width, height };
}