import type { ReactNode } from "react";
import type { Node } from "@xyflow/react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { forestSchema } from "@/lib/schema";
import { ForestGraph } from "./graph";

vi.mock("@xyflow/react", () => ({
  ReactFlow: ({nodes, children}: {nodes: Node[]; children: ReactNode}) => <div>
    {nodes.filter(node => node.type === "decision").map(node => <span key={node.id}>{String(node.id)}</span>)}{children}
  </div>,
  Background: () => null, Controls: () => null, MiniMap: () => null, Handle: () => null,
  Position: {Right: "right"}, MarkerType: {ArrowClosed: "arrowclosed"}, BackgroundVariant: {Dots: "dots"},
}));

const config = (id: string) => forestSchema.parse({id: "edited", name: "Edited", trees: [{
  id, name: id, root: "out", nodes: [{id: "out", name: "Output", kind: "terminal", output: "done"}],
}]});

it("shows the remaining graph when an edit removes the focused tree", () => {
  const props = {run: null, selected: null, onSelect: () => {}};
  const {rerender} = render(<ForestGraph {...props} config={config("original")}/>);
  fireEvent.change(screen.getByLabelText("Focus tree"), {target: {value: "original"}});
  expect(screen.getByText("original/out")).toBeVisible();
  rerender(<ForestGraph {...props} config={config("replacement")}/>);
  expect(screen.getByLabelText("Focus tree")).toHaveValue("all");
  expect(screen.getByText("replacement/out")).toBeVisible();
});
