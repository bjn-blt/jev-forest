import { z } from "zod";
import type { Execution, Scalar } from "@/types/api";

export const datasetSchema = z.array(z.object({
  id: z.string().min(1).max(100), input: z.record(z.string(),z.unknown()),
  expected_label: z.union([z.string(),z.number().finite(),z.boolean()]),
}).strict()).min(1).max(50).superRefine((examples, ctx) => {
  if (new Set(examples.map(e => e.id)).size !== examples.length)
    ctx.addIssue({code:"custom",message:"Example IDs must be unique"});
});

export function parseExpected(text: string): Scalar | undefined {
  if (!text.trim()) return undefined;
  let value: unknown;
  try { value = JSON.parse(text); } catch {return text;}
  if (typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) return value;
  throw new Error("Expected label must be text, a number or a boolean. Use quotes for a literal JSON-looking string.");
}
export function expectedText(value: Scalar | null): string {
  if (value === null) return "";
  return typeof value === "string" ? JSON.stringify(value) : String(value);
}
export function replayInput(run: Execution): string {
  return run.input_data ? JSON.stringify(run.input_data,null,2) : "";
}
export function downloadJson(filename: string, value: unknown) {
  const href = URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:"application/json"}));
  const link = document.createElement("a"); link.href=href; link.download=filename; link.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
