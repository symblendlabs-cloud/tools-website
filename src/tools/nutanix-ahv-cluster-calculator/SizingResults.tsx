/**
 * Nutanix AHV Cluster Calculator — results panel.
 *
 * Renders sizing summary, per-node breakdown, utilization bar chart (recharts),
 * resiliency check, warnings, and JSON/CSV copy exports. No network.
 */
import { useMemo, useState } from "react";
import type { ReactElement } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { SizingResult } from "./types";
import { fmtGb, fmtInt, fmtPct, fmtTb, fmtVcpu } from "./format";

export interface SizingResultsProps {
  result: SizingResult;
}

const severityClass: Record<"info" | "warn" | "error", string> = {
  info: "border-slate-200 bg-slate-50 text-slate-700",
  warn: "border-amber-200 bg-amber-50 text-amber-800",
  error: "border-red-200 bg-red-50 text-red-800",
};

function CopyButton({ text, label }: { text: string; label: string }): ReactElement {
  const [copied, setCopied] = useState(false);
  const onCopy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };
  return (
    <button
      type="button"
      onClick={onCopy}
      className="rounded border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
      aria-label={label}
    >
      {copied ? "Copied" : label}
    </button>
  );
}

function Stat({ label, value }: { label: string; value: string }): ReactElement {
  return (
    <div className="rounded border border-slate-200 bg-white p-3">
      <div className="text-xs uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-lg font-semibold text-slate-900">{value}</div>
    </div>
  );
}

export function SizingResults({ result }: SizingResultsProps): ReactElement {
  const chartData = useMemo(
    () => [
      {
        name: "CPU",
        used: Math.max(0, 100 - result.cpuHeadroomPct),
        headroom: Math.max(0, result.cpuHeadroomPct),
      },
      {
        name: "RAM",
        used: Math.max(0, 100 - result.ramHeadroomPct),
        headroom: Math.max(0, result.ramHeadroomPct),
      },
      {
        name: "Storage",
        used: Math.max(0, 100 - result.storageHeadroomPct),
        headroom: Math.max(0, result.storageHeadroomPct),
      },
    ],
    [result.cpuHeadroomPct, result.ramHeadroomPct, result.storageHeadroomPct]
  );

  const jsonExport = useMemo(
    () =>
      JSON.stringify(
        {
          input: null,
          result: {
            valid: result.valid,
            baseNodesRequired: result.baseNodesRequired,
            nodesRequired: result.nodesRequired,
            effectiveNodes: result.effectiveNodes,
            clusterRawTb: result.clusterRawTb,
            clusterUsableTb: result.clusterUsableTb,
            cpuHeadroomPct: result.cpuHeadroomPct,
            ramHeadroomPct: result.ramHeadroomPct,
            storageHeadroomPct: result.storageHeadroomPct,
            perNode: result.perNode,
            resiliency: result.resiliency,
            demand: result.demand,
            warnings: result.warnings,
          },
        },
        null,
        2
      ),
    [result]
  );

  const csvExport = useMemo(() => {
    const rows: string[] = [];
    rows.push("metric,value");
    rows.push(`nodes_required,${result.nodesRequired}`);
    rows.push(`effective_nodes,${result.effectiveNodes}`);
    rows.push(`cluster_raw_tb,${result.clusterRawTb}`);
    rows.push(`cluster_usable_tb,${result.clusterUsableTb}`);
    rows.push(`cpu_headroom_pct,${result.cpuHeadroomPct}`);
    rows.push(`ram_headroom_pct,${result.ramHeadroomPct}`);
    rows.push(`storage_headroom_pct,${result.storageHeadroomPct}`);
    rows.push(`per_node_cpu_used,${result.perNode.cpuUsed}`);
    rows.push(`per_node_ram_used_gb,${result.perNode.ramUsedGb}`);
    rows.push(`per_node_storage_usable_tb,${result.perNode.storageUsableTb}`);
    return rows.join("\n");
  }, [result]);

  if (!result.valid) {
    return (
      <div
        role="alert"
        className="rounded border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        aria-live="polite"
      >
        <div className="font-semibold">Cannot compute sizing</div>
        <ul className="mt-2 list-disc pl-5">
          {result.errors.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="space-y-4" aria-live="polite">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Nodes required" value={fmtInt(result.nodesRequired)} />
        <Stat label="Effective nodes" value={fmtInt(result.effectiveNodes)} />
        <Stat label="Cluster raw" value={fmtTb(result.clusterRawTb)} />
        <Stat label="Cluster usable" value={fmtTb(result.clusterUsableTb)} />
      </div>

      <div className="rounded border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold text-slate-800">Utilization (headroom %)</h3>
        <div className="mt-2 h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} layout="vertical" margin={{ top: 8, right: 16, bottom: 8, left: 8 }}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis type="number" domain={[0, 100]} unit="%" />
              <YAxis type="category" dataKey="name" width={72} />
              <Tooltip formatter={(v) => (typeof v === "number" ? `${v.toFixed(1)}%` : String(v ?? ""))} />
              <Legend />
              <Bar dataKey="used" stackId="a" name="Used" fill="#0f172a" />
              <Bar dataKey="headroom" stackId="a" name="Headroom" fill="#94a3b8" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="rounded border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold text-slate-800">Per-node breakdown (averaged)</h3>
        <table className="mt-2 w-full text-sm">
          <thead>
            <tr className="text-left text-slate-600">
              <th className="py-1">Dimension</th>
              <th className="py-1">Used</th>
              <th className="py-1">Available</th>
              <th className="py-1">Headroom</th>
            </tr>
          </thead>
          <tbody className="text-slate-800">
            <tr className="border-t border-slate-100">
              <td className="py-1">CPU</td>
              <td className="py-1">{fmtVcpu(result.perNode.cpuUsed)}</td>
              <td className="py-1">{fmtInt(result.perNode.cpuAvailable)} cores</td>
              <td className="py-1">{fmtPct(result.perNode.cpuHeadroomPct)}</td>
            </tr>
            <tr className="border-t border-slate-100">
              <td className="py-1">RAM</td>
              <td className="py-1">{fmtGb(result.perNode.ramUsedGb)}</td>
              <td className="py-1">{fmtGb(result.perNode.ramAvailableGb)}</td>
              <td className="py-1">{fmtPct(result.perNode.ramHeadroomPct)}</td>
            </tr>
            <tr className="border-t border-slate-100">
              <td className="py-1">Storage</td>
              <td className="py-1">{fmtTb(result.perNode.storageUsableTb)}</td>
              <td className="py-1">{fmtTb(result.perNode.storageRawTb)}</td>
              <td className="py-1">{fmtPct(result.perNode.storageHeadroomPct)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="rounded border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold text-slate-800">Resiliency</h3>
        <p className="mt-1 text-sm text-slate-700">
          Mode {result.resiliency.mode} — {result.resiliency.pass ? "PASS" : "FAIL"} ({result.resiliency.message})
        </p>
      </div>

      {result.warnings.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-slate-800">Warnings</h3>
          {result.warnings.map((w, i) => (
            <div
              key={`${w.code}-${i}`}
              className={`rounded border p-2 text-sm ${severityClass[w.severity]}`}
            >
              <span className="font-medium uppercase">{w.severity}</span> — {w.message}
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        <CopyButton text={jsonExport} label="Copy JSON" />
        <CopyButton text={csvExport} label="Copy CSV" />
      </div>
    </div>
  );
}