import type { DecisionTree } from "@/lib/schema";

const NODE_WIDTH = 200;
const LEFT = 48;
const COLUMN_GAP = 48;

/** Lay out branching decisions in separate columns and keep outputs below every decision. */
export function layoutTree(tree: DecisionTree) {
  const depths = new Map<string, number>();
  const incoming = new Map(tree.nodes.map(node => [node.id, 0]));
  const links = new Map(tree.nodes.map(node => [node.id,
    [...new Set([...node.branches.map(branch => branch.target), node.default_target, node.error_target]
      .filter((target): target is string => Boolean(target)))],
  ]));
  for (const targets of links.values()) {
    for (const target of targets) incoming.set(target, (incoming.get(target) ?? 0) + 1);
  }
  const queue = tree.nodes.filter(node => incoming.get(node.id) === 0).map(node => node.id);
  for (let index = 0; index < queue.length; index++) {
    const id = queue[index];
    for (const target of links.get(id) ?? []) {
      depths.set(target, Math.max(depths.get(target) ?? 0, (depths.get(id) ?? 0) + 1));
      incoming.set(target, incoming.get(target)! - 1);
      if (incoming.get(target) === 0) queue.push(target);
    }
  }
  const decisions = tree.nodes.filter(node => node.kind === "decision");
  const deepestDecision = Math.max(-1, ...decisions.map(node => depths.get(node.id) ?? 0));
  const columns = new Map<number, number>();
  const positions = new Map<string, {x: number; y: number}>();
  let terminal = 0;
  for (const node of tree.nodes) {
    const depth = depths.get(node.id) ?? 0;
    const column = columns.get(depth) ?? 0;
    const defaultPosition = node.kind === "decision"
      ? {x: LEFT + column * (NODE_WIDTH + COLUMN_GAP), y: 65 + depth * 125}
      : {x: LEFT, y: 85 + (deepestDecision + 1) * 125 + terminal++ * 82};
    if (node.kind === "decision") columns.set(depth, column + 1);
    positions.set(node.id, node.position ?? defaultPosition);
  }
  const width = Math.max(296, ...[...positions.values()].map(position => position.x + NODE_WIDTH + LEFT));
  const height = Math.max(150, ...tree.nodes.map(node => positions.get(node.id)!.y + (node.kind === "terminal" ? 82 : 125) + 25));
  return {positions, width, height};
}
