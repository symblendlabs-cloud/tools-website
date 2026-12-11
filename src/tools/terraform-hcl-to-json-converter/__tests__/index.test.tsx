// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import TerraformHclToJsonConverter from "../index";

function typeIntoInput(value: string): void {
  const textarea = screen.getByLabelText("Terraform HCL (.tf)");
  fireEvent.change(textarea, { target: { value } });
}

afterEach(() => {
  cleanup();
});

describe("TerraformHclToJsonConverter", () => {
  it("renders the input and action buttons", () => {
    render(<TerraformHclToJsonConverter />);
    expect(screen.getByLabelText("Terraform HCL (.tf)")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Generate JSON" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Load example" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Clear" })).toBeTruthy();
  });

  it("generates JSON for valid HCL", () => {
    render(<TerraformHclToJsonConverter />);
    typeIntoInput('resource "aws_instance" "web" { ami = "ami-1" }');
    fireEvent.click(screen.getByRole("button", { name: "Generate JSON" }));
    expect(screen.getByText(/"aws_instance\.web"/)).toBeTruthy();
  });

  it("shows diagnostics for invalid HCL and blocks output", () => {
    render(<TerraformHclToJsonConverter />);
    typeIntoInput('resource "a" "b" { x = 1 x = 2 }');
    fireEvent.click(screen.getByRole("button", { name: "Generate JSON" }));
    expect(screen.getByText("hcl.validate.duplicate-attribute")).toBeTruthy();
    expect(screen.getByText("Fix the errors above to generate JSON.")).toBeTruthy();
  });

  it("loads the example and clears it", () => {
    render(<TerraformHclToJsonConverter />);
    fireEvent.click(screen.getByRole("button", { name: "Load example" }));
    const textarea = screen.getByLabelText("Terraform HCL (.tf)") as HTMLTextAreaElement;
    expect(textarea.value).toContain("aws_instance");
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(textarea.value).toBe("");
  });

  it("copies the generated JSON to the clipboard", () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<TerraformHclToJsonConverter />);
    typeIntoInput('output "id" { value = "x" }');
    fireEvent.click(screen.getByRole("button", { name: "Generate JSON" }));
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledTimes(1);
  });
});