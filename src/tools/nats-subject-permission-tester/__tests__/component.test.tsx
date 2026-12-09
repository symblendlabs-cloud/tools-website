// @vitest-environment jsdom
// src/tools/nats-subject-permission-tester/__tests__/component.test.tsx

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import NatsSubjectPermissionTester from "../index";

afterEach(() => {
  cleanup();
});

describe("NatsSubjectPermissionTester", () => {
  it("renders heading and labelled inputs", () => {
    render(<NatsSubjectPermissionTester />);
    expect(
      screen.getByRole("heading", { name: /NATS Subject Permission Tester/i }),
    ).toBeTruthy();
    expect(screen.getByLabelText(/Permission set/i)).toBeTruthy();
    expect(screen.getByLabelText(/Candidate subjects/i)).toBeTruthy();
  });

  it("Load sample fills textareas with NATS patterns and candidates", () => {
    render(<NatsSubjectPermissionTester />);
    fireEvent.click(screen.getByRole("button", { name: /Load sample/i }));
    const perm = screen.getByLabelText(/Permission set/i) as HTMLTextAreaElement;
    const cand = screen.getByLabelText(/Candidate subjects/i) as HTMLTextAreaElement;
    expect(perm.value).toContain("publish:");
    expect(perm.value).toContain("orders.*");
    expect(cand.value).toContain("orders.create");
  });

  it("Evaluate produces a results table with Allow/Deny decisions", () => {
    render(<NatsSubjectPermissionTester />);
    fireEvent.click(screen.getByRole("button", { name: /Load sample/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Evaluate$/i }));

    const table = screen.getByRole("table");
    expect(table).toBeTruthy();

    const cells = screen.getAllByRole("cell").map((c) => c.textContent ?? "");
    expect(cells.some((t) => t.includes("orders.delete"))).toBe(true);
    expect(screen.getAllByText(/Allow/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Deny/).length).toBeGreaterThan(0);
  });

  it("surfaces validation errors for malformed patterns", () => {
    render(<NatsSubjectPermissionTester />);
    const perm = screen.getByLabelText(/Permission set/i) as HTMLTextAreaElement;
    const cand = screen.getByLabelText(/Candidate subjects/i) as HTMLTextAreaElement;
    fireEvent.change(perm, {
      target: { value: "publish:\na..b\nsubscribe:\norders.*" },
    });
    fireEvent.change(cand, { target: { value: "orders.create" } });
    fireEvent.click(screen.getByRole("button", { name: /^Evaluate$/i }));

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toMatch(/problem/i);
    expect(alert.textContent).toMatch(/empty token/i);
  });

  it("Clear resets both textareas and hides results", () => {
    render(<NatsSubjectPermissionTester />);
    fireEvent.click(screen.getByRole("button", { name: /Load sample/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Evaluate$/i }));
    expect(screen.queryByRole("table")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /^Clear$/i }));
    const perm = screen.getByLabelText(/Permission set/i) as HTMLTextAreaElement;
    const cand = screen.getByLabelText(/Candidate subjects/i) as HTMLTextAreaElement;
    expect(perm.value).toBe("");
    expect(cand.value).toBe("");
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("Probe is disabled until Evaluate has run, then shows matched rows", () => {
    render(<NatsSubjectPermissionTester />);
    const probeBtn = screen.getByRole("button", {
      name: /Probe patterns/i,
    }) as HTMLButtonElement;
    expect(probeBtn.disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /Load sample/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Evaluate$/i }));
    expect(probeBtn.disabled).toBe(false);

    fireEvent.click(probeBtn);
    expect(screen.getAllByText(/publish allow/i).length).toBeGreaterThan(0);
  });
});