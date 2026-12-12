import type { NormalizedStatement, Note, Reason } from "../types";
import { emitSqlStatement } from "./sql";

export interface SqlShimModule {
  translate: (statement: NormalizedStatement) => SqlShimOutput;
}

export type SqlShimOutput =
  | { ok: true; output: string; notes: Note[] }
  | { ok: false; reasons: Reason[] };

export function translate(statement: NormalizedStatement): SqlShimOutput {
  return {
    ok: false,
    reasons: [
      {
        code: "SQL_SHIM_NOT_DIRECT",
        severity: "error",
        construct: "dispatch",
        target: statement.kind === "unsupported" ? "postgres" : "postgres",
        message:
          "SQL targets are emitted directly by translate.ts, not through the async loader. This shim exists only to keep the loader map total.",
        workaround: "Call emitSqlStatement(dialect, statement) from translate.ts.",
      },
    ],
  };
}

export { emitSqlStatement };