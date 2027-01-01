import { forestSchema } from "./schema";

export function createForest() {
  return forestSchema.parse({version:1,id:`forest_${crypto.randomUUID().slice(0,8)}`,name:"Untitled forest",
    description:"A binary decision. Edit the question, branches and outputs to fit your task.",
    trees:[{id:"decision",name:"Decision tree",root:"review",nodes:[
      {id:"review",name:"Evaluate input",questions:[{id:"decision",type:"noul",instructions:"Does the input meet the acceptance criteria?"}],
        branches:[{target:"accepted",label:"P(yes) ≥ 0.7",when:{question:"decision",field:"yes_probability",operator:"gte",value:0.7}}],default_target:"review_needed",error_target:"manual_review"},
      {id:"accepted",name:"Accepted",kind:"terminal",output:"accepted"},
      {id:"review_needed",name:"Needs review",kind:"terminal",output:"needs_review"},
      {id:"manual_review",name:"Provider fallback",kind:"terminal",output:"manual_review"},
    ]}],aggregation:{method:"priority",priority:["manual_review","needs_review","accepted"]},
    sample_input:{text:"Describe the input to evaluate."},
  });
}
