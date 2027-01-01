"""Official SDK adapter. The HTTP request hook counts *every* attempt, including retries."""

import asyncio
import logging
from contextvars import ContextVar

import httpx2
from pydantic import ValidationError
from typesafe_sdk import (
    AsyncTypeSafeClient,
    RetryPolicy,
    TypeSafeAPIConnectionError,
    TypeSafeAPIError,
    TypeSafeError,
)

from app.core.errors import ProviderError
from app.core.settings import Settings
from app.models.config import Question
from app.models.execution import Answer, ProviderResult
from app.providers.base import AttemptCallback

_attempt: ContextVar[AttemptCallback] = ContextVar("jev_attempt")


async def count_attempt(_request: httpx2.Request) -> None:
    _attempt.get()()


class JevProvider:
    def __init__(self, settings: Settings, transport: httpx2.AsyncBaseTransport | None = None):
        self.settings = settings
        # The SDK can log request/response bodies. Never permit that in this application.
        logging.getLogger("typesafe_sdk").disabled = True
        http = httpx2.AsyncClient(
            transport=transport,
            timeout=settings.timeout_seconds,
            event_hooks={"request": [count_attempt]},
            follow_redirects=False,
        )
        self.client = AsyncTypeSafeClient(
            api_key=settings.typesafe_api_key.get_secret_value(),
            model=settings.model,
            base_url="https://api.typesafe.ai",
            http_client=http,
            retry=RetryPolicy(
                max_retries=settings.retries,
                timeout=settings.timeout_seconds,
                respect_retry_after=True,
            ),
        )
        self.semaphore = asyncio.Semaphore(settings.provider_concurrency)

    async def evaluate(
        self, questions: list[Question], state: dict, on_attempt: AttemptCallback
    ) -> ProviderResult:
        token = _attempt.set(on_attempt)
        try:
            async with self.semaphore, asyncio.timeout(self.settings.timeout_seconds):
                response = await self.client.system_one(
                    state=state,
                    questions={
                        q.id: q.model_dump(exclude={"id"}, exclude_none=True) for q in questions
                    },
                )
            answers: dict[str, Answer] = {}
            for q in questions:
                raw = response.answers.get(q.id)
                if raw is None or raw.type != q.type:
                    raise ProviderError("Jev returned missing or mismatched answers")
                if raw.type == "choice" and (
                    raw.choice not in q.criteria or set(raw.probabilities) != set(q.criteria)
                ):
                    raise ProviderError("Jev returned options outside the declared criteria")
                if raw.type == "score" and (
                    not 0 <= raw.score <= len(q.criteria) - 1
                    or set(raw.probabilities) != set(range(len(q.criteria)))
                ):
                    raise ProviderError("Jev returned an invalid score rubric")
                if raw.type == "noul":
                    answers[q.id] = Answer(
                        type="noul",
                        value=raw.noul,
                        yes_probability=raw.noul,
                        probabilities={"yes": raw.noul, "no": 1 - raw.noul},
                    )
                else:
                    answers[q.id] = Answer(
                        type=raw.type,
                        value=raw.choice if raw.type == "choice" else raw.score,
                        confidence=raw.confidence,
                        probabilities={str(k): v for k, v in raw.probabilities.items()},
                        legend={str(k): str(v) for k, v in raw.legend.items()}
                        if raw.type == "score"
                        else {},
                    )
            usage = response.usage
            cost = None
            if (
                usage.input_tokens is not None
                and usage.output_tokens is not None
                and self.settings.input_price_per_million is not None
                and self.settings.output_price_per_million is not None
            ):
                cost = (
                    usage.input_tokens * self.settings.input_price_per_million
                    + usage.output_tokens * self.settings.output_price_per_million
                ) / 1_000_000
            return ProviderResult(
                answers=answers,
                model=response.model,
                input_tokens=usage.input_tokens,
                output_tokens=usage.output_tokens,
                cost_usd=cost,
            )
        except TypeSafeAPIError as exc:
            # Upstream error bodies can echo input or headers; expose only status.
            raise ProviderError(f"Jev API returned HTTP {exc.status}") from None
        except (TimeoutError, TypeSafeAPIConnectionError):
            raise ProviderError("Jev request timed out or could not connect") from None
        except TypeSafeError:
            raise ProviderError("Jev SDK rejected the request or response") from None
        except ValidationError:
            raise ProviderError("Jev returned invalid probabilities or usage metadata") from None
        finally:
            _attempt.reset(token)

    async def close(self) -> None:
        await self.client.aclose()
