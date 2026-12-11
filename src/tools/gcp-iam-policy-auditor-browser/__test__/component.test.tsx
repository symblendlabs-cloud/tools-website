// @vitest-environment jsdom
// src/tools/gcp-iam-policy-auditor-browser/__tests__/component.test.tsx

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import GcpIamPolicyAuditorBrowser from "../index";

// ---------------------------------------------------------------------------
// Environment hardening
// ---------------------------------------------------------------------------

const SAMPLE_POLICY = JSON.stringify({
  bindings: [
    { role: "roles/viewer", members: ["user:alice@example.com"] },
    { role: "roles/viewer", members: ["allUsers"] },
  ],
  etag: "abc",
  version: 3,
});

const SAMPLE_ROLES = JSON.stringify([
  {
    name: "projects/demo/roles/StorageAdminLite",
    title: "Storage Admin Lite",
    stage: "GA",
    includedPermissions: [
      "storage.buckets.get",
      "storage.buckets.setIamPolicy",
    ],
  },
]);

let fetchSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() => {
    throw new Error("Network access is not permitted in this tool.");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("Storage writes are not permitted in this tool.");
  });
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("Storage reads are not permitted in this tool.");
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------

describe("GcpIamPolicyAuditorBrowser", () => {
  it("renders the heading and both input areas", () => {
    render(<GcpIamPolicyAuditorBrowser />);
    expect(
      screen.getByRole("heading", { name: /GCP IAM Policy Auditor/i }),
    ).toBeTruthy();
    expect(screen.getByLabelText(/IAM policy JSON/i)).toBeTruthy();
    expect(screen.getByLabelText(/Custom role definitions/i)).toBeTruthy();
    expect(screen.getByLabelText(/^Member$/i)).toBeTruthy();
  });

  it("shows a hint before any input", () => {
    render(<GcpIamPolicyAuditorBrowser />);
    expect(
      screen.getByText(/Paste a policy or load the sample/i),
    ).toBeTruthy();
  });

  it("does not make network calls on mount", () => {
    render(<GcpIamPolicyAuditorBrowser />);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  // -------------------------------------------------------------------------
  // Parsing pipeline
  // -------------------------------------------------------------------------

  it("parses a policy on paste and renders the matrix", () => {
    render(<GcpIamPolicyAuditorBrowser />);
    const textarea = screen.getByLabelText(/IAM policy JSON/i);
    fireEvent.change(textarea, { target: { value: SAMPLE_POLICY } });

    expect(
      screen.getByRole("heading", { name: /Effective permission matrix/i }),
    ).toBeTruthy();
    expect(screen.getAllByText("roles/viewer").length).toBeGreaterThan(0);
  });

  it("surfaces a parse error for malformed JSON", () => {
    render(<GcpIamPolicyAuditorBrowser />);
    const textarea = screen.getByLabelText(/IAM policy JSON/i);
    fireEvent.change(textarea, { target: { value: "{ not json }" } });

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toMatch(/Invalid JSON/);
  });

  it("surfaces an error when bindings are missing", () => {
    render(<GcpIamPolicyAuditorBrowser />);
    const textarea = screen.getByLabelText(/IAM policy JSON/i);
    fireEvent.change(textarea, { target: { value: "{}" } });

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toMatch(/bindings/);
  });

  // -------------------------------------------------------------------------
  // Sample / Clear
  // -------------------------------------------------------------------------

  it("loads the sample and shows all report sections", () => {
    render(<GcpIamPolicyAuditorBrowser />);
    fireEvent.click(screen.getByRole("button", { name: /Load sample/i }));

    expect(
      screen.getByRole("heading", { name: /Effective permission matrix/i }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: /Public exposure/i }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: /Risky permissions/i }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: /Custom roles/i }),
    ).toBeTruthy();
  });

  it("clears all state on Clear", () => {
    render(<GcpIamPolicyAuditorBrowser />);
    fireEvent.click(screen.getByRole("button", { name: /Load sample/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Clear$/i }));

    expect(
      screen.getByText(/Paste a policy or load the sample/i),
    ).toBeTruthy();
    expect(
      screen.queryByRole("heading", { name: /Effective permission matrix/i }),
    ).toBeNull();
  });

  // -------------------------------------------------------------------------
  // Custom roles + risky report
  // -------------------------------------------------------------------------

  it("parses custom roles and lists them", () => {
    render(<GcpIamPolicyAuditorBrowser />);
    fireEvent.change(screen.getByLabelText(/IAM policy JSON/i), {
      target: { value: SAMPLE_POLICY },
    });
    fireEvent.change(screen.getByLabelText(/Custom role definitions/i), {
      target: { value: SAMPLE_ROLES },
    });

    expect(
      screen.getByRole("heading", { name: /Custom roles/i }),
    ).toBeTruthy();
    expect(screen.getAllByText("roles/StorageAdminLite").length).toBeGreaterThan(0);
    expect(
      screen.getByRole("heading", { name: /Risky permissions/i }),
    ).toBeTruthy();
  });

  it("surfaces a parse error for malformed custom roles", () => {
    render(<GcpIamPolicyAuditorBrowser />);
    fireEvent.change(screen.getByLabelText(/Custom role definitions/i), {
      target: { value: "[1,2" },
    });

    const alerts = screen.getAllByRole("alert");
    expect(alerts.some((a) => /Invalid JSON/.test(a.textContent ?? ""))).toBe(
      true,
    );
  });

  // -------------------------------------------------------------------------
  // Probe
  // -------------------------------------------------------------------------

  it("probes a member that has roles", () => {
    render(<GcpIamPolicyAuditorBrowser />);
    fireEvent.click(screen.getByRole("button", { name: /Load sample/i }));

    fireEvent.change(screen.getByLabelText(/^Member$/i), {
      target: { value: "user:alice@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Probe$/i }));

    expect(screen.getByText(/Decision:/)).toBeTruthy();
    expect(screen.getByText(/has-roles/)).toBeTruthy();
  });

  it("probes a member that has no roles", () => {
    render(<GcpIamPolicyAuditorBrowser />);
    fireEvent.click(screen.getByRole("button", { name: /Load sample/i }));

    fireEvent.change(screen.getByLabelText(/^Member$/i), {
      target: { value: "user:nobody@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Probe$/i }));

    expect(screen.getByText(/no-roles/)).toBeTruthy();
  });

  it("probes an invalid member", () => {
    render(<GcpIamPolicyAuditorBrowser />);
    fireEvent.click(screen.getByRole("button", { name: /Load sample/i }));

    fireEvent.change(screen.getByLabelText(/^Member$/i), {
      target: { value: "not-a-member" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Probe$/i }));

    expect(screen.getByText(/invalid-member/)).toBeTruthy();
  });

  it("disables Probe until a policy is present and the input is non-empty", () => {
    render(<GcpIamPolicyAuditorBrowser />);
    const probeButton = screen.getByRole("button", {
      name: /^Probe$/i,
    }) as HTMLButtonElement;
    expect(probeButton.disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /Load sample/i }));
    expect(probeButton.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText(/^Member$/i), {
      target: { value: "user:alice@example.com" },
    });
    expect(probeButton.disabled).toBe(false);
  });

  // -------------------------------------------------------------------------
  // Exports
  // -------------------------------------------------------------------------

  it("exports matrix CSV without error", () => {
    const createObjectURL = vi.fn(() => "blob:mock");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", {
      createObjectURL,
      revokeObjectURL,
    });

    render(<GcpIamPolicyAuditorBrowser />);
    fireEvent.click(screen.getByRole("button", { name: /Load sample/i }));
    fireEvent.click(
      screen.getByRole("button", { name: /Export matrix CSV/i }),
    );

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
  });

  it("disables export buttons when there is nothing to export", () => {
    render(<GcpIamPolicyAuditorBrowser />);
    const matrixCsv = screen.getByRole("button", {
      name: /Export matrix CSV/i,
    }) as HTMLButtonElement;
    const reportJson = screen.getByRole("button", {
      name: /Export report JSON/i,
    }) as HTMLButtonElement;
    const probeJson = screen.getByRole("button", {
      name: /Export probe JSON/i,
    }) as HTMLButtonElement;
    expect(matrixCsv.disabled).toBe(true);
    expect(reportJson.disabled).toBe(true);
    expect(probeJson.disabled).toBe(true);
  });

  // -------------------------------------------------------------------------
  // Privacy assertions
  // -------------------------------------------------------------------------

  it("never touches fetch or storage while parsing", () => {
    render(<GcpIamPolicyAuditorBrowser />);
    fireEvent.click(screen.getByRole("button", { name: /Load sample/i }));

    expect(fetchSpy).not.toHaveBeenCalled();
    // Storage spies throw if called; if we got here, neither getItem nor setItem ran.
  });
});