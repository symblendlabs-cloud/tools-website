import type { FormatOptions, FormatResult, FormatStyle, ParseResult } from "./types";
import { parse, restoreEndings } from "./parser";

/**
 * Format top-level calls conservatively:
 * - Preserve statements in place (no reordering).
 * - Multi-arg calls: one arg per line, 4-space indent, trailing comma.
 * - `load()` args one per line, sorted, trailing comma.
 * - Normalize `= ` spacing around keyword args.
 * - Prefer double quotes when the string body has no `"` and no unescaped `'`.
 */
export function format(input: string, options: FormatOptions): FormatResult {
  const parsed = parse(input);
  const style = options.style;

  if (parsed.errors.length > 0 && parsed.statements.length === 0) {
    return { output: restoreEndings(parsed.source, parsed.hadCRLF), changed: false };
  }

  let output = parsed.source;
  const stmts = [...parsed.statements].sort((a, b) => b.offset - a.offset);

  for (const s of stmts) {
    const original = output.slice(s.offset, s.offset + s.raw.length);
    const formatted = formatStatement(original, s.name, style);
    if (formatted !== original) {
      output = output.slice(0, s.offset) + formatted + output.slice(s.offset + s.raw.length);
    }
  }

  output = normalizeKeywordSpacing(output);

  const changed = output !== parsed.source;
  return { output: restoreEndings(output, parsed.hadCRLF), changed };
}

function formatStatement(raw: string, name: string, style: FormatStyle): string {
  if (name === "load") return formatLoad(raw);
  return formatGeneric(raw, style);
}

function formatLoad(raw: string): string {
  const trimmed = raw.trim();
  const m = /^load\s*\(([\s\S]*)\)$/m.exec(trimmed);
  if (!m) return raw;
  const inner = m[1] ?? "";
  const parts = splitArgs(inner);
  if (parts.length === 0) return raw;
  const label = parts[0];
  if (label === undefined) return raw;
  const rest = parts.slice(1);
  const sortedRest = [...rest].sort((a, b) => {
    const av = unquote(a);
    const bv = unquote(b);
    return av.localeCompare(bv);
  });
  const lines = [
    "load(",
    "    " + ensureTrailingComma(label),
    ...sortedRest.map((p) => "    " + ensureTrailingComma(p)),
    ")",
  ];
  return lines.join("\n");
}

function formatGeneric(raw: string, style: FormatStyle): string {
  const trimmed = raw.trim();
  const lp = trimmed.indexOf("(");
  if (lp === -1) return raw;
  const name = trimmed.slice(0, lp).trim();
  const rp = trimmed.lastIndexOf(")");
  if (rp === -1 || rp < lp) return raw;
  const body = trimmed.slice(lp + 1, rp);
  const args = splitArgs(body);
  if (args.length === 0) return name + "()";

  if (style === "compact") {
    const compactArgs = args.map((a) => a.trim().replace(/,$/, ""));
    const inline = `${name}(${compactArgs.join(", ")})`;
    if (inline.length <= 100) return inline;
  }

  if (args.length === 1) {
    const only = args[0];
    if (only !== undefined && !only.includes("\n") && !only.trim().startsWith("#")) {
      const one = `${name}(${only.trim()})`;
      if (one.length <= 100) return one;
    }
  }

  const lines = [`${name}(`];
  for (const a of args) {
    if (a.includes("\n")) {
      const reindented = a
        .split("\n")
        .map((ln, idx) => (idx === 0 ? "    " + ln.trim().replace(/^[\s,]+/, "") : reindentInner(ln)))
        .join("\n");
      lines.push(ensureTrailingComma(reindented));
    } else {
      lines.push("    " + ensureTrailingComma(a.trim().replace(/,$/, "")));
    }
  }
  lines.push(")");
  return lines.join("\n");
}

function reindentInner(line: string): string {
  const t = line.replace(/\s+$/, "");
  const trimmed = t.replace(/^\s+/, "");
  if (trimmed === "") return "";
  return "    " + trimmed;
}

function ensureTrailingComma(s: string): string {
  const t = s.replace(/\s+$/, "");
  if (t.endsWith(",")) return t;
  return t + ",";
}

/** Normalize `a = "x"` spacing. Leaves `==`, `!=`, `>=`, `<=` untouched. */
function normalizeKeywordSpacing(src: string): string {
  return src.replace(/([A-Za-z0-9_\]\)])\s*=\s*(?!=)/g, "$1 = ");
}

function splitArgs(body: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let buf = "";
  let inStr: string | null = null;
  let inLineComment = false;
  let inBlock = false;
  for (let i = 0; i < body.length; i += 1) {
    const c = body.charAt(i);
    if (inLineComment) {
      buf += c;
      if (c === "\n") inLineComment = false;
      continue;
    }
    if (inBlock) {
      buf += c;
      if (c === '"' && body.charAt(i + 1) === '"' && body.charAt(i + 2) === '"') {
        buf += '""';
        i += 2;
        inBlock = false;
      }
      continue;
    }
    if (inStr) {
      buf += c;
      if (c === "\\") {
        buf += body.charAt(i + 1);
        i += 1;
        continue;
      }
      if (c === inStr) inStr = null;
      continue;
    }
    if (c === "#") {
      inLineComment = true;
      buf += c;
      continue;
    }
    if (c === '"' && body.charAt(i + 1) === '"' && body.charAt(i + 2) === '"') {
      inBlock = true;
      buf += c;
      continue;
    }
    if (c === '"' || c === "'") {
      inStr = c;
      buf += c;
      continue;
    }
    if (c === "(" || c === "[" || c === "{") depth += 1;
    else if (c === ")" || c === "]" || c === "}") depth -= 1;
    if (c === "," && depth === 0) {
      out.push(buf);
      buf = "";
      continue;
    }
    buf += c;
  }
const tail = buf.trim();
  if (tail !== "" && !tail.startsWith("#")) out.push(buf);
  return out;
}

function unquote(s: string): string {
  const t = s.trim().replace(/,$/, "").trim();
  if (t.length >= 2) {
    const q = t.charAt(0);
    if ((q === '"' || q === "'") && t.charAt(t.length - 1) === q) return t.slice(1, -1);
  }
  return t;
}

export {
  splitArgs,
  normalizeKeywordSpacing,
  ensureTrailingComma,
  formatStatement,
  unquote,
};
export type { ParseResult };
