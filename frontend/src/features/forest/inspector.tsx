import { ArrowRight, Braces, GitBranch } from "lucide-react";
import type { DecisionNode } from "@/lib/schema";
import type { Execution, NodeTrace } from "@/types/api";
import { display, ms } from "@/lib/utils";

export function DecisionInspector({node, trace, run}: {node: DecisionNode | null; trace?: NodeTrace; run: Execution | null}) {
  if (!node) return <aside className="inspector"><div className="panel-toolbar"><span><Braces size={14}/> Decision inspector</span></div><div className="empty-state"><GitBranch size={28}/><h3>Follow a decision</h3><p>Select a node to inspect its question, probability distribution, timing and chosen branch.</p></div></aside>;
  return <aside className="inspector" aria-label="Decision inspector">
    <div className="panel-toolbar"><span><Braces size={14}/> Decision inspector</span><span className={`badge ${trace?.status === "completed" ? "green" : ""}`}>{trace?.status ?? "definition"}</span></div>
    <div className="inspector-body"><div className="eyebrow">{node.kind} / {node.id}</div><h3>{node.name}</h3>
      {node.kind === "terminal" ? <div className="result-card"><span className="eyebrow">Terminal output</span><strong>{display(node.output)}</strong></div> : node.questions.map(q => {
        const answer = trace?.answers[q.id];
        return <section className="question-detail" key={q.id}>
          <div className="question-label"><span className="badge">{q.type.toUpperCase()}</span><code>{q.id}</code></div>
          <p>{q.instructions}</p>
          <details><summary>Criteria / rubric</summary><pre>{JSON.stringify(q.criteria ?? "Yes / no, as described in the question", null, 2)}</pre></details>
          {answer ? <><div className="answer-summary"><span>Selected answer</span><strong>{display(answer.value)}</strong></div>
            <div className="probability-label">{answer.type === "noul" ? "Yes-probability" : "Confidence"}<b>{((answer.type === "noul" ? answer.yes_probability ?? 0 : answer.confidence ?? 0) * 100).toFixed(1)}%</b></div>
            <p className="hint">{answer.type === "noul" ? "Probability of yes. Near 50% means uncertainty; this is not a separate confidence score." : "Reported concentration of the answer distribution, not a measured accuracy rate."}</p>
            <div className="distribution">{Object.entries(answer.probabilities).map(([key, p]) => <div key={key}>
              <div><span title={answer.legend[key]}>{answer.legend[key] ?? key}</span><code>{(p * 100).toFixed(1)}%</code></div>
              <div className="bar-track"><i style={{width: `${Math.max(0, Math.min(1,p)) * 100}%`}}/></div>
            </div>)}</div>
          </> : <p className="hint">{trace?.status === "skipped" ? "This node was not visited on the selected path." : "Run the forest to see model outputs."}</p>}
        </section>;
      })}
      <dl className="meta-list"><div><dt>Provider</dt><dd>{run?.options.provider ?? "—"}</dd></div><div><dt>Model</dt><dd>{trace?.model ?? "—"}</dd></div><div><dt>Latency</dt><dd>{ms(trace?.latency_ms)}</dd></div><div><dt>Call attempts</dt><dd>{trace?.attempts ?? "—"}</dd></div><div><dt>Execution order</dt><dd>{trace?.order ?? "—"}</dd></div></dl>
      {trace?.selected_target && <div className="chosen-branch"><span className="eyebrow">{trace.fallback ? "Fallback path" : "Selected branch"}</span><p>{trace.branch} <ArrowRight size={12}/> <code>{trace.selected_target}</code></p></div>}
      {trace?.error && <p role="alert" className="inline-error">{trace.error}</p>}
      <details open><summary>Input state used</summary>{trace?.input_state ? <pre data-testid="input-state">{JSON.stringify(trace.input_state, null, 2)}</pre> : <p className="hint">{run ? "Input was not retained, or this node was not evaluated. Raw inputs are redacted from disk by default." : "Available after this node executes."}</p>}</details>
    </div>
  </aside>;
}
