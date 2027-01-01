"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Activity, ArrowUpRight, BarChart3, BookOpen, ChevronRight, Clock3, Code2, Cpu, FlaskConical, FolderTree, GitBranch, LayoutDashboard, Plus, RefreshCw, Terminal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, API_DOCS_URL } from "@/lib/api";
import type { ForestConfig } from "@/lib/schema";
import type { Execution, ForestSummary, Health, Metrics, Options, RunSummary } from "@/types/api";
import { ms } from "@/lib/utils";
import { ForestGraph } from "@/features/forest/graph";
import { DecisionInspector } from "@/features/forest/inspector";
import { ConfigEditor } from "@/features/forest/editor";
import { Playground, RunAction } from "./playground";
import { ExecutionResult } from "./results";
import { Analytics, RunHistory, RunTable } from "./analytics";
import { Experiments } from "./experiments";
import { expectedText, parseExpected, replayInput } from "@/lib/experiments";
import { createForest } from "@/lib/forest-template";

type View = "overview" | "studio" | "configuration" | "executions" | "evaluation" | "experiments";
const nav = [
  {id: "overview", label: "Overview", icon: LayoutDashboard}, {id: "studio", label: "Forest studio", icon: GitBranch},
  {id: "configuration", label: "Configuration", icon: Code2}, {id: "executions", label: "Executions", icon: Activity},
  {id: "evaluation", label: "Evaluation", icon: BarChart3},
  {id: "experiments", label: "Experiments", icon: FlaskConical},
] as const;
const defaults: Options = {provider: "mock", mode: "parallel", max_concurrency: 4, max_depth: 30,
  max_model_calls: 50, max_runtime_seconds: 60, mock_scenario: "auto", mock_latency_ms: 180};

