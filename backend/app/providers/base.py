from collections.abc import Callable
from typing import Protocol

from app.models.config import Question
from app.models.execution import ProviderResult

AttemptCallback = Callable[[], None]


class Provider(Protocol):
    async def evaluate(
        self, questions: list[Question], state: dict, on_attempt: AttemptCallback
    ) -> ProviderResult: ...
