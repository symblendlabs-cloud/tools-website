import type { Diagnostic, Token, TokenType } from "./types";

const PUNCT_CHARS = new Set(["=", "{", "}", "[", "]", "(", ")", ",", "."]);

function isDigit(ch: string | undefined): boolean {
  return ch !== undefined && ch >= "0" && ch <= "9";
}

function isIdentifierStart(ch: string | undefined): boolean {
  if (ch === undefined) return false;
  return (
    (ch >= "a" && ch <= "z") ||
    (ch >= "A" && ch <= "Z") ||
    ch === "_" ||
    ch.charCodeAt(0) > 127
  );
}

function isIdentifierPart(ch: string | undefined): boolean {
  return isIdentifierStart(ch) || isDigit(ch) || ch === "-";
}

export interface LexResult {
  tokens: Token[];
  diagnostics: Diagnostic[];
}

export function lex(input: string): LexResult {
  const tokens: Token[] = [];
  const diagnostics: Diagnostic[] = [];
  let i = 0;
  let line = 1;
  let column = 1;

  function at(index: number): string {
    return input[index] ?? "";
  }

  function advance(count: number): void {
    for (let n = 0; n < count; n++) {
      if (at(i) === "\n") {
        line += 1;
        column = 1;
      } else {
        column += 1;
      }
      i += 1;
    }
  }

  function push(type: TokenType, value: string, startLine: number, startColumn: number): void {
    tokens.push({ type, value, line: startLine, column: startColumn });
  }

  function readHeredoc(): void {
    const startLine = line;
    const startColumn = column;
    advance(2);
    let marker = "";
    while (i < input.length && isIdentifierPart(at(i))) {
      marker += at(i);
      advance(1);
    }
    if (marker.length === 0) {
      diagnostics.push({
        severity: "error",
        code: "hcl.lex.heredoc-marker",
        message: "Heredoc marker is missing after <<.",
        line: startLine,
        column: startColumn,
      });
      return;
    }
    // Skip to end of the opening line.
    while (i < input.length && at(i) !== "\n") {
      advance(1);
    }
    if (i < input.length) advance(1);

    let body = "";
    let terminated = false;
    while (i < input.length) {
      let lineStart = i;
      let lineEnd = lineStart;
      while (lineEnd < input.length && at(lineEnd) !== "\n") {
        lineEnd += 1;
      }
      let lineText = input.slice(lineStart, lineEnd);
      if (lineText.endsWith("\r")) {
        lineText = lineText.slice(0, -1);
      }
      if (lineText === marker) {
        advance(lineEnd - i);
        terminated = true;
        break;
      }
      body += lineText;
      if (lineEnd < input.length) {
        body += "\n";
        advance(lineEnd - i + 1);
      } else {
        advance(lineEnd - i);
      }
    }

    if (!terminated) {
      diagnostics.push({
        severity: "error",
        code: "hcl.lex.heredoc-unterminated",
        message: `Heredoc <<${marker} is not terminated.`,
        line: startLine,
        column: startColumn,
      });
    }

    push("string", body, startLine, startColumn);
  }

  while (i < input.length) {
    const ch = at(i);
    const startLine = line;
    const startColumn = column;

    if (ch === "\r") {
      advance(1);
      continue;
    }

    if (ch === "\n") {
      push("newline", "\n", startLine, startColumn);
      advance(1);
      continue;
    }

    if (ch === " " || ch === "\t") {
      advance(1);
      continue;
    }

    if (ch === "#") {
      while (i < input.length && at(i) !== "\n") advance(1);
      continue;
    }

    if (ch === "/" && at(i + 1) === "/") {
      while (i < input.length && at(i) !== "\n") advance(1);
      continue;
    }

    if (ch === "/" && at(i + 1) === "*") {
      advance(2);
      let closed = false;
      while (i < input.length) {
        if (at(i) === "*" && at(i + 1) === "/") {
          advance(2);
          closed = true;
          break;
        }
        advance(1);
      }
      if (!closed) {
        diagnostics.push({
          severity: "error",
          code: "hcl.lex.comment-unterminated",
          message: "Block comment /* is not terminated.",
          line: startLine,
          column: startColumn,
        });
      }
      continue;
    }

    if (ch === "<" && at(i + 1) === "<") {
      readHeredoc();
      continue;
    }

    if (ch === '"') {
      advance(1);
      let value = "";
      let closed = false;
      while (i < input.length) {
        const c = at(i);
        if (c === "\\") {
          const next = at(i + 1);
          if (next === "n") {
            value += "\n";
            advance(2);
            continue;
          }
          if (next === "t") {
            value += "\t";
            advance(2);
            continue;
          }
          if (next === "r") {
            value += "\r";
            advance(2);
            continue;
          }
          if (next === '"') {
            value += '"';
            advance(2);
            continue;
          }
          if (next === "\\") {
            value += "\\";
            advance(2);
            continue;
          }
          if (next === "u") {
            const hex = input.slice(i + 2, i + 6);
            if (/^[0-9a-fA-F]{4}$/.test(hex)) {
              value += String.fromCharCode(parseInt(hex, 16));
              advance(6);
              continue;
            }
          }
          value += c;
          advance(1);
          continue;
        }
        if (c === '"') {
          advance(1);
          closed = true;
          break;
        }
        if (c === "\n") {
          break;
        }
        value += c;
        advance(1);
      }
      if (!closed) {
        diagnostics.push({
          severity: "error",
          code: "hcl.lex.string-unterminated",
          message: "String literal is not terminated.",
          line: startLine,
          column: startColumn,
        });
      }
      push("string", value, startLine, startColumn);
      continue;
    }

    if (isDigit(ch) || (ch === "-" && isDigit(at(i + 1) ?? ""))) {
      let value = "";
      if (ch === "-") {
        value += "-";
        advance(1);
      }
      while (i < input.length && isDigit(at(i))) {
        value += at(i);
        advance(1);
      }
      if (at(i) === ".") {
        value += ".";
        advance(1);
        while (i < input.length && isDigit(at(i))) {
          value += at(i);
          advance(1);
        }
      }
      if (at(i) === "e" || at(i) === "E") {
        value += at(i);
        advance(1);
        if (at(i) === "+" || at(i) === "-") {
          value += at(i);
          advance(1);
        }
        while (i < input.length && isDigit(at(i))) {
          value += at(i);
          advance(1);
        }
      }
      push("number", value, startLine, startColumn);
      continue;
    }

    if (isIdentifierStart(ch)) {
      let value = "";
      while (i < input.length && isIdentifierPart(at(i))) {
        value += at(i);
        advance(1);
      }
      if (value === "true" || value === "false") {
        push("boolean", value, startLine, startColumn);
      } else if (value === "null") {
        push("null", value, startLine, startColumn);
      } else {
        push("identifier", value, startLine, startColumn);
      }
      continue;
    }

    if (PUNCT_CHARS.has(ch)) {
      push("punct", ch, startLine, startColumn);
      advance(1);
      continue;
    }

    diagnostics.push({
      severity: "error",
      code: "hcl.lex.unexpected-char",
      message: `Unexpected character "${ch}".`,
      line: startLine,
      column: startColumn,
    });
    advance(1);
  }

  push("eof", "", line, column);
  return { tokens, diagnostics };
}