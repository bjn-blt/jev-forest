import json

import httpx2
import pytest
from pydantic import SecretStr

from app.core.errors import ExecutionLimitError, ProviderError
from app.core.settings import Settings
from app.models.config import Question
from app.providers.jev import JevProvider


def settings(**kwargs):
    return Settings(_env_file=None, typesafe_api_key=SecretStr("test-not-a-real-key"), **kwargs)


async def test_official_sdk_wire_contract_batch_usage_and_retries():
    attempts = 0
    bodies = []

    async def handler(request):
        bodies.append(json.loads(request.content))
        assert request.url.path == "/v1/systemone"
        if len(bodies) == 1:
            return httpx2.Response(429, json={"message": "limited"}, headers={"Retry-After": "0"})
        return httpx2.Response(
            200,
            json={
                "model": "jev-test",
                "usage": {"input_tokens": 100, "output_tokens": 10},
                "answers": {
                    "intent": {
                        "type": "choice",
                        "choice": "billing",
                        "confidence": 0.8,
                        "probabilities": {"billing": 0.9, "general": 0.1},
                    },
                    "risk": {"type": "noul", "noul": 0.2},
                    "urgency": {
                        "type": "score",
                        "score": 0.7,
                        "confidence": 0.4,
                        "probabilities": {"0": 0.3, "1": 0.7},
                        "legend": {"0": "low", "1": "high"},
                    },
                },
            },
        )

    def count():
        nonlocal attempts
        attempts += 1

    provider = JevProvider(
        settings(input_price_per_million=1, output_price_per_million=2),
        httpx2.MockTransport(handler),
    )
    questions = [
        Question(
            id="intent",
            type="choice",
            instructions="Intent?",
            criteria={"billing": None, "general": None},
        ),
        Question(id="risk", type="noul", instructions="Risk?"),
        Question(id="urgency", type="score", instructions="Urgency?", criteria=["low", "high"]),
    ]
    try:
        result = await provider.evaluate(questions, {"input": "sample"}, count)
        assert attempts == 2
        assert set(bodies[-1]["questions"]) == {"intent", "risk", "urgency"}
        assert result.answers["risk"].confidence is None
        assert result.answers["risk"].yes_probability == 0.2
        assert result.answers["urgency"].probabilities == {"0": 0.3, "1": 0.7}
        assert result.cost_usd == pytest.approx(0.00012)
    finally:
        await provider.close()


async def test_retry_budget_prevents_second_http_attempt():
    sent = 0
    attempts = 0

    async def handler(_request):
        nonlocal sent
        sent += 1
        return httpx2.Response(429, json={}, headers={"Retry-After": "0"})

    def count():
        nonlocal attempts
        if attempts == 1:
            raise ExecutionLimitError("budget")
        attempts += 1

    provider = JevProvider(settings(), httpx2.MockTransport(handler))
    try:
        with pytest.raises(ExecutionLimitError):
            await provider.evaluate(
                [Question(id="risk", type="noul", instructions="Risk?")], {}, count
            )
        assert sent == 1
    finally:
        await provider.close()


async def test_no_retry_on_auth_and_safe_errors():
    sent = 0

    async def handler(_request):
        nonlocal sent
        sent += 1
        return httpx2.Response(401, json={"message": "secret-input-and-api-key"})

    provider = JevProvider(settings(), httpx2.MockTransport(handler))
    try:
        with pytest.raises(ProviderError, match="HTTP 401") as exc:
            await provider.evaluate(
                [Question(id="risk", type="noul", instructions="Risk?")], {}, lambda: None
            )
        assert "secret-input" not in str(exc.value)
        assert sent == 1
    finally:
        await provider.close()


@pytest.mark.parametrize(
    "answer",
    [
        {"type": "noul", "noul": 1.3},
        {"type": "choice", "choice": "other", "confidence": 0.5, "probabilities": {"other": 1.0}},
    ],
)
async def test_malformed_answers_are_safe_provider_errors(answer):
    async def handler(_request):
        return httpx2.Response(
            200,
            json={
                "model": "jev-test",
                "usage": {},
                "answers": {"risk": answer},
            },
        )

    provider = JevProvider(settings(), httpx2.MockTransport(handler))
    try:
        with pytest.raises(ProviderError):
            await provider.evaluate(
                [Question(id="risk", type="noul", instructions="Risk?")],
                {},
                lambda: None,
            )
    finally:
        await provider.close()


async def test_provider_timeout():
    import asyncio

    async def handler(_request):
        await asyncio.sleep(0.2)
        return httpx2.Response(200, json={})

    provider = JevProvider(settings(timeout_seconds=0.02), httpx2.MockTransport(handler))
    try:
        with pytest.raises(ProviderError, match="timed out"):
            await provider.evaluate(
                [Question(id="risk", type="noul", instructions="Risk?")],
                {},
                lambda: None,
            )
    finally:
        await provider.close()
