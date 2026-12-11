export const SCALAR_TYPES: readonly string[] = [
  "String",
  "Int",
  "BigInt",
  "Float",
  "Decimal",
  "Boolean",
  "DateTime",
  "Json",
  "Bytes",
];

export type FieldKind = "scalar" | "enum" | "relation" | "unknown";

export interface Field {
  name: string;
  type: string;
  isList: boolean;
  isOptional: boolean;
  isId: boolean;
  isUnique: boolean;
  isUpdatedAt: boolean;
  defaultRaw: string | null;
  relationName: string | null;
  relationFields: string[];
  relationReferences: string[];
  raw: string;
}

export interface ModelDef {
  name: string;
  dbName: string | null;
  fields: Field[];
  compoundIds: string[][];
  compoundUniques: string[][];
  indexes: string[][];
}

export interface EnumDef {
  name: string;
  values: string[];
  dbName: string | null;
}

export interface DatasourceDef {
  name: string;
  provider: string | null;
  url: string | null;
}

export interface GeneratorDef {
  name: string;
  provider: string | null;
  output: string | null;
}

export interface Relation {
  fromModel: string;
  fromField: string;
  toModel: string;
  label: string;
  isList: boolean;
  isOptional: boolean;
  isSelf: boolean;
  relationName: string | null;
}

export type DiagnosticSeverity = "error" | "warning" | "info";

export interface Diagnostic {
  severity: DiagnosticSeverity;
  code: string;
  message: string;
  modelName?: string;
  fieldName?: string;
}

export interface ParseResult {
  ok: boolean;
  error: { message: string } | null;
  models: ModelDef[];
  enums: EnumDef[];
  datasources: DatasourceDef[];
  generators: GeneratorDef[];
  relations: Relation[];
  diagnostics: Diagnostic[];
}

export interface GraphNode {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fieldCount: number;
  model: ModelDef;
}

export interface GraphEdge {
  from: string;
  to: string;
  label: string;
  isSelf: boolean;
  points: { x: number; y: number }[];
}

export interface Graph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  width: number;
  height: number;
}