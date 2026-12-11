import { describe, expect, it } from "vitest";
import { parse } from "../parser";
import { hasErrors, validateBlocks } from "../validators";

describe("validateBlocks", () => {
  it("flags unknown top-level blocks as warnings", () => {
    const { blocks, diagnostics } = parse("foo {\n  a = 1\n}");
    const result = validateBlocks(blocks, diagnostics);
    expect(result.some((d) => d.code === "hcl.validate.unknown-block" && d.severity === "warning")).toBe(true);
  });

  it("flags missing labels for labeled blocks", () => {
    const { blocks, diagnostics } = parse("resource {\n  a = 1\n}");
    const result = validateBlocks(blocks, diagnostics);
    expect(result.some((d) => d.code === "hcl.validate.missing-labels")).toBe(true);
  });

  it("flags duplicate attributes", () => {
    const { blocks, diagnostics } = parse('resource "a" "b" {\n  x = 1\n  x = 2\n}');
    const result = validateBlocks(blocks, diagnostics);
    expect(result.some((d) => d.code === "hcl.validate.duplicate-attribute")).toBe(true);
    expect(hasErrors(result)).toBe(true);
  });

  it("flags duplicate blocks with the same labels", () => {
    const { blocks, diagnostics } = parse(
      'resource "a" "b" {\n  x = 1\n}\nresource "a" "b" {\n  x = 2\n}',
    );
    const result = validateBlocks(blocks, diagnostics);
    expect(result.some((d) => d.code === "hcl.validate.duplicate-block")).toBe(true);
  });

  it("passes a valid resource with no diagnostics", () => {
    const { blocks, diagnostics } = parse('resource "aws_instance" "web" {\n  ami = "ami-1"\n}');
    const result = validateBlocks(blocks, diagnostics);
    expect(hasErrors(result)).toBe(false);
  });

  it("treats empty input as valid", () => {
    const { blocks, diagnostics } = parse("");
    const result = validateBlocks(blocks, diagnostics);
    expect(hasErrors(result)).toBe(false);
  });
});