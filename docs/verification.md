# Verification record — 2026-10-30

The later [practical workflow review](practical-improvements.md) records the 2026-11-08 improvements and current verification totals. This file preserves the original baseline.

Verified on Windows with Python 3.12.14, Node 24.20.0, npm 11.19.0, TypeSafe SDK 0.7.5 and Next.js 16.4.3. The date uses the workspace's Asia/Kuala_Lumpur timezone; JSON trace timestamps are UTC.

| Check | Result |
|---|---|
| Backend dependency installation / `pip check` | Passed; isolated `.venv`, no broken requirements |
| `pytest -q` | **39 passed** |
| Ruff lint / format check | Passed |
| Vitest | **10 passed**, four test files |
| ESLint | Passed |
| TypeScript strict check | Passed |
| Next.js production build | Passed |
| Playwright Chromium | **4 passed**, desktop and 390 px mobile workflow |
| Production browser smoke on ports 8000/3000 | Both demos completed; no browser page errors |
| Frontend production dependency audit | Zero reported vulnerabilities at verification time |
| Git exclusions / remote inspection | Runtime data and secrets excluded; no remote |

Backend coverage includes graph validation, branching, question batching, concurrency bounds, sequential equivalence, error fallback, missing results, budget limits, cancellation, restart recovery, trace storage failure, input redaction, admission control, local-origin/host/body-size checks and aggregation ties. Official SDK transport tests exercise actual SDK request serialization, all three answer shapes, token usage, pricing, 429 retry counting, authentication failures, malformed outputs and timeouts. No live Jev API request was made.

Frontend tests exercise configuration validation, API response/error handling, the Noul inspector and empty/segregated metrics. Browser tests cover both demos, inspection, malformed input, provider-error fallback, visual insertion, rejection of a cyclic connection, creation of a valid branch, validation, saving a copy and executing the edited path, plus mobile overflow.

Production workflow screenshots are generated locally in ignored `artifacts/customer-support-studio.png`, `artifacts/startup-evaluation-studio.png`, and `artifacts/evaluation.png`. The verification script writes `artifacts/local-verification.json`. These runs are genuine recorded mock executions visible in the dashboard, not seeded statistics.

## Benchmark observation

The default benchmark was run for three repetitions of five handcrafted support-routing fixtures: **45 executions total**, 15 per architecture, with a configured 180 ms simulated delay per mock call.

| Architecture | Exact label match | Mean wall time | Mean call attempts | Failure / fallback frequency |
|---|---:|---:|---:|---:|
| Single batched evaluation | 15/15 | 186.8 ms | 1.0 | 0 / 0 |
| Hierarchical sequential tree | 15/15 | 449.5 ms | 2.4 | 0 / 0 |
| Parallel forest | 15/15 | 186.6 ms | 3.0 | 0 / 0 |

These results reflect deterministic heuristics, simulated delay and local orchestration. The roughly equal single-batch and parallel timings do not establish a meaningful speed difference. Five hand-selected fixtures, repeated three times, do not provide independent evidence of model accuracy or reasoning improvements. No real model accuracy, latency, pricing or calibration was verified. The complete local report is `artifacts/benchmark.json`.

## Verification limits

- Real Jev inference needs the owner's API key and account access; adapter tests use a simulated HTTP transport.
- These checks were run locally. GitHub Actions results are separate.
- Browser verification used Chromium on Windows, not every browser or operating system.
- Dependency locks reproduce the tested versions; vulnerability results are a point-in-time check.
