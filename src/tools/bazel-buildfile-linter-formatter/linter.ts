import type {
  Diagnostic,
  FileKind,
  LintOptions,
  LintResult,
  LoadCall,
  ParseResult,
  RuleId,
  Severity,
} from "./types";
import { parse } from "./parser";

interface EmitArgs {
  fileKind: FileKind;
  out: Diagnostic[];
}

const knownDeprecatedAttrs = new Set(["deprecation", "direct_deprecation"]);

const canonicalRuleOrder: RuleId[] = [
  "bzl/unbalanced-parens",
  "bzl/parse",
  "bzl/empty-load",
  "bzl/load-order",
  "bzl/load-args-sorted",
  "bzl/duplicate-load",
  "bzl/unused-load",
  "bzl/trailing-comma",
  "bzl/double-quote",
  "bzl/glob-unsorted",
  "bzl/rule-name-order",
  "bzl/deprecated-name",
  "bzl/tabs",
];

function push(
  out: Diagnostic[],
  line: number,
  col: number,
  severity: Severity,
  ruleId: RuleId,
  message: string,
  suggestion?: string,
): void {
  out.push({ line, col, severity, ruleId, message, suggestion });
}

function ruleTabs(parsed: ParseResult, out: Diagnostic[]): void {
  const seenLines = new Set<number>();
  const src = parsed.source;
  let line = 1;
  let col = 1;
  for (let i = 0; i < src.length; i += 1) {
    const c = src.charAt(i);
    if (c === "\t" && !seenLines.has(line)) {
      seenLines.add(line);
      push(out, line, col, "info", "bzl/tabs", "Tab character used; prefer spaces for indentation.");
    }
    if (c === "\n") {
      line += 1;
      col = 1;
    } else {
      col += 1;
    }
  }
}

function ruleLoadOrder(parsed: ParseResult, out: Diagnostic[]): void {
  const { statements, loads } = parsed;
  if (loads.length === 0) return;
  let firstNonLoad = -1;
  for (const s of statements) {
    if (s.name !== "load") {
      firstNonLoad = s.startLine;
      break;
    }
  }
  if (firstNonLoad === -1) return;
  for (const l of loads) {
    if (l.startLine > firstNonLoad) {
      push(
        out,
        l.startLine,
        l.startCol,
        "warning",
        "bzl/load-order",
        "`load()` statement must appear before any other statement.",
        "Move all load() calls to the top of the file.",
      );
    }
  }
}

function ruleLoadArgsSorted(parsed: ParseResult, out: Diagnostic[]): void {
  for (const l of parsed.loads) {
    for (let i = 0; i + 1 < l.symbols.length; i += 1) {
      const a = l.symbols[i];
      const b = l.symbols[i + 1];
      if (a !== undefined && b !== undefined && a > b) {
        push(
          out,
          l.startLine,
          l.startCol,
          "warning",
          "bzl/load-args-sorted",
          `Symbols in load(${JSON.stringify(l.label)}) are not sorted.`,
          "Sort symbol names alphabetically.",
        );
        break;
      }
    }
  }
}

function ruleDuplicateLoad(parsed: ParseResult, out: Diagnostic[]): void {
  const seen = new Map<string, LoadCall>();
  for (const l of parsed.loads) {
    if (!l.label) continue;
    const prev = seen.get(l.label);
    if (prev) {
      push(
        out,
        l.startLine,
        l.startCol,
        "warning",
        "bzl/duplicate-load",
        `Duplicate load of ${JSON.stringify(l.label)}.`,
        "Merge symbols into a single load() call.",
      );
    } else {
      seen.set(l.label, l);
    }
  }
}

function ruleUnusedLoad(parsed: ParseResult, out: Diagnostic[]): void {
  const src = parsed.source;
  const ids = new Map<string, number>();
  for (const t of parsed.tokens) {
    if (t.kind !== "ident") continue;
    const word = src.slice(t.start, t.end);
    ids.set(word, (ids.get(word) ?? 0) + 1);
  }
  for (const l of parsed.loads) {
    for (const sym of l.symbols) {
    const count = ids.get(sym) ?? 0;
      if (count === 0) {
        push(
          out,
          l.startLine,
          l.startCol,
          "info",
          "bzl/unused-load",
          `Loaded symbol ${JSON.stringify(sym)} appears unused.`,
          "Remove the symbol from load() if it is not referenced.",
        );
      }
    }
  }
}

