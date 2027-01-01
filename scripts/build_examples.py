"""Regenerate the checked-in demos and comparable benchmark architectures."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def question(identifier, kind, instructions, criteria=None):
    return dict(id=identifier, type=kind, instructions=instructions, criteria=criteria)


INTENT = question("intent", "choice", "Classify the customer's primary support intent.",
                  {"billing": "Payments, charges, invoices or refunds", "technical": "Software errors, login failures or outages", "general": "Other help or questions"})
URGENCY = question("urgency", "score", "Rate the urgency of the customer's request.",
                   ["Routine: can wait", "Time-sensitive: resolve today", "Critical: immediate response needed"])
RISK = question("risk", "noul", "Does this message report a security incident, fraud, stolen credentials or exposed data?")


def branch(q, target, value, operator="eq", field="value", label=None):
    return dict(target=target, when=dict(question=q, field=field, operator=operator, value=value),
                label=label or f"{q} {operator} {value}")


def terminal(identifier, output=None):
    return dict(id=identifier, name=identifier.replace("_", " ").title(), kind="terminal",
                output=identifier if output is None else output)


def decision(identifier, name, questions, branches, default="general", error="manual_review"):
    return dict(id=identifier, name=name, questions=questions, branches=branches,
                default_target=default, error_target=error)


def tree(identifier, name, nodes, weight=1):
    return dict(id=identifier, name=name, root=nodes[0]["id"], nodes=nodes, weight=weight)


def forest(identifier, name, trees, aggregation, sample, description):
    return dict(version=1, id=identifier, name=name, description=description,
                trees=trees, aggregation=aggregation, sample_input=sample)


def save(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, indent=2) + "\n", encoding="utf-8")


def build():
    intent = tree("intent", "Intent classification", [
        decision("classify", "Classify intent", [INTENT], [branch("intent", "billing", "billing"), branch("intent", "technical", "technical")]),
        *[terminal(s) for s in ("billing", "technical", "general", "manual_review")],
    ])
    urgency = tree("urgency", "Urgency detection", [
        decision("assess", "Urgency + sentiment", [URGENCY,
            question("sentiment", "choice", "Assess the customer's tone.", {"calm": "Calm or neutral", "frustrated": "Frustrated or distressed"})],
            [branch("urgency", "priority", 1.4, "gte")]),
        *[terminal(s) for s in ("priority", "general", "manual_review")],
    ])
    risk = tree("risk", "Risk evaluation", [
        decision("screen", "Screen for risk", [RISK], [branch("risk", "security", 0.7, "gte", "yes_probability")]),
        *[terminal(s) for s in ("security", "general", "manual_review")],
    ])
    escalation = tree("escalation", "Escalation decisions", [
        decision("gate", "Needs escalation?", [question("escalate", "noul", "Does this request need immediate escalation to a specialist?")],
                 [branch("escalate", "specialist", 0.7, "gte", "yes_probability")]),
        decision("specialist", "Select specialist", [question("specialist", "choice", "Using the input and earlier decisions, choose the escalation team.",
                 {"security": "Security incident response", "priority": "Priority support"})], [branch("specialist", "security", "security")], default="priority"),
        *[terminal(s) for s in ("security", "priority", "general", "manual_review")],
    ])
    priority = dict(method="priority", priority=["manual_review", "security", "priority", "billing", "technical", "general"])
    sample = {"message": "I was charged twice and need a refund ASAP. Please help.", "customer_tier": "business"}
    save(ROOT / "examples/customer-support.json", forest("customer-support", "Customer Support Forest",
        [intent, urgency, risk, escalation], priority, sample,
        "Four specialized trees route a support request. Urgency and sentiment share one call; escalation uses a dependent second decision."))

    startup_trees = []
    for identifier, title, instructions in (
        ("market", "Market potential", "Assess evidence of market demand and customers willing to pay."),
        ("technical", "Technical feasibility", "Assess technical feasibility and evidence from a working prototype."),
        ("competition", "Competitive position", "Assess differentiation and defensibility against competitors. Higher means stronger differentiation."),
        ("business", "Business resilience", "Assess business resilience: revenue, runway and risk controls. Higher means lower business risk."),
    ):
        qs = [question(identifier, "score", instructions, ["Weak or unsupported", "Plausible but unvalidated", "Strong supporting evidence"])]
        if identifier == "business":
            qs.append(question("business_risk", "noul", "Are there material unresolved business risks?"))
        startup_trees.append(tree(identifier, title, [
            decision("assess", title, qs, [branch(identifier, "strong", 1.5, "gte"), branch(identifier, "moderate", 0.7, "gte")], default="weak", error="unknown"),
            terminal("strong", 85), terminal("moderate", 55), terminal("weak", 20), terminal("unknown", 0),
        ], weight=2 if identifier == "market" else 1))
    save(ROOT / "examples/startup-evaluation.json", forest("startup-evaluation", "Startup Evaluation Forest", startup_trees,
        dict(method="weighted_mean", threshold=65, above_label="promising", below_label="needs_review"),
        {"pitch": "A working prototype for small retailers with 40 paying customers, validated demand and growing revenue. Two established competitors.", "stage": "seed"},
        "An illustrative evidence rubric across market, technology, competition and business risk. Scores are not validated predictions of startup success. Unknown evaluations conservatively contribute zero."))

    # Identical question wording, route thresholds and priority for all benchmark strategies.
    outcomes = [terminal(s) for s in ("security", "priority", "billing", "technical", "general", "manual_review")]
    single = tree("single", "Single batched evaluation", [decision("assess", "Batch all routing questions", [RISK, URGENCY, INTENT],
        [branch("risk", "security", 0.7, "gte", "yes_probability"), branch("urgency", "priority", 1.4, "gte"),
         branch("intent", "billing", "billing"), branch("intent", "technical", "technical")]), *outcomes])
    seq = tree("sequential", "Hierarchical routing", [
        decision("risk", "Risk first", [RISK], [branch("risk", "security", 0.7, "gte", "yes_probability")], default="urgency"),
        decision("urgency", "Then urgency", [URGENCY], [branch("urgency", "priority", 1.4, "gte")], default="intent"),
        decision("intent", "Then intent", [INTENT], [branch("intent", "billing", "billing"), branch("intent", "technical", "technical")]), *outcomes])
    # Remove sentiment: exactly the same set of questions as the other benchmark strategies.
    urgency["nodes"][0]["questions"] = [URGENCY]
    for name, trees in (("single", [single]), ("sequential", [seq]), ("parallel", [risk, urgency, intent])):
        save(ROOT / f"examples/benchmarks/{name}.json", forest(f"benchmark-{name}", f"Routing: {name}", trees, priority, sample,
            "Comparable support-routing benchmark; labels are security, priority, billing, technical or general."))
    save(ROOT / "examples/benchmarks/dataset.json", [
        {"id": "billing", "input": {"message": "Please explain this invoice charge."}, "expected_label": "billing"},
        {"id": "technical", "input": {"message": "There is an error in the settings page."}, "expected_label": "technical"},
        {"id": "priority", "input": {"message": "Urgent outage, restore service immediately."}, "expected_label": "priority"},
        {"id": "security", "input": {"message": "My credentials were stolen in a security breach."}, "expected_label": "security"},
        {"id": "general", "input": {"message": "Where can I find your tutorials?"}, "expected_label": "general"},
    ])


if __name__ == "__main__":
    build()
