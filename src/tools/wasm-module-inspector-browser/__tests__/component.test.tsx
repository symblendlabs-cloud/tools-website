// src/tools/wasm-module-inspector-browser/__tests__/component.test.tsx

// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import WasmModuleInspectorBrowser from "../index";
import { MAX_FILE_BYTES } from "../types";

afterEach(() => cleanup());

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const MAGIC = new Uint8Array([0x00, 0x61, 0x73, 0x6d]);
const V1 = new Uint8Array([0x01, 0x00, 0x00, 0x00]);
const TEXT_SECTION_PAYLOAD = new Uint8Array([0x01, 0x60, 0x00, 0x00]);
const START_PAYLOAD = new Uint8Array([0x2a]);

function concat(...parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function makeModule(): Uint8Array {
  return concat(
    MAGIC,
    V1,
    new Uint8Array([0x01, TEXT_SECTION_PAYLOAD.length]),
    TEXT_SECTION_PAYLOAD,
    new Uint8Array([0x08, START_PAYLOAD.length]),
    START_PAYLOAD,
  );
}

function makeFile(bytes: Uint8Array, name = "fixture.wasm"): File {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  return new File([copy], name, { type: "application/wasm" });
}

// jsdom lacks File#arrayBuffer in some versions; patch when missing.
async function loadFile(input: HTMLInputElement, file: File): Promise<void> {
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  if (typeof file.arrayBuffer !== "function") {
    (file as unknown as { arrayBuffer: () => Promise<ArrayBuffer> }).arrayBuffer =
      () =>
        new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as ArrayBuffer);
          reader.readAsArrayBuffer(file);
        });
  }
  fireEvent.change(input);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("WasmModuleInspectorBrowser", () => {
  it("renders the drop zone and empty status initially", () => {
    render(<WasmModuleInspectorBrowser />);
    expect(
      screen.getByRole("region", { name: /wasm file drop zone/i }),
    ).toBeTruthy();
    expect(screen.getByLabelText(/choose file/i)).toBeTruthy();
    expect(
      screen.getByText(/no file loaded/i),
    ).toBeTruthy();
  });

  it("parses a valid module and shows the sections table", async () => {
    render(<WasmModuleInspectorBrowser />);
    const input = screen.getByLabelText(/choose file/i) as HTMLInputElement;
    await loadFile(input, makeFile(makeModule()));

    await waitFor(() => {
      expect(screen.getAllByText("type").length).toBeGreaterThan(0);
    });
    expect(screen.getAllByText("start").length).toBeGreaterThan(0);
    expect(screen.getByText(/fixture\.wasm/)).toBeTruthy();
  });

  it("shows wrong-magic diagnostics for a text file", async () => {
    render(<WasmModuleInspectorBrowser />);
    const input = screen.getByLabelText(/choose file/i) as HTMLInputElement;
    const notWasm = new TextEncoder().encode("hello world");
    await loadFile(input, makeFile(notWasm, "not-a-wasm.txt"));

    await waitFor(() => {
      expect(screen.getByText(/wrong-magic/)).toBeTruthy();
    });
    expect(
      screen.getByText(/not a wasm binary/i),
    ).toBeTruthy();
  });

  it("rejects an oversized file before parsing", async () => {
    render(<WasmModuleInspectorBrowser />);
    const input = screen.getByLabelText(/choose file/i) as HTMLInputElement;
    const big = new Uint8Array(MAX_FILE_BYTES + 1);
    await loadFile(input, makeFile(big, "big.wasm"));

    await waitFor(() => {
      expect(screen.getByText(/over the/i)).toBeTruthy();
    });
    // No sections table rendered.
    expect(screen.queryByText(/^Sections$/)).toBeNull();
  });

  it("clears state on Reset", async () => {
    render(<WasmModuleInspectorBrowser />);
    const input = screen.getByLabelText(/choose file/i) as HTMLInputElement;
    await loadFile(input, makeFile(makeModule()));

    await waitFor(() => {
      expect(screen.getByText(/fixture\.wasm/)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /^Reset$/i }));

    await waitFor(() => {
      expect(screen.getByText(/no file loaded/i)).toBeTruthy();
    });
  });

  it("invokes clipboard on Copy JSON", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(<WasmModuleInspectorBrowser />);
    const input = screen.getByLabelText(/choose file/i) as HTMLInputElement;
    await loadFile(input, makeFile(makeModule()));

    await waitFor(() => {
      expect(screen.getByText(/fixture\.wasm/)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /copy json/i }));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    const payload = writeText.mock.calls[0]?.[0] as string;
    expect(payload).toContain('"schemaVersion": 1');
    expect(payload).toContain('"name": "type"');
  });
});