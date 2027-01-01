# Contributing

Jev Forest is an independent research project by [Baizhan Baibolat](https://github.com/bjn-blt). Bug reports, reproducible examples and feature suggestions are welcome. For a bug, include your operating system, app version, steps to reproduce, expected result and actual result. Use synthetic data. See the [security policy](SECURITY.md) for sensitive reports.

Discuss architectural changes with the maintainer before adding infrastructure, new routing semantics or unsupported model primitives.

- Use Python 3.12+ and Node 22.12+; install from the lockfiles.
- Keep inference behind the provider interface. Configurations are declarative data, never executable code.
- Preserve raw distributions. Distinguish Noul yes-probability, Choice/Score confidence and measured label accuracy.
- Add meaningful tests for engine semantics, error paths, API contracts or user-visible workflows that change.
- Run backend pytest/Ruff, frontend Vitest/ESLint/TypeScript/build, and Playwright before submitting a change.
- Use mock inference for CI. Never commit credentials, execution input, local traces or generated reports.
- For new benchmarks, document the task, labels, dataset provenance, sampling, model versions, thresholds and limitations. Report failures and fallback use alongside accuracy and latency.
- Keep examples illustrative. Do not advertise reasoning or quality gains without experimental evidence.

Contributions are covered by the project's [MIT License](LICENSE). Include the source and license for any third-party material you introduce.
