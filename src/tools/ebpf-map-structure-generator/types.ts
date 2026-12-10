export type MapType =
  | "hash"
  | "array"
  | "percpu_hash"
  | "percpu_array"
  | "lru_hash"
  | "lru_percpu_hash"
  | "ringbuf"
  | "perf_event_array"
  | "prog_array"
  | "stack_trace"
  | "queue"
  | "stack";

export const MAP_TYPES: readonly MapType[] = [
  "hash",
  "array",
  "percpu_hash",
  "percpu_array",
  "lru_hash",
  "lru_percpu_hash",
  "ringbuf",
  "perf_event_array",
  "prog_array",
  "stack_trace",
  "queue",
  "stack",
] as const;

export type PrimitiveType =
  | "u8"
  | "u16"
  | "u32"
  | "u64"
  | "s8"
  | "s16"
  | "s32"
  | "s64"
  | "int"
  | "char";

export interface PrimitiveTypeSpec {
  kind: "primitive";
  name: PrimitiveType;
  arrayLength?: number;
}

export interface StructFieldDef {
  name: string;
  type: string;
}

export interface StructTypeSpec {
  kind: "struct";
  name: string;
  fields: StructFieldDef[];
}

export interface OpaqueTypeSpec {
  kind: "opaque";
  name: string;
}

export type TypeSpec = PrimitiveTypeSpec | StructTypeSpec | OpaqueTypeSpec;

export interface MapDef {
  name: string;
  type: MapType;
  key: TypeSpec;
  value: TypeSpec;
  maxEntries?: number;
  flags?: string[];
}

export interface MapModel {
  maps: MapDef[];
}

export type DiagnosticSeverity = "error" | "warning";

export interface Diagnostic {
  severity: DiagnosticSeverity;
  code: string;
  message: string;
  mapName?: string;
}

export interface ParseResult {
  ok: boolean;
  model?: MapModel;
  error?: string;
  diagnostics: Diagnostic[];
}

export interface GenerateResult {
  cDecls: string;
  libbpfInit: string;
  jsonReport: string;
}