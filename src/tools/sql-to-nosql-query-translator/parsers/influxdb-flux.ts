import type {
  NormCondition,
  NormExpr,
  NormalizedSelect,
  NormTableRef,
} from "../types";

export interface ParseFluxResult {
  ok: true;
  select: NormalizedSelect;
}

export interface ParseFluxError {
  ok: false;
  error: string;
}

export type ParseFluxOutput = ParseFluxResult | ParseFluxError;

function columnRef(name: string, table: string | null): NormExpr {
  return { kind: "column", column: { name, table } };
}

function literalFromToken(token: string): NormExpr {
  const t = token.trim();
  if (/^null$/i.test(t)) return { kind: "null" };
  if (/^(true|false)$/i.test(t)) return { kind: "boolean", booleanValue: /^true$/i.test(t) };
  if (/^-?\d+(\.\d+)?$/.test(t)) return { kind: "number", numberValue: Number.parseFloat(t) };
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return { kind: "string", stringValue: t.slice(1, -1) };
  }
  if (t.startsWith("r.")) return columnRef(t.slice(2), null);
  return { kind: "unsupported", unsupportedType: "flux-literal" };
}

function parseComparison(text: string): NormCondition {
  const cmp = text.match(/^r\.([A-Za-z0-9_]+)\s*(==|=~|!=|<>|<=|>=|<|>)\s*(.+)$/);
  if (cmp !== null) {
    const field = cmp[1];
    const raw = cmp[2];
    const valueRaw = cmp[3];
    if (field !== undefined && raw !== undefined && valueRaw !== undefined) {
      const right = literalFromToken(valueRaw);
      if (raw === "=~") {
        const pattern =
          right.kind === "string" && right.stringValue !== undefined
            ? right.stringValue.replace(/^\^|\$$/g, "").replace(/\.\*/g, "%")
            : "%";
        return { kind: "like", negated: false, column: { name: field, table: null }, pattern };
      }
      const operator =
        raw === "==" ? "=" : raw === "<>" ? "!=" : (raw as "=" | "!=" | "<" | "<=" | ">" | ">=");
      return { kind: "comparison", operator, left: columnRef(field, null), right };
    }
  }
  return { kind: "unsupported", construct: text.trim() };
}

function splitByKeyword(text: string, keyword: string): { head: string; tail: string | null } {
  const upper = text.toUpperCase();
  const kw = keyword.toUpperCase();
  let depth = 0;
  let inString: string | null = null;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] ?? "";
    if (inString !== null) {
      if (ch === inString && text[i - 1] !== "\\") inString = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = ch;
      continue;
    }
    if (ch === "(") depth += 1;
    if (ch === ")") depth -= 1;
    if (depth === 0 && upper.slice(i, i + kw.length) === kw) {
      const before = i === 0 ? " " : upper[i - 1] ?? " ";
      const after = upper[i + kw.length] ?? " ";
      if (/\s/.test(before) && /\s/.test(after)) {
        return { head: text.slice(0, i).trim(), tail: text.slice(i + kw.length).trim() };
      }
    }
  }
  return { head: text.trim(), tail: null };
}

function parseFilterFn(text: string): NormCondition {
  const orParts = splitByKeyword(text, "or");
  if (orParts.tail !== null) {
    return { kind: "logical", operator: "OR", left: parseFilterFn(orParts.head), right: parseFilterFn(orParts.tail) };
  }
  const andParts = splitByKeyword(text, "and");
  if (andParts.tail !== null) {
    return { kind: "logical", operator: "AND", left: parseFilterFn(andParts.head), right: parseFilterFn(andParts.tail) };
  }
  const notMatch = text.match(/^not\s+(.+)$/i);
  if (notMatch !== null && notMatch[1] !== undefined) {
    return { kind: "not", expr: parseFilterFn(notMatch[1]) };
  }
  return parseComparison(text);
}

export function parseFlux(text: string): ParseFluxOutput {
  const trimmed = text.trim();
  const fromMatch = trimmed.match(/from\(\s*bucket:\s*"([^"]+)"\s*\)/);
  const bucket = fromMatch !== null && fromMatch[1] !== undefined ? fromMatch[1] : "measurement";
  const measurementMatch = trimmed.match(
    /_measurement["']?\s*\)?\s*\)\s*(?:and|AND)?\s*\(?\s*r\._measurement\s*==\s*"([^"]+)"/,
  );
  const measurement =
    measurementMatch !== null && measurementMatch[1] !== undefined ? measurementMatch[1] : bucket;

  const table: NormTableRef = { table: measurement, schema: bucket, alias: null };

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

  const filterMatch = trimmed.match(/filter\(\s*fn:\s*\(r\)\s*=>\s*([\s\S]*?)\s*\)\s*(?:\n|$)/);
  if (filterMatch !== null && filterMatch[1] !== undefined) {
    select.where = parseFilterFn(filterMatch[1].trim());
  }

  const rangeMatch = trimmed.match(/range\(\s*start:\s*([^)]+?)\)/);
  if (rangeMatch !== null && rangeMatch[1] !== undefined) {
    select.unsupported.push({
      kind: "unsupported",
      construct: `flux range start: ${rangeMatch[1].trim()}`,
    });
  }

  const limitMatch = trimmed.match(/limit\(\s*n:\s*(\d+)\s*\)/);
  if (limitMatch !== null && limitMatch[1] !== undefined) {
    const n = Number.parseInt(limitMatch[1], 10);
    if (!Number.isNaN(n)) select.limit.limit = n;
  }

  const keepMatch = trimmed.match(/keep\(\s*columns:\s*\[([^\]]*)\]\s*\)/);
  if (keepMatch !== null && keepMatch[1] !== undefined) {
    const fields = keepMatch[1]
      .split(",")
      .map((s) => s.trim().replace(/^"|"$/g, ""))
      .filter((s) => s.length > 0 && !s.startsWith("_"));
    if (fields.length > 0) {
      select.items = fields.map((f) => ({ expr: columnRef(f, null), alias: null }));
    }
  }

  const groupMatch = trimmed.match(/group\(\s*columns:\s*\[([^\]]*)\]\s*\)/);
  if (groupMatch !== null && groupMatch[1] !== undefined) {
    const fields = groupMatch[1]
      .split(",")
      .map((s) => s.trim().replace(/^"|"$/g, ""))
      .filter((s) => s.length > 0);
    select.groupBy = fields.map((f) => ({ name: f, table: null }));
  }

  return { ok: true, select };
}