import { describe, expect, it } from "vitest";
import { parseSchema } from "../parser";

describe("parseSchema", () => {
  it("returns empty-input warning for blank input", () => {
    const { schema, diagnostics } = parseSchema("   \n  ");
    expect(schema.types).toEqual([]);
    expect(diagnostics.some((d) => d.code === "empty-input")).toBe(true);
  });

  it("strips BOM", () => {
    const { schema } = parseSchema("\uFEFFnamespace test;");
    expect(schema.namespaces).toEqual([["test"]]);
  });

  it("parses namespace and table with scalar fields", () => {
    const src = [
      "namespace MyGame.Sample;",
      "table Monster {",
      "  hp: short = 100;",
      "  name: string;",
      "  mana: byte = 150;",
      "}",
      "root_type Monster;",
    ].join("\n");
    const { schema, diagnostics } = parseSchema(src);
    expect(diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    expect(schema.namespaces).toEqual([["MyGame", "Sample"]]);
    const table = schema.types.find((t) => t.name === "Monster");
    expect(table?.kind).toBe("table");
    if (table && table.kind === "table") {
      expect(table.fields.map((f) => f.name)).toEqual(["hp", "name", "mana"]);
      expect(table.fields[0]!.default).toBe("100");
    }
    expect(schema.rootType?.name).toBe("Monster");
  });

  it("parses nested tables, vectors, and refs", () => {
    const src = [
      "table Vec3 { x: float; y: float; z: float; }",
      "table Inventory { items: [string]; slots: [Vec3]; }",
      "root_type Inventory;",
    ].join("\n");
    const { schema } = parseSchema(src);
    const inv = schema.types.find((t) => t.name === "Inventory");
    expect(inv).toBeDefined();
    if (inv && inv.kind === "table") {
      const items = inv.fields.find((f) => f.name === "items");
      expect(items?.type.kind).toBe("vector");
      const slots = inv.fields.find((f) => f.name === "slots");
      expect(slots?.type.kind).toBe("vector");
    }
  });

  it("parses enums and unions", () => {
    const src = [
      "enum Color: byte { Red = 0, Green, Blue }",
      "table Weapon { name: string; damage: short; }",
      "table Shield { armor: short; }",
      "union Equipment { Weapon, Shield }",
      "table Hero { equip: Equipment; }",
      "root_type Hero;",
    ].join("\n");
    const { schema } = parseSchema(src);
    const color = schema.types.find((t) => t.name === "Color");
    expect(color?.kind).toBe("enum");
    const equip = schema.types.find((t) => t.name === "Equipment");
    expect(equip?.kind).toBe("union");
    if (equip && equip.kind === "union") {
      expect(equip.members.map((m) => m.name)).toEqual(["Weapon", "Shield"]);
    }
  });

  it("handles comments and attributes", () => {
    const src = [
      "// line comment",
      "/* block",
      "   comment */",
      "attribute \"priority\";",
      "table T { a: int (required); b: string (deprecated, priority: \"high\"); }",
    ].join("\n");
    const { schema } = parseSchema(src);
    expect(schema.attributes).toEqual(["priority"]);
    const t = schema.types.find((x) => x.name === "T");
    if (t && t.kind === "table") {
      expect(t.fields[0]!.attributes[0]!.name).toBe("required");
      expect(t.fields[1]!.attributes.map((a) => a.name)).toEqual([
        "deprecated",
        "priority",
      ]);
    }
  });

  it("flags unterminated block", () => {
    const { diagnostics } = parseSchema("table T { a: int; ");
    expect(diagnostics.some((d) => d.code === "unterminated-block")).toBe(true);
  });

  it("records includes as unresolved warnings", () => {
    const { diagnostics } = parseSchema('include "other.fbs";\ntable T {}');
    expect(diagnostics.some((d) => d.code === "unresolved-include")).toBe(true);
  });

  it("rejects oversized input", () => {
    const big = "// " + "x".repeat(2 * 1024 * 1024 + 1);
    const { diagnostics } = parseSchema(big);
    expect(diagnostics.some((d) => d.code === "size-limit" && d.severity === "error")).toBe(true);
  });

  it("warns on unsupported constructs", () => {
    const { diagnostics } = parseSchema("rpc_service Foo { Bar(Baz): Qux; }");
    expect(diagnostics.some((d) => d.code === "unsupported-construct")).toBe(true);
  });
});