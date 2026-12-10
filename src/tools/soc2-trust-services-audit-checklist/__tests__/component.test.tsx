// src/tools/soc2-trust-services-audit-checklist/__tests__/component.test.tsx
// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

import Soc2TrustServicesAuditChecklist from "../index";
import { CATEGORIES } from "../tsc-catalog";

afterEach(() => {
  cleanup();
});

describe("Soc2TrustServicesAuditChecklist", () => {
  it("renders the tool heading and framework meta", () => {
    render(<Soc2TrustServicesAuditChecklist />);
    expect(
      screen.getByRole("heading", { name: /soc 2 trust services criteria/i }),
    ).toBeInTheDocument();
  });

  it("lists every category with a labeled checkbox", () => {
    render(<Soc2TrustServicesAuditChecklist />);
    for (const cat of CATEGORIES) {
      const escaped = cat.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      expect(
        screen.getByRole("checkbox", { name: new RegExp(escaped, "i") }),
      ).toBeInTheDocument();
    }
  });

  it("disables the mandatory security category checkbox", () => {
    render(<Soc2TrustServicesAuditChecklist />);
    const security = screen.getByRole("checkbox", { name: /security/i });
    expect(security).toBeChecked();
    expect(security).toBeDisabled();
  });

  it("toggling a category adds its criteria to the checklist", () => {
    render(<Soc2TrustServicesAuditChecklist />);
    const privacy = screen.getByRole("checkbox", { name: /privacy/i });
    expect(privacy).not.toBeChecked();
    fireEvent.click(privacy);
    expect(privacy).toBeChecked();
    const summary = screen.getByTestId("overall-summary");
    expect(within(summary).getByText(/privacy/i)).toBeInTheDocument();
  });

  it("shows N/A overall readiness when nothing is assessed", () => {
    render(<Soc2TrustServicesAuditChecklist />);
    const summary = screen.getByTestId("overall-summary");
    expect(within(summary).getAllByText(/N\/A/).length).toBeGreaterThan(0);
  });

  it("renders CSV and JSON export buttons", () => {
    render(<Soc2TrustServicesAuditChecklist />);
    expect(
      screen.getByRole("button", { name: /download checklist csv/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /download summary csv/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /download project json/i }),
    ).toBeInTheDocument();
  });

  it("exposes a gap list region", () => {
    render(<Soc2TrustServicesAuditChecklist />);
    expect(screen.getByTestId("gap-list")).toBeInTheDocument();
  });
});