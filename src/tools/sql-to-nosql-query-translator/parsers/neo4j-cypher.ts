import type {
  NormCondition,
  NormExpr,
  NormalizedSelect,
  NormTableRef,
} from "../types";

export interface ParseCypherResult {
  ok: true;
  select: NormalizedSelect;
}

export interface ParseCypherError {
  ok: false;
  error: string;
}

export type ParseCypherOutput = ParseCypherResult | ParseCypherError;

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
    if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    if (ch === ")" || ch === "]" || ch === "}") depth -= 1;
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
    if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    if (ch === ")" || ch === "]" || ch === "}") depth -= 1;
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

function parseNodePattern(text: string): { label: string; variable: string | null } | null {
  const m = text.trim().match(/^\(\s*([A-Za-z0-9_]*)\s*(?::([A-Za-z0-9_]+))?\s*\)$/);
  if (m === null) return null;
  const variable = m[1] !== undefined && m[1] !== "" ? m[1] : null;
  const label = m[2] !== undefined && m[2] !== "" ? m[2] : "nodes";
  return { label, variable };
}

export function parseCypher(text: string): ParseCypherOutput {
  const trimmed = text.trim().replace(/;+$/, "").trim();
  const matchSplit = splitByKeyword(trimmed, "MATCH");
  if (matchSplit.head !== "" || matchSplit.tail === null) {
    return { ok: false, error: "Cypher query must start with MATCH." };
  }
  const whereSplit = splitByKeyword(matchSplit.tail, "WHERE");
  const matchClause = whereSplit.head;
  const afterWhere = whereSplit.tail;

  let whereClause: string | null = null;
  let returnClause = "";
  let patternText = matchClause;

  if (afterWhere !== null) {
    const returnSplit = splitByKeyword(afterWhere, "RETURN");
    whereClause = returnSplit.head;
    returnClause = returnSplit.tail ?? "";
  } else {
    const returnSplit = splitByKeyword(matchClause, "RETURN");
    patternText = returnSplit.head;
    returnClause = returnSplit.tail ?? "";
  }

  const nodePattern = parseNodePattern(patternText);
  if (nodePattern === null) {
    return {
      ok: false,
      error:
        "Only single-node Cypher MATCH patterns are supported. Relationship patterns are reported as unsupported.",
    };
  }

  const table: NormTableRef = {
    table: nodePattern.label,
    schema: null,
    alias: nodePattern.variable,
  };

  const items: NormalizedSelect["items"] = [];
  const returnTrim = returnClause.trim();
  if (returnTrim === "" || returnTrim === "*" || (nodePattern.variable !== null && returnTrim === nodePattern.variable)) {
    items.push({ expr: { kind: "star" }, alias: null });
  } else {
    for (const part of splitTopLevel(returnTrim, ",")) {
      const asMatch = part.match(/^(.+?)\s+AS\s+([A-Za-z0-9_]+)$/i);
      if (asMatch !== null && asMatch[1] !== undefined && asMatch[2] !== undefined) {
        items.push({ expr: literalFromToken(asMatch[1]), alias: asMatch[2] });
      } else {
        items.push({ expr: literalFromToken(part), alias: null });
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
    where: whereClause !== null && whereClause !== "" ? parseCondition(whereClause) : null,
    groupBy: [],
    having: null,
    orderBy: [],
    limit: { limit: null, offset: null },
    unsupported: [],
  };

  const limitMatch = trimmed.match(/\bLIMIT\s+(\d+)/i);
  if (limitMatch !== null && limitMatch[1] !== undefined) {
    const n = Number.parseInt(limitMatch[1], 10);
    if (!Number.isNaN(n)) select.limit.limit = n;
  }
  const skipMatch = trimmed.match(/\bSKIP\s+(\d+)/i);
  if (skipMatch !== null && skipMatch[1] !== undefined) {
    const n = Number.parseInt(skipMatch[1], 10);
    if (!Number.isNaN(n)) select.limit.offset = n;
  }

  return { ok: true, select };
}