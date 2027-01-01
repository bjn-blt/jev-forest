import json

import pytest

from app.core.settings import PROJECT_ROOT
from app.models.config import ForestConfig


@pytest.fixture
def support_data():
    return json.loads((PROJECT_ROOT / "examples/customer-support.json").read_text())


@pytest.fixture
def support(support_data):
    return ForestConfig.model_validate(support_data)
