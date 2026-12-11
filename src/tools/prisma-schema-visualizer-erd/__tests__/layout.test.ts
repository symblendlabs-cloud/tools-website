import { describe, expect, it } from "vitest";
import { layoutGraph } from "../layout";
import type { ModelDef, Relation } from "../types";

function model(name: string, fieldCount: number): ModelDef {
  const fields = Array.from({ length: fieldCount }, (_, i) => ({
    name: `f${i}`,
    type: "Int",
    isList: false,
    isOptional: false,
    isId: i === 0,
    isUnique: false,
    isUpdatedAt: false,
    defaultRaw: null,
    relationName: null,
    relationFields: [],
    relationReferences: [],
    raw: `f${i} Int`,
  }));
  return {
    name,
    dbName: null,
    fields,
    compoundIds: [],
    compoundUniques: [],
    indexes: [],
  };
}

const REL: Relation = {
  fromModel: "Post",
  fromField: "author",
  toModel: "User",
  label: "author",
  isList: false,
  isOptional: false,
  isSelf: false,
  relationName: null,
};

describe("layoutGraph", () => {
  it("creates one node per model with deterministic positions", () => {
    const models = [model("User", 3), model("Post", 4)];
    const g1 = layoutGraph(models, [REL]);
    const g2 = layoutGraph(models, [REL]);
    expect(g1.nodes).toHaveLength(2);
    const n1 = g1.nodes[0];
    const n2 = g2.nodes[0];
    expect(n1).toBeDefined();
    expect(n2).toBeDefined();
    if (n1 && n2) {
      expect(n1.x).toBe(n2.x);
      expect(n1.y).toBe(n2.y);
    }
    expect(g1.width).toBeGreaterThan(0);
    expect(g1.height).toBeGreaterThan(0);
  });

  it("creates an edge for a relation", () => {
    const g = layoutGraph([model("User", 2), model("Post", 2)], [REL]);
    expect(g.edges).toHaveLength(1);
    const e = g.edges[0];
    expect(e).toBeDefined();
    if (e) expect(e.points.length).toBeGreaterThanOrEqual(2);
  });

  it("handles self relations with a loop", () => {
    const selfRel: Relation = {
      fromModel: "Node",
      fromField: "parent",
      toModel: "Node",
      label: "parent",
      isList: false,
      isOptional: true,
      isSelf: true,
      relationName: null,
    };
    const g = layoutGraph([model("Node", 3)], [selfRel]);
    expect(g.edges).toHaveLength(1);
    const e = g.edges[0];
    expect(e).toBeDefined();
    if (e) expect(e.isSelf).toBe(true);
  });

  it("skips edges whose target model is absent", () => {
    const g = layoutGraph([model("User", 1)], [REL]);
    expect(g.edges).toHaveLength(0);
  });
});