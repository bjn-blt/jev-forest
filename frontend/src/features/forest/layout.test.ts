import { expect, it } from "vitest";
import { forestSchema } from "@/lib/schema";
import { layoutTree } from "./layout";

const question = {id: "check", type: "noul", instructions: "Review evidence"};
const decision = (id: string, target: string) => ({id, name: id, questions: [question], default_target: target});
const tree = forestSchema.parse({id: "branching", name: "Branching", trees: [{id: "review", name: "Review", root: "root", nodes: [
  {...decision("root", "right"), branches: [{target: "left", when: {question: "check", operator: "gte", value: 0.7}}]},
  decision("left", "out"), decision("right", "out"),
  {id: "out", name: "Output", kind: "terminal", output: "review"},
]}]}).trees[0];

it("keeps independent decision branches visible and places their shared output below both", () => {
  const layout = layoutTree(tree);
  const left = layout.positions.get("left")!, right = layout.positions.get("right")!, out = layout.positions.get("out")!;
  expect(Math.abs(left.x - right.x)).toBeGreaterThan(200);
  expect(out.y).toBeGreaterThan(Math.max(left.y, right.y) + 100);
  expect(layout.width).toBeGreaterThan(right.x + 200);
});

it("keeps saved arrangements inside the tree frame", () => {
  const arranged = structuredClone(tree);
  arranged.nodes[1].position = {x: 700, y: 900};
  const layout = layoutTree(arranged);
  expect(layout.positions.get("left")).toEqual({x: 700, y: 900});
  expect(layout.width).toBeGreaterThan(900);
  expect(layout.height).toBeGreaterThan(1000);
});