export function Studio() {
  const [view, setView] = useState<View>("studio");
  const [forests, setForests] = useState<ForestSummary[]>([]);
  const [config, setConfig] = useState<ForestConfig | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [run, setRun] = useState<Execution | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [input, setInput] = useState("{}");
  const [expected, setExpected] = useState("");
  const [options, setOptions] = useState<Options>(defaults);
  const [error, setError] = useState("");
  const [pollError, setPollError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [replaySource, setReplaySource] = useState<string | null>(null);
  const [inputNotice, setInputNotice] = useState("");
  const running = run?.status === "running" || run?.status === "queued";
  const runningRunId = running ? run?.id : undefined;

  const refreshRecords = useCallback(async () => {
    const [m,r] = await Promise.all([api.metrics(), api.runs()]); setMetrics(m); setRuns(r);
  }, []);
  useEffect(() => {
    let disposed = false;
    Promise.all([api.health(), api.forests(), api.metrics(), api.runs()]).then(async ([h,f,m,r]) => {
      const first = f.length ? await api.forest(f[0].id) : null;
      if (!disposed) {setHealth(h); setForests(f); setMetrics(m); setRuns(r); setConfig(first);
        setInput(JSON.stringify(first?.sample_input ?? {}, null, 2)); setLoading(false); setError("");
        if(first) setSelected(`${first.trees[0].id}/${first.trees[0].root}`);}
    }).catch(e => {if (!disposed) {setError(e.message); setLoading(false);}});
    return () => {disposed = true;};
  }, [retry]);

  useEffect(() => {
    if (!runningRunId) return;
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout>;
    const id = runningRunId;
    const poll = async () => {
      try {
        const next = await api.execution(id, controller.signal);
        if(controller.signal.aborted) return;
        setRun(next); setPollError("");
        if (!["queued","running"].includes(next.status)) await refreshRecords();
        else timer = setTimeout(poll, 250);
      } catch(e) {
        if(!controller.signal.aborted) {setPollError(e instanceof Error ? e.message : "Polling interrupted"); timer = setTimeout(poll, 2000);}
      }
    };
    timer = setTimeout(poll, 100);
    return () => {controller.abort(); clearTimeout(timer);};
  }, [runningRunId, refreshRecords]); // One poll loop per execution.

  async function loadForest(id: string) {
    setBusy(true); setError("");
    try {const c = await api.forest(id); setConfig(c); setRun(null); setInput(JSON.stringify(c.sample_input, null, 2));
      setSelected(`${c.trees[0].id}/${c.trees[0].root}`); setExpected("");setReplaySource(null);setInputNotice("");}
    catch(e) {setError(e instanceof Error ? e.message : "Could not load forest");}
    finally {setBusy(false);}
  }
  async function start() {
    if (!config) return;
    setError(""); setBusy(true);
    try {
      const data: unknown = JSON.parse(input);
      if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Input state must be a JSON object.");
      const label = parseExpected(expected);
      const next = replaySource
        ? await api.replay(replaySource,data as Record<string,unknown>,options,label)
        : await api.start(config.id,data as Record<string,unknown>,options,label);
      setConfig(next.config); setRun(next); setInputNotice("");setSelected(`${next.config.trees[0].id}/${next.config.trees[0].root}`); setView("studio");
    } catch(e) {setError(e instanceof Error ? e.message : "Execution failed");}
    finally {setBusy(false);}
  }
  async function openRun(id: string) {
    if(running && id !== run?.id) {setError("Cancel the current execution before opening another run.");return;}
    setBusy(true); setError("");
    try {const r = await api.execution(id); setRun(r); setConfig(r.config);
      setOptions(r.options);setExpected(expectedText(r.expected_label));setInput(replayInput(r));setReplaySource(r.id);
      setInputNotice(r.input_data ? "Original input and execution settings restored." : "Original input was redacted. Enter input to replay this configuration, or explicitly load the sample.");
      setSelected(`${r.config.trees[0].id}/${r.config.trees[0].root}`); setView("studio");}
    catch(e) {setError(e instanceof Error ? e.message : "Could not load execution");}
    finally {setBusy(false);}
  }
  async function cancelRun() {
    if(!run)return;setBusy(true);
    try {setRun(await api.cancel(run.id));await refreshRecords();}
    catch(e){setError(e instanceof Error?e.message:"Could not cancel run");}
    finally {setBusy(false);}
  }
  async function newForest() {
    setBusy(true);setError("");
    try {
      const next=await api.save(createForest());
      setForests(await api.forests());setConfig(next);setRun(null);setReplaySource(null);setInputNotice("");
      setInput(JSON.stringify(next.sample_input,null,2));setSelected(`${next.trees[0].id}/${next.trees[0].root}`);setView("configuration");
    } catch(e){setError(e instanceof Error?e.message:"Could not create forest");}
    finally {setBusy(false);}
  }
  function select(tree: string, node: string) {setSelected(`${tree}/${node}`);}
  const [treeId, nodeId] = selected?.split("/") ?? [];
  const node = config?.trees.find(t => t.id === treeId)?.nodes.find(n => n.id === nodeId) ?? null;
  const trace = run?.nodes.find(n => n.tree_id === treeId && n.node_id === nodeId);
  const currentNav = nav.find(n => n.id === view)!;

  const runControls = {
    busy, running, hasInput: !!input.trim(),
    onCancel: () => void cancelRun(), onRun: () => void start(),
  };
  const descriptions: Record<View, string> = {
    studio: "Run a forest and follow each decision from input to output.",
    overview: "Browse saved forests and recent executions.",
    configuration: "Edit questions, connect branches and preview the result.",
    executions: "Find previous runs and inspect their decision paths.",
    evaluation: "Track accuracy, latency and provider calls across runs.",
    experiments: "Compare forest designs on the same labeled examples.",
  };

  return <div className="app-shell">
    <aside className="sidebar">
      <Link className="brand" href="/" aria-label="Jev Forest home">
        <svg className="brand-mark" viewBox="0 0 36 36" fill="currentColor" aria-hidden="true">
          <path d="M18 1 5 19l13-6 13 6L18 1Z"/>
          <path d="M18 16 1 31l14-4v7h6v-7l14 4L18 16Z"/>
        </svg>
        <span>Jev Forest</span>
      </Link>
      <div className="nav-caption">Workspace</div>
      <nav aria-label="Workspace">
        {nav.map(item => <button key={item.id} className={view === item.id ? "active" : ""}
          aria-current={view === item.id ? "page" : undefined} disabled={item.id === "configuration" && running}
          aria-label={item.label} title={item.label} onClick={() => setView(item.id)}>
          <item.icon size={17}/>{item.label}{item.id === "executions" && <span>{metrics?.all.total ?? 0}</span>}
        </button>)}
      </nav>
      <div className="sidebar-bottom">
        <svg className="terrain" viewBox="0 0 220 140" fill="none" aria-hidden="true">
          {Array.from({length: 19}, (_, i) =>
            <path key={i} d={`M-10 ${55 + i * 4} C50 ${-18 + i * 6} 92 ${135 - i * 3} 151 ${59 + i * 2} S225 ${32 + i * 4} 240 ${44 + i * 5}`}/>)}
        </svg>
        <div className="local-note"><span className="status-dot completed"/> Local workspace</div>
        <a href={API_DOCS_URL} target="_blank" rel="noreferrer"><BookOpen size={15}/> API reference<ArrowUpRight size={13}/></a>
        <div className="sidebar-version"><span>Jev Forest</span><code>v0.1.1</code></div>
      </div>
    </aside>
    <div className="main-shell">
      <header className="topbar">
        <div><LayoutDashboard size={14}/><span className="subtle">Workspace</span><ChevronRight size={13}/><span>{currentNav.label}</span></div>
        <div><span className={`status-dot ${health ? "completed" : "failed"}`}/><span>{health ? "Backend connected" : "Backend offline"}</span>
          <span className="topbar-divider"/>
          <Button variant="ghost" size="icon" aria-label="Refresh records" title="Refresh records" onClick={() => void refreshRecords().catch(e => setError(e.message))}><RefreshCw size={15}/></Button>
        </div>
      </header>
      <main>
        <div className="page-heading">
          <div><h1>{currentNav.label}</h1><p>{descriptions[view]}</p></div>
          <div className="heading-actions">
            <span className="badge provider-badge"><Cpu size={15}/>{options.provider === "mock" ? "Mock provider" : "Jev provider"}</span>
            {view === "studio" && config && <RunAction {...runControls}/>}
          </div>
        </div>
        <div className="stats-grid">{[
          {label:"Recorded executions",value:metrics?.all.total ?? 0,detail:`${metrics?.all.successes ?? 0} completed · ${metrics?.all.failures ?? 0} failed`,icon:Activity},
          {label:"Average wall time",value:ms(metrics?.[options.provider].average_latency_ms),detail:`${options.provider === "mock" ? "Mock" : "Jev"} executions only`,icon:Clock3},
          {label:"Decisions evaluated",value:metrics?.all.decisions ?? 0,detail:`${metrics?.all.model_calls ?? 0} total call attempts`,icon:GitBranch},
          {label:"Available forests",value:forests.length,detail:"Local definitions & examples",icon:FolderTree},
        ].map(stat => <div className="stat" key={stat.label}><div><span>{stat.label}</span><stat.icon size={17}/></div><strong>{stat.value}</strong><small>{stat.detail}</small></div>)}</div>
        {error && <div className="error-banner" role="alert">{error}{!health && <Button variant="outline" size="sm" onClick={() => setRetry(n => n + 1)}>Retry connection</Button>}</div>}
        {pollError && <div className="error-banner" role="alert">Progress connection interrupted. Retrying automatically. {pollError}</div>}
        {loading ? <div className="loading-state">Connecting to your local workspace…</div> : <>
          {(view === "studio" || view === "configuration") && config && <div className="forest-header"><div className="forest-icon"><FolderTree size={20}/></div><div className="forest-select-wrap"><label htmlFor="forest-select">ACTIVE FOREST</label><select id="forest-select" value={config.id} disabled={busy || running} onChange={e => void loadForest(e.target.value)}>{!forests.some(f=>f.id===config.id)&&<option value={config.id}>{config.name} · snapshot</option>}{forests.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></div><span className="badge outline">DAG · v{config.version}</span><div className="forest-header-actions"><Button variant="outline" disabled={busy||running} onClick={()=>void newForest()}><Plus size={13}/> New forest</Button><Button variant="default" disabled={running} onClick={() => setView(view === "studio" ? "configuration" : "studio")}><Code2 size={14}/>{view === "studio" ? "Edit configuration" : "Back to studio"}</Button></div></div>}
          {view==="studio"&&replaySource&&<div className="notice replay-notice"><span>Recorded configuration · {replaySource.slice(0,8)}. {inputNotice} New executions use this snapshot.</span><Button variant="outline" size="sm" disabled={busy||running} onClick={()=>void loadForest(config!.id)}>Load saved definition</Button></div>}
          {view === "studio" && config && <><div className="studio-workbench"><div className="workbench-main"><ForestGraph key={config.id} config={config} run={run} selected={selected} onSelect={select}/>
            <div className="execution-grid"><Playground input={input} setInput={setInput} options={options} setOptions={setOptions} expected={expected} setExpected={setExpected} health={health} busy={busy} running={running} onCancel={runControls.onCancel} onRun={runControls.onRun} onSample={() => {setInput(JSON.stringify(config.sample_input,null,2));setInputNotice("Sample input loaded explicitly.");}}/>
              <ExecutionResult run={run} onSelect={select} onError={setError}/></div></div><DecisionInspector node={node} trace={trace} run={run}/></div>
            <div className="workspace-footer"><span><Terminal size={12}/> {running ? "Polling actual execution state · 250 ms" : "Local execution engine ready"}</span><span>Inputs redacted from disk {health?.persist_inputs ? "OFF" : "ON"} · No external actions</span></div></>}
          {view === "configuration" && config && <ConfigEditor key={config.id} initial={config} onSaved={c => {setConfig(c); setRun(null);setReplaySource(null); void api.forests().then(setForests).catch(e => setError(e.message));}}/>}
          {view === "overview" && <><div className="section-heading"><div><h2>Your forests</h2><p>Start with a complete example, then make it your own.</p></div><span className="subtle">{forests.length} definitions</span></div><div className="forest-cards">{forests.map((f,i) => <button key={f.id} className="forest-card" onClick={() => {void loadForest(f.id); setView("studio");}} disabled={busy || running}><div className="card-top"><span className="forest-icon"><FolderTree size={22}/></span><code>0{i+1}</code></div><h3>{f.name}</h3><p>{f.description}</p><div className="card-footer"><span>{f.tree_count} trees · {f.node_count} nodes</span><span>Open in studio <ArrowUpRight size={13}/></span></div></button>)}</div><div className="section-heading"><h2>Recent executions</h2><button className="text-button" onClick={() => setView("executions")}>View all <ArrowRightIcon/></button></div><RunTable runs={runs.slice(0,5)} onOpen={id => void openRun(id)}/></>}
          {view === "executions" && <><div className="section-heading"><div><h2>Execution history</h2><p>Search recorded runs, inspect their original configuration, or replay with explicit input.</p></div><span className="badge">{runs.length} recorded</span></div><RunHistory runs={runs} onOpen={id => void openRun(id)}/></>}
          {view === "evaluation" && <Analytics metrics={metrics} runs={runs} run={run} onOpen={id => void openRun(id)}/>}
          <div hidden={view!=="experiments"}><Experiments config={config} options={options} health={health} onOpenRun={id=>void openRun(id)} onFinished={refreshRecords}/></div>
          {!config && <div className="empty-state"><FlaskConical/><h3>No forests available</h3><p>Restore the example JSON files in the project’s examples directory.</p></div>}
        </>}
      </main><footer className="app-footer">Independent research software. No affiliation with TypeSafe AI.</footer>
    </div>
  </div>;
}
function ArrowRightIcon() { return <ChevronRight size={13}/>; }
