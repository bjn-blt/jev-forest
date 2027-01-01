"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Check, Code2, Download, Plus, RotateCcw, Save, Upload, X } from "lucide-react";
import type { Connection } from "@xyflow/react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { forestSchema, nodeSchema, type ForestConfig, type Branch } from "@/lib/schema";
import { ForestGraph } from "./graph";
import { NodeFields } from "./editor-node-fields";
import {
  configFromSession, draftKey, formatEditorError, hasDraft, initialSession, nodeForm,
  removeConditionalBranch, restoreSession, serializeConfig, type EditorSession,
} from "./editor-state";

const subscribe = () => () => {};
export function ConfigEditor(props: {initial: ForestConfig; onSaved: (config: ForestConfig) => void}) {
  // Read browser drafts after hydration so server and browser markup agree.
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  return hydrated ? <EditorSessionView {...props}/> : <p className="loading-state">Opening configuration…</p>;
}

function readSession(initial: ForestConfig) {
  try {return restoreSession(initial, localStorage.getItem(draftKey(initial.id)));}
  catch {return {session: initialSession(initial), notice: "Browser draft storage is unavailable. Export JSON to keep a backup before leaving."};}
}

function EditorSessionView({initial, onSaved}: {initial: ForestConfig; onSaved: (config: ForestConfig) => void}) {
  const [restored] = useState(() => readSession(initial));
  const [session, setSession] = useState(restored.session);
  const sessionRef = useRef(restored.session);
  const [baseline, setBaseline] = useState(initial);
  const baselineRef = useRef(initial);
  const [message, setMessage] = useState(restored.notice);
  const [restoredDraftPresent, setRestoredDraftPresent] = useState(Boolean(restored.notice));
  const [storageWarning, setStorageWarning] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const activeRef = useRef(true);
  const fileInput = useRef<HTMLInputElement>(null);
  const originId = initial.id;
  const dirty = hasDraft(session, baseline);
  const [newName, setNewName] = useState("New decision");
  const [newType, setNewType] = useState<"noul" | "choice" | "score">("noul");
  const [questionText, setQuestionText] = useState("Does the input meet the review criteria?");
  const [criteria, setCriteria] = useState("no,yes");
  const [branchTarget, setBranchTarget] = useState("");
  const [branchQuestion, setBranchQuestion] = useState("");
  const [field, setField] = useState<Branch["when"]["field"]>("value");
  const [op, setOp] = useState<Branch["when"]["operator"]>("gte");
  const [value, setValue] = useState("0.7");
  const [selectedTree, selectedNode] = session.selected.split("/");
  const tree = session.config.trees.find(tree => tree.id === selectedTree) ?? session.config.trees[0];
  const node = tree.nodes.find(node => node.id === selectedNode) ?? tree.nodes.find(node => node.id === tree.root)!;
  const selected = `${tree.id}/${node.id}`;
  const form = session.forms[selected] ?? nodeForm(node);
  const routingQuestion = form.questions.find(question => question.id === branchQuestion) ?? form.questions[0];
  const effectiveField = field === "confidence" && routingQuestion?.type === "noul" || field === "yes_probability" && routingQuestion?.type !== "noul" ? "value" : field;
  const choiceValue = routingQuestion?.type === "choice" && effectiveField === "value";
  const effectiveOp = choiceValue && op !== "eq" && op !== "ne" ? "eq" : op;

  useEffect(() => {
    activeRef.current = true;
    return () => {activeRef.current = false;};
  }, []);

  function persist(next: EditorSession) {
    try {
      if (hasDraft(next, baselineRef.current)) localStorage.setItem(draftKey(originId), JSON.stringify({base: serializeConfig(baselineRef.current), ...next}));
      else localStorage.removeItem(draftKey(originId));
      setStorageWarning("");
    } catch {setStorageWarning("Browser draft storage is full or unavailable. Export JSON before leaving to keep your changes.");}
  }
  function replace(next: EditorSession) {
    sessionRef.current = next; setSession(next); persist(next);
  }
  function edit(change: (current: EditorSession) => EditorSession) {
    if (busyRef.current) return;
    replace(change(sessionRef.current)); setMessage("Unsaved changes"); setError("");
  }
  function apply(config: ForestConfig, tab = sessionRef.current.tab) {
    const previous = sessionRef.current;
    const [treeId, nodeId] = previous.selected.split("/");
    const exists = config.trees.some(tree => tree.id === treeId && tree.nodes.some(node => node.id === nodeId));
    replace({...previous, config, json: serializeConfig(config), id: config.id, name: config.name, forms: {}, tab,
      selected: exists ? previous.selected : `${config.trees[0].id}/${config.trees[0].root}`});
  }
  async function operation(action: (current: EditorSession) => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError("");
    try {await action(sessionRef.current);}
    catch (error) {if (activeRef.current) setError(formatEditorError(error));}
    finally {busyRef.current = false; if (activeRef.current) setBusy(false);}
  }
  async function validate(config: ForestConfig) {
    const parsed = forestSchema.parse(config);
    await api.validate(parsed);
    return parsed;
  }
  function check(save: boolean, tab?: EditorSession["tab"]) {
    void operation(async current => {
      const parsed = await validate(configFromSession(current));
      if (!activeRef.current) return;
      if (save) {
        const result = await api.save(parsed);
        if (!activeRef.current) return;
        baselineRef.current = result; setBaseline(result);
        setRestoredDraftPresent(false);
        apply(result, tab); setMessage("Saved locally. Ready to execute.");
        onSaved(result);
      } else {
        apply(parsed, tab); setMessage("Valid configuration. Graph updated; save to execute changes.");
      }
    });
  }
  function changeTab(tab: EditorSession["tab"]) {
    if (busyRef.current || sessionRef.current.tab === tab) return;
    const current = sessionRef.current;
    if (current.tab === "json" && current.json !== serializeConfig(current.config)
      || current.tab === "visual" && (Object.keys(current.forms).length > 0 || current.id !== current.config.id || current.name !== current.config.name)) check(false, tab);
    else replace({...current, tab});
  }
  function mutate(change: (config: ForestConfig) => ForestConfig) {
    void operation(async current => {
      const parsed = await validate(change(configFromSession(current)));
      if (activeRef.current) {apply(parsed); setMessage("Unsaved changes");}
    });
  }
  function addNode() {
    mutate(next => {
      const currentTree = next.trees.find(current => current.id === tree.id)!;
      const parent = currentTree.nodes.find(current => current.id === node.id)!;
      if (parent.kind !== "decision") throw new Error("Select a decision to insert on its default path.");
      const id = `node_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
      if (!questionText.trim()) throw new Error("The new question needs instructions.");
      const items = criteria.split(",").map(item => item.trim()).filter(Boolean);
      const added = nodeSchema.parse({id, name: newName || "New decision", questions: [{id: "decision", type: newType, instructions: questionText,
        criteria: newType === "noul" ? null : newType === "score" ? items : Object.fromEntries(items.map(item => [item, item]))}],
        default_target: parent.default_target, error_target: parent.error_target});
      parent.default_target = id; currentTree.nodes.push(added);
      return next;
    });
  }
  function connect(connection: Connection) {
    if (busyRef.current || !connection.source || !connection.target) return;
    const [sourceTree, sourceNode] = connection.source.split("/"), [targetTree, targetNode] = connection.target.split("/");
    if (sourceTree !== targetTree) {setError("Connect nodes within the same tree."); return;}
    if (session.config.trees.find(tree => tree.id === sourceTree)?.nodes.find(node => node.id === sourceNode)?.kind !== "decision") {
      setError("Conditional branches must start at a decision node."); return;
    }
    replace({...sessionRef.current, selected: connection.source}); setBranchTarget(targetNode); setBranchQuestion("");
    setMessage(`Connection prepared from ${sourceNode} to ${targetNode}. Set a condition and choose Add branch.`);
  }
  function addBranch() {
    if (!branchTarget || !routingQuestion) return;
    mutate(next => {
      const targetNode = next.trees.find(current => current.id === tree.id)!.nodes.find(current => current.id === node.id)!;
      const question = targetNode.questions.find(question => question.id === routingQuestion.id);
      if (!question) throw new Error("Select a routing question.");
      if (choiceValue && !routingQuestion.options.some(option => option.label === value)) throw new Error("Choose an answer label for this branch.");
      if (!choiceValue && (!value.trim() || !Number.isFinite(Number(value)))) throw new Error("The branch value must be a finite number.");
      targetNode.branches.push({target: branchTarget, label: `${question.id} ${effectiveOp} ${value}`.slice(0, 100),
        when: {question: question.id, field: effectiveField, operator: effectiveOp, value: choiceValue ? value : Number(value)}});
      return next;
    });
  }
  function discard() {
    if (busyRef.current) return;
    replace(initialSession(baselineRef.current)); setError(""); setMessage("Draft discarded. Showing the saved forest.");
    setRestoredDraftPresent(false);
    setBranchTarget(""); setBranchQuestion("");
  }
  function importFile(file?: File) {
    if (!file) return;
    void operation(async () => {
      if (file.size > 200_000) throw new Error("Configuration files must be smaller than 200 KB.");
      const text = await file.text();
      const parsed = await validate(forestSchema.parse(JSON.parse(text)));
      if (activeRef.current) {apply(parsed, "visual"); setMessage(`Imported ${file.name}. Review the forest ID, then save to use it.`);}
    });
  }
  function exportFile() {
    void operation(async current => {
      const parsed = await validate(configFromSession(current));
      if (!activeRef.current) return;
      const url = URL.createObjectURL(new Blob([serializeConfig(parsed)], {type: "application/json"}));
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = `${parsed.id}.json`; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
      apply(parsed); setMessage("Configuration exported. Save the forest locally to execute these changes.");
    });
  }

  return <section className="editor-view" aria-busy={busy}>
    <div className="section-heading"><div><h2>Forest configuration</h2><p>Edit decisions and routing, then save to run. Drafts stay in this browser.</p></div><div className="button-row">
      <Button variant="outline" onClick={() => check(false)} disabled={busy}><Check size={14}/> Validate & preview</Button>
      <Button onClick={() => check(true)} disabled={busy}><Save size={14}/> Save forest</Button></div></div>
    <div className="button-row editor-file-actions">
      <Button variant="outline" size="sm" disabled={busy} onClick={() => fileInput.current?.click()}><Upload size={13}/> Import JSON</Button>
      <input ref={fileInput} hidden type="file" accept=".json,application/json" aria-label="Import forest JSON" disabled={busy} onChange={event => {importFile(event.target.files?.[0]); event.target.value = "";}}/>
      <Button variant="outline" size="sm" disabled={busy} onClick={exportFile}><Download size={13}/> Export JSON</Button>
      <Button variant="ghost" size="sm" disabled={busy || !dirty && !restoredDraftPresent} onClick={discard}><RotateCcw size={13}/> Discard draft</Button>
      {dirty && <span className="hint">Unsaved browser draft</span>}
    </div>
    <fieldset disabled={busy} style={{border: 0, padding: 0, margin: 0, minWidth: 0}}>
      <div className="editor-meta"><label>Forest ID<input value={session.id} disabled={session.tab === "json"} onChange={event => edit(current => ({...current, id: event.target.value}))}/></label>
        <label>Forest name<input value={session.name} disabled={session.tab === "json"} onChange={event => edit(current => ({...current, name: event.target.value}))}/></label>
        <div className="segmented"><button className={session.tab === "visual" ? "active" : ""} onClick={() => changeTab("visual")}>Visual editor</button><button className={session.tab === "json" ? "active" : ""} onClick={() => changeTab("json")}><Code2 size={13}/> JSON</button></div></div>
      {error && <div className="error-banner" role="alert">{error}</div>}{storageWarning && <div className="inline-error" role="alert">{storageWarning}</div>}
      {message && <p className="editor-message" role="status">{message}</p>}
      {session.tab === "json" ? <><p className="hint">Edit the complete configuration. Visual preview validates your JSON before switching; invalid text stays in your draft.</p>
        <textarea aria-label="Forest JSON" className="json-editor" value={session.json} onChange={event => edit(current => ({...current, json: event.target.value}))} spellCheck={false}/></>
        : <div className="visual-editor-grid">
          <ForestGraph config={session.config} run={null} selected={selected} onSelect={(treeId, nodeId) => {
            if (busyRef.current) return;
            replace({...sessionRef.current, selected: `${treeId}/${nodeId}`}); setBranchTarget(""); setBranchQuestion("");
          }} editable={!busy} onConnect={connect} onMove={(treeId, nodeId, position) => edit(current => {
            const next = structuredClone(current.config);
            const moved = next.trees.find(tree => tree.id === treeId)?.nodes.find(node => node.id === nodeId);
            if (moved) moved.position = position;
            return {...current, config: next, json: serializeConfig(next)};
          })}/>
          <aside className="editor-controls"><span className="eyebrow">Selected node</span><h3>{node.name}</h3>
            <p className="hint">Drag nodes to arrange them. Drag a handle to a target to prepare a conditional branch.</p>
            <NodeFields node={node} tree={tree} form={form} onChange={next => edit(current => ({...current, forms: {...current.forms, [selected]: next}}))} onApply={() => check(false)}/>
            {node.kind === "decision" && <>
              <details className="editor-section" open><summary>Insert on default path</summary><div className="editor-section-body">
                <label>New node name<input value={newName} onChange={event => setNewName(event.target.value)}/></label>
                <label>Question type<select value={newType} onChange={event => setNewType(event.target.value as typeof newType)}><option value="noul">Noul · yes-probability</option><option value="choice">Choice · named options</option><option value="score">Score · ordered levels</option></select></label>
                <label>Question<textarea value={questionText} onChange={event => setQuestionText(event.target.value)}/></label>
                {newType !== "noul" && <label>{newType === "score" ? "Ordered levels (comma-separated)" : "Options (comma-separated)"}<input value={criteria} onChange={event => setCriteria(event.target.value)}/></label>}
                <Button variant="outline" onClick={addNode}><Plus size={13}/> Insert decision</Button></div>
              </details>
              <details className="editor-section" open><summary>Conditional branches ({node.branches.length})</summary><div className="editor-section-body">
                <p className="hint">First matching condition wins. Removing a branch also removes nodes that become unreachable.</p>
                {node.branches.map((branch, index) => {
                  const pruned = removeConditionalBranch(session.config, tree.id, node.id, index).removed.length;
                  return <div className="editor-branch" key={index}><p>{index + 1}. {branch.when.question} · {branch.when.field} {branch.when.operator} {String(branch.when.value)} → {tree.nodes.find(node => node.id === branch.target)?.name ?? branch.target}</p>
                    <Button variant="ghost" size="sm" onClick={() => mutate(next => removeConditionalBranch(next, tree.id, node.id, index).config)} aria-label={`Remove branch ${index + 1}${pruned ? ` and ${pruned} unreachable node${pruned > 1 ? "s" : ""}` : ""}`}><X size={12}/> Remove branch {index + 1}{pruned ? ` + ${pruned} node${pruned > 1 ? "s" : ""}` : ""}</Button></div>;
                })}
                <h4>Connect a conditional branch</h4>
                <label>Target<select value={branchTarget} onChange={event => setBranchTarget(event.target.value)}><option value="">Select a target</option>{tree.nodes.filter(target => target.id !== node.id).map(target => <option key={target.id} value={target.id}>{target.name}</option>)}</select></label>
                <label>Question<select value={routingQuestion?.id ?? ""} onChange={event => setBranchQuestion(event.target.value)}>{form.questions.map((question, index) => <option key={index} value={question.id}>{question.id}</option>)}</select></label>
                <div className="two-col"><label>Field<select value={effectiveField} onChange={event => setField(event.target.value as typeof field)}><option value="value">Answer value</option>{routingQuestion?.type !== "noul" && <option value="confidence">Confidence</option>}{routingQuestion?.type === "noul" && <option value="yes_probability">Yes-probability</option>}</select></label>
                  <label>Operator<select value={effectiveOp} onChange={event => setOp(event.target.value as typeof op)}>{(choiceValue ? ["eq", "ne"] : ["eq", "ne", "gt", "gte", "lt", "lte"]).map(operator => <option key={operator}>{operator}</option>)}</select></label></div>
                <label>Value{choiceValue ? <select value={routingQuestion.options.some(option => option.label === value) ? value : ""} onChange={event => setValue(event.target.value)}><option value="">Choose a label</option>{routingQuestion.options.map((option, index) => <option value={option.label} key={index}>{option.label}</option>)}</select>
                  : <input value={value} type="number" step="any" onChange={event => setValue(event.target.value)}/>}</label>
                <Button variant="outline" disabled={!branchTarget} onClick={addBranch}><Plus size={13}/> Add branch</Button>
                <p className="hint">The backend rejects cycles, unreachable nodes and incompatible conditions.</p>
              </div></details>
            </>}
          </aside>
        </div>}
    </fieldset>
  </section>;
}
