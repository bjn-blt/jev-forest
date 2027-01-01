import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { Analytics, RunTable } from "./analytics";

it("starts with no invented runs or accuracy", () => {
  render(<RunTable runs={[]} onOpen={() => {}}/>);
  expect(screen.getByText(/No executions recorded/)).toBeVisible();
});
it("keeps mock and real inference metrics separate", () => {
  render(<Analytics metrics={null} runs={[]} run={null} onOpen={() => {}}/>);
  expect(screen.getByText("Mock inference")).toBeVisible();
  expect(screen.getByText("Real Jev inference")).toBeVisible();
  expect(screen.getAllByText("No labeled runs")).toHaveLength(2);
});
