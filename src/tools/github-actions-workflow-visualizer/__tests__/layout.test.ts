import { describe, it, expect } from "vitest";
import { layoutGraph } from "../layout";
import { buildGraph } from "../build-graph";
import { parseWorkflow } from "../parse-workflow";

function build(src: string) {
  const r = parseWorkflow(src);
  if (!r.ok || !r.workflow) throw new Error("parse failed");
  return buildGraph(r.workflow);
}

describe("layoutGraph", () => {
  it("lays out a linear chain in increasing x", () => {
    const g = layoutGraph(
      build([
        "on: push",
        "jobs:",
        "  a:",
        "    runs-on: ubuntu-latest",
        "    steps: [{run: echo}]",
        "  b:",
        "    needs: a",
        "    runs-on: ubuntu-latest",
        "    steps: [{run: echo}]",
      ].join("\n")),
    );
    const a = g.nodes.find((n) => n.id === "a")!;
    const b = g.nodes.find((n) => n.id === "b")!;
    expect(b.x).toBeGreaterThan(a.x);
    expect(g.edges).toHaveLength(1);
  });

  it("produces finite coordinates and positive size", () => {
    const g = layoutGraph(
      build([
        "on: push",
        "jobs:",
        "  a:",
        "    runs-on: ubuntu-latest",
        "    steps: [{run: echo}]",
      ].join("\n")),
    );
    for (const n of g.nodes) {
      expect(Number.isFinite(n.x)).toBe(true);
      expect(Number.isFinite(n.y)).toBe(true);
    }
    expect(g.width).toBeGreaterThan(0);
    expect(g.height).toBeGreaterThan(0);
  });

  it("is deterministic for the same input", () => {
    const src = [
      "on: push",
      "jobs:",
      "  a:",
      "    runs-on: ubuntu-latest",
      "    steps: [{run: echo}]",
      "  b:",
      "    needs: a",
      "    runs-on: ubuntu-latest",
      "    steps: [{run: echo}]",
      "  c:",
      "    needs: a",
      "    runs-on: ubuntu-latest",
      "    steps: [{run: echo}]",
    ].join("\n");
    const g1 = layoutGraph(build(src));
    const g2 = layoutGraph(build(src));
    expect(g1.nodes.map((n) => [n.id, n.x, n.y])).toEqual(g2.nodes.map((n) => [n.id, n.x, n.y]));
  });

  it("handles cycles without throwing", () => {
    const g = layoutGraph(
      build([
        "on: push",
        "jobs:",
        "  a:",
        "    needs: b",
        "    runs-on: ubuntu-latest",
        "    steps: [{run: echo}]",
        "  b:",
        "    needs: a",
        "    runs-on: ubuntu-latest",
        "    steps: [{run: echo}]",
      ].join("\n")),
    );
    expect(g.nodes).toHaveLength(2);
    for (const n of g.nodes) expect(Number.isFinite(n.y)).toBe(true);
  });
});