// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import SqlToNosqlQueryTranslator from "../index";

vi.mock("../translate", () => ({
  translate: vi.fn(async (source: string, target: string, input: string) => {
    if (input.trim() === "") {
      return { ok: false, error: "empty", reasons: [] };
    }
    return { ok: true, output: `/* ${source} -> ${target} */\n${input}`, notes: [] };
  }),
}));

function renderAt(path: string): void {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/tools/sql-to-nosql-query-translator/:variant?" element={<SqlToNosqlQueryTranslator />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("SqlToNosqlQueryTranslator master switch", () => {
  it("renders the default pair as a level-2 heading", () => {
    renderAt("/tools/sql-to-nosql-query-translator");
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent ?? "");
    expect(headings.some((t) => t.includes("PostgreSQL to MongoDB"))).toBe(true);
  });

  it("honours an initial variant slug from the URL", () => {
    renderAt("/tools/sql-to-nosql-query-translator/mysql-to-dynamodb");
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent ?? "");
    expect(headings.some((t) => t.includes("MySQL to Amazon DynamoDB"))).toBe(true);
  });

  it("converts a query and shows the output panel", async () => {
    renderAt("/tools/sql-to-nosql-query-translator");
    const textarea = screen.getByLabelText(/Input query/i) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "SELECT 1" } });
    fireEvent.click(screen.getByRole("button", { name: /^Convert$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Translated output/)).toBeTruthy();
    });
  });

  it("shows a warning banner for nosql-sql direction", () => {
    renderAt("/tools/sql-to-nosql-query-translator/mongodb-to-postgres");
    expect(screen.getByText(/NoSQL to SQL translation is not supported yet/i)).toBeTruthy();
  });

  it("disables Convert when the input is empty", () => {
    renderAt("/tools/sql-to-nosql-query-translator");
    const button = screen.getByRole("button", { name: /^Convert$/i }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });

  it("renders related variant links", () => {
    renderAt("/tools/sql-to-nosql-query-translator/postgres-to-mongodb");
    expect(screen.getByText(/Related translations/)).toBeTruthy();
  });
});