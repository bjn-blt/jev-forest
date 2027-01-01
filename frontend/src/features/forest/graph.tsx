"use client";

import { memo, useMemo, useState, useSyncExternalStore } from "react";
import {
  ReactFlow, Background, Controls, MiniMap, Handle, Position, MarkerType,
  type Node, type NodeProps, type BuiltInEdge, type Connection, BackgroundVariant,
} from "@xyflow/react";
import { ArrowUpRight, CircleCheck, GitBranch, Layers, Scan } from "lucide-react";
import "@xyflow/react/dist/style.css";
import type { ForestConfig, DecisionNode } from "@/lib/schema";
import type { Execution, NodeTrace } from "@/types/api";
import { display, ms } from "@/lib/utils";
import { layoutTree } from "./layout";

type DecisionData = Record<string, unknown> & {node: DecisionNode; treeId: string; trace?: NodeTrace; selected: boolean};
type FlowNode = Node<DecisionData, "decision">;

const DecisionCard = memo(function DecisionCard({data}: NodeProps<FlowNode>) {
  const terminal = data.node.kind === "terminal";
  const answer = data.trace && Object.values(data.trace.answers)[0];
  const status = data.trace?.status ?? "idle";
  return <div className={`decision-card ${terminal ? "terminal" : ""} state-${status} ${data.selected ? "is-selected" : ""}`}
    data-testid={`node-${data.treeId}-${data.node.id}`}>
    <Handle type="target" position={Position.Right} style={{top: terminal ? "50%" : "27%"}} />
    <div className="node-eyebrow"><span>{terminal ? <ArrowUpRight size={11}/> : <GitBranch size={11}/>} {terminal ? "OUTPUT" : data.node.questions.map(q => q.type).join(" + ").toUpperCase()}</span><i className={`status-dot ${status}`} /></div>
    <strong>{data.node.name}</strong>
    <div className="node-detail">{terminal ? display(data.node.output) : answer ? display(answer.value) : `${data.node.questions.length} question${data.node.questions.length > 1 ? "s" : ""}`}
      <span>{data.trace?.latency_ms != null && !terminal ? ms(data.trace.latency_ms) : terminal ? <CircleCheck size={12}/> : "1 batch"}</span></div>
    {!terminal && <Handle type="source" position={Position.Right} style={{top:"77%"}} />}
  </div>;
});
const nodeTypes = { decision: DecisionCard };

const phoneLayout = () => window.matchMedia?.("(max-width: 640px)");
function watchPhoneLayout(onChange: () => void) {
  const query = phoneLayout();
  query?.addEventListener("change", onChange);
  return () => query?.removeEventListener("change", onChange);
}

