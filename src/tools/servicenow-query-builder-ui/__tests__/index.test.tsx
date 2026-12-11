// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import ServicenowQueryBuilderUi from "../index";

afterEach((): void => {
  cleanup();
});

describe("ServicenowQueryBuilderUi", (): void => {
  it("renders heading and default single row", (): void => {
    render(<ServicenowQueryBuilderUi />);
    expect(screen.getByRole("heading", { level: 1, name: /ServiceNow Query Builder/i })).toBeTruthy();
    expect(screen.getByLabelText("Field")).toBeTruthy();
  });

  it("encodes typed field and value", (): void => {
    render(<ServicenowQueryBuilderUi />);
    fireEvent.change(screen.getByLabelText("Field"), { target: { value: "active" } });
    fireEvent.change(screen.getByLabelText("Value"), { target: { value: "true" } });
    const out = screen.getByLabelText("Encoded output");
    expect(out.textContent).toContain("active=true");
  });

  it("adds a condition row", (): void => {
    render(<ServicenowQueryBuilderUi />);
    fireEvent.click(screen.getByRole("button", { name: /Add condition/i }));
    expect(screen.getAllByLabelText("Field")).toHaveLength(2);
  });

  it("switches to decode mode and parses encoded query", (): void => {
    render(<ServicenowQueryBuilderUi />);
    fireEvent.click(screen.getByRole("tab", { name: /Decode/i }));
    fireEvent.change(screen.getByLabelText("Encoded query"), {
      target: { value: "active=true^ORstate=1" },
    });
    const out = screen.getByLabelText("Encoded output");
    expect(out.textContent).toContain("active");
  });

  it("loads sample", (): void => {
    render(<ServicenowQueryBuilderUi />);
    fireEvent.click(screen.getByRole("button", { name: /Load sample/i }));
    expect(screen.getByLabelText("Encoded query")).toBeTruthy();
  });

  it("shows error for empty field", (): void => {
    render(<ServicenowQueryBuilderUi />);
    fireEvent.change(screen.getByLabelText("Field"), { target: { value: "active" } });
    fireEvent.change(screen.getByLabelText("Field"), { target: { value: "" } });
    expect(screen.getByRole("alert")).toBeTruthy();
  });
});