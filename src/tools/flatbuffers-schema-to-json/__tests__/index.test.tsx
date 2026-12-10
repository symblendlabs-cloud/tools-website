// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import FlatbuffersSchemaToJson from "../index";

describe("FlatbuffersSchemaToJson", () => {
beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders the schema textarea", () => {
    render(<FlatbuffersSchemaToJson />);
    expect(screen.getByLabelText(/flatbuffers schema/i)).toBeInTheDocument();
  });

  it("shows empty-input warning when generating blank input", () => {
    render(<FlatbuffersSchemaToJson />);
    fireEvent.click(screen.getByRole("button", { name: /generate/i }));
    expect(screen.getByText(/empty-input/)).toBeInTheDocument();
  });

  it("generates JSON Schema for a valid schema", () => {
    render(<FlatbuffersSchemaToJson />);
    const input = screen.getByLabelText(/flatbuffers schema/i) as HTMLTextAreaElement;
    fireEvent.change(input, {
      target: { value: "table T { a: int; b: string; }\nroot_type T;" },
    });
    fireEvent.click(screen.getByRole("button", { name: /generate/i }));
    expect(screen.getByText(/\$defs/)).toBeInTheDocument();
  });

  it("blocks output and reports diagnostics on error", () => {
    render(<FlatbuffersSchemaToJson />);
    const input = screen.getByLabelText(/flatbuffers schema/i) as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: "table T { a: Missing; }" } });
    fireEvent.click(screen.getByRole("button", { name: /generate/i }));
    expect(screen.getByText(/unknown-type/)).toBeInTheDocument();
    expect(screen.getByText(/fix the errors/i)).toBeInTheDocument();
  });

  it("loads example and clears input", () => {
    render(<FlatbuffersSchemaToJson />);
    fireEvent.click(screen.getByRole("button", { name: /load example/i }));
    const input = screen.getByLabelText(/flatbuffers schema/i) as HTMLTextAreaElement;
    expect(input.value.length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /clear/i }));
    expect(input.value).toBe("");
  });

  it("switches to the JSON sample tab", () => {
    render(<FlatbuffersSchemaToJson />);
    const input = screen.getByLabelText(/flatbuffers schema/i) as HTMLTextAreaElement;
    fireEvent.change(input, {
      target: { value: "table T { a: int; }\nroot_type T;" },
    });
    fireEvent.click(screen.getByRole("button", { name: /generate/i }));
    fireEvent.click(screen.getByRole("tab", { name: /json sample/i }));
    expect(screen.getByRole("tab", { name: /json sample/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("copies output to clipboard", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<FlatbuffersSchemaToJson />);
    const input = screen.getByLabelText(/flatbuffers schema/i) as HTMLTextAreaElement;
    fireEvent.change(input, {
      target: { value: "table T { a: int; }\nroot_type T;" },
    });
    fireEvent.click(screen.getByRole("button", { name: /generate/i }));
    fireEvent.click(screen.getByRole("button", { name: /copy/i }));
    expect(writeText).toHaveBeenCalled();
  });
});