import type { ForestConfig } from "@/lib/schema";

export type Scalar = string | number | boolean;
export interface ForestSummary { id: string; name: string; description: string; tree_count: number; node_count: number }
export interface Health { service: string; status: string; jev_available: boolean; model: string; persist_inputs: boolean }
export interface Options {
  provider: "mock" | "jev"; mode: "parallel" | "sequential"; max_concurrency: number;
  max_depth: number; max_model_calls: number; max_runtime_seconds: number;
  mock_scenario: "auto" | "uncertain" | "error" | "slow"; mock_latency_ms: number;
}
export interface Answer {
  type: "choice" | "score" | "noul"; value: Scalar; probabilities: Record<string, number>;
  confidence: number | null; yes_probability: number | null; legend: Record<string, string>;
}
export interface NodeTrace {
  tree_id: string; node_id: string; status: "pending" | "running" | "completed" | "failed" | "skipped" | "cancelled";
  order: number | null; started_ms: number | null; latency_ms: number | null; model: string | null;
  answers: Record<string, Answer>; input_state: Record<string, unknown> | null;
  selected_target: string | null; branch: string | null; error: string | null; fallback: boolean;
  branch_index?: number | null;
  attempts: number; input_tokens: number | null; output_tokens: number | null; cost_usd: number | null;
}
export interface Aggregate {
  method: string; value: Scalar | Record<string, Scalar> | null; label: Scalar | null;
  individual: Record<string, Scalar>; missing: string[]; conflicts: boolean; explanation: string;
}
export interface Execution {
  id: string; forest_id: string; forest_name: string; config: ForestConfig; options: Options;
  status: "queued" | "running" | "completed" | "failed" | "cancelled"; created_at: string; finished_at: string | null;
  input_data?: Record<string, unknown> | null;
  duration_ms: number | null; model_calls: number; decisions_evaluated: number; peak_concurrency: number;
  fallback_count: number; input_tokens: number | null; output_tokens: number | null; cost_usd: number | null;
  expected_label: Scalar | null; correct: boolean | null; nodes: NodeTrace[];
  trees: {tree_id: string; status: string; output: Scalar | null; path: string[]; error: string | null}[];
  aggregate: Aggregate | null; error: string | null; inputs_retained: boolean;
}
export interface RunSummary {
  id: string; forest_id: string; forest_name: string; provider: string; mode: string; status: string;
  created_at: string; duration_ms: number | null; model_calls: number; decisions_evaluated: number;
  fallback_count: number; correct: boolean | null; label: Scalar | null;
}
export interface MetricGroup {
  total: number; successes: number; failures: number; cancellations?: number; average_latency_ms: number | null;
  decisions: number; model_calls: number; fallback_count: number; labeled_runs: number; accuracy: number | null;
}
export interface Metrics { scope: string; all: MetricGroup; mock: MetricGroup; jev: MetricGroup }

export interface EvaluationCase { id: string; input: Record<string, unknown>; expected_label: Scalar }
export interface EvaluationVariant { name: string; forest_id: string; mode: "parallel" | "sequential" }
export interface EvaluationPreset { name: string; variants: EvaluationVariant[]; examples: EvaluationCase[] }
export interface EvaluationRequest { name: string; variants: EvaluationVariant[]; examples: EvaluationCase[]; repeats: number; options: Options }
export interface EvaluationRow {
  variant: string; example_id: string; repetition: number; execution_id: string;
  expected_label: Scalar; actual_label: Scalar | null; correct: boolean | null; status: string;
  duration_ms: number | null; model_calls: number; fallback_count: number; cost_usd: number | null;
  model: string | null; error: string | null;
}
export interface EvaluationSummary {
  variant: string; samples: number; accuracy: number | null; mean_latency_ms: number | null;
  p50_latency_ms: number | null; p95_latency_ms: number | null; mean_model_calls: number | null;
  failures: number; fallbacks: number; total_cost_usd: number | null;
}
export interface EvaluationReport {
  id: string; name: string; provider: "mock" | "jev";
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  created_at: string; finished_at: string | null; variants: EvaluationVariant[]; options: Options;
  repeats: number; total: number; completed: number; current_execution_id: string | null;
  rows: EvaluationRow[]; summaries: EvaluationSummary[]; error: string | null; criterion: string;
}
