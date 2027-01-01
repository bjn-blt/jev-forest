# Practical workflow verification — 2026-11-08

The follow-up review tested the current application and addressed workflows that passed basic demos but impeded daily experimentation.

## Changes

- Historical runs restore the original complete input and options when available. Redacted runs leave input blank. Replay uses the recorded graph, even if the saved definition has changed.
- Queued and running executions can be cancelled. Their partial traces are finalized, results persist, and concurrency/admission slots are released. Cancellation is distinct from server interruption and excluded from accuracy. Recovery finalizes interrupted nodes and trees.
- Expected labels support text, numbers and booleans. Boolean true/false cannot accidentally match numeric 1/0.
- New forests can be created without writing JSON. Existing question types, instructions, choices, ordered score rubrics, batched questions, terminal outputs and routing destinations can be edited visually. Question/choice renames preserve routing references. Conditional branch removal reports/prunes unreachable nodes.
- JSON import/export and browser draft recovery preserve unapplied forms and invalid JSON. Editing is frozen while validation/save is pending; late responses cannot overwrite a later draft.
- Branching decision siblings no longer overlap. Tree frames include saved positions. Removing a focused tree falls back to the complete graph.
- The Experiments UI accepts/imports labeled JSON datasets and compares built-in architectures or current-forest scheduling. It records real per-case execution IDs, accuracy, mean/P50/P95 latency, calls, failure/fallback counts and model IDs. Reports omit raw case inputs, persist locally and export as JSON. Dataset jobs are bounded, cancellable, configuration-frozen and share normal execution limits.
- Execution history supports search, provider/status filters and JSON summary export.
- `scripts/start.ps1` launches both services, selects available ports, opens the UI, and cleans up only its child processes on exit. The API identifies itself so a different application on the configured port cannot be mistaken for Jev Forest.
- Browser tests use isolated configurable ports and refuse occupied servers. During review, the old test ports were found to belong to unrelated projects; those processes were preserved.

## Results

| Verification | Result |
|---|---|
| Backend pytest | **60 passed** |
| Frontend Vitest | **27 passed**, eight test files |
| Playwright Chromium | **8 passed**, including mobile |
| Ruff lint and formatting | Passed |
| ESLint | Passed |
| Strict TypeScript / production build | Passed |
| Windows startup | Both services started through the launcher on available custom ports |
| Manual browser review | Both demos, a 15-execution dataset comparison, editor and searched history completed without page errors |

Browser regressions cover active cancellation, restoring original input/settings, frozen-snapshot replay, persisted dataset reports and case inspection, new-forest execution, both original demos, provider-error fallback, cyclic-connection rejection and mobile overflow. Focused tests cover queued cancellation, recovery, frozen inputs/configuration, storage failures, privacy, scalar labels, authoring/draft races and graph layout.

The built-in five routing fixtures matched all labels across three mock architectures in the manually reviewed experiment. These checks exercise orchestration with simulated latency. No live Jev API calls were made.

Screenshots are in ignored `artifacts/product-experiments.png`, `artifacts/product-editor.png` and `artifacts/product-history.png`. The earlier implementation verification is retained in `verification.md`.
