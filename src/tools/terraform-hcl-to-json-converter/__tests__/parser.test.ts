import { describe, expect, it } from "vitest";
import { parse } from "../parser";
import type { Attribute, Block, HclValue } from "../types";

function firstBlock(blocks: Block[]): Block {
  const b = blocks[0];
  if (b === undefined) throw new Error("expected a block");
  return b;
}

function firstAttribute(block: Block): Attribute {
  const a = block.attributes[0];
  if (a === undefined) throw new Error("expected an attribute");
  return a;
}

function attributeValue(blocks: Block[]): HclValue {
  return firstAttribute(firstBlock(blocks)).value;
}

describe("parse", () => {
  it("parses a simple resource block", () => {
    const { blocks, diagnostics } = parse(
      'resource "aws_instance" "web" {\n  ami = "ami-123"\n  count = 2\n}',
    );
    expect(diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);
    expect(blocks).toHaveLength(1);
    expect(firstBlock(blocks).type).toBe("resource");
    expect(firstBlock(blocks).labels).toEqual(["aws_instance", "web"]);
    expect(firstBlock(blocks).attributes.map((a) => a.name)).toEqual(["ami", "count"]);
  });

  it("parses nested blocks", () => {
    const { blocks } = parse(
      'resource "aws_sg" "main" {\n  ingress {\n    from_port = 80\n  }\n}',
    );
    expect(firstBlock(blocks).blocks).toHaveLength(1);
    const child = firstBlock(firstBlock(blocks).blocks);
    expect(child.type).toBe("ingress");
    expect(firstAttribute(child).name).toBe("from_port");
  });

  it("parses lists", () => {
    const { blocks } = parse('a = ["x", "y", 3]');
    const value = attributeValue(blocks);
    expect(value.kind).toBe("list");
    if (value.kind === "list") {
      expect(value.items).toHaveLength(3);
    }
  });

  it("parses maps", () => {
    const { blocks } = parse('a = { x = 1, y = "z" }');
    const value = attributeValue(blocks);
    expect(value.kind).toBe("map");
    if (value.kind === "map") {
      expect(value.entries.map((e) => e.key)).toEqual(["x", "y"]);
    }
  });

  it("treats interpolation strings as literals", () => {
    const { blocks } = parse('name = "${var.env}-web"');
    const value = attributeValue(blocks);
    expect(value.kind).toBe("string");
    if (value.kind === "string") {
      expect(value.value).toBe("${var.env}-web");
    }
  });

  it("captures references", () => {
    const { blocks } = parse("id = aws_instance.web.id");
    const value = attributeValue(blocks);
    expect(value.kind).toBe("reference");
    if (value.kind === "reference") {
      expect(value.text).toBe("aws_instance.web.id");
    }
  });

  it("reports missing equals", () => {
    const { diagnostics } = parse("a 1");
    expect(diagnostics.some((d) => d.code === "hcl.parse.attribute-equals")).toBe(true);
  });

  it("reports unterminated blocks", () => {
    const { diagnostics } = parse('resource "a" "b" {\n  x = 1\n');
    expect(diagnostics.some((d) => d.code === "hcl.parse.block-unterminated")).toBe(true);
  });

  it("returns no blocks for empty input", () => {
    const { blocks, diagnostics } = parse("");
    expect(blocks).toHaveLength(0);
    expect(diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);
  });
});