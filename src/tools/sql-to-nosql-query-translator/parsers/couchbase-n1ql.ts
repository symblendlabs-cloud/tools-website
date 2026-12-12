import type {
  NormCondition,
  NormExpr,
  NormalizedSelect,
  NormTableRef,
} from "../types";

export interface ParseN1qlResult {
  ok: true;
  select: NormalizedSelect;
}

export interface ParseN1qlError {
  ok: false;
  error: string;
}

export type ParseN1qlOutput = ParseN1qlResult | ParseN1qlError;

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
  const agg = t.match(/^(COUNT|SUM|AVG|MIN|MAX)\s*\(\s*(\*|[A-Za-z0-9_.]+)\s*\)$/i);
  if (agg !== null && agg[1] !== undefined && agg[2] !== undefined) {
    const fn = agg[1].toUpperCase() as "COUNT" | "SUM" | "AVG" | "MIN" | "MAX";
    const inner = agg[2];
    const column = inner === "*" ? null : { name: inner, table: null };
    return { kind: "aggregate", aggregate: { func: fn, column, distinct: false } };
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
    if (ch === "'" || ch === '"' || ch === "`") {
      inString = ch;
      buf += ch;
      continue;
    }
    if (ch === "(" || ch === "[") depth += 1;
    if (ch === ")" || ch === "]") depth -= 1;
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
    if (ch === "'" || ch === '"' || ch === "`") {
      inString = ch;
      continue;
    }
    if (ch === "(" || ch === "[") depth += 1;
    if (ch === ")" || ch === "]") depth -= 1;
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
    return { kind: "logical", operator: "OR", left: parseCondition(orParts.head), right: parseCondition(orParts.tail) };
  }
  const andParts = splitByKeyword(text, "AND");
  if (andParts.tail !== null) {
    return { kind: "logical", operator: "AND", left: parseCondition(andParts.head), right: parseCondition(andParts.tail) };
  }
  const notMatch = text.match(/^NOT\s+(.+)$/i);
  if (notMatch !== null && notMatch[1] !== undefined) {
    return { kind: "not", expr: parseCondition(notMatch[1]) };
  }
  const likeMatch = text.match(/^([A-Za-z0-9_.]+)\s+LIKE\s+(.+)$/i);
  if (likeMatch !== null && likeMatch[1] !== undefined && likeMatch[2] !== undefined) {
    const lit = literalFromToken(likeMatch[2]);
    const pattern = lit.kind === "string" && lit.stringValue !== undefined ? lit.stringValue : "%";
    return { kind: "like", negated: false, column: { name: likeMatch[1], table: null }, pattern };
  }
  const inMatch = text.match(/^([A-Za-z0-9_.]+)\s+IN\s+(\[.*\])$/i);
  if (inMatch !== null && inMatch[1] !== undefined && inMatch[2] !== undefined) {
    const inner = inMatch[2].replace(/^\[|\]$/g, "");
    return {
      kind: "in",
      negated: false,
      column: { name: inMatch[1], table: null },
      values: splitTopLevel(inner, ",").map(literalFromToken),
    };
  }
  const betweenMatch = text.match(/^([A-Za-z0-9_.]+)\s+BETWEEN\s+(.+?)\s+AND\s+(.+)$/i);
  if (betweenMatch !== null && betweenMatch[1] !== undefined && betweenMatch[2] !== undefined && betweenMatch[3] !== undefined) {
    return {
      kind: "between",
      negated: false,
      column: { name: betweenMatch[1], table: null },
      low: literalFromToken(betweenMatch[2]),
      high: literalFromToken(betweenMatch[3]),
    };
  }
  const nullMatch = text.match(/^([A-Za-z0-9_.]+)\s+IS\s+(NOT\s+)?NULL$/i);
  if (nullMatch !== null && nullMatch[1] !== undefined) {
    return { kind: "is-null", negated: nullMatch[2] !== undefined, column: { name: nullMatch[1], table: null } };
  }
  const cmp = text.match(/^([A-Za-z0-9_.]+)\s*(=|<>|!=|<=|>=|<|>)\s*(.+)$/);
  if (cmp !== null && cmp[1] !== undefined && cmp[2] !== undefined && cmp[3] !== undefined) {
    const operator = cmp[2] === "<>" ? "!=" : (cmp[2] as "=" | "!=" | "<" | "<=" | ">" | ">=");
    return { kind: "comparison", operator, left: columnRef(cmp[1], null), right: literalFromToken(cmp[3]) };
  }
  return { kind: "unsupported", construct: text.trim() };
}

export function parseN1ql(text: string): ParseN1qlOutput {
  const trimmed = text.trim().replace(/;+$/, "").trim();
  if (!/^SELECT\s/i.test(trimmed)) {
    return { ok: false, error: "Only N1QL SELECT statements are supported by the N1QL parser." };
  }
  const fromSplit = splitByKeyword(trimmed, "FROM");
  if (fromSplit.tail === null) {
    return { ok: false, error: "N1QL SELECT is missing FROM." };
  }
  const selectList = fromSplit.head.replace(/^SELECT\s+/i, "").trim();
  const whereSplit = splitByKeyword(fromSplit.tail, "WHERE");
  const fromClause = whereSplit.head;
  const afterWhere = whereSplit.tail;
  const limitSplit = afterWhere !== null ? splitByKeyword(afterWhere, "LIMIT") : { head: "", tail: null };
  const whereClause = limitSplit.tail !== null ? limitSplit.head : afterWhere;
  const limitClause = limitSplit.tail;

  const tableParts = fromClause.split(/\s+/);
  const tableName = tableParts[0] ?? "";
  if (tableName === "") {
    return { ok: false, error: "N1QL SELECT is missing a bucket name." };
  }
  const table: NormTableRef = { table: tableName, schema: null, alias: null };

  const items = selectList === "*"
    ? [{ expr: { kind: "star" as const }, alias: null }]
    : splitTopLevel(selectList, ",").map((tok) => {
        const asMatch = tok.match(/^(.+?)\s+AS\s+([A-Za-z0-9_]+)$/i);
        if (asMatch !== null && asMatch[1] !== undefined && asMatch[2] !== undefined) {
          return { expr: literalFromToken(asMatch[1]), alias: asMatch[2] };
        }
        return { expr: literalFromToken(tok), alias: null };
      });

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