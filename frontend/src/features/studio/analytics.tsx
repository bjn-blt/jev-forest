import { useMemo, useState } from "react";
import { ArrowUpRight, BarChart3, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { downloadJson } from "@/lib/experiments";
import { display, ms } from "@/lib/utils";
import type { Execution, Metrics, RunSummary } from "@/types/api";

export function RunTable({runs, onOpen}: {runs: RunSummary[]; onOpen: (id: string) => void}) {
  return <div className="table-wrap"><table><thead><tr><th>Execution / forest</th><th>Provider</th><th>Status</th><th>Scheduling</th><th>Duration</th><th>Calls</th><th>Output</th><th>Label match</th></tr></thead><tbody>
    {runs.map(r => <tr key={r.id}><td><button className="run-link" onClick={() => onOpen(r.id)}>{r.forest_name}<ArrowUpRight size={12}/></button><span className="table-sub">{r.id.slice(0,8)} · {new Date(r.created_at).toLocaleString()}</span></td>
      <td><span className="badge">{r.provider}</span></td><td><span className={`badge ${r.status === "completed" ? "green" : r.status === "failed" ? "red" : ""}`}>{r.status}</span></td><td>{r.mode}</td><td className="mono">{ms(r.duration_ms)}</td><td className="mono">{r.model_calls}</td><td>{display(r.label)}</td><td>{r.status === "cancelled" ? "Not scored" : r.status === "running" || r.status === "queued" ? "Pending" : r.correct === null ? "Unlabeled" : r.correct ? "Correct" : "Incorrect"}</td></tr>)}
    {!runs.length && <tr><td colSpan={8} className="table-empty">No executions recorded. Run an example forest to begin.</td></tr>}
  </tbody></table></div>;
}

export function RunHistory({runs,onOpen}:{runs:RunSummary[];onOpen:(id:string)=>void}) {
  const [query,setQuery]=useState("");
  const [provider,setProvider]=useState("all");
  const [status,setStatus]=useState("all");
  const filtered=useMemo(()=>runs.filter(r=>(provider==="all"||r.provider===provider)&&(status==="all"||r.status===status)&&`${r.id} ${r.forest_name} ${r.label??""}`.toLowerCase().includes(query.toLowerCase())),[runs,query,provider,status]);
  return <><div className="history-filters"><label>Search executions<input value={query} placeholder="Forest, run ID or output" onChange={e=>setQuery(e.target.value)}/></label><label>History provider<select value={provider} onChange={e=>setProvider(e.target.value)}><option value="all">All providers</option><option value="mock">Mock</option><option value="jev">Jev</option></select></label><label>Execution status<select value={status} onChange={e=>setStatus(e.target.value)}><option value="all">All statuses</option>{["completed","failed","cancelled","running","queued"].map(v=><option key={v}>{v}</option>)}</select></label><Button variant="outline" onClick={()=>downloadJson("execution-summaries.json",filtered)}><Download size={13}/> Export {filtered.length} summaries</Button></div><RunTable runs={filtered} onOpen={onOpen}/></>;
}

export function Analytics({metrics, runs, run, onOpen}: {metrics: Metrics | null; runs: RunSummary[]; run: Execution | null; onOpen: (id: string) => void}) {
  const compared = runs.filter(r => r.duration_ms !== null).slice(0,8).reverse();
  const max = Math.max(1, ...compared.map(r => r.duration_ms!));
  const nodes = run?.nodes.filter(n => n.attempts) ?? [];
  const maxNode = Math.max(1, ...nodes.map(n => n.latency_ms ?? 0));
  return <div className="analytics"><div className="section-heading"><div><h2>Performance & evaluation</h2><p>Observed measurements from recorded executions.</p></div><span className="badge"><BarChart3 size={12}/> Local records</span></div>
    <div className="notice">Mock timings measure simulated latency and orchestration overhead. They do not measure Jev speed or establish model quality. Confidence is separate from labeled accuracy.</div>
    <div className="analytics-grid">{(["mock", "jev"] as const).map(provider => {const m = metrics?.[provider]; return <section className="surface metric-breakdown" key={provider}><div className="panel-toolbar"><span>{provider === "mock" ? "Mock inference" : "Real Jev inference"}</span><span className="badge">{m?.total ?? 0} runs</span></div><dl className="meta-list"><div><dt>Mean end-to-end latency</dt><dd>{ms(m?.average_latency_ms)}</dd></div><div><dt>Completed / failed</dt><dd>{m?.successes ?? 0} / {m?.failures ?? 0}</dd></div><div><dt>Label accuracy</dt><dd>{m?.accuracy == null ? "No labeled runs" : `${(m.accuracy * 100).toFixed(1)}% (${m.labeled_runs} labeled)`}</dd></div><div><dt>Fallbacks / call attempts</dt><dd>{m?.fallback_count ?? 0} / {m?.model_calls ?? 0}</dd></div></dl></section>;})}</div>
    <div className="analytics-grid"><section className="surface"><div className="panel-toolbar"><span>Recent runs · wall time</span><span className="subtle">Most recent 8</span></div><div className="comparison-chart">
      {compared.map(r => <button key={r.id} className="comparison-row" onClick={() => onOpen(r.id)}><div><span>{r.id.slice(0,8)} <small>{r.provider} / {r.mode}</small></span><code>{ms(r.duration_ms)}</code></div><div className="bar-track"><i style={{width: `${(r.duration_ms! / max) * 100}%`}}/></div></button>)}{!compared.length && <p className="hint">Complete a run to compare measurements.</p>}
    </div></section><section className="surface"><div className="panel-toolbar"><span>Selected run · node latency</span><code className="subtle">{run?.id.slice(0,8) ?? "—"}</code></div><div className="comparison-chart">
      {nodes.map(n => <div className="comparison-row" key={`${n.tree_id}/${n.node_id}`}><div><span>{n.tree_id}/{n.node_id}</span><code>{ms(n.latency_ms)}</code></div><div className="bar-track"><i style={{width: `${((n.latency_ms ?? 0) / maxNode) * 100}%`}}/></div></div>)}{!nodes.length && <p className="hint">Open a recorded execution to inspect node timings.</p>}
    </div></section></div>
    {run && <section className="surface selected-metrics"><h3>Selected execution: {run.id.slice(0,8)}</h3><dl className="meta-list horizontal"><div><dt>Tree scheduling</dt><dd>{run.options.mode}</dd></div><div><dt>Peak active nodes</dt><dd>{run.peak_concurrency}</dd></div><div><dt>Input / output tokens</dt><dd>{run.input_tokens ?? "Unknown"} / {run.output_tokens ?? "Unknown"}</dd></div><div><dt>Estimated inference cost</dt><dd>{run.options.provider === "mock" ? "$0 · mock" : run.cost_usd === null ? "Pricing / usage unavailable" : `$${run.cost_usd.toFixed(6)}`}</dd></div></dl><p className="hint">Node durations can overlap. Their sum is not end-to-end latency. Costs exclude any unreported usage from failed or retried attempts.</p></section>}
    <h3 className="section-title">Run comparison</h3><RunTable runs={runs.slice(0,30)} onOpen={onOpen}/><p className="hint">{metrics?.scope}. The reusable benchmark CLI compares a single batched request, a hierarchical tree and a parallel forest against identical labeled inputs.</p>
  </div>;
}
