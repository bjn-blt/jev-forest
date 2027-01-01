import { FlaskConical, Play, Settings2, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Health, Options } from "@/types/api";

type RunActionProps = {
  running: boolean;
  busy: boolean;
  hasInput: boolean;
  onRun: () => void;
  onCancel: () => void;
};

export function RunAction({running, busy, hasInput, onRun, onCancel, secondary = false}: RunActionProps & {secondary?: boolean}) {
  if (running) return <Button variant="outline" onClick={onCancel} disabled={busy} data-testid={secondary ? undefined : "cancel-run"}>
    <Square size={13} fill="currentColor"/> Cancel run
  </Button>;
  return <Button onClick={onRun} disabled={busy || !hasInput} variant={secondary ? "outline" : "default"}
    className={secondary ? undefined : "run-action"} data-testid={secondary ? undefined : "run-forest"}>
    <Play size={13} fill="currentColor"/> {secondary ? "Run with input" : "Run forest"}
  </Button>;
}

export function Playground({input, setInput, options, setOptions, expected, setExpected, health, busy, running, onCancel, onRun, onSample}:
 {input: string; setInput: (s: string) => void; options: Options; setOptions: (o: Options) => void;
  expected: string; setExpected: (s: string) => void; health: Health | null; busy: boolean; running: boolean; onCancel: () => void; onRun: () => void; onSample: () => void}) {
  const locked = busy || running;
  const patch = (values: Partial<Options>) => setOptions({...options, ...values});
  return <section className="playground">
    <div className="panel-toolbar"><span><FlaskConical size={14}/> Execution playground</span><button className="text-button" onClick={onSample} disabled={locked}>Load sample</button></div>
    <div className="playground-body"><label className="input-label" htmlFor="execution-input">Input state <code>JSON</code></label>
      <textarea id="execution-input" value={input} onChange={e => setInput(e.target.value)} spellCheck={false} disabled={locked}/>
      <div className="two-col"><label>Inference provider<select value={options.provider} onChange={e => patch({provider: e.target.value as Options["provider"]})} disabled={locked}>
        <option value="mock">Mock · offline</option><option value="jev" disabled={!health?.jev_available}>Jev {health?.jev_available ? "· API enabled" : "· key required"}</option>
      </select></label><label>Tree scheduling<select value={options.mode} onChange={e => patch({mode: e.target.value as Options["mode"]})} disabled={locked}><option value="parallel">Parallel</option><option value="sequential">Sequential</option></select></label></div>
      <details className="execution-settings"><summary><Settings2 size={12}/> Execution settings</summary><fieldset disabled={locked}>
        {options.provider === "mock" && <div className="two-col"><label>Mock scenario<select value={options.mock_scenario} onChange={e => patch({mock_scenario: e.target.value as Options["mock_scenario"]})}><option value="auto">Deterministic heuristics</option><option value="uncertain">Uncertain answers</option><option value="error">Provider errors</option><option value="slow">Slow responses</option></select></label>
          <label>Latency per mock call (ms)<input type="number" min={0} max={2000} value={options.mock_latency_ms} onChange={e => patch({mock_latency_ms: Number(e.target.value)})}/></label></div>}
        <div className="two-col"><label>Concurrency<input type="number" min={1} max={8} value={options.max_concurrency} onChange={e => patch({max_concurrency: Number(e.target.value)})}/></label><label>Maximum calls<input type="number" min={1} max={200} value={options.max_model_calls} onChange={e => patch({max_model_calls: Number(e.target.value)})}/></label></div>
        <div className="two-col"><label>Runtime limit (seconds)<input type="number" min={0.05} max={120} step={1} value={options.max_runtime_seconds} onChange={e => patch({max_runtime_seconds: Number(e.target.value)})}/></label><label>Maximum path depth<input type="number" min={1} max={100} value={options.max_depth} onChange={e => patch({max_depth: Number(e.target.value)})}/></label></div>
        <label>Expected output label (optional)<input value={expected} onChange={e => setExpected(e.target.value)} placeholder={'priority, 85, true, or "1"'}/></label><p className="hint">Plain text or a JSON scalar. Quote numeric-looking text labels.</p>
      </fieldset></details>
      <div className="run-row"><span className="hint">{options.provider === "mock" ? "Deterministic mock · no API calls" : `Real inference · ${health?.model}`}</span>
        <RunAction secondary running={running} busy={busy} hasInput={!!input.trim()} onRun={onRun} onCancel={onCancel}/>
      </div>
    </div>
  </section>;
}
