import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { forestSchema, type ForestConfig } from "@/lib/schema";
import { ConfigEditor } from "./editor";
import { draftKey, removeConditionalBranch, serializeConfig } from "./editor-state";

vi.mock("@/lib/api", () => ({api: {validate: vi.fn(), save: vi.fn()}}));
vi.mock("./graph", () => ({ForestGraph: ({config, onSelect, onMove}: {
  config: ForestConfig; onSelect: (tree: string, node: string) => void;
  onMove: (tree: string, node: string, position: {x: number; y: number}) => void;
}) => <div><pre data-testid="graph-config">{JSON.stringify(config)}</pre>
  {config.trees.flatMap(tree => tree.nodes.map(node => <button key={`${tree.id}/${node.id}`} onClick={() => onSelect(tree.id, node.id)}>Select {node.id}</button>))}
  <button onClick={() => onMove("triage", "classify", {x: 88, y: 99})}>Move node</button>
</div>}));

function fixture() {
  return forestSchema.parse({id: "test-editor", name: "Support triage", trees: [{id: "triage", name: "Intent", root: "classify", nodes: [
    {id: "classify", name: "Classify", questions: [{id: "intent", type: "choice", instructions: "Choose the intent", criteria: {normal: "Routine request", urgent: "Time sensitive"}}],
      branches: [{target: "urgent", when: {question: "intent", operator: "eq", value: "urgent"}}], default_target: "normal"},
    {id: "normal", name: "Normal", kind: "terminal", output: "review"}, {id: "urgent", name: "Urgent", kind: "terminal", output: "priority"},
  ]}], aggregation: {method: "priority", priority: ["priority", "review"]}});
}
beforeEach(() => {
  localStorage.clear(); vi.clearAllMocks();
  vi.mocked(api.validate).mockResolvedValue({valid: true});
  vi.mocked(api.save).mockImplementation(async config => config);
});

it("keeps unapplied edits across node selection and reload, then saves every edited node and routing reference", async () => {
  const initial = fixture(), onSaved = vi.fn();
  const first = render(<ConfigEditor initial={initial} onSaved={onSaved}/>);
  fireEvent.change(screen.getByLabelText("Node name"), {target: {value: "Route requests"}});
  fireEvent.change(screen.getByLabelText("Instructions 1"), {target: {value: "Choose urgent when service is unavailable."}});
  fireEvent.change(screen.getByLabelText("Question ID 1"), {target: {value: "category"}});
  fireEvent.change(screen.getByLabelText("Question 1 option 2 label"), {target: {value: "immediate"}});
  fireEvent.click(screen.getByRole("button", {name: "Select urgent"}));
  fireEvent.change(screen.getByLabelText("Terminal output"), {target: {value: "escalate"}});
  fireEvent.click(screen.getByRole("button", {name: "Select classify"}));
  expect(screen.getByLabelText("Node name")).toHaveValue("Route requests");
  first.unmount();
  render(<ConfigEditor initial={initial} onSaved={onSaved}/>);
  expect(screen.getByRole("status")).toHaveTextContent("Restored your unsaved draft");
  expect(screen.getByLabelText("Instructions 1")).toHaveValue("Choose urgent when service is unavailable.");
  fireEvent.click(screen.getByRole("button", {name: "Save forest"}));
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  const saved = onSaved.mock.calls[0][0] as ForestConfig;
  expect(saved.trees[0].nodes[0].name).toBe("Route requests");
  expect(saved.trees[0].nodes[0].branches[0].when.question).toBe("category");
  expect(saved.trees[0].nodes[0].branches[0].when.value).toBe("immediate");
  expect(saved.trees[0].nodes[2].output).toBe("escalate");
  expect(saved.aggregation.priority).toEqual(["escalate", "review"]);
  expect(localStorage.getItem(draftKey(initial.id))).toBeNull();
});

