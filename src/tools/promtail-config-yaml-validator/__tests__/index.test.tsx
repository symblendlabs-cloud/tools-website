// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import PromtailConfigYamlValidator from "../index";

afterEach(() => {
  cleanup();
});

describe("PromtailConfigYamlValidator", () => {
  it("renders the heading and labelled textarea", () => {
    render(<PromtailConfigYamlValidator />);
    expect(
      screen.getByRole("heading", { name: /Promtail Config YAML Validator/i }),
    ).toBeTruthy();
    expect(screen.getByLabelText(/Promtail config\.yaml/i)).toBeTruthy();
  });

  it("shows nothing for empty input", () => {
    render(<PromtailConfigYamlValidator />);
    expect(screen.queryByText(/^Summary$/)).toBeNull();
  });

  it("validates a valid config pasted by the user", () => {
    render(<PromtailConfigYamlValidator />);
    const ta = screen.getByLabelText(
      /Promtail config\.yaml/i,
    ) as HTMLTextAreaElement;
    fireEvent.change(ta, {
      target: {
        value: [
          "clients:",
          "  - url: http://loki:3100/loki/api/v1/push",
          "scrape_configs:",
          "  - job_name: system",
          "    static_configs:",
          "      - targets:",
          "          - localhost",
          "        labels:",
          "          __path__: /var/log/*.log",
        ].join("\n"),
      },
    });
    expect(screen.getByText(/^Summary$/)).toBeTruthy();
    expect(screen.getByText(/valid/)).toBeTruthy();
  });

  it("shows errors for invalid config", () => {
    render(<PromtailConfigYamlValidator />);
    const ta = screen.getByLabelText(
      /Promtail config\.yaml/i,
    ) as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "kind: Pod\n" } });
    expect(screen.getAllByText(/missing-clients/).length).toBeGreaterThan(0);
  });

  it("shows parse error for malformed YAML", () => {
    render(<PromtailConfigYamlValidator />);
    const ta = screen.getByLabelText(
      /Promtail config\.yaml/i,
    ) as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "a: 'unterminated\n" } });
    expect(screen.getByText(/Parse error/i)).toBeTruthy();
  });

  it("loads a sample and clears it", () => {
    render(<PromtailConfigYamlValidator />);
    fireEvent.click(screen.getByRole("button", { name: /Load sample/i }));
    expect(screen.getByText(/^Summary$/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /^Clear$/i }));
    expect(screen.queryByText(/^Summary$/)).toBeNull();
  });
});
