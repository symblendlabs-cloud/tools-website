// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import EbpfMapStructureGenerator from "../index";

const VALID_SPEC = JSON.stringify({
  maps: [
    {
      name: "conn_counts",
      type: "hash",
      key: "u32",
      value: "u64",
      max_entries: 1024,
    },
  ],
});

describe("EbpfMapStructureGenerator", () => {
  beforeEach(() => {
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders the heading", () => {
    render(<EbpfMapStructureGenerator />);
    expect(
      screen.getByRole("heading", { name: /eBPF Map Structure Generator/i }),
    ).toBeTruthy();
  });

  it("shows nothing generated before input", () => {
    render(<EbpfMapStructureGenerator />);
    expect(
      screen.queryByRole("tab", { name: /C declarations/i }),
    ).toBeNull();
  });

  it("shows error banner on malformed JSON", () => {
    render(<EbpfMapStructureGenerator />);
    fireEvent.change(screen.getByLabelText(/Map spec/i), {
      target: { value: "{ not json" },
    });
    expect(screen.getAllByRole("alert")[0]!.textContent).toMatch(/Invalid JSON/i);
  });

  it("generates C declarations for valid input", () => {
    render(<EbpfMapStructureGenerator />);
    fireEvent.change(screen.getByLabelText(/Map spec/i), {
      target: { value: VALID_SPEC },
    });
    expect(screen.getByRole("tab", { name: /C declarations/i })).toBeTruthy();
    const panel = screen.getByRole("tabpanel");
    expect(panel.textContent).toMatch(/SEC\("\.maps"\)/);
  });

  it("switches tabs", () => {
    render(<EbpfMapStructureGenerator />);
    fireEvent.change(screen.getByLabelText(/Map spec/i), {
      target: { value: VALID_SPEC },
    });
    fireEvent.click(screen.getByRole("tab", { name: /JSON report/i }));
    expect(screen.getByText(/"mapCount": 1/)).toBeTruthy();
  });

  it("blocks output on validation errors", () => {
    render(<EbpfMapStructureGenerator />);
    fireEvent.change(screen.getByLabelText(/Map spec/i), {
      target: {
        value: JSON.stringify({
          maps: [
            { name: "m", type: "hash", key: "u32", value: "u64", max_entries: 0 },
          ],
        }),
      },
    });
    expect(
      screen.getByText(/Fix the errors above to see generated output./i),
    ).toBeTruthy();
  });

  it("copies active tab output", async () => {
    render(<EbpfMapStructureGenerator />);
    fireEvent.change(screen.getByLabelText(/Map spec/i), {
      target: { value: VALID_SPEC },
    });
    fireEvent.click(screen.getByRole("button", { name: /Copy/i }));
    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalled();
    });
  });

  it("loads example", () => {
    render(<EbpfMapStructureGenerator />);
    fireEvent.click(screen.getAllByRole("button", { name: /Load example/i })[0]!);
    const ta = screen.getByLabelText(/Map spec/i) as HTMLTextAreaElement;
    expect(ta.value).toContain("conn_counts");
  });

  it("clears input", () => {
    render(<EbpfMapStructureGenerator />);
    fireEvent.change(screen.getByLabelText(/Map spec/i), {
      target: { value: VALID_SPEC },
    });
    fireEvent.click(screen.getAllByRole("button", { name: /Clear/i })[0]!);
    const ta = screen.getByLabelText(/Map spec/i) as HTMLTextAreaElement;
    expect(ta.value).toBe("");
  });
});