it("freezes edits and duplicate actions while validation is pending", async () => {
  let finish!: (value: {valid: boolean}) => void;
  vi.mocked(api.validate).mockReturnValueOnce(new Promise(resolve => {finish = resolve;}));
  const onSaved = vi.fn();
  render(<ConfigEditor initial={fixture()} onSaved={onSaved}/>);
  fireEvent.change(screen.getByLabelText("Forest name"), {target: {value: "Prepared forest"}});
  fireEvent.click(screen.getByRole("button", {name: "Save forest"}));
  expect(screen.getByLabelText("Forest name")).toBeDisabled();
  expect(screen.getByLabelText("Instructions 1")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Forest name"), {target: {value: "A late edit"}});
  fireEvent.click(screen.getByRole("button", {name: "Save forest"}));
  fireEvent.click(screen.getByRole("button", {name: "Move node"}));
  finish({valid: true});
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(api.validate).toHaveBeenCalledTimes(1);
  expect(api.save).toHaveBeenCalledTimes(1);
  expect(onSaved.mock.calls[0][0].name).toBe("Prepared forest");
  expect(onSaved.mock.calls[0][0].trees[0].nodes[0].position).toBeNull();
});

it("keeps invalid JSON during validation and reload, then discards it explicitly", async () => {
  const initial = fixture();
  const first = render(<ConfigEditor initial={initial} onSaved={vi.fn()}/>);
  fireEvent.click(screen.getByRole("button", {name: "JSON"}));
  fireEvent.change(screen.getByLabelText("Forest JSON"), {target: {value: "{broken"}});
  fireEvent.click(screen.getByRole("button", {name: "Visual editor"}));
  await waitFor(() => expect(screen.getByRole("alert")).toBeVisible());
  expect(screen.getByLabelText("Forest JSON")).toHaveValue("{broken");
  expect(api.validate).not.toHaveBeenCalled();
  first.unmount();
  render(<ConfigEditor initial={initial} onSaved={vi.fn()}/>);
  expect(screen.getByLabelText("Forest JSON")).toHaveValue("{broken");
  fireEvent.click(screen.getByRole("button", {name: "Discard draft"}));
  expect(screen.getByLabelText("Forest name")).toHaveValue(initial.name);
  expect(screen.queryByLabelText("Forest JSON")).not.toBeInTheDocument();
  expect(localStorage.getItem(draftKey(initial.id))).toBeNull();
});

it("validates branch removal with the backend and prunes only unreachable nodes", async () => {
  render(<ConfigEditor initial={fixture()} onSaved={vi.fn()}/>);
  vi.mocked(api.validate).mockRejectedValueOnce(new Error("Backend rejected configuration"));
  fireEvent.click(screen.getByRole("button", {name: "Remove branch 1 and 1 unreachable node"}));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Backend rejected configuration"));
  expect(screen.getByRole("button", {name: "Select urgent"})).toBeVisible();
  fireEvent.click(screen.getByRole("button", {name: "Remove branch 1 and 1 unreachable node"}));
  await waitFor(() => expect(screen.queryByRole("button", {name: "Select urgent"})).not.toBeInTheDocument());
  expect(api.validate).toHaveBeenCalledTimes(2);
  const submitted = vi.mocked(api.validate).mock.calls[1][0];
  expect(submitted.trees[0].nodes.map(node => node.id)).toEqual(["classify", "normal"]);
  expect(forestSchema.safeParse(submitted).success).toBe(true);
});

it("retains a conditional destination that is also reached by the default path", () => {
  const initial = fixture();
  initial.trees[0].nodes[0].default_target = "urgent";
  initial.trees[0].nodes[0].error_target = "normal";
  const result = removeConditionalBranch(initial, "triage", "classify", 0);
  expect(result.removed).toEqual([]);
  expect(result.config.trees[0].nodes).toHaveLength(3);
  expect(initial.trees[0].nodes[0].branches).toHaveLength(1);
});

it("edits an ordered score rubric and preserves its level order", async () => {
  const initial = fixture();
  initial.trees[0].nodes[0].branches = [];
  initial.trees[0].nodes[0].error_target = "urgent";
  const onSaved = vi.fn();
  render(<ConfigEditor initial={initial} onSaved={onSaved}/>);
  fireEvent.change(screen.getByLabelText("Question type 1"), {target: {value: "score"}});
  fireEvent.change(screen.getByLabelText("Ordered rubric 1"), {target: {value: "No evidence\n\nStrong evidence"}});
  fireEvent.click(screen.getByRole("button", {name: "Save forest"}));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("every rubric level needs a description"));
  expect(api.validate).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Ordered rubric 1"), {target: {value: "No evidence\nPartial evidence\nStrong evidence"}});
  fireEvent.click(screen.getByRole("button", {name: "Save forest"}));
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(onSaved.mock.calls[0][0].trees[0].nodes[0].questions[0].criteria).toEqual(["No evidence", "Partial evidence", "Strong evidence"]);
});

it("keeps existing edits when an imported file is invalid", async () => {
  render(<ConfigEditor initial={fixture()} onSaved={vi.fn()}/>);
  fireEvent.change(screen.getByLabelText("Node name"), {target: {value: "Keep this change"}});
  fireEvent.change(screen.getByLabelText("Import forest JSON"), {target: {files: [{name: "broken.json", size: 10, text: async () => "broken"}]}});
  await waitFor(() => expect(screen.getByRole("alert")).toBeVisible());
  expect(screen.getByLabelText("Node name")).toHaveValue("Keep this change");
  expect(api.validate).not.toHaveBeenCalled();
});

it("detects changed saved definitions and recovers invalid browser records safely", () => {
  const initial = fixture();
  localStorage.setItem(draftKey(initial.id), "not JSON");
  const first = render(<ConfigEditor initial={initial} onSaved={vi.fn()}/>);
  expect(screen.getByRole("status")).toHaveTextContent("could not be restored");
  fireEvent.change(screen.getByLabelText("Forest name"), {target: {value: "My draft"}});
  first.unmount();
  const changed = structuredClone(initial); changed.description = "Changed on disk";
  render(<ConfigEditor initial={changed} onSaved={vi.fn()}/>);
  expect(screen.getByRole("status")).toHaveTextContent("saved forest has changed");
  expect(screen.getByLabelText("Forest name")).toHaveValue("My draft");
  expect(JSON.parse(localStorage.getItem(draftKey(initial.id))!).base).toBe(serializeConfig(initial));
});
