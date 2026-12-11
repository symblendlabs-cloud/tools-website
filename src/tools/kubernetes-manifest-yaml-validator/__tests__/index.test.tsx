// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import KubernetesManifestYamlValidator from "../index";

afterEach(() => {
  cleanup();
});

describe("KubernetesManifestYamlValidator", () => {
  it("renders the heading and labelled textarea", () => {
    render(<KubernetesManifestYamlValidator />);
    expect(
      screen.getByRole("heading", { name: /Kubernetes Manifest YAML Validator/i }),
    ).toBeTruthy();
    expect(screen.getByLabelText(/Kubernetes YAML manifest/i)).toBeTruthy();
  });

  it("shows nothing for empty input", () => {
    render(<KubernetesManifestYamlValidator />);
    expect(screen.queryByText(/^Summary$/)).toBeNull();
  });

  it("validates a valid manifest pasted by the user", () => {
    render(<KubernetesManifestYamlValidator />);
    const ta = screen.getByLabelText(/Kubernetes YAML manifest/i) as HTMLTextAreaElement;
    fireEvent.change(ta, {
      target: {
        value: [
          "apiVersion: v1",
          "kind: Pod",
          "metadata:",
          "  name: demo",
          "spec:",
          "  containers:",
          "    - name: app",
          "      image: nginx:1.25",
          "      resources:",
          "        limits:",
          "          cpu: 100m",
        ].join("\n"),
      },
    });
    expect(screen.getByText(/^Summary$/)).toBeTruthy();
    expect(screen.getByText(/Pod\/demo/)).toBeTruthy();
  });

  it("shows errors for invalid manifest", () => {
    render(<KubernetesManifestYamlValidator />);
    const ta = screen.getByLabelText(/Kubernetes YAML manifest/i) as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "kind: Pod\n" } });
    expect(screen.getAllByText(/missing-apiVersion/).length).toBeGreaterThan(0);
  });

  it("loads a sample and clears it", () => {
    render(<KubernetesManifestYamlValidator />);
    fireEvent.click(screen.getByRole("button", { name: /Load sample/i }));
    expect(screen.getByText(/^Summary$/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /^Clear$/i }));
    expect(screen.queryByText(/^Summary$/)).toBeNull();
  });
});