export type DiagnosticSeverity = "error" | "warning";

export interface Diagnostic {
  severity: DiagnosticSeverity;
  code: string;
  message: string;
  line?: number;
  column?: number;
}

export type TokenType =
  | "identifier"
  | "string"
  | "number"
  | "boolean"
  | "null"
  | "punct"
  | "newline"
  | "eof";

export interface Token {
  type: TokenType;
  value: string;
  line: number;
  column: number;
}

export type ValueKind = "string" | "number" | "boolean" | "null" | "list" | "map" | "reference";

export interface StringValue {
  kind: "string";
  value: string;
}

export interface NumberValue {
  kind: "number";
  value: number;
}

export interface BooleanValue {
  kind: "boolean";
  value: boolean;
}

export interface NullValue {
  kind: "null";
}

export interface ListValue {
  kind: "list";
  items: HclValue[];
}

export interface MapValue {
  kind: "map";
  entries: MapEntry[];
}

export interface MapEntry {
  key: string;
  value: HclValue;
}

export interface ReferenceValue {
  kind: "reference";
  text: string;
}

export type HclValue =
  | StringValue
  | NumberValue
  | BooleanValue
  | NullValue
  | ListValue
  | MapValue
  | ReferenceValue;

export interface Attribute {
  name: string;
  value: HclValue;
  line: number;
  column: number;
}

export interface Block {
  type: string;
  labels: string[];
  attributes: Attribute[];
  blocks: Block[];
  line: number;
  column: number;
}

export interface ParseResult {
  blocks: Block[];
  diagnostics: Diagnostic[];
}