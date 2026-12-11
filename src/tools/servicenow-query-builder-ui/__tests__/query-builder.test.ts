import { describe, it, expect } from "vitest";
import {
  encodeCondition,
  encodeQuery,
  decodeQuery,
  escapeValue,
  validateCondition,
  makeEmptyCondition,
  getOperator,
  type Condition,
} from "../query-builder";

function cond(partial: Partial<Condition>): Condition {
  return { ...makeEmptyCondition(), ...partial };
}

function at(list: readonly Condition[], index: number): Condition {
  const item = list[index];
  if (!item) {
    throw new Error("missing condition at index " + String(index));
  }
  return item;
}

describe("escapeValue", (): void => {
  it("escapes carets", (): void => {
    expect(escapeValue("a^b")).toBe("a\\^b");
  });
  it("escapes commas", (): void => {
    expect(escapeValue("a,b")).toBe("a\\,b");
  });
});

describe("validateCondition", (): void => {
  it("rejects empty field", (): void => {
    expect(validateCondition(cond({ field: "  " }))).not.toBeNull();
  });
  it("accepts ISEMPTY without value", (): void => {
    expect(validateCondition(cond({ field: "active", operator: "ISEMPTY" }))).toBeNull();
  });
  it("rejects BETWEEN with one value", (): void => {
    expect(validateCondition(cond({ field: "n", operator: "BETWEEN", value: "5" }))).not.toBeNull();
  });
  it("accepts BETWEEN with two values", (): void => {
    expect(validateCondition(cond({ field: "n", operator: "BETWEEN", value: "5, 10" }))).toBeNull();
  });
});

describe("encodeCondition", (): void => {
  it("encodes equality", (): void => {
    expect(encodeCondition(cond({ field: "active", operator: "=", value: "true" }))).toBe("active=true");
  });
  it("encodes ISEMPTY", (): void => {
    expect(encodeCondition(cond({ field: "assigned_to", operator: "ISEMPTY" }))).toBe("assigned_toISEMPTY");
  });
  it("encodes IN list", (): void => {
    expect(encodeCondition(cond({ field: "state", operator: "IN", value: "1, 2, 3" }))).toBe("stateIN1,2,3");
  });
  it("escapes LIKE value", (): void => {
    expect(encodeCondition(cond({ field: "name", operator: "LIKE", value: "a^b" }))).toBe("nameLIKEa\\^b");
  });
});

describe("encodeQuery", (): void => {
  it("returns empty for no valid rows", (): void => {
    expect(encodeQuery([])).toBe("");
  });
  it("joins with ^ by default", (): void => {
    const rows: Condition[] = [
      cond({ field: "a", operator: "=", value: "1" }),
      cond({ field: "b", operator: "=", value: "2", join: "AND" }),
    ];
    expect(encodeQuery(rows)).toBe("a=1^b=2");
  });
  it("joins with ^OR", (): void => {
    const rows: Condition[] = [
      cond({ field: "a", operator: "=", value: "1" }),
      cond({ field: "b", operator: "=", value: "2", join: "OR" }),
    ];
    expect(encodeQuery(rows)).toBe("a=1^ORb=2");
  });
  it("joins with ^NQ", (): void => {
    const rows: Condition[] = [
      cond({ field: "a", operator: "=", value: "1" }),
      cond({ field: "b", operator: "=", value: "2", join: "NQ" }),
    ];
    expect(encodeQuery(rows)).toBe("a=1^NQb=2");
  });
});

describe("decodeQuery", (): void => {
  it("decodes simple equality", (): void => {
    const r = decodeQuery("active=true");
    expect(r.errors).toHaveLength(0);
    expect(r.conditions).toHaveLength(1);
    expect(at(r.conditions, 0).field).toBe("active");
    expect(at(r.conditions, 0).operator).toBe("=");
    expect(at(r.conditions, 0).value).toBe("true");
  });
  it("decodes ISNOTEMPTY", (): void => {
    const r = decodeQuery("assigned_toISNOTEMPTY");
    expect(r.errors).toHaveLength(0);
    expect(at(r.conditions, 0).operator).toBe("ISNOTEMPTY");
  });
  it("decodes IN list", (): void => {
    const r = decodeQuery("stateIN1,2,3");
    expect(r.errors).toHaveLength(0);
    expect(at(r.conditions, 0).operator).toBe("IN");
    expect(at(r.conditions, 0).value).toBe("1, 2, 3");
  });
  it("decodes ^OR", (): void => {
    const r = decodeQuery("a=1^ORb=2");
    expect(r.conditions).toHaveLength(2);
    expect(at(r.conditions, 1).join).toBe("OR");
  });
  it("decodes ^NQ", (): void => {
    const r = decodeQuery("a=1^NQb=2");
    expect(r.conditions).toHaveLength(2);
    expect(at(r.conditions, 1).join).toBe("NQ");
  });
  it("handles leading caret", (): void => {
    const r = decodeQuery("^active=true");
    expect(r.errors).toHaveLength(0);
    expect(r.conditions).toHaveLength(1);
  });
  it("reports unparseable segment", (): void => {
    const r = decodeQuery("garbagewithoutoperator");
    expect(r.errors.length).toBeGreaterThan(0);
  });
  it("round-trips encode then decode", (): void => {
    const rows: Condition[] = [
      cond({ field: "active", operator: "=", value: "true" }),
      cond({ field: "state", operator: "IN", value: "1, 2", join: "OR" }),
    ];
    const encoded = encodeQuery(rows);
    const r = decodeQuery(encoded);
    expect(r.errors).toHaveLength(0);
    expect(r.conditions).toHaveLength(2);
    expect(at(r.conditions, 0).field).toBe("active");
    expect(at(r.conditions, 1).join).toBe("OR");
  });
});

describe("getOperator", (): void => {
  it("returns definition for =", (): void => {
    expect(getOperator("=").token).toBe("=");
  });
});