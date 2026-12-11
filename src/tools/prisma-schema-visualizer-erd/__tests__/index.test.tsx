// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import PrismaSchemaVisualizerErd from "../index";

afterEach(() => {
  cleanup();
});

describe("PrismaSchemaVisualizerErd", () => {
  it("renders header and controls", () => {
    render(<PrismaSchemaVisualizerErd />);
    expect(
      screen.getByRole("heading", { name: /Prisma Schema Visualizer/i })
    ).toBeDefined();
    expect(screen.getByRole("button", { name: "Visualize" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Load sample" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Clear" })).toBeDefined();
    expect(
      screen.getByRole("button", { name: "Copy schema JSON" })
    ).toBeDefined();
    expect(screen.getByLabelText("Prisma schema")).toBeDefined();
  });

  it("shows error when visualizing empty input", () => {
    render(<PrismaSchemaVisualizerErd />);
    fireEvent.click(screen.getByRole("button", { name: "Visualize" }));
    expect(screen.getByRole("alert").textContent).toContain("empty");
  });

  it("renders ERD after loading sample and visualizing", () => {
    render(<PrismaSchemaVisualizerErd />);
    fireEvent.click(screen.getByRole("button", { name: "Load sample" }));
    fireEvent.click(screen.getByRole("button", { name: "Visualize" }));
    const img = screen.getByRole("img");
    expect(img.getAttribute("aria-label")).toContain("models");
  });

  it("selects a model and shows its fields", () => {
    render(<PrismaSchemaVisualizerErd />);
    fireEvent.click(screen.getByRole("button", { name: "Load sample" }));
    fireEvent.click(screen.getByRole("button", { name: "Visualize" }));
    const userNode = screen.getByRole("button", { name: "Model User" });
    fireEvent.click(userNode);
    expect(
      screen.getByRole("heading", { name: "Model: User" })
    ).toBeDefined();
    expect(screen.getByText("email")).toBeDefined();
  });

  it("clears state", () => {
    render(<PrismaSchemaVisualizerErd />);
    fireEvent.click(screen.getByRole("button", { name: "Load sample" }));
    fireEvent.click(screen.getByRole("button", { name: "Visualize" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.queryByRole("img")).toBeNull();
  });
});