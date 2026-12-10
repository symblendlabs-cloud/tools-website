import { describe, expect, it } from "vitest";
import { parseSchema } from "../parser";
import { hasErrors, validateSchema } from "../validators";

function validate(src: string) {
  const { schema, diagnostics } = parseSchema(src);
  return validateSchema(schema, diagnostics);
}

describe("validateSchema", () => {
  it("reports unknown field type as error", () => {
    const diags = validate("table T { a: Missing; }");
    const unknown = diags.find((d) => d.code === "unknown-type");
    expect(unknown?.severity).toBe("error");
    expect(hasErrors(diags)).toBe(true);
  });

  it("reports unknown union member as error", () => {
    const diags = validate("union U { Foo, Bar }");
    const unknown = diags.filter((d) => d.code === "unknown-type");
    expect(unknown.length).toBeGreaterThanOrEqual(2);
    expect(hasErrors(diags)).toBe(true);
  });

  it("warns on duplicate field name", () => {
    const diags = validate("table T { a: int; a: int; }");
    expect(diags.some((d) => d.code === "duplicate-name" && d.severity === "warning")).toBe(true);
    expect(hasErrors(diags)).toBe(false);
  });

  it("warns on duplicate type name", () => {
    const diags = validate(
      ["table T { a: int; }", "table T { b: int; }"].join("\n"),
    );
    expect(diags.some((d) => d.code === "duplicate-name")).toBe(true);
  });

  it("flags unknown attribute", () => {
    const diags = validate("table T { a: int (weird); }");
    expect(diags.some((d) => d.code === "bad-attribute")).toBe(true);
  });

  it("flags bad id attribute value", () => {
    const diags = validate('table T { a: int (id: "abc"); }');
    expect(diags.some((d) => d.code === "bad-attribute")).toBe(true);
  });

  it("warns on missing root_type", () => {
    const diags = validate("table T { a: int; }");
    expect(diags.some((d) => d.code === "missing-root-type")).toBe(true);
  });

  it("errors on root_type referring to unknown type", () => {
    const diags = validate("table T { a: int; }\nroot_type Zzz;");
    const err = diags.find(
      (d) => d.code === "unknown-type" && d.severity === "error",
    );
    expect(err).toBeDefined();
  });

  it("has no errors for valid schema", () => {
    const diags = validate(
      ["table T { a: int; b: string; }", "root_type T;"].join("\n"),
    );
    expect(hasErrors(diags)).toBe(false);
  });

  it("warns on duplicate enum member", () => {
    const diags = validate("enum E: byte { A = 0, A = 1 }");
    expect(diags.some((d) => d.code === "duplicate-name")).toBe(true);
  });
});