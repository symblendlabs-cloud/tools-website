import {
  useCallback,
  useId,
  useMemo,
  useState,
  type ChangeEvent,
  type ReactElement,
} from "react";

import {
  MIME,
  buildPlanCsv,
  buildPlanJson,
  buildPlanText,
  downloadBlob,
} from "./exporters";
import { planAllocation } from "./planner";
import type { AllocationStrategy, PlanResult, VlanInput } from "./types";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface";

const BUTTON_PRIMARY = `rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;

const BUTTON_SECONDARY = `rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;

const INPUT_CLASS = `w-full rounded-md border border-border bg-surface p-2 font-mono text-sm text-foreground placeholder:text-foreground-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`;

interface VlanRowInput {
  readonly key: string;
  readonly vlanId: string;
  readonly name: string;
  readonly hosts: string;
}

const SAMPLE_BASE = "10.0.0.0/16";
const SAMPLE_ROWS: ReadonlyArray<VlanRowInput> = [
  { key: "s1", vlanId: "10", name: "Management", hosts: "30" },
  { key: "s2", vlanId: "20", name: "Users", hosts: "250" },
  { key: "s3", vlanId: "30", name: "Servers", hosts: "120" },
  { key: "s4", vlanId: "40", name: "Guest", hosts: "60" },
];

let keyCounter = 0;
function nextKey(): string {
  keyCounter += 1;
  return `r${keyCounter}`;
}

function emptyRow(): VlanRowInput {
  return { key: nextKey(), vlanId: "", name: "", hosts: "" };
}

