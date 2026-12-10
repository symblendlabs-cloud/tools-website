/**
 * Nutanix AHV Cluster Calculator — default-exported tool entry.
 *
 * Loaded via _loaders.ts dynamic import. All computation is client-side.
 * No network, no persistence, no telemetry.
 */
import { useCallback, useMemo, useState } from "react";
import type { ReactElement } from "react";
import { SizingForm, DEFAULT_INPUT } from "./SizingForm";
import { SizingResults } from "./SizingResults";
import { computeSizing } from "./sizing";
import type { SizingInput } from "./types";

export default function NutanixAhvClusterCalculator(): ReactElement {
  const [input, setInput] = useState<SizingInput>(DEFAULT_INPUT);

  const onChange = useCallback((patch: Partial<SizingInput>) => {
    setInput((prev) => ({ ...prev, ...patch }));
  }, []);

  const onReset = useCallback(() => {
    setInput(DEFAULT_INPUT);
  }, []);

  const result = useMemo(() => computeSizing(input), [input]);

  return (
    <section className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-slate-900">
          Nutanix AHV Cluster Calculator
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Size an AHV cluster from VM workload inputs. Accounts for CPU/RAM
          overcommit, RF/EC storage resiliency, snapshot reserve, growth
          headroom, and N+1/N+2 availability. All processing runs locally in
          your browser — no data leaves this page.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded border border-slate-200 bg-slate-50 p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-800">Inputs</h2>
          <SizingForm
            input={input}
            errors={result.errors}
            onChange={onChange}
            onReset={onReset}
          />
        </div>
        <div className="rounded border border-slate-200 bg-slate-50 p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-800">Results</h2>
          <SizingResults result={result} />
        </div>
      </div>

      <footer className="text-xs text-slate-500">
        Privacy: all inputs and results are processed in your browser. Nothing is
        transmitted or stored.
      </footer>
    </section>
  );
}