import type {
  CallStatement,
  Diagnostic,
  LoadCall,
  ParseResult,
  Token,
} from "./types";
import { tokenize } from "./tokens";

const LOAD_NAME = "load";

/** find the next non-newline, non-comment token at or after index i */
function nextSignificant(tokens: Token[], i: number): number {
  let j = i;
  while (j < tokens.length) {
    const tok = tokens[j];
    if (tok === undefined) return -1;
    const k = tok.kind;
    if (k !== "newline" && k !== "comment") return j;
    j += 1;
  }
  return -1;
}

function at(tokens: Token[], i: number): Token | undefined {
  return tokens[i];
}

function stripQuotes(raw: string): string {
  if (raw.length >= 2) {
    const q = raw[0];
    if ((q === '"' || q === "'") && raw[raw.length - 1] === q) {
      return raw.slice(1, -1);
    }
  }
  return raw;
}

/** extract the label string (first string argument) from a load() token range */
function readFirstString(tokens: Token[], startIdx: number, endIdx: number, source: string): string {
  for (let i = startIdx; i < endIdx; i += 1) {
    const t = at(tokens, i);
    if (t === undefined) break;
    if (t.kind === "string") {
      return stripQuotes(source.slice(t.start, t.end));
    }
  }
  return "";
}

/** extract string literals at depth 0 within a token range */
function readSymbols(
  tokens: Token[],
  startIdx: number,
  endIdx: number,
  source: string,
): string[] {
  const out: string[] = [];
  let i = startIdx;
  let depth = 0;
  while (i < endIdx) {
    const t = at(tokens, i);
    if (t === undefined) break;
    if (t.kind === "lparen" || t.kind === "lbracket" || t.kind === "brace_l") depth += 1;
    else if (t.kind === "rparen" || t.kind === "rbracket" || t.kind === "brace_r") depth -= 1;
    else if (t.kind === "string" && depth === 0) {
      out.push(stripQuotes(source.slice(t.start, t.end)));
    }
    i += 1;
  }
  return out;
}

interface GroupedResult {
  statements: CallStatement[];
  loads: LoadCall[];
  errors: Diagnostic[];
}

function groupStatements(tokens: Token[], source: string): GroupedResult {
  const statements: CallStatement[] = [];
  const loads: LoadCall[] = [];
  const errors: Diagnostic[] = [];

  let depth = 0;
  let i = 0;

  while (i < tokens.length) {
    const t = at(tokens, i);
    if (t === undefined) break;

    if (t.kind === "lparen" || t.kind === "lbracket" || t.kind === "brace_l") {
      depth += 1;
      i += 1;
      continue;
    }
    if (t.kind === "rparen" || t.kind === "rbracket" || t.kind === "brace_r") {
      depth -= 1;
      if (depth < 0) depth = 0;
      i += 1;
      continue;
    }

    if (depth === 0 && t.kind === "ident") {
      const ni = nextSignificant(tokens, i + 1);
      const nextTok = ni !== -1 ? at(tokens, ni) : undefined;
      if (nextTok !== undefined && nextTok.kind === "lparen") {
        let d = 0;
        let j = ni;
        let foundEnd = -1;
        while (j < tokens.length) {
          const tk = at(tokens, j);
          if (tk === undefined) break;
          if (tk.kind === "lparen" || tk.kind === "lbracket" || tk.kind === "brace_l") d += 1;
          else if (tk.kind === "rparen" || tk.kind === "rbracket" || tk.kind === "brace_r") {
            d -= 1;
            if (d === 0) {
              foundEnd = j;
              break;
            }
            if (d < 0) break;
          }
          j += 1;
        }

        if (foundEnd === -1) {
          errors.push({
            line: t.line,
            col: t.col,
            severity: "error",
            ruleId: "bzl/unbalanced-parens",
            message: `Unbalanced parentheses in call to \`${source.slice(t.start, t.end)}\`.`,
          });
          break;
        }

        const endTok = at(tokens, foundEnd);
        if (endTok === undefined) break;
        const raw = source.slice(t.start, endTok.end);
        const name = source.slice(t.start, t.end);
        const stmt: CallStatement = {
          name,
          startLine: t.line,
          startCol: t.col,
          endLine: endTok.line,
          raw,
          offset: t.start,
        };
        statements.push(stmt);

        if (name === LOAD_NAME) {
          const innerStart = ni + 1;
          const innerEnd = foundEnd;
          const label = readFirstString(tokens, innerStart, innerEnd, source);
          const all = readSymbols(tokens, innerStart, innerEnd, source);
          const symbols = all.length > 0 && all[0] === label ? all.slice(1) : all;
          loads.push({
            startLine: t.line,
            startCol: t.col,
            label,
            symbols,
            raw,
            endLine: endTok.line,
          });
        }

        i = foundEnd + 1;
        continue;
      }
    }

    i += 1;
  }

  return { statements, loads, errors };
}

/** Public entrypoint. Tokenizes, groups top-level statements, extracts loads.
 *  Never throws; parse problems surface in `errors`. */
export function parse(input: string): ParseResult {
  const hadCRLF = input.indexOf("\r\n") !== -1;
  const source = hadCRLF ? input.replace(/\r\n/g, "\n") : input;

  const tok = tokenize(source);
  const errors: Diagnostic[] = [];
  if (tok.unbalanced && tok.unbalancedAt) {
    errors.push({
      line: tok.unbalancedAt.line,
      col: tok.unbalancedAt.col,
      severity: "error",
      ruleId: "bzl/unbalanced-parens",
      message: `Unbalanced \`${tok.unbalancedAt.token}\` in file.`,
    });
  }

  const grouped = groupStatements(tok.tokens, source);
  const allErrors = errors.concat(grouped.errors);

  return {
    source,
    hadCRLF,
    tokens: tok.tokens,
    statements: grouped.statements,
    loads: grouped.loads,
    errors: allErrors,
  };
}

/** Reconstruct LF source with original CRLF if necessary. */
export function restoreEndings(source: string, hadCRLF: boolean): string {
  if (!hadCRLF) return source;
  return source.replace(/\n/g, "\r\n");
}

export { stripQuotes };
export const __internal = {
  groupStatements,
  readFirstString,
  readSymbols,
  nextSignificant,
};