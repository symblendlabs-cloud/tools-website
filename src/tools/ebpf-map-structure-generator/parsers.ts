import {
  MAP_TYPES,
  type Diagnostic,
  type MapDef,
  type MapModel,
  type MapType,
  type ParseResult,
  type PrimitiveType,
  type PrimitiveTypeSpec,
  type StructTypeSpec,
  type TypeSpec,
} from "./types";

const PRIMITIVE_TYPES: readonly PrimitiveType[] = [
  "u8",
  "u16",
  "u32",
  "u64",
  "s8",
  "s16",
  "s32",
  "s64",
  "int",
  "char",
];

const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function asTrimmedString(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t.length > 0 ? t : undefined;
}

function parseTypeSpec(
  raw: unknown,
  pathLabel: string,
  diagnostics: Diagnostic[],
): TypeSpec | undefined {
  const s = asTrimmedString(raw);
  if (s !== undefined) {
    const arrMatch = /^([A-Za-z_][A-Za-z0-9_]*)\s*\[\s*(\d*)\s*\]$/.exec(s);
    if (arrMatch) {
      const base = arrMatch[1] as PrimitiveType;
      const lenRaw = arrMatch[2];
      if (!PRIMITIVE_TYPES.includes(base)) {
        diagnostics.push({
          severity: "warning",
          code: "unknown-type",
          message: `${pathLabel}: unknown type "${base}" treated as opaque "struct ${base}".`,
        });
        return { kind: "opaque", name: base };
      }
      const spec: PrimitiveTypeSpec = { kind: "primitive", name: base };
      if (lenRaw !== "") spec.arrayLength = Number(lenRaw);
      return spec;
    }
    if (PRIMITIVE_TYPES.includes(s as PrimitiveType)) {
      return { kind: "primitive", name: s as PrimitiveType };
    }
    if (IDENT_RE.test(s)) {
      diagnostics.push({
        severity: "warning",
        code: "unknown-type",
        message: `${pathLabel}: unknown type "${s}" treated as opaque "struct ${s}".`,
      });
      return { kind: "opaque", name: s };
    }
    diagnostics.push({
      severity: "error",
      code: "invalid-type",
      message: `${pathLabel}: type "${
        s
      }" is not a known primitive or identifier.`,
    });
    return undefined;
  }

  if (isRecord(raw)) {
    if (raw.kind === "struct") {
      const name = asTrimmedString(raw.name) ?? "anon";
      const fieldsRaw = Array.isArray(raw.fields) ? raw.fields : [];
      const fields = fieldsRaw
        .map((f, i) => {
          if (!isRecord(f)) return undefined;
          const fname = asTrimmedString(f.name);
          const ftype = asTrimmedString(f.type) ?? "u32";
          if (fname === undefined) {
            diagnostics.push({
              severity: "warning",
              code: "struct-field-missing-name",
              message: `${pathLabel}.fields[${i}]: missing field name, ignored.`,
            });
            return undefined;
          }
          if (!IDENT_RE.test(fname)) {
            diagnostics.push({
              severity: "warning",
              code: "invalid-identifier",
              message: `${pathLabel}.fields[${i}]: "${fname}" is not a valid C identifier.`,
            });
          }
          return { name: fname, type: ftype };
        })
        .filter((f): f is { name: string; type: string } => f !== undefined);

      const spec: StructTypeSpec = { kind: "struct", name, fields };
      return spec;
    }
    if (raw.kind === "opaque") {
      const name = asTrimmedString(raw.name) ?? "opaque";
      return { kind: "opaque", name };
    }
    if (raw.kind === "primitive") {
      const name = asTrimmedString(raw.name) as PrimitiveType | undefined;
      if (name && PRIMITIVE_TYPES.includes(name)) {
        const spec: PrimitiveTypeSpec = { kind: "primitive", name };
        if (typeof raw.arrayLength === "number" && raw.arrayLength > 0) {
          spec.arrayLength = Math.floor(raw.arrayLength);
        }
        return spec;
      }
    }
  }

  diagnostics.push({
    severity: "error",
    code: "invalid-type",
    message: `${pathLabel}: could not interpret type specification.`,
  });
  return undefined;
}

