import { ArrowRight, Download, ListTree } from "lucide-react";
import { Button } from "@/components/ui/button";
import { display, ms } from "@/lib/utils";
import { api } from "@/lib/api";
import type { Execution } from "@/types/api";

export function ExecutionResult({run, onSelect, onError}: {run: Execution | null; onSelect: (tree: string, node: string) => void; onError: (message: string) => void}) {
  async function download() {
    if (!run) return;
    try {
      const trace = await api.trace(run.id);
      const href = URL.createObjectURL(new Blob([trace.map(e => JSON.stringify(e)).join("\n") + "\n"], {type: "application/x-ndjson"}));
      const a = document.createElement("a"); a.href = href; a.download = `${run.id}.jsonl`; a.click(); URL.revokeObjectURL(href);
    } catch(e) {onError(e instanceof Error ? e.message : "Could not download trace");}
  }
  return <section className="execution-result">
    <div className="panel-toolbar"><span><ListTree size={14}/> Execution trace</span>{run && <Button variant="ghost" size="icon" aria-label="Download redacted trace" onClick={() => void download()}><Download size={13}/></Button>}</div>
    {!run ? <div className="empty-state compact"><ListTree size={24}/><h3>Ready when you are</h3><p>Run a forest to see its actual decisions, selected paths and timing.</p><span className="badge">No recorded activity yet</span></div> : <div className="result-body">
      <div className="run-meta"><code>{run.id.slice(0,8)}</code><span className="badge">{run.options.provider.toUpperCase()}</span><span className={`badge ${run.status === "completed" ? "green" : run.status === "failed" ? "red" : ""}`} role="status" data-testid="run-status">{run.status}</span></div>
      {run.error && <p className="inline-error" role="alert">{run.error}</p>}
      {run.aggregate && <div className="aggregate-result"><span className="eyebrow">Aggregated output · {run.aggregate.method.replaceAll("_", " ")}</span><strong data-testid="aggregate-label">{display(run.aggregate.label ?? run.aggregate.value)}</strong><p>{run.aggregate.explanation}</p>
        {run.aggregate.conflicts && <p className="hint">Different tree outputs observed; inspect the configured aggregation rule.</p>}
        <div className="individual-outputs">{Object.entries(run.aggregate.individual).map(([key,v]) => <span key={key}>{key}<ArrowRight size={10}/><b>{display(v)}</b></span>)}</div>
      </div>}
      <div className="run-numbers"><div><b>{ms(run.duration_ms)}</b><span>wall time</span></div><div><b>{run.model_calls}</b><span>call attempts</span></div><div><b>{run.decisions_evaluated}</b><span>answers</span></div><div><b>{run.fallback_count}</b><span>fallbacks</span></div></div>
      <div className="trace-list">{run.nodes.filter(n => n.order).sort((a,b) => a.order! - b.order!).map(n => <button key={`${n.tree_id}/${n.node_id}`} onClick={() => onSelect(n.tree_id,n.node_id)}>
        <span className="mono subtle">{String(n.order).padStart(2,"0")}</span><i className={`status-dot ${n.status}`}/><span>{n.tree_id}<span className="subtle"> / </span>{n.node_id}</span><code>{ms(n.latency_ms)}</code><ArrowRight size={11}/></button>)}</div>
    </div>}
  </section>;
}
