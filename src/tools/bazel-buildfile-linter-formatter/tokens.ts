import type { Token } from "./types";

export interface TokenizeResult {
  tokens: Token[];
  unbalanced: boolean;
  unbalancedAt?: { line: number; col: number; token: string };
}

const isIdentStart = (c: string): boolean =>
  (c >= "A" && c <= "Z") || (c >= "a" && c <= "z") || c === "_";

const isIdentPart = (c: string): boolean => isIdentStart(c) || (c >= "0" && c <= "9");

/**
 * Lossless tokenizer for Bazel/Starlark source. Never throws.
 * Caller must pass LF-normalized source.
 */
export function tokenize(source: string): TokenizeResult {
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  let col = 1;

  const stack: { opener: "\u0028" | "\u005B" | "\u007B"; line: number; col: number }[] = [];
  let unbalanced = false;
  let unbalancedAt: TokenizeResult["unbalancedAt"];

  const push = (kind: Token["kind"], start: number, end: number, sl: number, sc: number): void => {
    tokens.push({ kind, start, end, line: sl, col: sc });
  };

  const advance = (from: number, to: number): void => {
    for (let k = from; k < to; k++) {
      if (source.charAt(k) === "\n") {
        line += 1;
        col = 1;
      } else {
        col += 1;
      }
    }
  };

  const chr = (idx: number): string | undefined => source.charAt(idx) || undefined;

  while (i < source.length) {
    const ch = source.charAt(i);
    const sl = line;
    const sc = col;

    if (ch === "\n") {
      push("newline", i, i + 1, sl, sc);
      advance(i, i + 1);
      i += 1;
      continue;
    }

    if (ch === "#") {
      let j = i;
      while (j < source.length && source.charAt(j) !== "\n") j += 1;
      push("comment", i, j, sl, sc);
      advance(i, j);
      i = j;
      continue;
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      if (chr(j) === quote && chr(j + 1) === quote) {
        j += 2;
        while (j < source.length) {
          if (chr(j) === "\\") {
            j += 2;
            continue;
          }
          if (chr(j) === quote && chr(j + 1) === quote && chr(j + 2) === quote) {
            j += 3;
            break;
          }
          j += 1;
        }
      } else {
        while (j < source.length) {
          const c = chr(j);
          if (c === "\\") {
            j += 2;
            continue;
          }
          if (c === quote) {
            j += 1;
            break;
          }
          if (c === "\n") break;
          j += 1;
        }
      }
      if (j > source.length) j = source.length;
      push("string", i, j, sl, sc);
      advance(i, j);
      i = j;
      continue;
    }

    if (ch === "\u0028") {
      stack.push({ opener: "\u0028", line: sl, col: sc });
      push("lparen", i, i + 1, sl, sc);
      advance(i, i + 1);
      i += 1;
      continue;
    }
    if (ch === "\u0029") {
      const top = stack.pop();
      if (!top || top.opener !== "\u0028") {
        unbalanced = true;
        if (!unbalancedAt) unbalancedAt = { line: sl, col: sc, token: ")" };
      }
      push("rparen", i, i + 1, sl, sc);
      advance(i, i + 1);
      i += 1;
      continue;
    }
    if (ch === "\u005B") {
      stack.push({ opener: "\u005B", line: sl, col: sc });
      push("lbracket", i, i + 1, sl, sc);
      advance(i, i + 1);
      i += 1;
      continue;
    }
    if (ch === "\u005D") {
      const top = stack.pop();
      if (!top || top.opener !== "\u005B") {
        unbalanced = true;
        if (!unbalancedAt) unbalancedAt = { line: sl, col: sc, token: "]" };
      }
      push("rbracket", i, i + 1, sl, sc);
      advance(i, i + 1);
      i += 1;
      continue;
    }
    if (ch === "\u007B") {
      stack.push({ opener: "\u007B", line: sl, col: sc });
      push("brace_l", i, i + 1, sl, sc);
      advance(i, i + 1);
      i += 1;
      continue;
    }
    if (ch === "\u007D") {
      const top = stack.pop();
      if (!top || top.opener !== "\u007B") {
        unbalanced = true;
        if (!unbalancedAt) unbalancedAt = { line: sl, col: sc, token: "}" };
      }
      push("brace_r", i, i + 1, sl, sc);
      advance(i, i + 1);
      i += 1;
      continue;
    }

    if (isIdentStart(ch)) {
      let j = i + 1;
      while (j < source.length && isIdentPart(source.charAt(j))) j += 1;
      push("ident", i, j, sl, sc);
      advance(i, j);
      i = j;
      continue;
    }

    push("other", i, i + 1, sl, sc);
    advance(i, i + 1);
    i += 1;
  }

  if (stack.length > 0) {
    unbalanced = true;
    if (!unbalancedAt) {
      const top = stack[stack.length - 1];
      if (top) unbalancedAt = { line: top.line, col: top.col, token: top.opener };
    }
  }

  return { tokens, unbalanced, unbalancedAt };
}