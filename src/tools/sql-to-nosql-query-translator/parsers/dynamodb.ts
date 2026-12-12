import type {
  NormCondition,
  NormExpr,
  NormalizedSelect,
  NormTableRef,
} from "../types";

export interface ParseDynamoResult {
  ok: true;
  select: NormalizedSelect;
}

export interface ParseDynamoError {
  ok: false;
  error: string;
}

export type ParseDynamoOutput = ParseDynamoResult | ParseDynamoError;

interface RawDoc {
  [key: string]: unknown;
}

function isObject(value: unknown): value is RawDoc {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function columnRef(name: string, table: string | null): NormExpr {
  return { kind: "column", column: { name, table } };
}

function literalFromAttr(value: unknown): NormExpr {
  if (!isObject(value)) return { kind: "unsupported", unsupportedType: "attribute" };
  const keys = Object.keys(value);
  const type = keys[0];
  if (type === undefined) return { kind: "unsupported", unsupportedType: "empty-attr" };
  const raw = value[type];
  switch (type) {
    case "S":
      return typeof raw === "string"
        ? { kind: "string", stringValue: raw }
        : { kind: "unsupported", unsupportedType: "S" };
    case "N": {
      const n = typeof raw === "string" ? Number.parseFloat(raw) : typeof raw === "number" ? raw : Number.NaN;
      return Number.isNaN(n)
        ? { kind: "unsupported", unsupportedType: "N" }
        : { kind: "number", numberValue: n };
    }
    case "BOOL":
      return typeof raw === "boolean"
        ? { kind: "boolean", booleanValue: raw }
        : { kind: "unsupported", unsupportedType: "BOOL" };
    case "NULL":
      return { kind: "null" };
    default:
      return { kind: "unsupported", unsupportedType: type };
  }
}

interface ExprContext {
  names: RawDoc;
  values: RawDoc;
}

function parseDynamoExpression(text: string, ctx: ExprContext): NormCondition {
  const trimmed = text.trim();
  const parts = splitTopLevel(trimmed, "OR");
  if (parts.length > 1) {
    const first = parts[0];
    if (first === undefined) return { kind: "unsupported", construct: "empty OR" };
    return parts
      .slice(1)
      .map((p) => parseDynamoExpression(p, ctx))
      .reduce<NormCondition>(
        (acc, cur) => ({ kind: "logical", operator: "OR", left: acc, right: cur }),
        parseDynamoExpression(first, ctx),
      );
  }
  const andParts = splitTopLevel(trimmed, "AND");
  if (andParts.length > 1) {
    const first = andParts[0];
    if (first === undefined) return { kind: "unsupported", construct: "empty AND" };
    return andParts
      .slice(1)
      .map((p) => parseDynamoExpression(p, ctx))
      .reduce<NormCondition>(
        (acc, cur) => ({ kind: "logical", operator: "AND", left: acc, right: cur }),
        parseDynamoExpression(first, ctx),
      );
  }
  const stripped = stripOuterParens(trimmed);
  if (stripped !== trimmed) return parseDynamoExpression(stripped, ctx);
  return parseAtomic(trimmed, ctx);
}

function stripOuterParens(text: string): string {
  let t = text.trim();
  while (t.startsWith("(") && t.endsWith(")") && balancedInner(t)) {
    t = t.slice(1, -1).trim();
  }
  return t;
}

function balancedInner(text: string): boolean {
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "(") depth += 1;
    else if (ch === ")") {
      depth -= 1;
      if (depth === 0 && i !== text.length - 1) return false;
    }
  }
  return depth === 0;
}

function splitTopLevel(text: string, keyword: "AND" | "OR"): string[] {
  const out: string[] = [];
  let depth = 0;
  let buf = "";
  let i = 0;
  const upper = text.toUpperCase();
  while (i < text.length) {
    const ch = text[i] ?? "";
    if (ch === "(") depth += 1;
    if (ch === ")") depth -= 1;
    if (depth === 0) {
      const slice = upper.slice(i, i + keyword.length);
      const before = i === 0 ? " " : upper[i - 1] ?? " ";
      const after = upper[i + keyword.length] ?? " ";
      if (slice === keyword && /[\s)]/.test(before) && /[\s(]/.test(after)) {
        out.push(buf);
        buf = "";
        i += keyword.length;
        continue;
      }
    }
    buf += ch;
    i += 1;
  }
  if (buf.trim() !== "") out.push(buf);
  return out;
}

function resolveName(token: string, ctx: ExprContext): string {
  const t = token.trim();
  if (t.startsWith("#")) {
    const raw = ctx.names[t];
    if (typeof raw === "string") return raw;
  }
  return t;
}

function resolveValue(token: string, ctx: ExprContext): NormExpr {
  const t = token.trim();
  if (t.startsWith(":")) {
    const raw = ctx.values[t];
    if (raw !== undefined) return literalFromAttr(raw);
  }
  return { kind: "unsupported", unsupportedType: "value" };
}

