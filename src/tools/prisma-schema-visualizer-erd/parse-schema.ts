import {
  SCALAR_TYPES,
  type DatasourceDef,
  type Diagnostic,
  type EnumDef,
  type Field,
  type GeneratorDef,
  type ModelDef,
  type ParseResult,
  type Relation,
} from "./types";

interface RawBlock {
  kind: "model" | "enum" | "datasource" | "generator" | "unknown";
  name: string;
  body: string;
}

function stripComments(input: string): string {
  const lines = input.split(/\r?\n/);
  const out: string[] = [];
  for (const line of lines) {
    const idx = line.indexOf("//");
    if (idx === -1) {
      out.push(line);
    } else {
      out.push(line.slice(0, idx));
    }
  }
  return out.join("\n");
}

function splitBlocks(input: string): RawBlock[] {
  const blocks: RawBlock[] = [];
  const re = /(model|enum|datasource|generator)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(input)) !== null) {
    const kindRaw = match[1];
    const nameRaw = match[2];
    if (kindRaw === undefined || nameRaw === undefined) continue;
    const kind = kindRaw as RawBlock["kind"];
    const name = nameRaw;
    const openIdx = re.lastIndex - 1;
    let depth = 1;
    let i = openIdx + 1;
    for (; i < input.length; i++) {
      const ch = input[i];
      if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) break;
      }
    }
    const body = input.slice(openIdx + 1, i);
    blocks.push({ kind, name, body });
    re.lastIndex = i + 1;
  }
  return blocks;
}

function splitBodyLines(body: string): string[] {
  return body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
}

function parseAttributeArgs(raw: string): string[] {
  const inner = raw.slice(raw.indexOf("(") + 1, raw.lastIndexOf(")"));
  return inner
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function splitBracketList(raw: string): string[] {
  const inner = raw.slice(raw.indexOf("[") + 1, raw.lastIndexOf("]"));
  return inner
    .split(",")
    .map((s) => s.trim().replace(/^"|"$/g, ""))
    .filter((s) => s.length > 0);
}

function isScalar(t: string): boolean {
  return SCALAR_TYPES.includes(t);
}

function parseModelFields(
  modelName: string,
  lines: string[],
  enumNames: Set<string>,
  modelNames: Set<string>,
  diagnostics: Diagnostic[]
): {
  fields: Field[];
  compoundIds: string[][];
  compoundUniques: string[][];
  indexes: string[][];
  dbName: string | null;
} {
  const fields: Field[] = [];
  const compoundIds: string[][] = [];
  const compoundUniques: string[][] = [];
  const indexes: string[][] = [];
  const seenNames = new Set<string>();
  let dbName: string | null = null;

  for (const line of lines) {
    if (line.startsWith("@@")) {
      if (line.startsWith("@@map(")) {
        const args = parseAttributeArgs(line);
        const first = args[0];
        if (first !== undefined) dbName = first.replace(/^"|"$/g, "");
      } else if (line.startsWith("@@id(")) {
        const args = parseAttributeArgs(line);
        for (const a of args) {
          if (a.startsWith("[")) compoundIds.push(splitBracketList(a));
        }
      } else if (line.startsWith("@@unique(")) {
        const args = parseAttributeArgs(line);
        for (const a of args) {
          if (a.startsWith("[")) compoundUniques.push(splitBracketList(a));
        }
      } else if (line.startsWith("@@index(")) {
        const args = parseAttributeArgs(line);
        for (const a of args) {
          if (a.startsWith("[")) indexes.push(splitBracketList(a));
        }
      }
      continue;
    }

    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s+([A-Za-z_][A-Za-z0-9_]*)(\[\])?(\?)?(.*)$/);
    if (!m) {
      diagnostics.push({
        severity: "warning",
        code: "FIELD_UNPARSED",
        message: `Could not parse field line: "${line}"`,
        modelName,
      });
      continue;
    }

    const name = m[1];
    const baseType = m[2];
    if (name === undefined || baseType === undefined) continue;
    const isList = Boolean(m[3]);
    const isOptional = Boolean(m[4]);
    const rest = m[5] ?? "";

    if (seenNames.has(name)) {
      diagnostics.push({
        severity: "error",
        code: "DUPLICATE_FIELD",
        message: `Duplicate field "${name}" in model ${modelName}.`,
        modelName,
        fieldName: name,
      });
    }
    seenNames.add(name);

    const attrs = rest.match(/@[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)?(\([^)]*\))?/g) ?? [];
    let isId = false;
    let isUnique = false;
    let isUpdatedAt = false;
    let defaultRaw: string | null = null;
    let relationName: string | null = null;
    let relationFields: string[] = [];
    let relationReferences: string[] = [];

    for (const attr of attrs) {
      if (attr === "@id") isId = true;
      else if (attr === "@unique") isUnique = true;
      else if (attr === "@updatedAt") isUpdatedAt = true;
      else if (attr.startsWith("@default(")) {
        const args = parseAttributeArgs(attr);
        defaultRaw = args.join(", ");
      } else if (attr.startsWith("@relation(")) {
        const args = parseAttributeArgs(attr);
        for (const a of args) {
          if (a.startsWith("fields:")) {
            relationFields = splitBracketList(a);
          } else if (a.startsWith("references:")) {
            relationReferences = splitBracketList(a);
          } else if (a.startsWith('"')) {
            relationName = a.replace(/^"|"$/g, "");
          }
        }
      }
    }

    if (!isScalar(baseType) && !enumNames.has(baseType) && !modelNames.has(baseType)) {
      diagnostics.push({
        severity: "warning",
        code: "UNKNOWN_TYPE",
        message: `Unknown type "${baseType}" for field ${modelName}.${name}.`,
        modelName,
        fieldName: name,
      });
    }

    fields.push({
      name,
      type: baseType,
      isList,
      isOptional,
      isId,
      isUnique,
      isUpdatedAt,
      defaultRaw,
      relationName,
      relationFields,
      relationReferences,
      raw: line,
    });
  }

  return { fields, compoundIds, compoundUniques, indexes, dbName };
}