function parseMapEntry(
  raw: unknown,
  index: number,
  diagnostics: Diagnostic[],
): MapDef | undefined {
  if (!isRecord(raw)) {
    diagnostics.push({
      severity: "error",
      code: "invalid-map",
      message: `maps[${index}]: entry is not an object.`,
    });
    return undefined;
  }

  const name = asTrimmedString(raw.name);
  if (name === undefined) {
    diagnostics.push({
      severity: "error",
      code: "missing-name",
      message: `maps[${index}]: missing "name".`,
    });
    return undefined;
  }
  if (!IDENT_RE.test(name)) {
    diagnostics.push({
      severity: "warning",
      code: "invalid-identifier",
      message: `maps[${index}].name: "${name}" is not a valid C identifier.`,
      mapName: name,
    });
  }

  const typeRaw = asTrimmedString(raw.type);
  if (typeRaw === undefined) {
    diagnostics.push({
      severity: "error",
      code: "missing-type",
      message: `maps[${index}].type: missing map type.`,
      mapName: name,
    });
    return undefined;
  }
  if (!(MAP_TYPES as readonly string[]).includes(typeRaw)) {
    diagnostics.push({
      severity: "error",
      code: "unknown-map-type",
      message: `maps[${index}].type: "${typeRaw}" is not a supported map type. Supported: ${MAP_TYPES.join(
        ", ",
      )}.`,
      mapName: name,
    });
    return undefined;
  }
  const type = typeRaw as MapType;

  const key = parseTypeSpec(raw.key ?? "u32", `maps[${index}].key`, diagnostics);
  if (key === undefined) return undefined;
  const value = parseTypeSpec(
    raw.value ?? "u64",
    `maps[${index}].value`,
    diagnostics,
  );
  if (value === undefined) return undefined;

  let maxEntries: number | undefined;
  if (raw.max_entries !== undefined) {
    if (typeof raw.max_entries !== "number" || !Number.isFinite(raw.max_entries)) {
      diagnostics.push({
        severity: "warning",
        code: "invalid-max-entries",
        message: `maps[${index}].max_entries: not a finite number, ignored.`,
        mapName: name,
      });
    } else {
      maxEntries = Math.floor(raw.max_entries);
    }
  }

  let flags: string[] | undefined;
  if (raw.flags !== undefined) {
    if (
      Array.isArray(raw.flags) &&
      raw.flags.every((f) => typeof f === "string")
    ) {
      flags = (raw.flags as string[]).map((f) => f.trim()).filter(Boolean);
    } else {
      diagnostics.push({
        severity: "warning",
        code: "invalid-flags",
        message: `maps[${index}].flags: expected string array, ignored.`,
        mapName: name,
      });
    }
  }

  return { name, type, key, value, maxEntries, flags };
}

export function parseSpec(input: string): ParseResult {
  const diagnostics: Diagnostic[] = [];
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return {
      ok: false,
      error: "Input is empty. Provide a JSON spec with a \"maps\" array.",
      diagnostics,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Invalid JSON.";
    return { ok: false, error: `Invalid JSON: ${msg}`, diagnostics };
  }

  let mapsRaw: unknown;
  if (Array.isArray(parsed)) {
    mapsRaw = parsed;
  } else if (isRecord(parsed)) {
    mapsRaw = parsed.maps;
  } else {
    return {
      ok: false,
      error:
        "Spec must be an object with a \"maps\" array, or a top-level array of maps.",
      diagnostics,
    };
  }

  if (!Array.isArray(mapsRaw)) {
    return {
      ok: false,
      error: "\"maps\" must be an array.",
      diagnostics,
    };
  }

  if (mapsRaw.length === 0) {
    diagnostics.push({
      severity: "warning",
      code: "empty-maps",
      message: "Spec contains no maps.",
    });
  }

  if (mapsRaw.length > 500) {
    diagnostics.push({
      severity: "warning",
      code: "large-spec",
      message: `Spec contains ${mapsRaw.length} maps; rendering may be slow.`,
    });
  }

  const maps: MapDef[] = [];
  for (let i = 0; i < mapsRaw.length; i++) {
    const m = parseMapEntry(mapsRaw[i], i, diagnostics);
    if (m !== undefined) maps.push(m);
  }

  const seen = new Map<string, number>();
  for (const m of maps) {
    const prev = seen.get(m.name);
    if (prev !== undefined) {
      diagnostics.push({
        severity: "error",
        code: "duplicate-name",
        message: `Duplicate map name "${m.name}" (first at index ${prev}).`,
        mapName: m.name,
      });
    } else {
      seen.set(m.name, maps.indexOf(m));
    }
  }

  const model: MapModel = { maps };
  return { ok: true, model, diagnostics };
}