function parseAtomic(text: string, ctx: ExprContext): NormCondition {
  const between = text.match(/^([#A-Za-z0-9_]+)\s+BETWEEN\s+([:A-Za-z0-9_]+)\s+AND\s+([:A-Za-z0-9_]+)$/i);
  if (between !== null) {
    const colRaw = between[1];
    const lowRaw = between[2];
    const highRaw = between[3];
    if (colRaw !== undefined && lowRaw !== undefined && highRaw !== undefined) {
      return {
        kind: "between",
        negated: false,
        column: { name: resolveName(colRaw, ctx), table: null },
        low: resolveValue(lowRaw, ctx),
        high: resolveValue(highRaw, ctx),
      };
    }
  }
  const inMatch = text.match(/^([#A-Za-z0-9_]+)\s+IN\s+\(([^)]*)\)$/i);
  if (inMatch !== null) {
    const colRaw = inMatch[1];
    const listRaw = inMatch[2];
    if (colRaw !== undefined && listRaw !== undefined) {
      return {
        kind: "in",
        negated: false,
        column: { name: resolveName(colRaw, ctx), table: null },
        values: listRaw.split(",").map((v) => resolveValue(v, ctx)),
      };
    }
  }
  const attrExists = text.match(/^attribute_exists\(\s*([#A-Za-z0-9_]+)\s*\)$/i);
  if (attrExists !== null) {
    const col = attrExists[1];
    if (col !== undefined) {
      return { kind: "is-null", negated: true, column: { name: resolveName(col, ctx), table: null } };
    }
  }
  const attrNotExists = text.match(/^attribute_not_exists\(\s*([#A-Za-z0-9_]+)\s*\)$/i);
  if (attrNotExists !== null) {
    const col = attrNotExists[1];
    if (col !== undefined) {
      return { kind: "is-null", negated: false, column: { name: resolveName(col, ctx), table: null } };
    }
  }
  const cmp = text.match(/^([#A-Za-z0-9_]+)\s*(=|<>|!=|<=|>=|<|>)\s*([:A-Za-z0-9_]+)$/);
  if (cmp !== null) {
    const colRaw = cmp[1];
    const op = cmp[2];
    const valRaw = cmp[3];
    if (colRaw !== undefined && op !== undefined && valRaw !== undefined) {
      const operator = op === "<>" ? "!=" : (op as "=" | "!=" | "<" | "<=" | ">" | ">=");
      return {
        kind: "comparison",
        operator,
        left: columnRef(resolveName(colRaw, ctx), null),
        right: resolveValue(valRaw, ctx),
      };
    }
  }
  const begins = text.match(/^begins_with\(\s*([#A-Za-z0-9_]+)\s*,\s*([:A-Za-z0-9_]+)\s*\)$/i);
  if (begins !== null) {
    const colRaw = begins[1];
    const valRaw = begins[2];
    if (colRaw !== undefined && valRaw !== undefined) {
      const lit = resolveValue(valRaw, ctx);
      const pattern = lit.kind === "string" && lit.stringValue !== undefined ? `${lit.stringValue}%` : "%";
      return { kind: "like", negated: false, column: { name: resolveName(colRaw, ctx), table: null }, pattern };
    }
  }
  return { kind: "unsupported", construct: text.trim() };
}

function parseTableRef(tableName: string): NormTableRef {
  return { table: tableName, schema: null, alias: null };
}

export function parseDynamo(text: string): ParseDynamoOutput {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: "Unable to parse DynamoDB request JSON." };
  }
  if (!isObject(parsed)) {
    return { ok: false, error: "DynamoDB request must be a JSON object." };
  }
  const tableName = parsed["TableName"];
  if (typeof tableName !== "string") {
    return { ok: false, error: "DynamoDB request requires a TableName string." };
  }
  const names: RawDoc = isObject(parsed["ExpressionAttributeNames"]) ? parsed["ExpressionAttributeNames"] : {};
  const values: RawDoc = isObject(parsed["ExpressionAttributeValues"]) ? parsed["ExpressionAttributeValues"] : {};
  const ctx: ExprContext = { names, values };

  const table = parseTableRef(tableName);
  const select: NormalizedSelect = {
    kind: "select",
    distinct: false,
    distinctOn: null,
    items: [{ expr: { kind: "star" }, alias: null }],
    from: { base: table, joins: [] },
    where: null,
    groupBy: [],
    having: null,
    orderBy: [],
    limit: { limit: null, offset: null },
    unsupported: [],
  };

  const projection = parsed["ProjectionExpression"];
  if (typeof projection === "string" && projection.trim() !== "") {
    select.items = projection
      .split(",")
      .map((p) => resolveName(p, ctx))
      .map((name) => ({ expr: columnRef(name, null), alias: null }));
  }

  const filter = parsed["FilterExpression"];
  if (typeof filter === "string" && filter.trim() !== "") {
    select.where = parseDynamoExpression(filter, ctx);
  }

  const limit = parsed["Limit"];
  if (typeof limit === "number" && Number.isInteger(limit)) {
    select.limit.limit = limit;
  }

  return { ok: true, select };
}