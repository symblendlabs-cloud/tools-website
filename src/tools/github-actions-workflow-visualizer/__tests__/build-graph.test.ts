import { describe, it, expect } from "vitest";
import { buildGraph, computeLayers } from "../build-graph";
import { parseWorkflow } from "../parse-workflow";

function wf(src: string) {
  const r = parseWorkflow(src);
  if (!r.ok || !r.workflow) throw new Error("parse failed");
  return r.workflow;
}

describe("buildGraph", () => {
  it("builds edges from needs", () => {
    const w = wf([
      "on: push",
      "jobs:",
      "  a:",
      "    runs-on: ubuntu-latest",
      "    steps: [{run: echo}]",
      "  b:",
      "    needs: a",
      "    runs-on: ubuntu-latest",
      "    steps: [{run: echo}]",
    ].join("\n"));
    const g = buildGraph(w);
    expect(g.nodes).toHaveLength(2);
    expect(g.edges).toEqual([{ from: "a", to: "b" }]);
  });

  it("warns on missing needs target", () => {
    const w = wf([
      "on: push",
      "jobs:",
      "  b:",
      "    needs: nope",
      "    runs-on: ubuntu-latest",
      "    steps: [{run: echo}]",
    ].join("\n"));
    const g = buildGraph(w);
    expect(g.edges).toHaveLength(0);
    expect(g.diagnostics.some((d) => d.code === "needs-missing")).toBe(true);
  });

  it("detects cycles", () => {
    const w = wf([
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
    ].join("\n"));
    const g = buildGraph(w);
    expect(g.diagnostics.some((d) => d.code === "needs-cycle")).toBe(true);
  });

  it("warns on too many jobs", () => {
    const lines = ["on: push", "jobs:"];
    for (let i = 0; i < 501; i++) {
      lines.push(`  j${i}:`);
      lines.push("    runs-on: ubuntu-latest");
      lines.push("    steps: [{run: echo}]");
    }
    const g = buildGraph(wf(lines.join("\n")));
    expect(g.diagnostics.some((d) => d.code === "too-many-jobs")).toBe(true);
  });
});

describe("computeLayers", () => {
  it("assigns layered depth", () => {
    const layers = computeLayers(
      [
        { from: "a", to: "b" },
        { from: "b", to: "c" },
      ],
      ["a", "b", "c"],
    );
    expect(layers.get("a")).toBe(0);
    expect(layers.get("b")).toBe(1);
    expect(layers.get("c")).toBe(2);
  });

  it("handles cycles without infinite loop", () => {
    const layers = computeLayers(
      [
        { from: "a", to: "b" },
        { from: "b", to: "a" },
      ],
      ["a", "b"],
    );
    expect(layers.size).toBe(2);
  });
});