export function ForestGraph({config, run, selected, onSelect, editable = false, onConnect, onMove}:
  {config: ForestConfig; run: Execution | null; selected: string | null;
   onSelect: (tree: string, node: string) => void; editable?: boolean;
   onConnect?: (connection: Connection) => void;
   onMove?: (tree: string, node: string, position: {x: number; y: number}) => void}) {
  // Keep a readable tree on small screens until the user chooses a view.
  const compact = useSyncExternalStore(watchPhoneLayout, () => !!phoneLayout()?.matches, () => false);
  const [focus, setFocus] = useState<string | null>(null);
  const preferred = focus ?? (compact ? selected?.split("/")[0] ?? config.trees[0]?.id : "all");
  const activeFocus = config.trees.some(tree => tree.id === preferred) ? preferred : "all";
  const {nodes, edges} = useMemo(() => {
    const nodes: Node[] = [], edges: BuiltInEdge[] = [];
    const trees = activeFocus === "all" ? config.trees : config.trees.filter(t => t.id === activeFocus);
    let groupX = 0;
    trees.forEach((tree, index) => {
      const {positions, width, height} = layoutTree(tree);
      const groupId = `group:${tree.id}`;
      nodes.push({id: groupId, type: "group", position: {x: groupX, y: 0},
        data: {label: tree.name}, width, height, draggable: false, selectable: false});
      groupX += width + 24;
      nodes.push({id: `label:${tree.id}`, type: "input", parentId: groupId, position: {x: 15, y: 16},
        data: {label: `${String(index + 1).padStart(2, "0")}  /  ${tree.name}`}, className: "tree-label", draggable: false, selectable: false, connectable: false});
      tree.nodes.forEach(n => {
        const key = `${tree.id}/${n.id}`;
        const trace = run?.nodes.find(t => t.tree_id === tree.id && t.node_id === n.id);
        // The minimap reads the controlled nodes before React Flow measures the DOM.
        nodes.push({id: key, type: "decision", parentId: groupId, extent: "parent", position: positions.get(n.id)!,
          width: 200, initialHeight: n.kind === "terminal" ? 68 : 92,
          data: {node: n, treeId: tree.id, trace, selected: selected === key}, draggable: editable, connectable: editable,
          ariaLabel: `${tree.name}: ${n.name}`});
        const links = [...n.branches.map((b,i) => ({target: b.target, label: b.label || `${b.when.question} ${b.when.operator} ${b.when.value}`, kind: `branch-${i}`})),
          ...(n.default_target ? [{target: n.default_target, label: "otherwise", kind: "default"}] : []),
          ...(n.error_target ? [{target: n.error_target, label: "on error", kind: "error"}] : [])];
        links.forEach((link, linkIndex) => {
          const chosen = trace?.selected_target === link.target && (
            trace.fallback ? link.kind === "error" : trace.branch_index != null
              ? link.kind === `branch-${trace.branch_index}` : link.kind === "default"
          );
          edges.push({id: `${key}:${link.kind}`, source: key, target: `${tree.id}/${link.target}`,
            type: "smoothstep", pathOptions: {offset: 14 + linkIndex * 6}, label: activeFocus !== "all" || chosen ? link.label : undefined,
            markerEnd: {type: MarkerType.ArrowClosed, width: 12, height: 12, color: chosen ? "#008f50" : "#a3a3a3"},
            style: {stroke: chosen ? "var(--graph-active, #008f50)" : "var(--graph-edge, #a3a3a3)", strokeWidth: chosen ? 2.5 : 1.35,
              opacity: chosen ? 1 : run ? 0.4 : 0.85, strokeDasharray: link.kind === "error" ? "4 4" : undefined},
            labelStyle: {fill: chosen ? "var(--green, #007548)" : "#525252", fontSize: 12, fontWeight: 500},
            labelBgStyle: {fill: "var(--graph-surface, #fff)", fillOpacity: 0.95}, zIndex: chosen ? 5 : 1,
          });
        });
      });
    });
    return {nodes, edges};
  }, [config, run, selected, activeFocus, editable]);

  return <section className="graph-panel" aria-label="Forest visualization">
    <div className="panel-toolbar"><span><Layers size={14}/> Decision graph</span><div className="toolbar-right">
      <select aria-label="Focus tree" value={activeFocus} onChange={e => setFocus(e.target.value)}>
        <option value="all">All trees</option>{config.trees.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select><span className="subtle mono">{config.trees.length} trees</span></div></div>
    <div className="flow-canvas">
      <ReactFlow key={`${config.id}:${activeFocus}`} nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView
        fitViewOptions={{padding: 0.12}} minZoom={0.15} maxZoom={1.8} colorMode="light"
        style={{backgroundColor: "var(--graph-canvas, #fafafa)"}}
        onNodeClick={(_, node) => {if (node.type === "decision") { const [tree, id] = node.id.split("/"); onSelect(tree, id); }}}
        nodesDraggable={editable} nodesConnectable={editable} onConnect={onConnect}
        onNodesChange={changes => {for (const change of changes) {if(change.type === "position" && change.position && !change.id.includes(":")) {const [t,n] = change.id.split("/"); onMove?.(t,n,change.position);}}}}
        onNodeDragStop={(_, node) => {const [tree,id] = node.id.split("/"); onMove?.(tree,id,node.position);}}
        isValidConnection={c => Boolean(c.source && c.target && c.source !== c.target && c.source.split("/")[0] === c.target.split("/")[0] && !c.source.startsWith("group:"))}
        deleteKeyCode={null}>
        <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="var(--graph-dots, #d9d9d9)" />
        <Controls showInteractive={false}/>
        {!compact && <MiniMap pannable zoomable position="bottom-left" style={{width: 100, height: 62, marginLeft: 56}}
          nodeColor={n => n.type === "group" ? "#eee" : n.id === selected ? "#008f50" : "#888"}
          maskColor="rgba(242,242,242,.7)" />}
      </ReactFlow>
    </div>
    <div className="graph-legend"><span><Scan size={12}/> Scroll to zoom · drag to pan · click to inspect</span><div>{["completed", "running", "skipped", "failed"].map(s => <span key={s}><i className={`status-dot ${s}`}/>{s}</span>)}</div></div>
  </section>;
}
