// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import GithubActionsWorkflowVisualizer from "../index";

afterEach(cleanup);

const VALID = [
  "name: CI",
  "on: push",
  "jobs:",
  "  build:",
  "    runs-on: ubuntu-latest",
  "    steps: [{run: echo hi}]",
  "  deploy:",
  "    needs: build",
  "    runs-on: ubuntu-latest",
  "    steps: [{run: echo deploy}]",
].join("\n");

describe("GithubActionsWorkflowVisualizer", () => {
  it("renders the textarea and buttons", () => {
    render(<GithubActionsWorkflowVisualizer />);
    expect(screen.getByLabelText(/workflow yaml/i)).toBeDefined();
    expect(screen.getByRole("button", { name: /visualize/i })).toBeDefined();
    expect(screen.getByRole("button", { name: /load sample/i })).toBeDefined();
  });

  it("shows an error for invalid input", () => {
    render(<GithubActionsWorkflowVisualizer />);
    const ta = screen.getByLabelText(/workflow yaml/i);
    fireEvent.change(ta, { target: { value: "name: [unclosed" } });
    fireEvent.click(screen.getByRole("button", { name: /visualize/i }));
    expect(screen.getByRole("alert")).toBeDefined();
  });

  it("renders the job graph svg after a valid parse", () => {
    render(<GithubActionsWorkflowVisualizer />);
    const ta = screen.getByLabelText(/workflow yaml/i);
    fireEvent.change(ta, { target: { value: VALID } });
    fireEvent.click(screen.getByRole("button", { name: /visualize/i }));
    const svg = screen.getByRole("img", { name: /workflow job graph/i });
    expect(svg).toBeDefined();
    expect(screen.getByLabelText("Job build")).toBeDefined();
    expect(screen.getByLabelText("Job deploy")).toBeDefined();
  });

  it("selects a job and shows details", () => {
    render(<GithubActionsWorkflowVisualizer />);
    fireEvent.change(screen.getByLabelText(/workflow yaml/i), { target: { value: VALID } });
    fireEvent.click(screen.getByRole("button", { name: /visualize/i }));
    fireEvent.click(screen.getByLabelText("Job deploy"));
    expect(screen.getByText(/Job: deploy/i)).toBeDefined();
  });

  it("loads the sample", () => {
    render(<GithubActionsWorkflowVisualizer />);
    fireEvent.click(screen.getByRole("button", { name: /load sample/i }));
    const ta = screen.getByLabelText(/workflow yaml/i) as HTMLTextAreaElement;
    expect(ta.value).toContain("jobs:");
  });
});