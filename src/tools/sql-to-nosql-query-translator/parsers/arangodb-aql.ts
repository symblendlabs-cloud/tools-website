import type {
  NormCondition,
  NormExpr,
  NormalizedSelect,
  NormTableRef,
} from "../types";

export interface ParseAqlResult {
  ok: true;
  select: NormalizedSelect;
}

export interface ParseAqlError {
  ok: false;
  error: string;
}

export type ParseAqlOutput = ParseAqlResult | ParseAqlError;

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
  const dotted = t.match(/^([A-Za-z0-9_]+)\.([A-Za-z0-9_]+)$/);
  if (dotted !== null && dotted[1] !== undefined && dotted[2] !== undefined) {
    return { kind: "column", column: { name: dotted[2], table: dotted[1] } };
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
    if (ch === "'" || ch === '"') {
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
  const cmp = text.match(/^([A-Za-z0-9_.]+)\s*(==|=|<>|!=|<=|>=|<|>)\s*(.+)$/);
  if (cmp !== null && cmp[1] !== undefined && cmp[2] !== undefined && cmp[3] !== undefined) {
    const raw = cmp[2];
    const operator = raw === "==" ? "=" : raw === "<>" ? "!=" : (raw as "=" | "!=" | "<" | "<=" | ">" | ">=");
    return { kind: "comparison", operator, left: columnRef(cmp[1], null), right: literalFromToken(cmp[3]) };
  }
  return { kind: "unsupported", construct: text.trim() };
}

export function parseAql(text: string): ParseAqlOutput {
  const trimmed = text.trim().replace(/;+$/, "").trim();
  const forMatch = trimmed.match(/^FOR\s+([A-Za-z0-9_]+)\s+IN\s+([A-Za-z0-9_]+)([\s\S]*)$/i);
  if (forMatch === null || forMatch[1] === undefined || forMatch[2] === undefined) {
    return { ok: false, error: "AQL query must start with FOR <var> IN <collection>." };
  }
  const variable = forMatch[1];
  const collection = forMatch[2];
  const rest = forMatch[3] ?? "";

  const table: NormTableRef = { table: collection, schema: null, alias: variable };

  const filterSplit = splitByKeyword(rest, "FILTER");
  const afterFilter = filterSplit.tail;
  const sortSplit = afterFilter !== null ? splitByKeyword(afterFilter, "SORT") : { head: "", tail: null };
  const filterExpr = sortSplit.tail !== null ? sortSplit.head : afterFilter;
  const afterSort = sortSplit.tail;
  const limitSplit = afterSort !== null ? splitByKeyword(afterSort, "LIMIT") : { head: "", tail: null };
  const sortExpr = limitSplit.tail !== null ? limitSplit.head : afterSort;
  const limitExpr = limitSplit.tail;

  const returnMatch = trimmed.match(/\bRETURN\b([\s\S]*)$/i);
  const returnClause = returnMatch !== null && returnMatch[1] !== undefined ? returnMatch[1].trim() : "";

  const items: NormalizedSelect["items"] = [];
  if (returnClause === "" || returnClause === variable) {
    items.push({ expr: { kind: "star" }, alias: null });
  } else if (returnClause.startsWith("{")) {
    const inner = returnClause.replace(/^\{|\}$/g, "");
    for (const pair of splitTopLevel(inner, ",")) {
      const kv = pair.split(":");
      const key = kv[0];
      const value = kv[1];
      if (key !== undefined && value !== undefined) {
        items.push({ expr: literalFromToken(value), alias: key.trim() });
      }
    }
  } else {
    const parts = splitTopLevel(returnClause, ",");
    for (const p of parts) {
      const asMatch = p.match(/^(.+?)\s+AS\s+([A-Za-z0-9_]+)$/i);
      if (asMatch !== null && asMatch[1] !== undefined && asMatch[2] !== undefined) {
        items.push({ expr: literalFromToken(asMatch[1]), alias: asMatch[2] });
      } else {
        items.push({ expr: literalFromToken(p), alias: null });
      }
    }
  }
  if (items.length === 0) {
    items.push({ expr: { kind: "star" }, alias: null });
  }

  const select: NormalizedSelect = {
    kind: "select",
    distinct: false,
    distinctOn: null,
    items,
    from: { base: table, joins: [] },
    where: filterExpr !== null && filterExpr !== "" ? parseCondition(filterExpr) : null,
    groupBy: [],
    having: null,
    orderBy: [],
    limit: { limit: null, offset: null },
    unsupported: [],
  };

  if (sortExpr !== null && sortExpr !== "") {
    for (const s of splitTopLevel(sortExpr, ",")) {
      const m = s.trim().match(/^([A-Za-z0-9_.]+)(\s+(ASC|DESC))?$/i);
      if (m !== null && m[1] !== undefined) {
        select.orderBy.push({
          column: { name: m[1], table: null },
          direction: m[3] !== undefined && /DESC/i.test(m[3]) ? "DESC" : "ASC",
          nulls: null,
        });
      }
    }
  }

  if (limitExpr !== null && limitExpr !== "") {
    const m = limitExpr.match(/^(\d+)\s*,\s*(\d+)$/);
    if (m !== null && m[1] !== undefined && m[2] !== undefined) {
      select.limit.offset = Number.parseInt(m[1], 10);
      select.limit.limit = Number.parseInt(m[2], 10);
    } else {
      const n = Number.parseInt(limitExpr, 10);
      if (!Number.isNaN(n)) select.limit.limit = n;
    }
  }

  return { ok: true, select };
}