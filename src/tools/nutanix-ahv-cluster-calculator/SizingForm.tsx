/**
 * Nutanix AHV Cluster Calculator — input form.
 *
 * Controlled inputs; all state lifted to the parent (index.tsx).
 * No network. Accessible labels + numeric constraints.
 */
import type { ChangeEvent, ReactElement } from "react";
import type { NodeModelId, ResiliencyFactor, ResilienceMode, SizingInput } from "./types";

export interface SizingFormProps {
  input: SizingInput;
  errors: string[];
  onChange: (patch: Partial<SizingInput>) => void;
  onReset: () => void;
}

export interface NodePreset {
  id: NodeModelId;
  label: string;
  cpuCoresPerNode: number;
  ramPerNodeGb: number;
  storagePerNodeTb: number;
}

export const NODE_PRESETS: NodePreset[] = [
  { id: "custom", label: "Custom", cpuCoresPerNode: 0, ramPerNodeGb: 0, storagePerNodeTb: 0 },
  { id: "NX-1065", label: "NX-1065", cpuCoresPerNode: 24, ramPerNodeGb: 256, storagePerNodeTb: 7.68 },
  { id: "NX-3060", label: "NX-3060", cpuCoresPerNode: 32, ramPerNodeGb: 512, storagePerNodeTb: 15.36 },
  { id: "NX-8035", label: "NX-8035", cpuCoresPerNode: 40, ramPerNodeGb: 512, storagePerNodeTb: 15.36 },
  { id: "NX-8155", label: "NX-8155", cpuCoresPerNode: 64, ramPerNodeGb: 1024, storagePerNodeTb: 15.36 },
  { id: "NX-8235", label: "NX-8235", cpuCoresPerNode: 96, ramPerNodeGb: 2048, storagePerNodeTb: 30.72 },
];

const RESILIENCY_OPTIONS: ResiliencyFactor[] = ["RF2", "RF3", "EC4:2", "EC4:1"];
const RESILIENCE_OPTIONS: ResilienceMode[] = ["N+0", "N+1", "N+2"];

const numFrom = (e: ChangeEvent<HTMLInputElement>): number => {
  const v = e.target.value;
  if (v === "") return NaN;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
};

export const DEFAULT_INPUT: SizingInput = {
  vmCount: 50,
  vcpuPerVm: 4,
  ramPerVmGb: 16,
  storagePerVmGb: 200,
  cpuOvercommit: 4,
  ramOvercommit: 1,
  resiliencyFactor: "RF2",
  nodeModel: "NX-8155",
  cpuCoresPerNode: 64,
  ramPerNodeGb: 1024,
  storagePerNodeTb: 15.36,
  storageEfficiency: 0.85,
  snapshotReservePct: 10,
  growthHeadroomPct: 20,
  resilienceMode: "N+1",
};

const FIELD_LABELS: Record<Exclude<keyof SizingInput, "nodeModel" | "resiliencyFactor" | "resilienceMode">, { label: string; step: string; min: number; max: number }> = {
  vmCount: { label: "VM count", step: "1", min: 0, max: 10000 },
  vcpuPerVm: { label: "vCPU per VM", step: "1", min: 1, max: 256 },
  ramPerVmGb: { label: "RAM per VM (GB)", step: "0.5", min: 0.5, max: 2048 },
  storagePerVmGb: { label: "Storage per VM (GB)", step: "1", min: 1, max: 65536 },
  cpuOvercommit: { label: "CPU overcommit", step: "0.1", min: 1, max: 8 },
  ramOvercommit: { label: "RAM overcommit", step: "0.1", min: 1, max: 4 },
  cpuCoresPerNode: { label: "CPU cores per node", step: "1", min: 8, max: 256 },
  ramPerNodeGb: { label: "RAM per node (GB)", step: "1", min: 32, max: 4096 },
  storagePerNodeTb: { label: "Storage per node (TB)", step: "0.01", min: 0.5, max: 256 },
  storageEfficiency: { label: "Storage efficiency", step: "0.01", min: 0.5, max: 1 },
  snapshotReservePct: { label: "Snapshot reserve (%)", step: "1", min: 0, max: 50 },
  growthHeadroomPct: { label: "Growth headroom (%)", step: "1", min: 0, max: 100 },
};

export function SizingForm({ input, errors, onChange, onReset }: SizingFormProps): ReactElement {
  const numericFields = Object.keys(FIELD_LABELS) as Array<keyof typeof FIELD_LABELS>;
  const hasError = errors.length > 0;

  const setPreset = (id: NodeModelId): void => {
    if (id === "custom") {
      onChange({ nodeModel: "custom" });
      return;
    }
    const preset = NODE_PRESETS.find((p) => p.id === id);
    if (!preset) {
      onChange({ nodeModel: id });
      return;
    }
    onChange({
      nodeModel: id,
      cpuCoresPerNode: preset.cpuCoresPerNode,
      ramPerNodeGb: preset.ramPerNodeGb,
      storagePerNodeTb: preset.storagePerNodeTb,
    });
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => e.preventDefault()}
      aria-label="Cluster sizing inputs"
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {numericFields.map((k) => {
          const spec = FIELD_LABELS[k];
          const id = `input-${k}`;
          const value = input[k];
          const display = Number.isFinite(value) ? String(value) : "";
          return (
            <label key={k} htmlFor={id} className="block">
              <span className="block text-sm font-medium text-slate-700">{spec.label}</span>
              <input
                id={id}
                name={k}
                type="number"
                inputMode="decimal"
                step={spec.step}
                min={spec.min}
                max={spec.max}
                value={display}
                onChange={(e) => onChange({ [k]: numFrom(e) } as Partial<SizingInput>)}
                className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
              />
            </label>
          );
        })}

        <label htmlFor="input-nodeModel" className="block">
          <span className="block text-sm font-medium text-slate-700">Node model</span>
          <select
            id="input-nodeModel"
            value={input.nodeModel}
            onChange={(e) => setPreset(e.target.value as NodeModelId)}
            className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
          >
            {NODE_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
        </label>

        <label htmlFor="input-resiliencyFactor" className="block">
          <span className="block text-sm font-medium text-slate-700">Storage resiliency factor</span>
          <select
            id="input-resiliencyFactor"
            value={input.resiliencyFactor}
            onChange={(e) => onChange({ resiliencyFactor: e.target.value as ResiliencyFactor })}
            className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
          >
            {RESILIENCY_OPTIONS.map((o) => (
              <option key={o} value={o}>{o}</option>
            ))}
          </select>
        </label>

        <label htmlFor="input-resilienceMode" className="block">
          <span className="block text-sm font-medium text-slate-700">Resilience mode</span>
          <select
            id="input-resilienceMode"
            value={input.resilienceMode}
            onChange={(e) => onChange({ resilienceMode: e.target.value as ResilienceMode })}
            className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
          >
            {RESILIENCE_OPTIONS.map((o) => (
              <option key={o} value={o}>{o}</option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onReset}
          className="rounded border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Reset to defaults
        </button>
        {hasError && (
          <span role="alert" className="text-sm text-red-600">
            {errors.length} input error{errors.length === 1 ? "" : "s"}
          </span>
        )}
      </div>
    </form>
  );
}