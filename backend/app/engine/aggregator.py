from collections import defaultdict

from app.models.config import ForestConfig
from app.models.execution import AggregateResult, TreeResult


class DecisionAggregator:
    """Combine declared outputs, never average or multiply confidence values."""

    @staticmethod
    def aggregate(config: ForestConfig, trees: list[TreeResult]) -> AggregateResult:
        outputs = {
            t.tree_id: t.output for t in trees if t.status == "completed" and t.output is not None
        }
        missing = [t.id for t in config.trees if t.id not in outputs]
        rule = config.aggregation
        result = AggregateResult(
            method=rule.method,
            individual=outputs,
            missing=missing,
            conflicts=len(set(outputs.values())) > 1,
        )
        if missing:
            result.explanation = "Incomplete forest: missing results; aggregate withheld."
            return result
        if rule.method == "collect":
            result.value = outputs
            result.explanation = "Individual outputs retained without combining their confidence."
        elif rule.method == "priority":
            result.value = result.label = next(v for v in rule.priority if v in outputs.values())
            result.explanation = "First observed label in the configured priority order wins."
        elif rule.method == "weighted_vote":
            votes: dict = defaultdict(float)
            for tree in config.trees:
                votes[outputs[tree.id]] += tree.weight
            winners = [v for v, weight in votes.items() if abs(weight - max(votes.values())) < 1e-9]
            if len(winners) == 1:
                result.value = result.label = winners[0]
                result.explanation = "Largest sum of configured tree weights wins."
            else:
                result.explanation = "Tied weighted votes: no winner; human review required."
        else:
            result.value = sum(float(outputs[t.id]) * t.weight for t in config.trees) / sum(
                t.weight for t in config.trees
            )
            if rule.threshold is not None:
                result.label = (
                    rule.above_label if result.value >= rule.threshold else rule.below_label
                )
            result.explanation = (
                "Weighted mean of numeric outputs on the author-defined common scale. "
                "This is a rubric score, not a probability of success."
            )
        return result
