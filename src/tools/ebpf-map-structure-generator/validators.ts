import {
  MAP_TYPES,
  type Diagnostic,
  type MapDef,
  type MapModel,
} from "./types";

const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

const MAX_ENTRIES_REQUIRED: ReadonlySet<string> = new Set([
  "hash",
  "array",
  "percpu_hash",
  "percpu_array",
  "lru_hash",
  "lru_percpu_hash",
  "prog_array",
  "perf_event_array",
]);

const U32_MAX = 0xffffffff;

export function validateModel(model: MapModel): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];

  const seen = new Map<string, true>();
  for (const m of model.maps) {
    if (seen.has(m.name)) {
      diagnostics.push({
        severity: "error",
        code: "duplicate-name",
        message: `Duplicate map name "${m.name}".`,
        mapName: m.name,
      });
    } else {
      seen.set(m.name, true);
    }
  }

  for (const m of model.maps) {
    validateMap(m, diagnostics);
  }

  return diagnostics;
}

function validateMap(m: MapDef, diagnostics: Diagnostic[]): void {
  if (!IDENT_RE.test(m.name)) {
    diagnostics.push({
      severity: "error",
      code: "invalid-identifier",
      message: `Map name "${m.name}" is not a valid C identifier.`,
      mapName: m.name,
    });
  }

  if (!(MAP_TYPES as readonly string[]).includes(m.type)) {
    diagnostics.push({
      severity: "error",
      code: "unknown-map-type",
      message: `Map "${m.name}": unsupported map type "${m.type}".`,
      mapName: m.name,
    });
  }

  if (MAX_ENTRIES_REQUIRED.has(m.type)) {
    if (m.maxEntries === undefined) {
      diagnostics.push({
        severity: "warning",
        code: "missing-max-entries",
        message: `Map "${m.name}": max_entries not set; defaulting to 1 for ${m.type}.`,
        mapName: m.name,
      });
    } else {
      if (m.maxEntries <= 0) {
        diagnostics.push({
          severity: "error",
          code: "invalid-max-entries",
          message: `Map "${m.name}": max_entries must be > 0 (got ${m.maxEntries}).`,
          mapName: m.name,
        });
      } else if (m.maxEntries > U32_MAX) {
        diagnostics.push({
          severity: "error",
          code: "max-entries-overflow",
          message: `Map "${m.name}": max_entries ${m.maxEntries} exceeds u32 max (${U32_MAX}).`,
          mapName: m.name,
        });
      } else if (m.type === "array" && m.maxEntries > 0x7fffffff) {
        diagnostics.push({
          severity: "warning",
          code: "array-large",
          message: `Map "${m.name}": array map max_entries ${m.maxEntries} is very large.`,
          mapName: m.name,
        });
      }
    }
  }

  if (
    m.type === "ringbuf" &&
    m.maxEntries !== undefined &&
    m.maxEntries < 4096
  ) {
    diagnostics.push({
      severity: "warning",
      code: "ringbuf-small",
      message: `Map "${m.name}": ringbuf max_entries ${m.maxEntries} is below typical 4096 page minimum.`,
      mapName: m.name,
    });
  }

  if (m.flags !== undefined) {
    for (const f of m.flags) {
      if (!IDENT_RE.test(f)) {
        diagnostics.push({
          severity: "warning",
          code: "invalid-flag",
          message: `Map "${m.name}": flag "${f}" is not a valid identifier.`,
          mapName: m.name,
        });
      }
    }
  }
}

export function hasErrors(diagnostics: Diagnostic[]): boolean {
  return diagnostics.some((d) => d.severity === "error");
}