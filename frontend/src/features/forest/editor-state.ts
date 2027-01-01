import { z } from "zod";
import { forestSchema, type DecisionNode, type ForestConfig } from "@/lib/schema";

export type QuestionForm = {
  id: string; sourceId: string | null; type: "choice" | "score" | "noul"; instructions: string;
  options: {label: string; sourceLabel: string | null; description: string}[];
  levels: string[];
};
export type NodeForm = {
  name: string; questions: QuestionForm[];
  outputType: "string" | "number" | "boolean"; output: string;
  defaultTarget: string; errorTarget: string;
};
export type EditorSession = {
  config: ForestConfig; json: string; id: string; name: string;
  selected: string; tab: "visual" | "json"; forms: Record<string, NodeForm>;
};
export const serializeConfig = (config: ForestConfig) => JSON.stringify(config, null, 2);
export const draftKey = (id: string) => `jev-forest:config-draft:v1:${id}`;

export function nodeForm(node: DecisionNode): NodeForm {
  return {
    name: node.name, defaultTarget: node.default_target ?? "", errorTarget: node.error_target ?? "",
    outputType: typeof node.output === "number" ? "number" : typeof node.output === "boolean" ? "boolean" : "string",
    output: String(node.output ?? ""),
    questions: node.questions.map(question => ({
      id: question.id, sourceId: question.id, type: question.type, instructions: question.instructions,
      options: question.type === "choice" && question.criteria && !Array.isArray(question.criteria)
        ? Object.entries(question.criteria).map(([label, description]) => ({label, sourceLabel: label, description: description ?? ""}))
        : [{label: "no", sourceLabel: null, description: "Does not meet the criteria"}, {label: "yes", sourceLabel: null, description: "Meets the criteria"}],
      levels: Array.isArray(question.criteria) ? question.criteria : ["Low", "High"],
    })),
  };
}

export function applyNodeForm(config: ForestConfig, selected: string, form: NodeForm): void {
  const [treeId, nodeId] = selected.split("/");
  const node = config.trees.find(tree => tree.id === treeId)?.nodes.find(node => node.id === nodeId);
  if (!node) throw new Error("The selected node no longer exists. Select another node.");
  if (!form.name.trim()) throw new Error("The node needs a name.");
  node.name = form.name;
  if (node.kind === "terminal") {
    const previous = node.output;
    if (form.outputType === "number") {
      if (!form.output.trim() || !Number.isFinite(Number(form.output))) throw new Error("Terminal output must be a finite number.");
      node.output = Number(form.output);
    } else if (form.outputType === "boolean") {
      if (form.output !== "true" && form.output !== "false") throw new Error("Choose true or false for the terminal output.");
      node.output = form.output === "true";
    } else node.output = form.output;
    if (config.aggregation.method === "priority" && typeof node.output === "string" && previous !== node.output) {
      const oldStillUsed = config.trees.some(tree => tree.nodes.some(other => other.kind === "terminal" && other.output === previous));
      config.aggregation.priority = config.aggregation.priority.flatMap(label => label === previous && !oldStillUsed ? [node.output as string] : [label]);
      if (!config.aggregation.priority.includes(node.output)) config.aggregation.priority.push(node.output);
      config.aggregation.priority = [...new Set(config.aggregation.priority)];
    }
    return;
  }
  const renamed = new Map(form.questions.filter(question => question.sourceId).map(question => [question.sourceId, question.id]));
  node.branches = node.branches.map(branch => {
    const question = form.questions.find(question => question.sourceId === branch.when.question);
    const option = question?.type === "choice" && branch.when.field === "value"
      ? question.options.find(option => option.sourceLabel !== null && option.sourceLabel === branch.when.value) : null;
    return {...branch, when: {...branch.when, question: renamed.get(branch.when.question) ?? branch.when.question,
      value: option ? option.label : branch.when.value}};
  });
  node.questions = form.questions.map(question => {
    if (!question.instructions.trim()) throw new Error(`Question ${question.id}: instructions cannot be blank.`);
    if (question.type === "score" && question.levels.some(level => !level.trim())) throw new Error(`Question ${question.id}: every rubric level needs a description.`);
    if (question.type === "choice") {
      const labels = question.options.map(option => option.label);
      if (new Set(labels).size !== labels.length) throw new Error(`Question ${question.id}: option names must be unique.`);
      if (labels.some(label => !label.trim())) throw new Error(`Question ${question.id}: every option needs a name.`);
    }
    return {id: question.id, type: question.type, instructions: question.instructions,
      criteria: question.type === "noul" ? null : question.type === "score" ? question.levels
        : Object.fromEntries(question.options.map(option => [option.label, option.description || null])),
    };
  });
  node.default_target = form.defaultTarget || null;
  node.error_target = form.errorTarget || null;
}

