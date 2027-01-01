import pytest
from pydantic import ValidationError

from app.models.config import ForestConfig


@pytest.mark.parametrize(
    "mutation",
    ["cycle", "missing", "unreachable", "duplicate", "root", "noul_confidence", "numeric", "path"],
)
def test_invalid_graphs(support_data, mutation):
    tree = support_data["trees"][0]
    node = tree["nodes"][0]
    if mutation == "cycle":
        node["default_target"] = node["id"]
    elif mutation == "missing":
        node["default_target"] = "missing"
    elif mutation == "unreachable":
        tree["nodes"].append(
            {"id": "orphan", "name": "Orphan", "kind": "terminal", "output": "general"}
        )
    elif mutation == "duplicate":
        tree["nodes"].append(tree["nodes"][0])
    elif mutation == "root":
        tree["root"] = "absent"
    elif mutation == "noul_confidence":
        support_data["trees"][2]["nodes"][0]["branches"][0]["when"]["field"] = "confidence"
    elif mutation == "numeric":
        support_data["trees"][1]["nodes"][0]["branches"][0]["when"]["value"] = "high"
    else:
        support_data["id"] = "../outside"
    with pytest.raises(ValidationError):
        ForestConfig.model_validate(support_data)


def test_convergent_dag_valid(support_data):
    node = support_data["trees"][0]["nodes"][0]
    node["branches"].append(
        {"target": "billing", "when": {"question": "intent", "value": "general"}}
    )
    assert ForestConfig.model_validate(support_data)


@pytest.mark.parametrize("identifier", ["NUL", "con", "COM1", "LPT9"])
def test_windows_reserved_names(support_data, identifier):
    support_data["id"] = identifier
    with pytest.raises(ValidationError):
        ForestConfig.model_validate(support_data)