function ruleTrailingComma(parsed: ParseResult, out: Diagnostic[]): void {
  for (const s of parsed.statements) {
    if (s.startLine === s.endLine) continue;
    const raw = s.raw;
    const end = raw.lastIndexOf(")");
    if (end === -1) continue;
    let k = end - 1;
    while (k >= 0) {
      const c = raw.charAt(k);
      if (c === " " || c === "\t" || c === "\n" || c === "\r") {
        k -= 1;
        continue;
      }
      if (c === "#") {
        const nl = raw.lastIndexOf("\n", k);
        if (nl === -1) break;
        k = nl - 1;
        continue;
      }
      break;
    }
    if (k < 0) continue;
    const c = raw.charAt(k);
    if (c !== ",") {
      push(
        out,
        s.endLine,
        1,
        "warning",
        "bzl/trailing-comma",
        "Multiline call must end its argument list with a trailing comma.",
        "Add a comma after the final argument.",
      );
    }
  }
}

function ruleDoubleQuote(parsed: ParseResult, out: Diagnostic[]): void {
  const src = parsed.source;
  for (const t of parsed.tokens) {
    if (t.kind !== "string") continue;
    const c = src.charAt(t.start);
    if (c === "'") {
      push(
        out,
        t.line,
        t.col,
        "warning",
        "bzl/double-quote",
        "Prefer double-quoted string literals.",
        "Convert ' to \".",
      );
    }
  }
}

function ruleGlobUnsorted(parsed: ParseResult, out: Diagnostic[]): void {
  const src = parsed.source;
  for (const s of parsed.statements) {
    if (s.name !== "glob") continue;
    const lbr = src.indexOf("[", s.offset);
    const rbr = src.indexOf("]", s.offset);
    if (lbr === -1 || rbr === -1 || rbr < lbr) continue;
    const inner = src.slice(lbr + 1, rbr);
    const list = splitTopLevel(inner);
    for (let i = 0; i + 1 < list.length; i += 1) {
      const a = list[i];
      const b = list[i + 1];
      if (a !== undefined && b !== undefined && a.localeCompare(b) > 0) {
        push(
          out,
          s.startLine,
          s.startCol,
          "warning",
          "bzl/glob-unsorted",
          "Patterns inside glob() are not sorted.",
          "Sort glob() patterns alphabetically.",
        );
        break;
      }
    }
  }
}

