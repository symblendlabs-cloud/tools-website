import { useCallback, useMemo, useState } from "react";
import {
  OPERATORS,
  MAX_ROWS,
  encodeQuery,
  decodeQuery,
  getOperator,
  makeEmptyCondition,
  validateCondition,
  type Condition,
  type JoinType,
  type OperatorId,
  type ConditionError,
} from "./query-builder";

const SAMPLE_ENCODED = "active=true^stateIN1,2^ORassigned_toISEMPTY";

type Mode = "build" | "decode";

const joinOptions: readonly JoinType[] = ["AND", "OR", "NQ"];

const joinLabel = (j: JoinType): string => {
  if (j === "OR") return "OR";
  if (j === "NQ") return "New query";
  return "AND";
};

function ErrorList({ errors }: { errors: ConditionError[] }): React.ReactElement | null {
  if (errors.length === 0) return null;
  return (
    <div
      role="alert"
      className="rounded-lg border border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-900/30 p-4"
    >
      <h2 className="font-semibold text-red-800 dark:text-red-200">Error</h2>
      <ul className="mt-2 space-y-1">
        {errors.map((err, i) => (
          <li key={`${err.rowIndex}-${i}`} className="text-sm text-red-800 dark:text-red-200">
            <span className="font-mono text-xs">row {err.rowIndex + 1}</span>
            <span> — {err.message}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function ServicenowQueryBuilderUi(): React.ReactElement {
  const [mode, setMode] = useState<Mode>("build");
  const [rows, setRows] = useState<Condition[]>(() => [makeEmptyCondition("AND")]);
  const [decodeInput, setDecodeInput] = useState("");

  const rowErrors = useMemo((): ConditionError[] => {
    const out: ConditionError[] = [];
    rows.forEach((row, i): void => {
      const msg = validateCondition(row);
      if (msg !== null) out.push({ rowIndex: i, message: msg });
    });
    return out;
  }, [rows]);

  const encoded = useMemo((): string => encodeQuery(rows), [rows]);

  const decoded = useMemo((): { conditions: Condition[]; errors: ConditionError[] } => {
    if (decodeInput.trim().length === 0) return { conditions: [], errors: [] };
    return decodeQuery(decodeInput);
  }, [decodeInput]);

  const updateRow = useCallback((id: string, patch: Partial<Condition>): void => {
    setRows((prev): Condition[] =>
      prev.map((r): Condition => (r.id === id ? { ...r, ...patch } : r)),
    );
  }, []);

  const addRow = useCallback((): void => {
    setRows((prev): Condition[] => {
      if (prev.length >= MAX_ROWS) return prev;
      const last = prev[prev.length - 1];
      const join: JoinType = last ? last.join : "AND";
      return [...prev, makeEmptyCondition(join)];
    });
  }, []);

  const removeRow = useCallback((id: string): void => {
    setRows((prev): Condition[] => (prev.length <= 1 ? prev : prev.filter((r): boolean => r.id !== id)));
  }, []);

  const moveRow = useCallback((id: string, dir: -1 | 1): void => {
    setRows((prev): Condition[] => {
      const idx = prev.findIndex((r): boolean => r.id === id);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const a = copy[idx];
      const b = copy[target];
      if (!a || !b) return prev;
      copy[idx] = b;
      copy[target] = a;
      return copy;
    });
  }, []);

  const loadSample = useCallback((): void => {
    const r = decodeQuery(SAMPLE_ENCODED);
    setMode("decode");
    setDecodeInput(SAMPLE_ENCODED);
    if (r.conditions.length > 0) {
      setRows(r.conditions);
    }
  }, []);

  const clearAll = useCallback((): void => {
    setMode("build");
    setRows([makeEmptyCondition("AND")]);
    setDecodeInput("");
  }, []);

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 text-gray-900">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
          ServiceNow Query Builder
        </h1>
        <p className="text-gray-900 dark:text-gray-200">
          Build a ServiceNow encoded query (<span className="font-mono">sysparm_query</span>) from
          visual conditions, or decode an existing encoded query back into readable rows. All
          parsing and encoding run entirely in your browser; nothing is uploaded, logged, or stored.
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "build"}
          onClick={(): void => setMode("build")}
          className={
            mode === "build"
              ? "rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
              : "rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-1.5 text-sm font-medium text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
          }
        >
          Build
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "decode"}
          onClick={(): void => setMode("decode")}
          className={
            mode === "decode"
              ? "rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
              : "rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-1.5 text-sm font-medium text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
          }
        >
          Decode
        </button>
      </div>

      {mode === "build" ? (
        <section aria-label="Conditions" className="space-y-3">
          <h2 className="font-semibold text-gray-900 dark:text-gray-100">Conditions</h2>
          {rows.map((row, i): React.ReactElement => {
            const def = getOperator(row.operator);
            const valueDisabled = !def.needsValue;
            return (
              <div
                key={row.id}
                className="rounded-lg border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 p-3"
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor={`join-${row.id}`}
                      className="block text-xs font-medium text-gray-700 dark:text-gray-300"
                    >
                      Join
                    </label>
                    <select
                      id={`join-${row.id}`}
                      value={row.join}
                      disabled={i === 0}
                      onChange={(e): void =>
                        updateRow(row.id, { join: e.target.value as JoinType })
                      }
                      className="mt-1 w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 p-2 text-sm text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
                    >
                      {joinOptions.map((j): React.ReactElement => (
                        <option key={j} value={j}>
                          {joinLabel(j)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <label
                      htmlFor={`field-${row.id}`}
                      className="block text-xs font-medium text-gray-700 dark:text-gray-300"
                    >
                      Field
                    </label>
                    <input
                      id={`field-${row.id}`}
                      type="text"
                      value={row.field}
                      spellCheck={false}
                      placeholder="active"
                      onChange={(e): void => updateRow(row.id, { field: e.target.value })}
                      className="mt-1 w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 p-2 font-mono text-sm text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label
                      htmlFor={`op-${row.id}`}
                      className="block text-xs font-medium text-gray-700 dark:text-gray-300"
                    >
                      Operator
                    </label>
                    <select
                      id={`op-${row.id}`}
                      value={row.operator}
                      onChange={(e): void =>
                        updateRow(row.id, { operator: e.target.value as OperatorId })
                      }
                      className="mt-1 w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 p-2 text-sm text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      {OPERATORS.map((o): React.ReactElement => (
                        <option key={o.id} value={o.id}>
                          {o.label} ({o.token})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-4">
                    <label
                      htmlFor={`value-${row.id}`}
                      className="block text-xs font-medium text-gray-700 dark:text-gray-300"
                    >
                      Value
                    </label>
                    <input
                      id={`value-${row.id}`}
                      type="text"
                      value={row.value}
                      disabled={valueDisabled}
                      spellCheck={false}
                      placeholder={def.valueKind === "pair" ? "5, 10" : def.valueKind === "list" ? "1, 2, 3" : "true"}
                      onChange={(e): void => updateRow(row.id, { value: e.target.value })}
                      className="mt-1 w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 p-2 font-mono text-sm text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
                    />
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={(): void => moveRow(row.id, -1)}
                    disabled={i === 0}
                    className="rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1 text-xs font-medium text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
                  >
                    Up
                  </button>
                  <button
                    type="button"
                    onClick={(): void => moveRow(row.id, 1)}
                    disabled={i === rows.length - 1}
                    className="rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1 text-xs font-medium text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
                  >
                    Down
                  </button>
                  <button
                    type="button"
                    onClick={(): void => removeRow(row.id)}
                    disabled={rows.length <= 1}
                    className="rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1 text-xs font-medium text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
                  >
                    Remove
                  </button>
                  <span className="text-xs text-gray-600 dark:text-gray-400">{def.help}</span>
                </div>
              </div>
            );
          })}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={addRow}
              disabled={rows.length >= MAX_ROWS}
              className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
            >
              Add condition
            </button>
            <button
              type="button"
              onClick={loadSample}
              className="rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-1.5 text-sm font-medium text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              Load sample
            </button>
            <button
              type="button"
              onClick={clearAll}
              className="rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-1.5 text-sm font-medium text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              Clear
            </button>
          </div>
        </section>
      ) : (
        <div className="space-y-2">
          <label
            htmlFor="sn-encoded-input"
            className="block font-medium text-gray-900 dark:text-white"
          >
            Encoded query
          </label>
          <textarea
            id="sn-encoded-input"
            value={decodeInput}
            onChange={(e): void => setDecodeInput(e.target.value)}
            rows={8}
            spellCheck={false}
            placeholder="active=true^stateIN1,2^ORassigned_toISEMPTY"
            className="w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 p-3 font-mono text-sm text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
      )}

      <div aria-live="polite" aria-atomic="true" className="space-y-4">
        {mode === "build" && rowErrors.length > 0 ? <ErrorList errors={rowErrors} /> : null}
        {mode === "decode" && decoded.errors.length > 0 ? <ErrorList errors={decoded.errors} /> : null}

        <section aria-label="Encoded output" className="space-y-2">
          <h2 className="font-semibold text-gray-900 dark:text-gray-100">
            {mode === "build" ? "Encoded query" : "Parsed conditions"}
          </h2>
          {mode === "build" ? (
            <pre className="max-h-[24rem] overflow-auto rounded-lg border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 p-4 font-mono text-xs text-gray-900 dark:text-gray-100">
              {encoded.length > 0 ? encoded : "(no valid conditions)"}
            </pre>
          ) : decoded.conditions.length === 0 ? (
            <p className="text-sm text-gray-700 dark:text-gray-300">No conditions parsed.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-600 dark:text-gray-400">
                  <th className="py-1 pr-4 font-medium">Join</th>
                  <th className="py-1 pr-4 font-medium">Field</th>
                  <th className="py-1 pr-4 font-medium">Operator</th>
                  <th className="py-1 font-medium">Value</th>
                </tr>
              </thead>
              <tbody>
                {decoded.conditions.map((c, i): React.ReactElement => (
                  <tr
                    key={`${c.id}-${i}`}
                    className="border-t border-gray-200 dark:border-gray-700"
                  >
                    <td className="py-1 pr-4 text-gray-800 dark:text-gray-200">
                      {i === 0 ? "—" : joinLabel(c.join)}
                    </td>
                    <td className="py-1 pr-4 font-mono text-xs text-gray-900 dark:text-gray-100">
                      {c.field}
                    </td>
                    <td className="py-1 pr-4 font-mono text-xs text-gray-900 dark:text-gray-100">
                      {getOperator(c.operator).token}
                    </td>
                    <td className="py-1 font-mono text-xs text-gray-900 dark:text-gray-100">
                      {c.value.length > 0 ? c.value : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </div>
  );
}