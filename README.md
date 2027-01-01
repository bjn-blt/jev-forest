# Jev Forest

Build AI decision trees, trace each branch and compare results on labeled examples. Jev Forest runs on your computer. Start with deterministic offline examples or connect your own TypeSafe Jev account.

Created by [Baizhan Baibolat](https://github.com/bjn-blt) · [MIT License](LICENSE) · [Windows guide](docs/desktop.md) · [Run from source](#run-from-source) · [Security](SECURITY.md)

![Jev Forest with a black sidebar, green decision paths and a white inspector showing the risk assessment for a support ticket](docs/images/forest-studio.png)

## Try your first forest

1. Select **Customer Support Forest**, leave **Mock** selected and click **Run forest**. The bundled ticket should return **priority**.
2. Click the risk decision on the graph to inspect its question, answer distribution and chosen branch.
3. Open **Experiments** to run five labeled cases through three architectures. Compare accuracy, latency, model calls and fallback frequency. Export the report as JSON.

The sample labels and mock responses demonstrate how the engine works. They do not measure real Jev accuracy. Jev Forest is an independent project with no affiliation with or endorsement from TypeSafe AI.

## Windows portable app

Download `Jev-Forest-0.1.1-Windows-x64.exe` and `SHA256SUMS.txt` from the [latest release](https://github.com/bjn-blt/jev-forest/releases/latest). [Check the file](docs/desktop.md#start-and-use-the-app) and double-click it. The unsigned x64 app includes the Studio, local service and runtimes. Mock works offline without an API key.

Source archives exclude binaries. To create the executable yourself, follow the [Windows build instructions](docs/desktop.md#build-from-source). The desktop app keeps its data in `%APPDATA%\Jev Forest`, separate from the source checkout.

## Run from source

### Source development requirements

Use Python **3.12+**, Node.js **22.12+** (24 recommended) and npm. Run commands from the repository root. Use one backend process with local file storage. Mock requires no database, Docker or API key.

### Windows PowerShell

```powershell
py -3.12 -m venv backend\.venv
& .\backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.lock.txt -e './backend[dev]'
npm.cmd ci --prefix frontend
.\scripts\start.ps1
```

If `py` is unavailable, substitute the path to your Python interpreter. The launcher starts both services, chooses available ports, prints their URLs and opens the Studio. Press Ctrl+C to stop them. For custom ports use `.\scripts\start.ps1 -FrontendPort 3010 -BackendPort 8010 -NoBrowser`.

### Linux or macOS

Install dependencies and run the backend in one terminal.

```bash
python3 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements.lock.txt -e './backend[dev]'
npm ci --prefix frontend
backend/.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

In a second terminal at the repository root, start the Studio.

```bash
npm --prefix frontend run dev
```

Open the [Studio](http://127.0.0.1:3000) or [API reference](http://127.0.0.1:8000/docs). Press Ctrl+C in each terminal to stop the services.

## Use the Studio

1. Select **Customer Support Forest** or **Startup Evaluation Forest**. Both have sample JSON inputs.
2. Leave **Mock** selected, then click **Run forest**. Actual execution status is polled every 250 ms, with automatic reconnect after connection failures.
3. Click a graph node or trace row. Inspect its question, rubric, input state, answer distribution, branch and latency. Use the tree selector, zoom controls, minimap and pan to inspect a larger graph.
4. Open **Execution settings** to change parallel/sequential scheduling, limits, deterministic uncertainty/errors/latency, or an expected label for accuracy tracking.
5. Open **Edit configuration**. Select a decision node and insert a new Choice, Score or Noul decision on its default path. Add conditional branches with the form or drag a handle to prepare a connection. Move nodes to arrange the graph.
6. Use **JSON** for terminal outputs, weights, questions and advanced routes. **Validate & preview** checks the graph on the backend; **Save forest** persists it locally. Change its ID first to save a copy. Running always reloads the saved configuration.
7. **Executions** supports searching, status/provider filters and JSON summary exports. Opening a run restores its original input and execution settings when available. If its input was redacted, the playground stays blank until you enter input or explicitly load the sample. New executions use the recorded configuration snapshot; **Load saved definition** switches back to the current definition.
8. **Cancel run** stops an active execution, preserves its partial trace and releases inference slots. Cancelled runs are separate from failures and excluded from label accuracy.
9. **New forest** creates a complete editable binary decision. The visual editor supports existing questions, choices, score levels, batched questions, terminal values and branch removal. Question/option renames update routing references. Configuration drafts, including unapplied forms and invalid JSON, recover in the same browser. Use **Discard draft** to return to the saved definition. JSON import/export supports moving definitions between workspaces.
10. **Experiments** runs a labeled dataset through a single batch, hierarchy and parallel forest, or compares parallel/sequential scheduling of the current forest. Import up to 50 labeled cases, choose repeats/provider and start. Progress is real; each case links to a recorded execution. Reports survive restart and export as JSON, with input contents omitted. Summaries show accuracy, mean/P50/P95 latency, calls, failures and fallback frequency. Experiments share the Studio's execution limits; one dataset job runs at a time, up to 200 executions. Cancel retains completed rows. The built-in routing labels are smoke fixtures, not a held-out model-quality dataset.

The visual editor uses single-path branching and insertion, without arbitrary code or cross-tree edges. Removing a conditional branch also removes nodes that become unreachable; its button shows the affected count before applying. JSON provides the complete configuration surface. Expected labels accept plain text, numbers and booleans; quote a numeric-looking string such as `"1"` to preserve its string type.

## Real Jev inference

Copy `.env.example` to `.env` at the repository root **if `.env` does not already exist**. Edit it locally; never paste credentials into a forest, input state or frontend file.

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
notepad .env
```

Set `TYPESAFE_API_KEY` and optionally `JEV_MODEL`. Restart FastAPI, reload the Studio and select **Jev**. `jev-latest` is the default model alias; use a specific supported model ID for reproducible experiments. Successful responses record the actual returned model ID.

The adapter uses `AsyncTypeSafeClient`, batches all questions at a node, honors SDK rate-limit retry delays, bounds concurrency and time, and counts each HTTP attempt against the execution call budget. The SDK logger is disabled because upstream debug logs may contain bodies. Jev execution sends the supplied input and preceding decisions to TypeSafe; mock execution does not contact the model API.

Optional backend token prices can be provided in `.env` as USD per million input/output tokens. No prices are guessed. Missing usage/pricing yields `null` / “unavailable,” not zero. Estimated costs use reported successful-response usage and may exclude unreported failed-attempt charges.

## Architecture

```mermaid
flowchart LR
  UI[Next.js Studio / React Flow] -->|Typed JSON + polling| API[FastAPI]
  API --> V[Pydantic graph validation]
  API --> E[ForestEngine / asyncio]
  E --> M[Deterministic MockProvider]
  E --> J[JevProvider / official SDK]
  J --> TS[TypeSafe System One API]
  E --> A[DecisionAggregator]
  E --> T[JSONL tracer + JSON snapshots]
  A --> API
```

Each tree is a validated DAG with one entry node. A decision batches independent questions in a single request. Ordered conditions choose the first matching edge, otherwise the default edge. A recoverable provider error follows the error edge if configured. Terminal nodes emit declared values without a model call. Shared downstream nodes are allowed; cycles and unreachable nodes are rejected. Each tree follows **one path**, not a fan-out/join computation.

Independent trees run concurrently with `asyncio.TaskGroup`, or sequentially for comparison. A downstream node receives the original input (optionally filtered by `input_keys`) plus answers from the visited nodes of its own tree. Different trees do not share mutable decision history.

Aggregation supports collect, priority, weighted vote (ties withheld), and weighted mean over an author-defined common numeric scale. Every tree output is retained. Disagreement is reported. If a tree has no result, the aggregate is withheld. Confidence values are never averaged, multiplied or interpreted as accuracy.

Choice returns a selected label and distribution. Score returns an expected position on the **0 to N−1** rubric, distribution and confidence. Noul returns **P(yes)** with no separate confidence. Mock Score confidence is a synthetic display fixture, not an attempt to reproduce Jev's confidence formula.

## Source map

| Path | Responsibility |
|---|---|
| `backend/app/models/config.py` | Configuration, routing and graph validation |
| `backend/app/engine/forest.py` | Concurrent traversal, limits and node state |
| `backend/app/engine/aggregator.py` | Transparent combination of terminal outputs |
| `backend/app/providers/jev.py` | Official SDK, retries, normalization and usage |
| `backend/app/providers/mock.py` | Deterministic offline scenarios |
| `backend/app/services/storage.py` | Safe local paths, atomic snapshots and JSONL |
| `backend/app/services/executions.py` | Background execution lifecycle and admission control |
| `backend/app/services/benchmark.py` | Reusable labeled benchmark CLI |
| `backend/app/factory.py` | API, lifecycle and error responses; `main.py` is the development entry point |
| `backend/app/desktop.py` | Bundled service, resource paths and parent process cleanup |
| `desktop/` | Electron shell, packaging configuration and executable smoke checks |
| `frontend/src/features/studio/` | Playground, history, dashboard and analytics |
| `frontend/src/features/forest/` | Graph, editor and decision inspector |
| `frontend/src/lib/api.ts` / `schema.ts` | Central API client and Zod validation |
| `examples/` | Two full demonstrations plus benchmark fixtures |

## Tests and benchmarks

```powershell
Push-Location backend
& .\.venv\Scripts\python.exe -m pytest -q
& .\.venv\Scripts\ruff.exe check app tests
& .\.venv\Scripts\ruff.exe format --check app tests
& .\.venv\Scripts\python.exe -m app.services.benchmark --repeats 3

Pop-Location
Push-Location frontend
npm.cmd test
npm.cmd run lint
npm.cmd run typecheck
npm.cmd run build
npx.cmd playwright install chromium
npm.cmd run test:e2e
Pop-Location
node --test desktop/tests/*.test.cjs
```

Playwright starts isolated services on ports **8011/3011**, never reads your API key, and stores fixtures under ignored `artifacts/e2e-data/`. Set `JEV_E2E_BACKEND_PORT` / `JEV_E2E_FRONTEND_PORT` to change them. It refuses occupied ports so tests cannot silently pass against another application. Its separate Next.js build directory is `.next-e2e/`. It can run alongside the main application on other ports. To explicitly smoke-test running main services and record demonstration runs, use `node scripts/verify-local.mjs` from `frontend/`; optional `JEV_VERIFY_FRONTEND_URL` and `JEV_VERIFY_BACKEND_URL` select custom URLs.

Benchmark report: `artifacts/benchmark.json`. Supply `--dataset path.json --configs a.json b.json --provider mock|jev --repeats N --output report.json`. Dataset entries are `{ "id": "example-1", "input": {...}, "expected_label": "billing" }`. Failed runs count as incorrect. Fallback frequency is the fraction of runs using at least one fallback. All configurations receive the same labeled inputs. Example architectures use the same question wording, thresholds and output-label priority; downstream context intentionally differs for the hierarchy.

The five bundled labels are handcrafted smoke fixtures, **not a held-out model-quality evaluation**. Mock accuracy is largely a test of its keyword rules. Wall time includes waiting, retries and orchestration; node latency excludes the per-run semaphore wait but includes waiting for the process-wide provider slot. Node durations overlap under parallel execution. Peak concurrency measures active decision nodes, including those waiting for a process-wide provider slot. Questions answered, node batches and HTTP attempts are different counts. No claim of superiority follows from these numbers.

## Local data and boundaries

Saved configurations go to `data/forests/`; example files are not overwritten. Run snapshots go to `data/runs/`, redacted events to `data/traces/`, and input-redacted experiment reports to `data/evaluations/`. Data, `.env`, dependencies, test output and build artifacts are Git-ignored. A run snapshot includes its configuration so a later edit cannot silently change an old trace's meaning.

Raw execution inputs are excluded from disk by default. The latest 30 completed runs retain input states in process memory for the inspector; restarting the backend discards those inputs. `JEV_PERSIST_INPUTS=true` explicitly opts into snapshot input storage. Configurations (including author-supplied sample inputs), decision labels and model outputs are persisted and may themselves contain sensitive information. Keep secrets out of all inputs/configurations. JSONL always excludes raw input state.

Requests are limited to 256 KiB, 12 trees, 300 total nodes, 20 questions per node, and bounded runtime/depth/calls/concurrency. The service admits at most eight active runs by default and rejects excess work with HTTP 429. CORS and browser-origin checks explicitly allow localhost/127.0.0.1 port 3000, plus an optional validated `JEV_FRONTEND_ORIGIN` loopback origin for a custom UI port. No arbitrary code evaluation, external action execution, authentication or network deployment is implemented. These are local-development boundaries; do not expose the service to a network.

Run statistics cover the latest 1000 snapshots plus live executions (capped to 1000 in the API). Files are not automatically deleted. Interrupted runs are marked failed on restart; they are not resumed. JSONL is diagnostic and snapshots are authoritative. V1 is single-process; local file reads/writes and metrics scans are synchronous. There is no database transaction spanning trace and snapshot writes.

## License and contributions

Copyright (c) 2026 Baizhan Baibolat. Jev Forest is open source under the [MIT License](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for dependencies and adapted components.

For bug reports, reproducible examples and development conventions, read [Contributing](CONTRIBUTING.md). For local testing results and limitations, see [desktop verification](docs/desktop.md#verification).
