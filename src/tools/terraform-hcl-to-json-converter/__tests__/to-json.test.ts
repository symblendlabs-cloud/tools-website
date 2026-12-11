import { describe, expect, it } from "vitest";
import { parse } from "../parser";
import { astToJson, toJsonText, valueToJson } from "../to-json";
import type { HclValue } from "../types";

describe("valueToJson", () => {
  it("maps primitives", () => {
    expect(valueToJson({ kind: "string", value: "x" })).toBe("x");
    expect(valueToJson({ kind: "number", value: 3 })).toBe(3);
    expect(valueToJson({ kind: "boolean", value: true })).toBe(true);
    expect(valueToJson({ kind: "null" })).toBeNull();
  });

  it("maps references to interpolation strings", () => {
    const value: HclValue = { kind: "reference", text: "var.env" };
    expect(valueToJson(value)).toBe("${var.env}");
  });

  it("maps nested lists and maps", () => {
    const value: HclValue = {
      kind: "map",
      entries: [
        { key: "a", value: { kind: "list", items: [{ kind: "number", value: 1 }] } },
      ],
    };
    expect(valueToJson(value)).toEqual({ a: [1] });
  });
});

describe("astToJson", () => {
  it("keys resources by type and name", () => {
    const { blocks } = parse('resource "aws_instance" "web" {\n  ami = "ami-1"\n}');
    expect(astToJson(blocks)).toEqual({
      resource: { "aws_instance.web": { ami: "ami-1" } },
    });
  });

  it("groups multiple resources of the same type", () => {
    const { blocks } = parse(
      'resource "aws_instance" "a" {\n  ami = "1"\n}\nresource "aws_instance" "b" {\n  ami = "2"\n}',
    );
    const json = astToJson(blocks) as {
      resource: Record<string, unknown>;
    };
    expect(Object.keys(json.resource)).toEqual(["aws_instance.a", "aws_instance.b"]);
  });

  it("handles single-label blocks like variable", () => {
    const { blocks } = parse('variable "region" {\n  default = "us-east-1"\n}');
    expect(astToJson(blocks)).toEqual({
      variable: { region: { default: "us-east-1" } },
    });
  });

  it("handles unlabeled locals and terraform blocks", () => {
    const { blocks } = parse("locals {\n  a = 1\n}");
    expect(astToJson(blocks)).toEqual({ locals: { a: 1 } });
  });

  it("nests child blocks under their type", () => {
    const { blocks } = parse(
      'resource "aws_sg" "main" {\n  ingress {\n    from_port = 80\n  }\n}',
    );
    expect(astToJson(blocks)).toEqual({
      resource: {
        "aws_sg.main": { ingress: { from_port: 80 } },
      },
    });
  });

  it("produces stable pretty JSON text", () => {
    const { blocks } = parse('output "id" {\n  value = aws_instance.web.id\n}');
    const text = toJsonText(blocks);
    expect(JSON.parse(text)).toEqual({
      output: { id: { value: "${aws_instance.web.id}" } },
    });
  });
});