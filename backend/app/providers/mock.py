"""Deterministic fixtures/keyword heuristics. This is not a language model."""

import asyncio
import hashlib
import json

from app.core.errors import ProviderError
from app.models.config import ExecutionOptions, Question
from app.models.execution import Answer, ProviderResult
from app.providers.base import AttemptCallback


class MockProvider:
    def __init__(self, options: ExecutionOptions):
        self.options = options

    async def evaluate(
        self, questions: list[Question], state: dict, on_attempt: AttemptCallback
    ) -> ProviderResult:
        on_attempt()
        delay = self.options.mock_latency_ms / 1000
        await asyncio.sleep(delay * (4 if self.options.mock_scenario == "slow" else 1))
        if self.options.mock_scenario == "error":
            raise ProviderError("Simulated provider failure (mock error scenario)")
        text = json.dumps(state.get("input", state), sort_keys=True).lower()
        uncertain = self.options.mock_scenario == "uncertain"
        answers = {q.id: self.answer(q, text, uncertain) for q in questions}
        return ProviderResult(answers=answers, model="mock-deterministic-v1", cost_usd=0)

    @staticmethod
    def answer(q: Question, text: str, uncertain: bool) -> Answer:
        risk = any(w in text for w in ("breach", "fraud", "stolen", "security", "leak"))
        urgent = risk or any(w in text for w in ("urgent", "asap", "outage", "immediately"))
        positive = any(w in text for w in ("paying", "validated", "patent", "prototype", "growing"))
        negative = any(w in text for w in ("unproven", "crowded", "no revenue", "no customers"))
        if q.type == "noul":
            truth = {
                "risk": risk,
                "escalate": urgent,
                "business_risk": negative,
            }.get(q.id, any(w in text for w in ("yes", "true", "urgent")))
            p = 0.5 if uncertain else (0.94 if truth else 0.06)
            return Answer(
                type="noul", value=p, yes_probability=p, probabilities={"yes": p, "no": 1 - p}
            )
        if q.type == "choice":
            assert isinstance(q.criteria, dict)
            labels = list(q.criteria)
            if q.id == "intent":
                selected = (
                    "billing"
                    if any(w in text for w in ("charge", "refund", "invoice"))
                    else (
                        "technical"
                        if any(w in text for w in ("crash", "error", "outage", "login"))
                        else "general"
                    )
                )
            elif q.id == "specialist":
                selected = "security" if risk else "priority"
            elif q.id == "sentiment":
                selected = "frustrated" if urgent else "calm"
            else:
                selected = next(
                    (k for k in labels if k.lower() in text),
                    labels[
                        int(hashlib.sha256((q.instructions + text).encode()).hexdigest()[:8], 16)
                        % len(labels)
                    ],
                )
            if selected not in labels:
                selected = labels[0]
            peak = 1 / len(labels) if uncertain else 0.9
            probs = {k: peak if k == selected else (1 - peak) / (len(labels) - 1) for k in labels}
            # Preserve deterministic tie behavior with the declared option order.
            selected = max(probs, key=probs.get)
            return Answer(
                type="choice",
                value=selected,
                probabilities=probs,
                confidence=(max(probs.values()) - 1 / len(labels)) / (1 - 1 / len(labels)),
            )
        assert isinstance(q.criteria, list)
        n = len(q.criteria)
        level = (
            (n - 1 if urgent else 0)
            if q.id == "urgency"
            else (n - 1 if positive and not negative else (0 if negative else n // 2))
        )
        probs = {
            str(i): 1 / n if uncertain else (0.9 if i == level else 0.1 / (n - 1)) for i in range(n)
        }
        return Answer(
            type="score",
            value=sum(int(k) * v for k, v in probs.items()),
            probabilities=probs,
            confidence=0 if uncertain else 0.8,
            legend={str(i): s for i, s in enumerate(q.criteria)},
        )
