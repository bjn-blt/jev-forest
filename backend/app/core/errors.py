class ExecutionLimitError(Exception):
    """A hard budget has been exhausted; it must never trigger more inference."""


class ProviderError(Exception):
    """A safe, curated error message without server bodies or credentials."""
