// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import NutanixAhvClusterCalculator from "../index";

afterEach(() => {
  cleanup();
});

describe("NutanixAhvClusterCalculator — render", () => {
  it("renders heading and privacy footer", () => {
    render(<NutanixAhvClusterCalculator />);
    expect(
      screen.getByRole("heading", { level: 1, name: /Nutanix AHV Cluster Calculator/i })
    ).toBeInTheDocument();
    expect(screen.getByText(/processed in your browser/i)).toBeInTheDocument();
  });

  it("renders inputs form and results panel", () => {
    render(<NutanixAhvClusterCalculator />);
    expect(screen.getByLabelText(/VM count/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Node model/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Storage resiliency factor/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Resilience mode/i)).toBeInTheDocument();
    expect(screen.getByText(/Nodes required/i)).toBeInTheDocument();
  });

  it("computes baseline sizing and shows cluster totals", () => {
    render(<NutanixAhvClusterCalculator />);
    expect(screen.getByText(/Cluster raw/i)).toBeInTheDocument();
    expect(screen.getByText(/Cluster usable/i)).toBeInTheDocument();
  });
});

describe("NutanixAhvClusterCalculator — interactions", () => {
  it("updates VM count field on change", () => {
    render(<NutanixAhvClusterCalculator />);
    const vm = screen.getByLabelText(/VM count/i) as HTMLInputElement;
    fireEvent.change(vm, { target: { value: "500" } });
    expect(vm.value).toBe("500");
  });

  it("shows resiliency result", () => {
    render(<NutanixAhvClusterCalculator />);
    expect(screen.getByText(/Mode N\+1/i)).toBeInTheDocument();
  });

  it("switches resiliency factor without error", () => {
    render(<NutanixAhvClusterCalculator />);
    const rf = screen.getByLabelText(/Storage resiliency factor/i) as HTMLSelectElement;
    fireEvent.change(rf, { target: { value: "RF3" } });
    expect(rf.value).toBe("RF3");
    expect(screen.queryByText(/Cannot compute sizing/i)).not.toBeInTheDocument();
  });
});

describe("NutanixAhvClusterCalculator — edge inputs", () => {
  it("surfaces error when a numeric field is cleared", () => {
    render(<NutanixAhvClusterCalculator />);
    const vcpu = screen.getByLabelText(/vCPU per VM/i) as HTMLInputElement;
    fireEvent.change(vcpu, { target: { value: "" } });
    expect(screen.getByText(/Cannot compute sizing/i)).toBeInTheDocument();
  });

  it("recovers after reset to defaults", () => {
    render(<NutanixAhvClusterCalculator />);
    const vcpu = screen.getByLabelText(/vCPU per VM/i) as HTMLInputElement;
    fireEvent.change(vcpu, { target: { value: "" } });
    expect(screen.getByText(/Cannot compute sizing/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Reset to defaults/i }));
    expect(screen.queryByText(/Cannot compute sizing/i)).not.toBeInTheDocument();
  });

  it("warns when VM count is 0", () => {
    render(<NutanixAhvClusterCalculator />);
    const vm = screen.getByLabelText(/VM count/i) as HTMLInputElement;
    fireEvent.change(vm, { target: { value: "0" } });
    expect(screen.getByText(/No workload defined/i)).toBeInTheDocument();
  });
});