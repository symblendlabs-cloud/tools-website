// @vitest-environment jsdom
// src/tools/azure-rbac-role-permission-matrix/__tests__/component.test.tsx

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

import AzureRbacRolePermissionMatrix from "../index";

afterEach(() => {
  cleanup();
});

const SAMPLE = JSON.stringify(
  {
    Name: "Sample Role",
    Id: "11111111-1111-1111-1111-111111111111",
    IsCustom: true,
    Description: "Test role.",
    Actions: ["Microsoft.Foo/*", "Microsoft.Bar/read"],
    NotActions: ["Microsoft.Foo/secret"],
    DataActions: [],
    NotDataActions: [],
    AssignableScopes: ["/subscriptions/abc"],
  },
  null,
  2,
);

describe("AzureRbacRolePermissionMatrix", () => {
  it("renders the input textarea and probe field", () => {
    render(<AzureRbacRolePermissionMatrix />);
    expect(screen.getByLabelText("Role definition JSON")).toBeInTheDocument();
    expect(screen.getByLabelText("Probe a permission")).toBeInTheDocument();
  });

  it("loads the sample role and shows a summary", () => {
    render(<AzureRbacRolePermissionMatrix />);
    fireEvent.click(screen.getByRole("button", { name: "Load sample" }));
    expect(screen.getByText("Sample Compute Operator")).toBeInTheDocument();
    expect(
      screen.getByText("Effective permission matrix"),
    ).toBeInTheDocument();
  });

  it("reports invalid JSON", () => {
    render(<AzureRbacRolePermissionMatrix />);
    const box = screen.getByLabelText("Role definition JSON");
    fireEvent.change(box, { target: { value: "{ not json" } });
    expect(screen.getByRole("alert")).toHaveTextContent(/Invalid JSON/i);
  });

  it("parses a valid role and computes the matrix", () => {
    render(<AzureRbacRolePermissionMatrix />);
    const box = screen.getByLabelText("Role definition JSON");
    fireEvent.change(box, { target: { value: SAMPLE } });
    expect(screen.getByText("Sample Role")).toBeInTheDocument();
    expect(screen.getByText("microsoft.foo/secret")).toBeInTheDocument();
  });

  it("probes a permission and shows the decision", () => {
    render(<AzureRbacRolePermissionMatrix />);
    fireEvent.click(screen.getByRole("button", { name: "Load sample" }));
    const probe = screen.getByLabelText("Probe a permission");
    // Sample role Actions include "Microsoft.Resources/subscriptions/resourceGroups/read",
    // which is a concrete permission the role grants.
    fireEvent.change(probe, {
      target: {
        value: "Microsoft.Resources/subscriptions/resourceGroups/read",
      },
    });
    const decisionLabel = screen.getByText("Decision:");
    const panel = decisionLabel.closest("div");
    expect(panel).not.toBeNull();
    expect(panel).toHaveTextContent("allowed");
  });

  it("clears state on Clear", () => {
    render(<AzureRbacRolePermissionMatrix />);
    fireEvent.click(screen.getByRole("button", { name: "Load sample" }));
    expect(screen.getByText("Sample Compute Operator")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(
      screen.queryByText("Effective permission matrix"),
    ).not.toBeInTheDocument();
  });
});