export default function VlanSubnetAllocationPlanner(): ReactElement {
  const baseId = useId();
  const strategyId = useId();
  const gatewayId = useId();
  const offsetId = useId();
  const resultsHeadingId = useId();

  const [baseCidr, setBaseCidr] = useState("10.0.0.0/16");
  const [rows, setRows] = useState<readonly VlanRowInput[]>(() => [emptyRow()]);
  const [strategy, setStrategy] = useState<AllocationStrategy>("sequential");
  const [reserveGateway, setReserveGateway] = useState(true);
  const [startOffset, setStartOffset] = useState("0");

  const [result, setResult] = useState<PlanResult | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [copied, setCopied] = useState<"json" | "csv" | "text" | null>(null);

  const parsedRows = useMemo((): { vlans: VlanInput[]; error: string | null } => {
    const vlans: VlanInput[] = [];
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      if (r === undefined) continue;
      const idTrim = r.vlanId.trim();
      const hostTrim = r.hosts.trim();
      const nameTrim = r.name.trim();
      if (idTrim.length === 0 && hostTrim.length === 0 && nameTrim.length === 0) {
        continue;
      }
      const vlanId = Number(idTrim);
      if (!Number.isInteger(vlanId) || vlanId < 0 || vlanId > 4094) {
        return { vlans: [], error: `Row ${i + 1}: VLAN ID must be an integer 0-4094.` };
      }
      const hosts = Number(hostTrim);
      if (!Number.isInteger(hosts) || hosts < 1) {
        return { vlans: [], error: `Row ${i + 1}: host count must be a positive integer.` };
      }
      vlans.push({ vlanId, name: nameTrim.length > 0 ? nameTrim : `VLAN ${vlanId}`, hosts });
    }
    return { vlans, error: null };
  }, [rows]);

  const updateRow = useCallback((key: string, patch: Partial<Omit<VlanRowInput, "key">>) => {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    setResult(null);
    setParseError(null);
  }, []);

  const addRow = useCallback(() => {
    setRows((prev) => [...prev, emptyRow()]);
    setResult(null);
    setParseError(null);
  }, []);

  const removeRow = useCallback((key: string) => {
    setRows((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.key !== key)));
    setResult(null);
    setParseError(null);
  }, []);

  function handlePlan(): void {
    if (parsedRows.error !== null) {
      setParseError(parsedRows.error);
      setResult(null);
      return;
    }
    if (parsedRows.vlans.length === 0) {
      setParseError("Add at least one VLAN row with a VLAN ID and host count.");
      setResult(null);
      return;
    }
    const offsetNum = Number(startOffset.trim());
    const offset = Number.isInteger(offsetNum) && offsetNum >= 0 ? offsetNum : 0;
    try {
      const planned = planAllocation({
        baseCidr,
        vlans: parsedRows.vlans,
        strategy,
        reserveGateway,
        startOffset: offset,
      });
      setParseError(null);
      setResult(planned);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Unable to plan allocation.";
      setParseError(message);
      setResult(null);
    }
  }

  function handleLoadSample(): void {
    setBaseCidr(SAMPLE_BASE);
    setRows(SAMPLE_ROWS.map((r) => ({ ...r, key: nextKey() })));
    setStrategy("sequential");
    setReserveGateway(true);
    setStartOffset("0");
    setResult(null);
    setParseError(null);
  }

  function handleClear(): void {
    setBaseCidr("");
    setRows([emptyRow()]);
    setStrategy("sequential");
    setReserveGateway(true);
    setStartOffset("0");
    setResult(null);
    setParseError(null);
  }

  const handleBaseChange = useCallback((e: ChangeEvent<HTMLInputElement>) => {
    setBaseCidr(e.target.value);
    setResult(null);
    setParseError(null);
  }, []);

  const handleOffsetChange = useCallback((e: ChangeEvent<HTMLInputElement>) => {
    setStartOffset(e.target.value);
    setResult(null);
    setParseError(null);
  }, []);

  const handleStrategyChange = useCallback((e: ChangeEvent<HTMLSelectElement>) => {
    const v = e.target.value;
    setStrategy(v === "best-fit" ? "best-fit" : "sequential");
    setResult(null);
    setParseError(null);
  }, []);

  const handleGatewayChange = useCallback((e: ChangeEvent<HTMLInputElement>) => {
    setReserveGateway(e.target.checked);
    setResult(null);
    setParseError(null);
  }, []);

  const flashCopied = useCallback((kind: "json" | "csv" | "text") => {
    setCopied(kind);
    window.setTimeout(() => setCopied(null), 2000);
  }, []);

  async function copyText(text: string, kind: "json" | "csv" | "text"): Promise<void> {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        flashCopied(kind);
      }
    } catch {
      setCopied(null);
    }
  }

  const hasResult = result !== null;

  return (
    <section className="mx-auto w-full max-w-4xl space-y-8 px-4 py-8">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold text-foreground">
          VLAN Subnet Allocation Planner
        </h1>
        <p className="text-sm text-foreground-muted">
          Plan VLAN-to-subnet allocation across a parent CIDR. Enter a base
          network and per-VLAN host requirements to get non-overlapping,
          size-aligned subnets with gateways and usable ranges. Everything runs
          in your browser; nothing is uploaded.
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <label htmlFor={baseId} className="text-sm font-medium text-foreground">
            Base network (CIDR)
          </label>
          <input
            id={baseId}
            type="text"
            value={baseCidr}
            onChange={handleBaseChange}
            spellCheck={false}
            placeholder="10.0.0.0/16"
            className={INPUT_CLASS}
          />
        </div>
        <div className="space-y-2">
          <label htmlFor={strategyId} className="text-sm font-medium text-foreground">
            Allocation strategy
          </label>
          <select
            id={strategyId}
            value={strategy}
            onChange={handleStrategyChange}
            className={INPUT_CLASS}
          >
            <option value="sequential">Sequential (by VLAN ID)</option>
            <option value="best-fit">Best-fit (largest first)</option>
          </select>
        </div>
        <div className="space-y-2">
          <label htmlFor={offsetId} className="text-sm font-medium text-foreground">
            Start offset (subnet index)
          </label>
          <input
            id={offsetId}
            type="number"
            min={0}
            value={startOffset}
            onChange={handleOffsetChange}
            className={INPUT_CLASS}
          />
        </div>
        <div className="flex items-end">
          <label htmlFor={gatewayId} className="flex items-center gap-2 text-sm text-foreground">
            <input
              id={gatewayId}
              type="checkbox"
              checked={reserveGateway}
              onChange={handleGatewayChange}
              className={`h-4 w-4 rounded border-border text-primary ${FOCUS_RING}`}
            />
            Reserve first usable IP as gateway
          </label>
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-medium text-foreground">VLANs</h2>
          <div className="flex gap-2">
            <button type="button" className={BUTTON_SECONDARY} onClick={handleLoadSample}>
              Load sample
            </button>
            <button type="button" className={BUTTON_SECONDARY} onClick={addRow}>
              Add VLAN
            </button>
          </div>
        </div>
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="min-w-full divide-y divide-border text-sm">
            <thead className="bg-surface-muted">
              <tr>
                <th scope="col" className="px-3 py-2 text-left font-medium text-foreground">
                  VLAN ID
                </th>
                <th scope="col" className="px-3 py-2 text-left font-medium text-foreground">
                  Name
                </th>
                <th scope="col" className="px-3 py-2 text-left font-medium text-foreground">
                  Hosts
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium text-foreground">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r, i) => (
                <tr key={r.key}>
                  <td className="px-3 py-2">
                    <input
                      type="number"
                      min={0}
                      max={4094}
                      value={r.vlanId}
                      onChange={(e) => updateRow(r.key, { vlanId: e.target.value })}
                      aria-label={`VLAN ID row ${i + 1}`}
                      placeholder="10"
                      className={INPUT_CLASS}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="text"
                      value={r.name}
                      onChange={(e) => updateRow(r.key, { name: e.target.value })}
                      aria-label={`VLAN name row ${i + 1}`}
                      placeholder="Users"
                      className={INPUT_CLASS}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="number"
                      min={1}
                      value={r.hosts}
                      onChange={(e) => updateRow(r.key, { hosts: e.target.value })}
                      aria-label={`Host count row ${i + 1}`}
                      placeholder="50"
                      className={INPUT_CLASS}
                    />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => removeRow(r.key)}
                      disabled={rows.length <= 1}
                      aria-label={`Remove row ${i + 1}`}
                      className={BUTTON_SECONDARY}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" className={BUTTON_PRIMARY} onClick={handlePlan}>
          Plan allocation
        </button>
        <button type="button" className={BUTTON_SECONDARY} onClick={handleClear}>
          Clear
        </button>
      </div>

      {parseError !== null ? (
        <div
          role="alert"
          aria-live="polite"
          className="rounded-md border border-red-300 bg-red-50 p-3 text-xs text-red-800"
        >
          {parseError}
        </div>
      ) : null}

      {result !== null && result.summary.warnings.length > 0 ? (
        <ul className="space-y-1 rounded-md border border-border bg-surface-muted p-3 text-xs text-foreground">
          {result.summary.warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      ) : null}

      {hasResult ? (
        <div className="space-y-3">
          <h2 id={resultsHeadingId} className="text-lg font-semibold text-foreground">
            Allocation plan ({result.rows.length})
          </h2>

          <dl className="grid gap-3 sm:grid-cols-4">
            <SummaryCard label="Base" value={result.summary.baseCidr} />
            <SummaryCard label="Subnets" value={String(result.summary.subnetCount)} />
            <SummaryCard
              label="Allocated"
              value={`${result.summary.allocatedAddresses} / ${result.summary.totalAddresses}`}
            />
            <SummaryCard label="Utilization" value={`${result.summary.utilizationPct}%`} />
          </dl>

          <div className="overflow-x-auto rounded-md border border-border">
            <table className="min-w-full divide-y divide-border text-sm">
              <thead className="bg-surface-muted">
                <tr>
                  <th scope="col" className="px-3 py-2 text-left font-medium text-foreground">
                    VLAN
                  </th>
                  <th scope="col" className="px-3 py-2 text-left font-medium text-foreground">
                    Name
                  </th>
                  <th scope="col" className="px-3 py-2 text-left font-medium text-foreground">
                    CIDR
                  </th>
                  <th scope="col" className="px-3 py-2 text-left font-medium text-foreground">
                    Gateway
                  </th>
                  <th scope="col" className="px-3 py-2 text-left font-medium text-foreground">
                    Usable range
                  </th>
                  <th scope="col" className="px-3 py-2 text-left font-medium text-foreground">
                    Broadcast
                  </th>
                  <th scope="col" className="px-3 py-2 text-left font-medium text-foreground">
                    Fits
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {result.rows.map((r) => (
                  <tr key={r.vlanId}>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-foreground">
                      {r.vlanId}
                    </td>
                    <td className="px-3 py-2 text-foreground">{r.name}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-foreground">
                      {r.cidr}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-foreground">
                      {r.gateway ?? "\u2014"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-foreground">
                      {r.firstUsable} \u2013 {r.lastUsable}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-foreground">
                      {r.broadcast}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={
                          r.fits
                            ? "inline-flex items-center rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800"
                            : "inline-flex items-center rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800"
                        }
                      >
                        {r.fits ? "Yes" : "No"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={BUTTON_SECONDARY}
              onClick={() => void copyText(buildPlanJson(result), "json")}
            >
              {copied === "json" ? "Copied" : "Copy JSON"}
            </button>
            <button
              type="button"
              className={BUTTON_SECONDARY}
              onClick={() => void copyText(buildPlanCsv(result), "csv")}
            >
              {copied === "csv" ? "Copied" : "Copy CSV"}
            </button>
            <button
              type="button"
              className={BUTTON_SECONDARY}
              onClick={() => void copyText(buildPlanText(result), "text")}
            >
              {copied === "text" ? "Copied" : "Copy text table"}
            </button>
            <button
              type="button"
              className={BUTTON_SECONDARY}
              onClick={() => downloadBlob("vlan-subnet-plan.json", MIME.json, buildPlanJson(result))}
            >
              Download JSON
            </button>
            <button
              type="button"
              className={BUTTON_SECONDARY}
              onClick={() => downloadBlob("vlan-subnet-plan.csv", MIME.csv, buildPlanCsv(result))}
            >
              Download CSV
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

interface SummaryCardProps {
  readonly label: string;
  readonly value: string;
}

function SummaryCard({ label, value }: SummaryCardProps): ReactElement {
  return (
    <div className="rounded-md border border-border bg-surface p-3">
      <dt className="text-xs font-medium uppercase tracking-wide text-subtle-foreground">
        {label}
      </dt>
      <dd className="mt-1 font-mono text-sm text-foreground">{value}</dd>
    </div>
  );
}