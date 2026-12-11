// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import MongodbQueryPlaygroundBrowser from "../index";

afterEach(() => {
  cleanup();
});

function fillInputs(collection: string, query: string): void {
  const collectionBox = screen.getByLabelText(/Collection/i) as HTMLTextAreaElement;
  const queryBox = screen.getByLabelText(/Query/i) as HTMLTextAreaElement;
  fireEvent.change(collectionBox, { target: { value: collection } });
  fireEvent.change(queryBox, { target: { value: query } });
}

function clickRun(): void {
  const runButtons = screen.getAllByRole("button", { name: /^Run$/i });
  fireEvent.click(runButtons[0] as HTMLElement);
}

describe("MongodbQueryPlaygroundBrowser", () => {
  it("renders the heading and labelled textareas", () => {
    render(<MongodbQueryPlaygroundBrowser />);
    expect(
      screen.getByRole("heading", { name: /MongoDB Query Playground/i }),
    ).toBeTruthy();
    expect(screen.getByLabelText(/Collection/i)).toBeTruthy();
    expect(screen.getByLabelText(/Query/i)).toBeTruthy();
  });

  it("shows no results before Run is pressed", () => {
    render(<MongodbQueryPlaygroundBrowser />);
    expect(screen.queryByText(/^Summary$/)).toBeNull();
    expect(screen.queryByText(/^Results/)).toBeNull();
  });

  it("runs a valid find query and shows matched documents", () => {
    render(<MongodbQueryPlaygroundBrowser />);
    fillInputs(
      '[{"_id":1,"name":"a","qty":5},{"_id":2,"name":"b","qty":15}]',
      '{"find":{"qty":{"$gt":10}}}',
    );
    clickRun();
    expect(screen.getByText(/"name": "b"/)).toBeTruthy();
    expect(screen.getByText(/^Summary$/)).toBeTruthy();
  });

  it("runs a valid aggregate query and shows a step trace", () => {
    render(<MongodbQueryPlaygroundBrowser />);
    fillInputs(
      '[{"_id":1,"k":"x","v":1},{"_id":2,"k":"x","v":2}]',
      '{"aggregate":[{"$group":{"_id":"$k","total":{"$sum":"$v"}}}]}',
    );
    clickRun();
    expect(screen.getByText(/^Step trace$/)).toBeTruthy();
    expect(screen.getByText(/"total": 3/)).toBeTruthy();
  });

  it("shows an error for malformed collection JSON", () => {
    render(<MongodbQueryPlaygroundBrowser />);
    fillInputs("not json", '{"find":{}}');
    clickRun();
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.getByText(/invalid-collection-json/)).toBeTruthy();
  });

  it("shows an error for an invalid query", () => {
    render(<MongodbQueryPlaygroundBrowser />);
    fillInputs('[{"_id":1}]', '{"find":{"x":{"$frobnicate":1}}}');
    clickRun();
    expect(screen.getByText(/unknown-operator/)).toBeTruthy();
  });

  it("shows an error for an empty query", () => {
    render(<MongodbQueryPlaygroundBrowser />);
    fillInputs('[{"_id":1}]', "");
    clickRun();
    expect(screen.getByText(/empty-query/)).toBeTruthy();
  });

  it("clears inputs and results when Clear is pressed", () => {
    render(<MongodbQueryPlaygroundBrowser />);
    fillInputs('[{"_id":1,"name":"a"}]', '{"find":{}}');
    clickRun();
    expect(screen.getByText(/^Results/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /^Clear$/i }));
    expect((screen.getByLabelText(/Collection/i) as HTMLTextAreaElement).value).toBe("");
    expect((screen.getByLabelText(/Query/i) as HTMLTextAreaElement).value).toBe("");
    expect(screen.queryByText(/^Results/)).toBeNull();
  });
});