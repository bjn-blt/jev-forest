import { forestSchema, type ForestConfig } from "@/lib/schema";
import type { EvaluationPreset, EvaluationReport, EvaluationRequest, Execution, ForestSummary, Health, Metrics, Options, RunSummary, Scalar } from "@/types/api";

// No credentials belong in this client. Desktop follows the host's random
// loopback port; development can point at an explicitly configured backend.
const desktopBuild = process.env.NEXT_PUBLIC_JEV_DESKTOP_BUILD === "1";
const BASE = (desktopBuild ? "/api" : process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000/api").replace(/\/+$/, "");
export const API_DOCS_URL = `${BASE.replace(/\/api\/?$/,"")}/docs`;
export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      ...init, cache: "no-store", signal: init?.signal ?? AbortSignal.timeout(15000),
      headers: { ...(init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers },
    });
  } catch (error) {
    if (init?.signal?.aborted) throw error;
    throw new ApiError(desktopBuild
      ? "Cannot reach Jev Forest's local service. Close and reopen Jev Forest, then retry."
      : `Cannot reach the backend at ${BASE}. Start FastAPI or check the configured API URL, then retry.`, 0);
  }
  let body;
  try {body = await response.json();}
  catch {throw new ApiError(desktopBuild
    ? `Jev Forest returned an unreadable response (HTTP ${response.status}). Close and reopen Jev Forest, then retry.`
    : `Backend returned an unreadable response (HTTP ${response.status}). Check the API URL and backend.`,response.status);}
  if (!response.ok) {
    const issues = body.error?.issues?.map((i: {path: string; message: string}) => `${i.path}: ${i.message}`).join("; ");
    throw new ApiError(issues || body.error?.message || "Request failed", response.status);
  }
  return body as T;
}
export const api = {
  health: async () => {
    const health=await request<Health>("/health");
    if(health.service!=="jev-forest")throw new ApiError(desktopBuild
      ? "The local service belongs to another application. Close and reopen Jev Forest, then retry."
      : "The configured API belongs to another application. Start Jev Forest and check NEXT_PUBLIC_API_URL.",0);
    return health;
  },
  forests: () => request<ForestSummary[]>("/forests"),
  forest: async (id: string) => forestSchema.parse(await request(`/forests/${encodeURIComponent(id)}`)),
  validate: (config: ForestConfig) => request<{valid: boolean}>("/forests/validate", {method: "POST", body: JSON.stringify(config)}),
  save: async (config: ForestConfig) => forestSchema.parse(await request(`/forests/${encodeURIComponent(config.id)}`, {method: "PUT", body: JSON.stringify(config)})),
  start: (forest_id: string, input: Record<string, unknown>, options: Options, expected_label?: Scalar) =>
    request<Execution>("/executions", {method: "POST", body: JSON.stringify({forest_id, input, options, expected_label: expected_label ?? null})}),
  cancel: (id: string) => request<Execution>(`/executions/${encodeURIComponent(id)}/cancel`,{method:"POST",body:"{}"}),
  replay: (id: string, input: Record<string,unknown>, options: Options, expected_label?: Scalar) =>
    request<Execution>(`/executions/${encodeURIComponent(id)}/replay`,{method:"POST",body:JSON.stringify({input,options,expected_label:expected_label ?? null})}),
  execution: (id: string, signal?: AbortSignal) => request<Execution>(`/executions/${encodeURIComponent(id)}`, {signal}),
  runs: () => request<RunSummary[]>("/executions"),
  metrics: () => request<Metrics>("/metrics"),
  trace: (id: string) => request<Record<string, unknown>[]>(`/executions/${encodeURIComponent(id)}/trace`),
  evaluationPreset: () => request<EvaluationPreset>("/evaluations/preset"),
  evaluations: () => request<EvaluationReport[]>("/evaluations"),
  evaluation: (id: string, signal?: AbortSignal) => request<EvaluationReport>(`/evaluations/${encodeURIComponent(id)}`,{signal}),
  startEvaluation: (body: EvaluationRequest) => request<EvaluationReport>("/evaluations",{method:"POST",body:JSON.stringify(body)}),
  cancelEvaluation: (id: string) => request<EvaluationReport>(`/evaluations/${encodeURIComponent(id)}/cancel`,{method:"POST",body:"{}"}),
};
