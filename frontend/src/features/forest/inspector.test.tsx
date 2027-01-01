import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { nodeSchema } from "@/lib/schema";
import type { NodeTrace } from "@/types/api";
import { DecisionInspector } from "./inspector";

it("distinguishes Noul probability from confidence and shows actual input", () => {
  const node = nodeSchema.parse({id:"risk",name:"Risk evaluation",questions:[{id:"risk",type:"noul",instructions:"Is there a risk?"}],default_target:"end"});
  const trace: NodeTrace = {tree_id:"risk",node_id:"risk",status:"completed",order:1,started_ms:0,latency_ms:12,model:"mock-v1",
    answers:{risk:{type:"noul",value:.94,probabilities:{yes:.94,no:.06},yes_probability:.94,confidence:null,legend:{}}},
    input_state:{input:{message:"security"}},selected_target:"end",branch:"default",error:null,fallback:false,attempts:1,input_tokens:null,output_tokens:null,cost_usd:0};
  render(<DecisionInspector node={node} trace={trace} run={null}/>);
  expect(screen.getByText("Yes-probability")).toBeVisible();
  expect(screen.queryByText("Confidence")).not.toBeInTheDocument();
  expect(screen.getByTestId("input-state")).toHaveTextContent("security");
  expect(screen.getByText("12 ms")).toBeVisible();
});
it("explains why an input is unavailable rather than inventing it", () => {
  render(<DecisionInspector node={null} run={null}/>);
  expect(screen.getByText("Follow a decision")).toBeVisible();
});
