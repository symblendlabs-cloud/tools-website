import { describe, expect, it } from "vitest";
import { parseSchema } from "../parser";
import { generateJsonSample, generateJsonSchema } from "../generators";

function gen(src: string) {
  const { schema } = parseSchema(src);
  return {
    schema: generateJsonSchema(schema),
    sample: generateJsonSample(schema),
  };
}

describe("generateJsonSchema", () => {
  it("maps scalars to JSON Schema primitives", () => {
    const { schema } = gen(
      "table T { a: int; b: double; c: bool; d: string; }\nroot_type T;",
    );
    const t = schema.$defs["T"] as {
      properties: Record<string, { type: string }>;
    };
    expect(t.properties.a!.type).toBe("integer");
    expect(t.properties.b!.type).toBe("number");
    expect(t.properties.c!.type).toBe("boolean");
    expect(t.properties.d!.type).toBe("string");
    expect(schema.$ref).toBe("#/$defs/T");
  });

  it("emits $ref for named types", () => {
    const { schema } = gen(
      "table Inner { x: int; }\ntable Outer { inner: Inner; }\nroot_type Outer;",
    );
    const outer = schema.$defs["Outer"] as {
      properties: Record<string, { $ref: string }>;
    };
    expect(outer.properties.inner!.$ref).toBe("#/$defs/Inner");
  });

  it("emits array for vectors", () => {
    const { schema } = gen(
      "table T { items: [int]; }\nroot_type T;",
    );
    const t = schema.$defs["T"] as {
      properties: Record<string, { type: string; items: { type: string } }>;
    };
    expect(t.properties.items!.type).toBe("array");
    expect(t.properties.items!.items.type).toBe("integer");
  });

  it("emits enum as string enum node", () => {
    const { schema } = gen(
      "enum E: byte { A = 0, B = 1 }\ntable T { e: E; }\nroot_type T;",
    );
    const e = schema.$defs["E"] as { type: string; enum: string[] };
    expect(e.type).toBe("string");
    expect(e.enum).toEqual(["A", "B"]);
  });

  it("emits union as oneOf of $refs, filtering NONE", () => {
    const { schema } = gen(
      [
        "table A { x: int; }",
        "table B { y: int; }",
        "union U { NONE, A, B }",
        "table T { u: U; }",
        "root_type T;",
      ].join("\n"),
    );
    const u = schema.$defs["U"] as { oneOf: Array<{ $ref: string }> };
    expect(u.oneOf.map((o) => o.$ref)).toEqual(["#/$defs/A", "#/$defs/B"]);
  });

  it("includes required array only when marked", () => {
    const { schema } = gen(
      "table T { a: int (required); b: int; }\nroot_type T;",
    );
    const t = schema.$defs["T"] as {
      required?: string[];
      additionalProperties: boolean;
    };
    expect(t.required).toEqual(["a"]);
    expect(t.additionalProperties).toBe(false);
  });

  it("sets $schema draft 2020-12", () => {
    const { schema } = gen("table T { a: int; }\nroot_type T;");
    expect(schema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
  });

  it("handles namespace prefix in $defs key", () => {
    const { schema } = gen(
      "namespace My.NS;\ntable T { a: int; }\nroot_type T;",
    );
    expect(schema.$defs["My_NS_T"]).toBeDefined();
    expect(schema.$ref).toBe("#/$defs/My_NS_T");
  });
});

describe("generateJsonSample", () => {
  it("produces an object covering all fields", () => {
    const { sample } = gen(
      "table T { a: int; b: string; c: bool; }\nroot_type T;",
    );
    expect(sample).toEqual({ a: 0, b: "", c: true });
  });

  it("returns null when no types exist", () => {
    const { sample } = gen("namespace foo;");
    expect(sample).toBeNull();
  });

  it("handles self-referencing type without infinite recursion", () => {
    const { sample } = gen(
      "table Node { value: int; next: Node; }\nroot_type Node;",
    );
    expect(sample).not.toBeUndefined();
  });

  it("uses first enum member as sample value", () => {
    const { sample } = gen(
      "enum Color: byte { Red = 0, Green = 1 }\ntable T { c: Color; }\nroot_type T;",
    );
    expect(sample).toEqual({ c: "Red" });
  });
});