export function configFromSession(session: EditorSession): ForestConfig {
  if (session.tab === "json") return forestSchema.parse(JSON.parse(session.json));
  const next = structuredClone(session.config);
  next.id = session.id; next.name = session.name;
  for (const [selected, form] of Object.entries(session.forms)) applyNodeForm(next, selected, form);
  return next;
}

export function removeConditionalBranch(config: ForestConfig, treeId: string, nodeId: string, index: number) {
  const next = structuredClone(config);
  const tree = next.trees.find(tree => tree.id === treeId);
  const node = tree?.nodes.find(node => node.id === nodeId);
  if (!tree || !node || !node.branches[index]) throw new Error("That branch no longer exists.");
  node.branches.splice(index, 1);
  const reachable = new Set<string>();
  const visit = (id: string) => {
    if (reachable.has(id)) return;
    reachable.add(id);
    const node = tree.nodes.find(node => node.id === id);
    if (node) [...node.branches.map(branch => branch.target), node.default_target, node.error_target].forEach(target => {if (target) visit(target);});
  };
  visit(tree.root);
  const removed = tree.nodes.filter(node => !reachable.has(node.id));
  tree.nodes = tree.nodes.filter(node => reachable.has(node.id));
  return {config: next, removed};
}

const formSchema = z.object({
  name: z.string(), defaultTarget: z.string(), errorTarget: z.string(),
  outputType: z.enum(["string", "number", "boolean"]), output: z.string(),
  questions: z.array(z.object({id: z.string(), sourceId: z.string().nullable(), type: z.enum(["choice", "score", "noul"]), instructions: z.string(),
    options: z.array(z.object({label: z.string(), sourceLabel: z.string().nullable(), description: z.string()})), levels: z.array(z.string()),
  })).max(20),
});
const storedSchema = z.object({
  base: z.string(), config: forestSchema, json: z.string().max(2_000_000), id: z.string(), name: z.string(),
  selected: z.string(), tab: z.enum(["visual", "json"]), forms: z.record(z.string(), formSchema),
});
export function initialSession(initial: ForestConfig): EditorSession {
  return {config: initial, json: serializeConfig(initial), id: initial.id, name: initial.name,
    selected: `${initial.trees[0].id}/${initial.trees[0].root}`, tab: "visual", forms: {}};
}
export function restoreSession(initial: ForestConfig, stored: string | null): {session: EditorSession; notice: string} {
  if (!stored) return {session: initialSession(initial), notice: ""};
  try {
    const {base, ...session} = storedSchema.parse(JSON.parse(stored));
    return {session, notice: base === serializeConfig(initial)
      ? "Restored your unsaved draft from this browser. Save to use it, or discard to return to the saved forest."
      : "Restored an unsaved draft. The saved forest has changed since this draft began; review carefully or discard the draft."};
  } catch {
    return {session: initialSession(initial), notice: "A browser draft could not be restored. The saved forest is open; import a backup JSON if needed."};
  }
}
export function hasDraft(session: EditorSession, baseline: ForestConfig) {
  return session.id !== baseline.id || session.name !== baseline.name || Object.keys(session.forms).length > 0
    || serializeConfig(session.config) !== serializeConfig(baseline) || session.json !== serializeConfig(session.config);
}
export function formatEditorError(error: unknown) {
  if (error instanceof z.ZodError) return error.issues.map(issue => `${issue.path.join(".") || "Configuration"}: ${issue.message}`).join("\n");
  return error instanceof Error ? error.message : "Invalid configuration";
}
