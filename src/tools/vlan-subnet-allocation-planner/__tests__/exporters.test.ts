import { describe, expect, it } from "vitest";
import { buildPlanCsv, buildPlanJson, buildPlanText } from "../exporters";
import { planAllocation } from "../planner";
import type { PlanResult } from "../types";

function sample(): PlanResult {
  return planAllocation({
    baseCidr: "10.0.0.0/24",
    vlans: [
      { vlanId: 10, name: "Users", hosts: 50 },
      { vlanId: 20, name: "Servers", hosts: 30 },
    ],
    strategy: "sequential",
    reserveGateway: true,
    startOffset: 0,
  });
}

describe("exporters", () => {
  it("builds JSON with rows and summary", () => {
    const json = buildPlanJson(sample());
    const parsed: unknown = JSON.parse(json);
    expect(typeof parsed).toBe("object");
    expect(json).toContain("\"baseCidr\": \"10.0.0.0/24\"");
    expect(json).toContain("\"vlanId\": 10");
  });

  it("builds CSV with header and one row per VLAN", () => {
    const csv = buildPlanCsv(sample());
    const lines = csv.split("\n");
    expect(lines[0]).toContain("vlanId,name,cidr");
    expect(lines).toHaveLength(3);
    expect(csv).toContain("Users");
    expect(csv).toContain("Servers");
  });

  it("builds plain text table with summary and header", () => {
    const text = buildPlanText(sample());
    expect(text).toContain("Base: 10.0.0.0/24");
    expect(text).toContain("Subnets: 2");
    expect(text).toContain("VLAN");
    expect(text).toContain("Users");
  });
});