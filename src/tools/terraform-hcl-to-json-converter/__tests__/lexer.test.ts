import { describe, expect, it } from "vitest";
import { lex } from "../lexer";

function tokenValues(input: string): string[] {
  return lex(input)
    .tokens.filter((t) => t.type !== "newline" && t.type !== "eof")
    .map((t) => `${t.type}:${t.value}`);
}

describe("lex", () => {
  it("tokenizes a simple attribute", () => {
    expect(tokenValues('name = "web"')).toEqual([
      "identifier:name",
      "punct:=",
      "string:web",
    ]);
  });

  it("ignores line comments", () => {
    expect(tokenValues('a = 1 # comment\nb = 2')).toEqual([
      "identifier:a",
      "punct:=",
      "number:1",
      "identifier:b",
      "punct:=",
      "number:2",
    ]);
  });

  it("ignores block comments", () => {
    expect(tokenValues("a = 1 /* x */ b = 2")).toEqual([
      "identifier:a",
      "punct:=",
      "number:1",
      "identifier:b",
      "punct:=",
      "number:2",
    ]);
  });

  it("tokenizes booleans and null", () => {
    expect(tokenValues("a = true\nb = false\nc = null")).toEqual([
      "identifier:a",
      "punct:=",
      "boolean:true",
      "identifier:b",
      "punct:=",
      "boolean:false",
      "identifier:c",
      "punct:=",
      "null:null",
    ]);
  });

  it("tokenizes negative and decimal numbers", () => {
    expect(tokenValues("a = -3.5e2")).toEqual([
      "identifier:a",
      "punct:=",
      "number:-3.5e2",
    ]);
  });

  it("decodes string escapes", () => {
    expect(tokenValues('a = "x\\ny\\t\\"z"')).toEqual([
      "identifier:a",
      "punct:=",
      "string:x\ny\t\"z",
    ]);
  });

  it("reports unterminated strings", () => {
    const result = lex('a = "open');
    expect(result.diagnostics.some((d) => d.code === "hcl.lex.string-unterminated")).toBe(true);
  });

  it("reads heredocs", () => {
    const input = "a = <<EOF\nline1\nline2\nEOF\n";
    const values = tokenValues(input);
    expect(values).toContain("string:line1\nline2\n");
  });

  it("reports unterminated heredocs", () => {
    const result = lex("a = <<EOF\nline1\n");
    expect(result.diagnostics.some((d) => d.code === "hcl.lex.heredoc-unterminated")).toBe(true);
  });

  it("reports unexpected characters", () => {
    const result = lex("a = @");
    expect(result.diagnostics.some((d) => d.code === "hcl.lex.unexpected-char")).toBe(true);
  });
});