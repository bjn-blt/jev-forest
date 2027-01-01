"use client";

import { useEffect, useState } from "react";
import { Download, FlaskConical, Play, Square, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { datasetSchema, downloadJson } from "@/lib/experiments";
import type { ForestConfig } from "@/lib/schema";
import { ms } from "@/lib/utils";
import type { EvaluationPreset, EvaluationReport, Health, Options } from "@/types/api";

export function Experiments({config, options, health, onOpenRun, onFinished}:
  {config: ForestConfig | null; options: Options; health: Health | null; onOpenRun:(id:string)=>void; onFinished:()=>Promise<void>}) {
  const [reports,setReports] = useState<EvaluationReport[]>([]);
  const [report,setReport] = useState<EvaluationReport | null>(null);
  const [preset,setPreset] = useState<EvaluationPreset | null>(null);
  const [dataset,setDataset] = useState("[]");
  const [name,setName] = useState("Support routing comparison");
  const [strategy,setStrategy] = useState("preset");
  const [provider,setProvider] = useState<Options["provider"]>(options.provider);
  const [repeats,setRepeats] = useState(1);
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const [showFailures,setShowFailures] = useState(false);
  const running = report?.status === "running" || report?.status === "queued";
  const runningId = running ? report?.id : undefined;
  useEffect(() => {
    let disposed = false;
    Promise.all([api.evaluationPreset(),api.evaluations()]).then(([p,r]) => {
      if(!disposed) {setPreset(p);setDataset(JSON.stringify(p.examples,null,2));setReports(r);setReport(r[0] ?? null);}
    }).catch(e => {if(!disposed)setError(e.message);});
    return () => {disposed=true;};
  },[]);
  useEffect(() => {
    if(!runningId)return;
    const controller = new AbortController(); let timer:ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const next = await api.evaluation(runningId,controller.signal);
        if(controller.signal.aborted)return;
        setReport(next);setError("");
        if(next.status === "running" || next.status === "queued") timer=setTimeout(poll,350);
        else {setReports(await api.evaluations());await onFinished();}
      } catch(e) {if(!controller.signal.aborted) {setError(e instanceof Error?e.message:"Progress unavailable; retrying.");timer=setTimeout(poll,2000);}}
    };
    timer=setTimeout(poll,150);
    return () => {controller.abort();clearTimeout(timer);};
  },[runningId,onFinished]);
  async function start() {
    setBusy(true);setError("");
    try {
      const examples=datasetSchema.parse(JSON.parse(dataset));
      if(strategy!=="preset" && !config) throw new Error("Select a forest in Studio first.");
      const variants=strategy==="preset" ? preset?.variants ?? [] : [
        {name:"Parallel",forest_id:config!.id,mode:"parallel" as const},
        {name:"Sequential",forest_id:config!.id,mode:"sequential" as const},
      ];
      if(examples.length*variants.length*repeats>200)throw new Error("Reduce the dataset or repeats to at most 200 total executions.");
      const next=await api.startEvaluation({name,variants,examples,repeats,options:{...options,provider}});
      setReport(next);setReports([next,...reports.filter(r=>r.id!==next.id)]);
    } catch(e) {setError(e instanceof Error?e.message:"Could not start experiment");}
    finally {setBusy(false);}
  }
  async function cancel() {
    if(!report)return;setBusy(true);
    try {setReport(await api.cancelEvaluation(report.id));setReports(await api.evaluations());await onFinished();}
    catch(e){setError(e instanceof Error?e.message:"Could not cancel experiment");}
    finally {setBusy(false);}
  }
  async function importFile(file?:File) {
    if(!file)return;
    try {if(file.size>200000)throw new Error("Dataset file must be under 200 KB.");const cases=datasetSchema.parse(JSON.parse(await file.text()));setDataset(JSON.stringify(cases,null,2));setError("");}
    catch(e){setError(e instanceof Error?e.message:"Invalid dataset");}
  }
  const rows=(report?.rows ?? []).filter(r=>!showFailures||r.correct!==true);
  return <section className="experiment-lab">
    <div className="section-heading"><div><h2>Run a labeled dataset</h2><p>Compare architectures or scheduling on identical inputs. Every row links to its recorded execution.</p></div><span className="badge"><FlaskConical size={12}/> {report?.provider ?? provider} inference</span></div>
    {error&&<div className="error-banner" role="alert">{error}</div>}
    <div className="experiment-grid"><section className="surface experiment-form"><fieldset disabled={busy||running}>
      <label>Experiment name<input value={name} maxLength={100} onChange={e=>setName(e.target.value)}/></label>
      <label>Comparison<select value={strategy} onChange={e=>setStrategy(e.target.value)}><option value="preset">Single batch vs hierarchy vs parallel forest</option><option value="current">Current forest: parallel vs sequential scheduling</option></select></label>
      {strategy==="current"&&<p className="hint">Selected forest: {config?.name ?? "none"}. Both variants use the same saved definition.</p>}
      <div className="two-col"><label>Experiment provider<select value={provider} onChange={e=>setProvider(e.target.value as typeof provider)}><option value="mock">Mock · offline</option><option value="jev" disabled={!health?.jev_available}>Jev · real API</option></select></label><label>Repeats per case<input type="number" min={1} max={5} value={repeats} onChange={e=>setRepeats(Number(e.target.value))}/></label></div>
      <div className="dataset-heading"><span>Labeled examples · JSON</span><label className="file-control"><Upload size={12}/> Import<input type="file" accept=".json,application/json" aria-label="Import dataset" onChange={e=>{void importFile(e.target.files?.[0]);e.target.value="";}}/></label></div>
      <textarea aria-label="Labeled dataset JSON" value={dataset} onChange={e=>setDataset(e.target.value)} spellCheck={false}/>
      <p className="hint">Each case needs a unique id, an input object and expected_label (text, number or boolean). Up to 50 cases / 200 executions.</p>
      <div className="button-row"><Button variant="outline" onClick={()=>{if(preset){setDataset(JSON.stringify(preset.examples,null,2));setStrategy("preset");}}}>Load routing examples</Button><Button onClick={()=>void start()} disabled={!preset}><Play size={13}/> Start experiment</Button></div>
    </fieldset><p className="hint">{provider==="mock" ? "Mock results verify routing and execution behavior. Use your own held-out labels to assess real model quality." : "This experiment sends each case to Jev and consumes real API usage."} Raw case inputs are excluded from saved reports.</p></section>
    <section className="surface experiment-report"><div className="panel-toolbar"><span>Experiment results</span>{report&&<span className={`badge ${report.status==="completed"?"green":""}`} data-testid="experiment-status">{report.status}</span>}</div>
      <div className="report-content"><label>Recorded experiment<select value={report?.id ?? ""} disabled={running||busy} onChange={e=>setReport(reports.find(r=>r.id===e.target.value) ?? null)}><option value="" disabled>No experiments yet</option>{reports.map(r=><option key={r.id} value={r.id}>{r.name} · {r.created_at.slice(0,16)}</option>)}</select></label>
      {report ? <><div className="report-progress"><strong>{report.name}</strong><span data-testid="experiment-progress">{report.completed} / {report.total} executions</span></div><progress max={report.total} value={report.completed} aria-label="Experiment progress"/>
        {report.error&&<p className="inline-error">{report.error}</p>}
        <div className="button-row">{running&&<Button variant="outline" onClick={()=>void cancel()} disabled={busy}><Square size={12}/> Cancel experiment</Button>}<Button variant="outline" onClick={()=>downloadJson(`experiment-${report.id}.json`,report)}><Download size={12}/> Export report</Button></div>
        <p className="hint">{report.criterion} P50/P95 use nearest-rank percentiles. Repeating a fixture does not add independent labeled examples.</p>
        <div className="table-wrap"><table><thead><tr><th>Variant</th><th>Label accuracy</th><th>Mean / P95</th><th>Calls / case</th><th>Failed / fallback</th></tr></thead><tbody>{report.summaries.map(s=><tr key={s.variant}><td>{s.variant}<span className="table-sub">{s.samples} measured</span></td><td>{s.accuracy===null?"—":`${(s.accuracy*100).toFixed(1)}%`}</td><td>{ms(s.mean_latency_ms)} / {ms(s.p95_latency_ms)}</td><td>{s.mean_model_calls?.toFixed(1)??"—"}</td><td>{s.failures} / {s.fallbacks}</td></tr>)}</tbody></table></div>
      </> : <div className="empty-state"><FlaskConical size={28}/><h3>Build evidence for your changes</h3><p>Start with the routing fixtures, then import your own labeled cases.</p></div>}</div>
    </section></div>
    {report&&<><div className="section-heading"><h3>Case results</h3><label className="checkbox-label"><input type="checkbox" checked={showFailures} onChange={e=>setShowFailures(e.target.checked)}/> Show mismatches only</label></div><div className="table-wrap"><table><thead><tr><th>Case / variant</th><th>Expected</th><th>Actual</th><th>Result</th><th>Wall time</th><th>Inspect</th></tr></thead><tbody>{rows.map(r=><tr key={r.execution_id}><td>{r.example_id}<span className="table-sub">{r.variant} · repeat {r.repetition}</span></td><td><code>{JSON.stringify(r.expected_label)}</code></td><td><code>{JSON.stringify(r.actual_label)}</code></td><td>{r.correct===true?"Match":r.correct===false?"Mismatch":r.status}{r.error&&<span className="table-sub">{r.error}</span>}</td><td>{ms(r.duration_ms)}</td><td><button className="text-button" onClick={()=>onOpenRun(r.execution_id)}>Inspect run</button></td></tr>)}{!rows.length&&<tr><td colSpan={6} className="table-empty">{showFailures?"No mismatches in recorded rows.":"Waiting for the first result…"}</td></tr>}</tbody></table></div><p className="hint">Provider: {report.provider}. Models: {[...new Set(report.rows.map(r=>r.model).filter(Boolean))].join(", ")||"Awaiting inference"}. Aggregate output labels are shown above; full individual outputs remain in each trace.</p></>}
  </section>;
}
