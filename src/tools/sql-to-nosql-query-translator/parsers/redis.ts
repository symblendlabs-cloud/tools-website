
import type {
  NormCondition,
  NormExpr,
  NormalizedSelect,
  NormTableRef,
} from "../types";

export interface ParseRedisResult {
  ok: true;
  select: NormalizedSelect;
}

export interface ParseRedisError {
  ok: false;
  error: string;
}

export type ParseRedisOutput = ParseRedisResult | ParseRedisError;

function columnRef(name: string, table: string | null): NormExpr {
  return { kind: "column", column: { name, table } };
}

function literalFromToken(token: string): NormExpr {
  const t = token.trim();
  if (/^-?\d+(\.\d+)?$/.test(t)) return { kind: "number", numberValue: Number.parseFloat(t) };
  if (t.startsWith('"') && t.endsWith('"')) return { kind: "string", stringValue: t.slice(1, -1) };
  return { kind: "string", stringValue: t };
}

function splitTokens(text: string): string[] {
  const out: string[] = [];
  let inString = false;
  let buf = "";
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"') {
      inString = !inString;
      buf += ch;
      continue;
    }
    if (/\s/.test(ch ?? "") && !inString) {
      if (buf.trim() !== "") out.push(buf);
      buf = "";
      continue;
    }
    buf += ch;
  }
  if (buf.trim() !== "") out.push(buf);
  return out;
}

function parseTextToken(token: string): NormCondition {
  const t = token.trim();
  if (t === "*") {
    return { kind: "unsupported", construct: "redis match-all" };
  }
  if (t.includes("|")) {
    return {
      kind: "in",
      negated: false,
      column: { name: "text", table: null },
      values: t.split("|").map(literalFromToken),
    };
  }
  if (t.startsWith("@")) {
    const parts = t.slice(1).split(":");
    const field = parts[0] ?? "text";
    const value = parts[1] ?? "*";
    if (value === "*") {
      return { kind: "is-null", negated: true, column: { name: field, table: null } };
    }
    return {
      kind: "comparison",
      operator: "=",
      left: columnRef(field, null),
      right: literalFromToken(value),
    };
  }
  if (t.startsWith("-@")) {
    const parts = t.slice(2).split(":");
    const field = parts[0] ?? "text";
    return { kind: "is-null", negated: false, column: { name: field, table: null } };
  }
  if (t.includes("*")) {
    return {
      kind: "like",
      negated: false,
      column: { name: "text", table: null },
      pattern: t.replace(/\*/g, "%"),
    };
  }
  return {
    kind: "comparison",
    operator: "=",
    left: columnRef("text", null),
    right: literalFromToken(t),
  };
}

export function parseRedis(text: string): ParseRedisOutput {
  const trimmed = text.trim().replace(/^FT\.SEARCH\s+/i, "").trim();
  const tokens = splitTokens(trimmed);
  const indexName = tokens[0] ?? "idx";
  if (indexName.startsWith("-") || indexName.toUpperCase() === "FT.SEARCH") {
    return {
      ok: false,
      error: "Expected FT.SEARCH <index> <query> [options].",
    };
  }
  const queryToken = tokens[1];
  const optionTokens = tokens.slice(2);

  const table: NormTableRef = { table: indexName, schema: null, alias: null };

  const select: NormalizedSelect = {
    kind: "select",
    distinct: false,
    distinctOn: null,
    items: [{ expr: { kind: "star" }, alias: null }],
    from: { base: table, joins: [] },
    where: queryToken !== undefined ? parseTextToken(queryToken) : null,
    groupBy: [],
    having: null,
    orderBy: [],
    limit: { limit: null, offset: null },
    unsupported: [],
  };

  for (let i = 0; i < optionTokens.length; i += 1) {
    const tok = optionTokens[i];
    if (tok === undefined) continue;
    const upper = tok.toUpperCase();
    if (upper === "LIMIT") {
      const offRaw = optionTokens[i + 1];
      const limRaw = optionTokens[i + 2];
      if (offRaw !== undefined && limRaw !== undefined) {
        const off = Number.parseInt(offRaw, 10);
        const lim = Number.parseInt(limRaw, 10);
        if (!Number.isNaN(off)) select.limit.offset = off;
        if (!Number.isNaN(lim)) select.limit.limit = lim;
        i += 2;
      }
    } else if (upper === "RETURN") {
      const fields = optionTokens.slice(i + 1).filter((t) => t !== undefined && !/^[A-Z]+$/.test(t.toUpperCase()));
      if (fields.length > 0) {
        select.items = fields.map((f) => ({ expr: columnRef(f, null), alias: null }));
      }
      break;
    } else if (upper === "SORTBY") {
      const field = optionTokens[i + 1];
      const dir = optionTokens[i + 2];
      if (field !== undefined) {
        select.orderBy.push({
          column: { name: field, table: null },
          direction: dir !== undefined && /DESC/i.test(dir) ? "DESC" : "ASC",
          nulls: null,
        });
        i += 2;
      }
    } else if (upper === "NOCONTENT" || upper === "DIALECT") {
      if (upper === "DIALECT") i += 1;
    } else {
      select.unsupported.push({ kind: "unsupported", construct: `redis ${tok}` });
    }
  }

  return { ok: true, select };
}