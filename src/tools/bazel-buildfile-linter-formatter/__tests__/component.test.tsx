// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import BazelBuildfileLinterFormatter from "../index";

const writeText = vi.fn().mockResolvedValue(undefined);

beforeEach(() => {
  writeText.mockClear();
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
});

afterEach(() => {
  cleanup();
});

const inputBox = (): HTMLTextAreaElement =>
  screen.getByLabelText("Bazel BUILD file input") as HTMLTextAreaElement;

describe("BazelBuildfileLinterFormatter", () => {
  it("renders the tool heading and an input textarea", () => {
    render(<BazelBuildfileLinterFormatter />);
    expect(inputBox()).toBeTruthy();
  });

  it("shows empty-state when input is empty", () => {
    render(<BazelBuildfileLinterFormatter />);
    expect(screen.getByText(/no diagnostics/i)).toBeTruthy();
  });

  it("produces diagnostics for unsorted load symbols", () => {
    render(<BazelBuildfileLinterFormatter />);
    fireEvent.change(inputBox(), { target: { value: 'load("@r//:a.bzl", "b", "a")\n' } });
    expect(screen.getByText(/bzl\/load-args-sorted/)).toBeTruthy();
  });

  it("counts errors, warnings, infos", () => {
    render(<BazelBuildfileLinterFormatter />);
    fireEvent.change(inputBox(), { target: { value: 'load("@r//:a.bzl")\n' } });
    expect(screen.getByTestId("count-error").textContent).not.toBe("0");
  });

  it("clicking Format button writes formatted output into the output pane", () => {
    render(<BazelBuildfileLinterFormatter />);
    fireEvent.change(inputBox(), { target: { value: 'cc_library(name="x")\n' } });
    const btn = screen.getByRole("button", { name: /^format$/i });
    fireEvent.click(btn);
    const out = screen.getByTestId("formatted-output") as HTMLTextAreaElement;
    expect(out.value).toContain('name = "x"');
  });

  it("copy diagnostics button calls clipboard", async () => {
    render(<BazelBuildfileLinterFormatter />);
    fireEvent.change(inputBox(), { target: { value: "x = 'a'\n" } });
    const btn = screen.getByRole("button", { name: /copy.*json/i });
    fireEvent.click(btn);
    expect(writeText).toHaveBeenCalledTimes(1);
  });

  it("changes file kind via select", () => {
    render(<BazelBuildfileLinterFormatter />);
    const sel = screen.getByRole("combobox", { name: /file kind/i }) as HTMLSelectElement;
    fireEvent.change(sel, { target: { value: "bzl" } });
    expect(sel.value).toBe("bzl");
  });
});