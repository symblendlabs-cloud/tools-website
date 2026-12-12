import type {
  NormCondition,
  NormExpr,
  NormalizedSelect,
  NormTableRef,
} from "../types";

export interface ParseCqlResult {
  ok: true;
  select: NormalizedSelect;
}

export interface ParseCqlError {
  ok: false;
  error: string;
}

export type ParseCqlOutput = ParseCqlResult | ParseCqlError;

function columnRef(name: string, table: string | null): NormExpr {
  return { kind: "column", column: { name, table } };
}

function literalFromToken(token: string): NormExpr {
  const t = token.trim();
  if (/^null$/i.test(t)) return { kind: "null" };
  if (/^(true|false)$/i.test(t)) return { kind: "boolean", booleanValue: /^true$/i.test(t) };
  if (/^-?\d+(\.\d+)?$/.test(t)) return { kind: "number", numberValue: Number.parseFloat(t) };
  if ((t.startsWith("'") && t.endsWith("'")) || (t.startsWith('"') && t.endsWith('"'))) {
    return { kind: "string", stringValue: t.slice(1, -1) };
  }
  return { kind: "column", column: { name: t, table: null } };
}

function splitTopLevel(text: string, sep: ","): string[] {
  const out: string[] = [];
  let depth = 0;
  let inString: string | null = null;
  let buf = "";
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] ?? "";
    if (inString !== null) {
      buf += ch;
      if (ch === inString && text[i - 1] !== "\\") inString = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      inString = ch;
      buf += ch;
      continue;
    }
    if (ch === "(") depth += 1;
    if (ch === ")") depth -= 1;
    if (ch === sep && depth === 0) {
      out.push(buf);
      buf = "";
      continue;
    }
    buf += ch;
  }
  if (buf.trim() !== "") out.push(buf);
  return out;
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
    if (ch === "'" || ch === '"') {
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

function parseCondition(text: string): NormCondition {
  const orParts = splitByKeyword(text, "OR");
  if (orParts.tail !== null) {
    return {
      kind: "logical",
      operator: "OR",
      left: parseCondition(orParts.head),
      right: parseCondition(orParts.tail),
    };
  }
  const andParts = splitByKeyword(text, "AND");
  if (andParts.tail !== null) {
    return {
      kind: "logical",
      operator: "AND",
      left: parseCondition(andParts.head),
      right: parseCondition(andParts.tail),
    };
  }
  const notMatch = text.match(/^NOT\s+(.+)$/i);
  if (notMatch !== null && notMatch[1] !== undefined) {
    return { kind: "not", expr: parseCondition(notMatch[1]) };
  }
  const inMatch = text.match(/^([A-Za-z0-9_.]+)\s+IN\s+\(([^)]*)\)$/i);
  if (inMatch !== null && inMatch[1] !== undefined && inMatch[2] !== undefined) {
    return {
      kind: "in",
      negated: false,
      column: { name: inMatch[1], table: null },
      values: splitTopLevel(inMatch[2], ",").map(literalFromToken),
    };
  }
  const nullMatch = text.match(/^([A-Za-z0-9_.]+)\s+IS\s+(NOT\s+)?NULL$/i);
  if (nullMatch !== null && nullMatch[1] !== undefined) {
    return { kind: "is-null", negated: nullMatch[2] !== undefined, column: { name: nullMatch[1], table: null } };
  }
  const cmp = text.match(/^([A-Za-z0-9_.]+)\s*(=|<>|!=|<=|>=|<|>)\s*(.+)$/);
  if (cmp !== null && cmp[1] !== undefined && cmp[2] !== undefined && cmp[3] !== undefined) {
    const operator = cmp[2] === "<>" ? "!=" : (cmp[2] as "=" | "!=" | "<" | "<=" | ">" | ">=");
    return {
      kind: "comparison",
      operator,
      left: columnRef(cmp[1], null),
      right: literalFromToken(cmp[3]),
    };
  }
  return { kind: "unsupported", construct: text.trim() };
}

export function parseCql(text: string): ParseCqlOutput {
  const trimmed = text.trim().replace(/;+$/, "").trim();
  if (!/^SELECT\s/i.test(trimmed)) {
    return { ok: false, error: "Only CQL SELECT statements are supported by the CQL parser." };
  }

  const fromSplit = splitByKeyword(trimmed, "FROM");
  if (fromSplit.tail === null) {
    return { ok: false, error: "CQL SELECT is missing FROM." };
  }
  const selectList = fromSplit.head.replace(/^SELECT\s+/i, "").trim();

  const whereSplit = splitByKeyword(fromSplit.tail, "WHERE");
  const fromClause = whereSplit.head;
  const afterWhere = whereSplit.tail;

  const limitSplit = afterWhere !== null ? splitByKeyword(afterWhere, "LIMIT") : { head: fromClause, tail: null };
  const whereClause = limitSplit.tail !== null ? limitSplit.head : afterWhere;
  const limitClause = limitSplit.tail;

  const tableParts = fromClause.split(/\s+/);
  const tableName = tableParts[0] ?? "";
  if (tableName === "") {
    return { ok: false, error: "CQL SELECT is missing a table name." };
  }
  const table: NormTableRef = { table: tableName, schema: null, alias: null };

  const items = selectList === "*"
    ? [{ expr: { kind: "star" as const }, alias: null }]
    : splitTopLevel(selectList, ",").map((tok) => ({ expr: literalFromToken(tok), alias: null }));

  const select: NormalizedSelect = {
    kind: "select",
    distinct: false,
    distinctOn: null,
    items,
    from: { base: table, joins: [] },
    where: whereClause !== null ? parseCondition(whereClause) : null,
    groupBy: [],
    having: null,
    orderBy: [],
    limit: { limit: null, offset: null },
    unsupported: [],
  };

  if (limitClause !== null) {
    const n = Number.parseInt(limitClause, 10);
    if (!Number.isNaN(n)) select.limit.limit = n;
  }

  return { ok: true, select };
}