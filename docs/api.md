# API and configuration contract

FastAPI's `/docs` and `/openapi.json` are the authoritative typed HTTP contract. Application endpoints are prefixed by `/api`.

| Method | Route | Purpose |
|---|---|---|
| GET | `/health` | Backend status, configured model and key availability (never the key) |
| GET | `/forests` | Summaries of valid examples and saved forests |
| GET | `/forests/{id}` | Full configuration; saved version overrides matching example ID |
| POST | `/forests/validate` | Validate a complete configuration, including graph invariants |
| PUT | `/forests/{id}` | Atomically save a validated configuration; IDs must match |
| POST | `/executions` | Start a background execution; returns HTTP 202 and execution ID |
| GET | `/executions` | Most recent 1000 execution summaries |
| GET | `/executions/{id}` | Current state or completed snapshot; poll while queued/running |
| GET | `/executions/{id}/trace` | Ordered redacted JSONL events as a JSON array |
| POST | `/executions/{id}/cancel` | Cancel queued/active work; idempotent final result |
| POST | `/executions/{id}/replay` | Execute the stored configuration with explicit input/options/label |
| GET | `/evaluations/preset` | Comparable routing architectures and five labeled smoke fixtures |
| POST | `/evaluations` | Start one bounded dataset experiment; returns HTTP 202 |
| GET | `/evaluations` | Recent reports, without raw input contents |
| GET | `/evaluations/{id}` | Poll real progress, per-case execution IDs and summaries |
| POST | `/evaluations/{id}/cancel` | Cancel experiment and its active execution; retain completed rows |
| GET | `/metrics` | Recorded totals plus separate mock and Jev metrics |

Example execution body:

```json
{
  "forest_id": "customer-support",
  "input": {"message": "Please explain this invoice charge"},
  "options": {"provider": "mock", "mode": "parallel", "max_concurrency": 4},
  "expected_label": "billing"
}
```

Errors use `{"error":{"code":"...","message":"...","issues":[...]}}`; validation issues include paths and messages, without echoing the submitted input. Bounds yield 422, unavailable Jev credentials 400, missing resources 404, oversized bodies 413, unsupported body media types 415, and active-run saturation 429. Browser origins outside the explicit local list are rejected. The TrustedHost middleware also rejects unapproved hosts before application routing.

Routing conditions reference a question in the same node. Supported fields: `value`, `confidence` (Choice/Score), `yes_probability` (Noul). Supported operators: `eq`, `ne`, `gt`, `gte`, `lt`, `lte`; Choice values only allow equality/inequality against declared labels. Conditions are evaluated in list order; exactly one target is chosen. An explicit `default_target` is required. `error_target` handles recoverable provider errors. Budget exhaustion and cancellation never activate an inference fallback.

Terminal values are constants chosen by the configuration author. To convert numeric answers into aggregate rubric values, define explicit score thresholds leading to numeric terminals. Weighted means require numeric terminal values on a shared scale. Priority rules must cover all possible outputs. Votes use configured tree weights; ties produce no winning label. Missing tree results withhold the aggregate. `conflicts` means distinct individual outputs were observed, even when disagreement is expected between specialized trees.

The schema forbids unknown fields. Windows reserved filenames and unsafe identifiers are rejected. Example files that cannot be parsed are omitted from listing; requesting an invalid saved file returns a structured error.

Cancellation POST requests use JSON `{}`. A cancelled run has terminal status `cancelled`, partial traces, a finish time and `correct: null`; it does not count as a model failure or accuracy sample. Server interruption is recorded as failure. The replay endpoint requires `input` and accepts execution `options` and a scalar `expected_label`. It freezes the original configuration instead of reading a changed definition. Original full input is present as `input_data` only in live memory or explicitly opted-in snapshots; default disk snapshots redact it along with node input states.

An evaluation request contains `name`, `variants: [{name, forest_id, mode}]`, `examples: [{id, input, expected_label}]`, `repeats`, and execution `options`. At most four uniquely named variants, 50 unique case IDs, five repeats, and 200 total executions are accepted. Configurations are frozen when the job starts; cases interleave variants, and each execution shares normal admission/provider budgets. One experiment runs at a time. Dataset scoring requires a scalar output label: collect-only configurations and weighted means without a label threshold are rejected. Reports omit raw case inputs and retain actual model IDs, exact label matches, failures, calls, latency and links to individual runs. P50/P95 use nearest rank. Failed executions count as incorrect; cancellation does not invent unexecuted results.

Health responses include `service: "jev-forest"`, allowing clients to detect another application at a configured port. `JEV_FRONTEND_ORIGIN` adds a validated explicit HTTP loopback origin for a custom UI port; the Windows launcher configures this and `NEXT_PUBLIC_API_URL` automatically.