function splitTopLevel(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let buf = "";
  let inStr: string | null = null;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charAt(i);
    if (inStr) {
      buf += c;
      if (c === "\\") {
        buf += text.charAt(i + 1);
        i += 1;
        continue;
      }
      if (c === inStr) inStr = null;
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
      out.push(buf.trim());
      buf = "";
      continue;
    }
    buf += c;
  }
  if (buf.trim() !== "") out.push(buf.trim());
  return out.map((s) => s.replace(/^['"]|['"]$/g, "")).filter((s) => s.length > 0);
}

function ruleRuleNameOrder(parsed: ParseResult, out: Diagnostic[]): void {
  const src = parsed.source;
  for (const s of parsed.statements) {
    if (s.name === "load" || s.name === "glob" || s.name === "select") continue;
    const inner = src.slice(s.offset, s.offset + s.raw.length);
    const lp = inner.indexOf("(");
    if (lp === -1) continue;
    const body = inner.slice(lp + 1);
    const firstKey = firstKeyName(body);
    if (firstKey === null) continue;
    if (firstKey === "name") continue;
    if (body.indexOf("name") === -1) continue;
    const namePos = indexOfAttr(body, "name");
    const keyPos = indexOfAttr(body, firstKey);
    if (namePos !== -1 && keyPos !== -1 && namePos > keyPos) {
      push(
        out,
        s.startLine,
        s.startCol,
        "warning",
        "bzl/rule-name-order",
        "`name` attribute should be the first attribute in a rule call.",
        "Move the name = ... argument to the top.",
      );
    }
  }
}

function firstKeyName(body: string): string | null {
  let depth = 0;
  let inStr: string | null = null;
  let i = 0;
  while (i < body.length) {
    const c = body.charAt(i);
    if (inStr) {
      if (c === "\\") {
        i += 2;
        continue;
      }
      if (c === inStr) inStr = null;
      i += 1;
      continue;
    }
    if (c === '"' || c === "'") {
      inStr = c;
      i += 1;
      continue;
    }
    if (c === "(" || c === "[" || c === "{") {
      depth += 1;
      i += 1;
      continue;
    }
    if (c === ")" || c === "]" || c === "}") {
      depth -= 1;
      i += 1;
      continue;
    }
    if (depth === 0 && (c === "_" || (c >= "a" && c <= "z"))) {
      let j = i;
      while (j < body.length && /[A-Za-z0-9_]/.test(body.charAt(j))) j += 1;
      let k = j;
      while (k < body.length && (body.charAt(k) === " " || body.charAt(k) === "\t")) k += 1;
      if (body.charAt(k) === "=" && body.charAt(k + 1) !== "=") {
        return body.slice(i, j);
      }
      i = j;
      continue;
    }
    i += 1;
  }
  return null;
}

function indexOfAttr(body: string, name: string): number {
  const re = new RegExp(`(^|[\\s,(])${name}\\s*=`, "m");
  const m = re.exec(body);
  return m ? m.index : -1;
}

function ruleDeprecatedName(parsed: ParseResult, out: Diagnostic[]): void {
  const src = parsed.source;
  for (const s of parsed.statements) {
    const inner = src.slice(s.offset, s.offset + s.raw.length);
    for (const attr of knownDeprecatedAttrs) {
      const re = new RegExp(`(^|[\\s,(])${attr}\\s*=`, "m");
      if (re.test(inner)) {
        push(
          out,
          s.startLine,
          s.startCol,
          "info",
          "bzl/deprecated-name",
          `Attribute ${JSON.stringify(attr)} is deprecated.`,
        );
      }
    }
  }
}

function ruleEmptyLoad(parsed: ParseResult, out: Diagnostic[]): void {
  for (const l of parsed.loads) {
    if (l.symbols.length === 0) {
      push(
        out,
        l.startLine,
        l.startCol,
        "error",
        "bzl/empty-load",
        "load() must include at least one symbol.",
      );
    }
  }
}

function severityOrder(s: Severity): number {
  return s === "error" ? 0 : s === "warning" ? 1 : 2;
}

export function lint(input: string, options: LintOptions): LintResult {
  const parsed = parse(input);
  const { fileKind } = options;

  const out: Diagnostic[] = [];
  for (const diag of parsed.errors) out.push(diag);

  const ctx: EmitArgs = { fileKind, out };

  if (fileKind === "build" || fileKind === "workspace" || fileKind === "bzl") {
    ruleEmptyLoad(parsed, ctx.out);
    ruleLoadOrder(parsed, ctx.out);
    ruleLoadArgsSorted(parsed, ctx.out);
    ruleDuplicateLoad(parsed, ctx.out);
    ruleUnusedLoad(parsed, ctx.out);
    ruleTrailingComma(parsed, ctx.out);
    ruleDoubleQuote(parsed, ctx.out);
    ruleGlobUnsorted(parsed, ctx.out);
    ruleRuleNameOrder(parsed, ctx.out);
    ruleDeprecatedName(parsed, ctx.out);
    ruleTabs(parsed, ctx.out);
  }

  const ruleIndex = (id: RuleId): number => canonicalRuleOrder.indexOf(id);
  out.sort((a, b) => {
    if (a.line !== b.line) return a.line - b.line;
    if (a.col !== b.col) return a.col - b.col;
    const ri = ruleIndex(a.ruleId) - ruleIndex(b.ruleId);
    if (ri !== 0) return ri;
    return severityOrder(a.severity) - severityOrder(b.severity);
  });

  const counts = { error: 0, warning: 0, info: 0 };
  for (const d of out) {
    if (d.severity === "error") counts.error += 1;
    else if (d.severity === "warning") counts.warning += 1;
    else counts.info += 1;
  }

  return { diagnostics: out, counts };
}

export {
  ruleEmptyLoad,
  ruleLoadOrder,
  ruleLoadArgsSorted,
  ruleDuplicateLoad,
  ruleUnusedLoad,
  ruleTrailingComma,
  ruleDoubleQuote,
  ruleGlobUnsorted,
  ruleRuleNameOrder,
  ruleDeprecatedName,
  ruleTabs,
  splitTopLevel,
};