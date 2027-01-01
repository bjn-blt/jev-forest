import { describe, expect, it } from "vitest";
import support from "../../../examples/customer-support.json";
import startup from "../../../examples/startup-evaluation.json";
import { forestSchema } from "./schema";

describe("configuration validation", () => {
  it("loads both backend example contracts", () => {
    expect(forestSchema.parse(support).trees).toHaveLength(4);
    expect(forestSchema.parse(startup).aggregation.method).toBe("weighted_mean");
  });
  it("rejects cycles, orphans and unknown references before preview", () => {
    const config = forestSchema.parse(support);
    config.trees[0].nodes[0].default_target = config.trees[0].root;
    expect(() => forestSchema.parse(config)).toThrow("Cycles");
    config.trees[0].nodes[0].default_target = "does_not_exist";
    expect(() => forestSchema.parse(config)).toThrow("Missing target");
  });
  it("rejects using Noul as confidence", () => {
    const config = forestSchema.parse(support);
    config.trees[2].nodes[0].branches[0].when.field = "confidence";
    expect(() => forestSchema.parse(config)).toThrow("Noul has yes-probability");
  });
});
