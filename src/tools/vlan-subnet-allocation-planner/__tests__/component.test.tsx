// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import VlanSubnetAllocationPlanner from "../index";

afterEach(() => {
  cleanup();
});

describe("VlanSubnetAllocationPlanner", () => {
  it("renders the heading and base network input", () => {
    render(<VlanSubnetAllocationPlanner />);
    expect(
      screen.getByRole("heading", { name: /VLAN Subnet Allocation Planner/i }),
    ).toBeTruthy();
    expect(screen.getByLabelText(/Base network/i)).toBeTruthy();
  });

  it("plans a sample allocation and shows a results table", () => {
    render(<VlanSubnetAllocationPlanner />);
    fireEvent.click(screen.getByRole("button", { name: /Load sample/i }));
    fireEvent.click(screen.getByRole("button", { name: /Plan allocation/i }));
    expect(
      screen.getByRole("heading", { name: /^Allocation plan \(\d+\)$/i }),
    ).toBeTruthy();
    expect(screen.getAllByRole("table").length).toBe(2);
    expect(screen.getByText("10.0.1.0/24")).toBeTruthy();
  });

  it("shows a validation error for empty input", () => {
    render(<VlanSubnetAllocationPlanner />);
    fireEvent.click(screen.getByRole("button", { name: /Plan allocation/i }));
    expect(screen.getByRole("alert")).toBeTruthy();
  });
});