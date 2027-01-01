import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DecisionNode, DecisionTree } from "@/lib/schema";
import type { NodeForm, QuestionForm } from "./editor-state";

export function NodeFields({node, tree, form, onChange, onApply}: {
  node: DecisionNode; tree: DecisionTree; form: NodeForm;
  onChange: (form: NodeForm) => void; onApply: () => void;
}) {
  const changeQuestion = (index: number, question: QuestionForm) => onChange({...form,
    questions: form.questions.map((current, position) => position === index ? question : current)});
  return <div className="editor-section">
    <h4>Edit selected {node.kind === "terminal" ? "output" : "decision"}</h4>
    <label>Node name<input value={form.name} maxLength={100} onChange={event => onChange({...form, name: event.target.value})}/></label>
    {node.kind === "terminal" ? <>
      <label>Output type<select value={form.outputType} onChange={event => {
        const outputType = event.target.value as NodeForm["outputType"];
        onChange({...form, outputType, output: outputType === "boolean" ? "false" : outputType === "number" ? "0" : form.output});
      }}><option value="string">Label</option><option value="number">Number</option><option value="boolean">Boolean</option></select></label>
      <label>Terminal output{form.outputType === "boolean"
        ? <select value={form.output} onChange={event => onChange({...form, output: event.target.value})}><option value="false">false</option><option value="true">true</option></select>
        : <input value={form.output} type={form.outputType === "number" ? "number" : "text"} step="any" onChange={event => onChange({...form, output: event.target.value})}/>}</label>
      <p className="hint">Label changes also update the priority list. Weighted means require numbers on the same scale.</p>
    </> : <>
      {form.questions.map((question, index) => <fieldset className="editor-question" key={index}>
        <legend>Question {index + 1} · {question.id}</legend>
        <label>Question ID {index + 1}<input value={question.id} onChange={event => changeQuestion(index, {...question, id: event.target.value})}/></label>
        <label>Question type {index + 1}<select value={question.type} onChange={event => changeQuestion(index, {...question, type: event.target.value as QuestionForm["type"]})}>
          <option value="noul">Noul · yes-probability</option><option value="choice">Choice · named options</option><option value="score">Score · ordered levels</option>
        </select></label>
        <label>Instructions {index + 1}<textarea value={question.instructions} maxLength={8000} onChange={event => changeQuestion(index, {...question, instructions: event.target.value})}/></label>
        {question.type === "choice" && <>
          <p className="hint">Use 2–20 unique labels. Descriptions tell the model when to choose each label.</p>
          {question.options.map((option, optionIndex) => <div className="editor-option" key={optionIndex}>
            <label>Question {index + 1} option {optionIndex + 1} label<input value={option.label} maxLength={100} onChange={event => changeQuestion(index, {...question, options: question.options.map((current, position) => position === optionIndex ? {...current, label: event.target.value} : current)})}/></label>
            <label>Question {index + 1} option {optionIndex + 1} description<textarea value={option.description} maxLength={4000} onChange={event => changeQuestion(index, {...question, options: question.options.map((current, position) => position === optionIndex ? {...current, description: event.target.value} : current)})}/></label>
            <Button variant="ghost" size="sm" disabled={question.options.length <= 2 || node.branches.some(branch => branch.when.question === question.sourceId && branch.when.field === "value" && branch.when.value === option.sourceLabel)} aria-label={`Remove question ${index + 1} option ${optionIndex + 1}`} onClick={() => changeQuestion(index, {...question, options: question.options.filter((_, position) => position !== optionIndex)})}><X size={12}/> Remove option</Button>
          </div>)}
          <Button variant="outline" size="sm" disabled={question.options.length >= 20} onClick={() => changeQuestion(index, {...question, options: [...question.options, {label: "", sourceLabel: null, description: ""}]})}><Plus size={12}/> Add option to question {index + 1}</Button>
          <p className="hint">Renaming an option updates its routing conditions. Remove a branch before removing the option it uses.</p>
        </>}
        {question.type === "score" && <>
          <p className="hint">Use 2–10 levels, from lowest to highest. Each line defines one ordered level.</p>
          <label>Ordered rubric {index + 1}<textarea value={question.levels.join("\n")} onChange={event => changeQuestion(index, {...question, levels: event.target.value.split("\n")})}/></label>
        </>}
        <Button variant="ghost" size="sm" disabled={form.questions.length <= 1 || node.branches.some(branch => branch.when.question === question.sourceId)}
          onClick={() => onChange({...form, questions: form.questions.filter((_, position) => position !== index)})}><X size={12}/> Remove question {index + 1}</Button>
        {node.branches.some(branch => branch.when.question === question.sourceId) && <p className="hint">This question routes a branch. ID changes update its branches. Remove incompatible branches before changing its type.</p>}
      </fieldset>)}
      <Button variant="outline" disabled={form.questions.length >= 20} onClick={() => {
        let number = form.questions.length + 1;
        while (form.questions.some(question => question.id === `question_${number}`)) number++;
        onChange({...form, questions: [...form.questions, {id: `question_${number}`, sourceId: null, type: "noul", instructions: "Does the input meet the review criteria?", options: [{label: "no", sourceLabel: null, description: ""}, {label: "yes", sourceLabel: null, description: ""}], levels: ["Low", "High"]}]});
      }}><Plus size={12}/> Add batched question</Button>
      <label>Default destination<select value={form.defaultTarget} onChange={event => onChange({...form, defaultTarget: event.target.value})}>
        <option value="">Select a default destination</option>{tree.nodes.filter(target => target.id !== node.id).map(target => <option key={target.id} value={target.id}>{target.name}</option>)}
      </select></label>
      <label>On provider error<select value={form.errorTarget} onChange={event => onChange({...form, errorTarget: event.target.value})}>
        <option value="">Fail this tree</option>{tree.nodes.filter(target => target.id !== node.id).map(target => <option key={target.id} value={target.id}>{target.name}</option>)}
      </select></label>
    </>}
    <Button variant="outline" onClick={onApply}>Apply node changes</Button>
    <p className="hint">Changes are kept in your browser draft. Apply validates the entire forest; save makes it available to run.</p>
  </div>;
}
