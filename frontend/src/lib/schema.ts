import { z } from "zod";

const id = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/);
const scalar = z.union([z.string(), z.number().finite(), z.boolean()]);
const questionSchema = z.object({
  id, type: z.enum(["choice", "score", "noul"]), instructions: z.string().min(1).max(8000),
  criteria: z.union([z.record(z.string(), z.string().nullable()), z.array(z.string()), z.null()]).default(null),
}).strict().superRefine((q, ctx) => {
  if (q.type === "choice" && (!q.criteria || Array.isArray(q.criteria) || Object.keys(q.criteria).length < 2 || Object.keys(q.criteria).length > 20))
    ctx.addIssue({ code: "custom", message: "Choice needs 2–20 named options" });
  if (q.type === "score" && (!Array.isArray(q.criteria) || q.criteria.length < 2 || q.criteria.length > 10))
    ctx.addIssue({ code: "custom", message: "Score needs 2–10 ordered levels" });
  if (q.type === "noul" && q.criteria !== null)
    ctx.addIssue({ code: "custom", message: "Noul criteria must be null" });
});
const conditionSchema = z.object({
  question: id, field: z.enum(["value", "confidence", "yes_probability"]).default("value"),
  operator: z.enum(["eq", "ne", "gt", "gte", "lt", "lte"]).default("eq"), value: scalar,
}).strict();
export const nodeSchema = z.object({
  id, name: z.string().min(1).max(100), kind: z.enum(["decision", "terminal"]).default("decision"),
  questions: z.array(questionSchema).max(20).default([]),
  branches: z.array(z.object({target: id, when: conditionSchema, label: z.string().max(100).default("")}).strict()).max(30).default([]),
  default_target: id.nullable().default(null), error_target: id.nullable().default(null),
  output: scalar.nullable().default(null), input_keys: z.array(z.string()).nullable().default(null),
  position: z.object({x: z.number(), y: z.number()}).nullable().default(null),
}).strict();

export const forestSchema = z.object({
  version: z.literal(1).default(1), id, name: z.string().min(1).max(100), description: z.string().max(2000).default(""),
  trees: z.array(z.object({id, name: z.string().min(1).max(100), root: id,
    nodes: z.array(nodeSchema).min(1).max(100), weight: z.number().positive().max(100).default(1),
  }).strict()).min(1).max(12),
  aggregation: z.object({
    method: z.enum(["collect", "priority", "weighted_vote", "weighted_mean"]).default("collect"),
    priority: z.array(z.string()).default([]), threshold: z.number().nullable().default(null),
    above_label: z.string().default("promising"), below_label: z.string().default("review"),
  }).strict().default({method: "collect", priority: [], threshold: null, above_label: "promising", below_label: "review"}),
  sample_input: z.record(z.string(), z.unknown()).default({}),
}).strict().superRefine((forest, ctx) => {
  const fail = (message: string) => ctx.addIssue({code: "custom", message});
  if (new Set(forest.trees.map(t => t.id)).size !== forest.trees.length) fail("Duplicate tree IDs");
  for (const tree of forest.trees) {
    const nodes = new Map(tree.nodes.map(n => [n.id, n]));
    if (nodes.size !== tree.nodes.length) fail("Duplicate node IDs");
    if (!nodes.has(tree.root)) fail("Missing root node");
    for (const node of tree.nodes) {
      const targets = [...node.branches.map(b => b.target), node.default_target, node.error_target].filter(Boolean);
      if (targets.some(t => !nodes.has(t!))) fail(`Missing target in ${node.id}`);
      if (node.kind === "terminal" && (targets.length || node.questions.length || node.output === null)) fail("Invalid terminal node");
      if (node.kind === "decision" && (!node.questions.length || !node.default_target || node.output !== null)) fail("Decision needs questions and a default branch");
      if (new Set(node.questions.map(q => q.id)).size !== node.questions.length) fail("Duplicate question IDs");
      for (const b of node.branches) {
        const q = node.questions.find(q => q.id === b.when.question);
        if (!q) { fail("Unknown routing question"); continue; }
        if (q.type === "noul" && b.when.field === "confidence") fail("Noul has yes-probability, not confidence");
        if (q.type !== "noul" && b.when.field === "yes_probability") fail("Only Noul has yes-probability");
      }
    }
    const visited = new Set<string>(), active = new Set<string>();
    const visit = (key: string) => {
      if (active.has(key)) { fail("Cycles are not allowed"); return; }
      if (visited.has(key)) return;
      const node = nodes.get(key); if (!node) return;
      active.add(key);
      [...node.branches.map(b => b.target), node.default_target, node.error_target].forEach(t => { if (t) visit(t); });
      active.delete(key); visited.add(key);
    };
    visit(tree.root);
    if (visited.size !== nodes.size) fail("Unreachable nodes are not allowed");
  }
});
export type ForestConfig = z.infer<typeof forestSchema>;
export type DecisionNode = z.infer<typeof nodeSchema>;
export type DecisionTree = ForestConfig["trees"][number];
export type Branch = DecisionNode["branches"][number];
