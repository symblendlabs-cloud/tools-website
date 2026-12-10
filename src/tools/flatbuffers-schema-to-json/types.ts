export type DiagnosticSeverity = "error" | "warning";

export type DiagnosticCode =
  | "empty-input"
  | "unterminated-block"
  | "unknown-type"
  | "duplicate-name"
  | "bad-attribute"
  | "unresolved-include"
  | "missing-root-type"
  | "unsupported-construct"
  | "size-limit";

export interface Diagnostic {
  code: DiagnosticCode;
  severity: DiagnosticSeverity;
  message: string;
  line?: number;
  column?: number;
}

export type ScalarType =
  | "byte"
  | "ubyte"
  | "bool"
  | "short"
  | "ushort"
  | "int"
  | "uint"
  | "float"
  | "long"
  | "ulong"
  | "double"
  | "string";

export type FieldType =
  | { kind: "scalar"; scalar: ScalarType }
  | { kind: "named"; name: string; namespace?: string[] }
  | { kind: "vector"; element: FieldType }
  | { kind: "array"; element: FieldType; length: number };

export interface FieldAttribute {
  name: string;
  value?: string;
}

export interface Field {
  name: string;
  type: FieldType;
  attributes: FieldAttribute[];
  default?: string;
  line: number;
}

export interface TableDef {
  kind: "table";
  name: string;
  namespace?: string[];
  fields: Field[];
  attributes: FieldAttribute[];
  line: number;
}

export interface StructDef {
  kind: "struct";
  name: string;
  namespace?: string[];
  fields: Field[];
  attributes: FieldAttribute[];
  line: number;
}

export type EnumBaseType =
  | "byte"
  | "ubyte"
  | "short"
  | "ushort"
  | "int"
  | "uint"
  | "long"
  | "ulong";

export interface EnumMember {
  name: string;
  value?: number;
  line: number;
}

export interface EnumDef {
  kind: "enum";
  name: string;
  namespace?: string[];
  baseType?: EnumBaseType;
  bitFlags: boolean;
  members: EnumMember[];
  attributes: FieldAttribute[];
  line: number;
}

export interface UnionMember {
  name: string;
  line: number;
}

export interface UnionDef {
  kind: "union";
  name: string;
  namespace?: string[];
  members: UnionMember[];
  attributes: FieldAttribute[];
  line: number;
}

export type TypeDef = TableDef | StructDef | EnumDef | UnionDef;

export interface Schema {
  namespaces: string[][];
  includes: string[];
  attributes: string[];
  fileIdentifier?: string;
  fileExtension?: string;
  rootType?: { name: string; namespace?: string[] };
  types: TypeDef[];
}

export interface ParseResult {
  schema: Schema;
  diagnostics: Diagnostic[];
}

export type JsonSchemaNode =
  | { $ref: string }
  | {
      type: "object";
      properties: Record<string, JsonSchemaNode>;
      required?: string[];
      additionalProperties: false;
    }
  | { type: "array"; items: JsonSchemaNode }
  | { type: "integer" | "number" | "boolean" | "string" }
  | { type: "string"; enum: string[] }
  | { oneOf: JsonSchemaNode[] };

export interface JsonSchemaDoc {
  $schema: string;
  $id?: string;
  title?: string;
  $ref?: string;
  $defs: Record<string, JsonSchemaNode>;
}