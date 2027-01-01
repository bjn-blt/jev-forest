import { expect, it } from "vitest";
import { datasetSchema, expectedText, parseExpected, replayInput } from "./experiments";
import { createForest } from "./forest-template";
import type { Execution } from "@/types/api";

it("preserves numeric and boolean ground-truth labels, and quoted text",()=>{
  expect(parseExpected("0")).toBe(0);
  expect(parseExpected("false")).toBe(false);
  expect(parseExpected('"1"')).toBe("1");
  expect(parseExpected("billing")).toBe("billing");
  expect(parseExpected(expectedText("true"))).toBe("true");
  expect(()=>parseExpected("{}")).toThrow("Expected label");
});
it("validates actual dataset shape and unique IDs",()=>{
  expect(datasetSchema.parse([{id:"zero",input:{x:1},expected_label:0}])[0].expected_label).toBe(0);
  expect(()=>datasetSchema.parse([{id:"a",input:{},expected_label:"x"},{id:"a",input:{},expected_label:"y"}])).toThrow("unique");
  expect(()=>datasetSchema.parse([{id:"a",input:[],expected_label:"x"}])).toThrow();
});
it("does not substitute sample or filtered node context for redacted original input",()=>{
  expect(replayInput({input_data:null} as Execution)).toBe("");
  expect(JSON.parse(replayInput({input_data:{message:"original"}} as unknown as Execution))).toEqual({message:"original"});
});
it("creates a complete editable graph with distinct IDs",()=>{
  const first=createForest(),second=createForest();
  expect(first.id).not.toBe(second.id);
  expect(first.trees[0].nodes).toHaveLength(4);
  expect(first.aggregation.priority).toContain("manual_review");
});