function parseEnum(name: string, lines: string[]): EnumDef {
  const values: string[] = [];
  let dbName: string | null = null;
  for (const line of lines) {
    if (line.startsWith("@@map(")) {
      const args = parseAttributeArgs(line);
      const first = args[0];
      if (first !== undefined) dbName = first.replace(/^"|"$/g, "");
      continue;
    }
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)/);
    const v = m?.[1];
    if (v !== undefined) values.push(v);
  }
  return { name, values, dbName };
}

function parseDatasource(name: string, lines: string[]): DatasourceDef {
  let provider: string | null = null;
  let url: string | null = null;
  for (const line of lines) {
    const p = line.match(/^provider\s*=\s*"([^"]*)"/);
    const pv = p?.[1];
    if (pv !== undefined) provider = pv;
    const u = line.match(/^url\s*=\s*(.+)$/);
    const uv = u?.[1];
    if (uv !== undefined) url = uv.trim();
  }
  return { name, provider, url };
}

function parseGenerator(name: string, lines: string[]): GeneratorDef {
  let provider: string | null = null;
  let output: string | null = null;
  for (const line of lines) {
    const p = line.match(/^provider\s*=\s*"([^"]*)"/);
    const pv = p?.[1];
    if (pv !== undefined) provider = pv;
    const o = line.match(/^output\s*=\s*"([^"]*)"/);
    const ov = o?.[1];
    if (ov !== undefined) output = ov;
  }
  return { name, provider, output };
}

export function parseSchema(input: string): ParseResult {
  const diagnostics: Diagnostic[] = [];

  if (input.trim().length === 0) {
    return {
      ok: false,
      error: { message: "Schema is empty. Paste a Prisma schema to visualize." },
      models: [],
      enums: [],
      datasources: [],
      generators: [],
      relations: [],
      diagnostics: [],
    };
  }

  const cleaned = stripComments(input);
  const blocks = splitBlocks(cleaned);

  if (blocks.length === 0) {
    return {
      ok: false,
      error: { message: "No model, enum, datasource, or generator blocks found." },
      models: [],
      enums: [],
      datasources: [],
      generators: [],
      relations: [],
      diagnostics: [],
    };
  }

  const enumBlocks = blocks.filter((b) => b.kind === "enum");
  const modelBlocks = blocks.filter((b) => b.kind === "model");

  const enumNames = new Set(enumBlocks.map((b) => b.name));
  const modelNames = new Set(modelBlocks.map((b) => b.name));

  const enums: EnumDef[] = enumBlocks.map((b) => parseEnum(b.name, splitBodyLines(b.body)));

  const models: ModelDef[] = modelBlocks.map((b) => {
    const parsed = parseModelFields(
      b.name,
      splitBodyLines(b.body),
      enumNames,
      modelNames,
      diagnostics
    );
    const hasId =
      parsed.fields.some((f) => f.isId) || parsed.compoundIds.length > 0;
    if (!hasId) {
      diagnostics.push({
        severity: "warning",
        code: "MISSING_ID",
        message: `Model ${b.name} has no @id or @@id.`,
        modelName: b.name,
      });
    }
    return {
      name: b.name,
      dbName: parsed.dbName,
      fields: parsed.fields,
      compoundIds: parsed.compoundIds,
      compoundUniques: parsed.compoundUniques,
      indexes: parsed.indexes,
    };
  });

  const datasources: DatasourceDef[] = blocks
    .filter((b) => b.kind === "datasource")
    .map((b) => parseDatasource(b.name, splitBodyLines(b.body)));

  const generators: GeneratorDef[] = blocks
    .filter((b) => b.kind === "generator")
    .map((b) => parseGenerator(b.name, splitBodyLines(b.body)));

  const relations: Relation[] = [];
  for (const model of models) {
    for (const field of model.fields) {
      if (!modelNames.has(field.type)) continue;
      const isSelf = field.type === model.name;
      relations.push({
        fromModel: model.name,
        fromField: field.name,
        toModel: field.type,
        label: field.name,
        isList: field.isList,
        isOptional: field.isOptional,
        isSelf,
        relationName: field.relationName,
      });
    }
  }

  return {
    ok: true,
    error: null,
    models,
    enums,
    datasources,
    generators,
    relations,
    diagnostics,
  };
}