# Tucana Code Architecture — Option B (Decoupled Clean Core + Contract Bridge)

Tucana Code follows **Clean Architecture Option B**: strict separation between the local-first governance/efficiency runtime (`tucana-code`) and offline ML calibration/training (`tucana-lab`), connected exclusively by immutable versioned file contracts.

---

## 1. Layered Runtime Boundaries (`tucana-code`)

```text
+-----------------------------------------------------------------------------+
|  Surfaces (Thin Adapters)                                                   |
|  - Standalone Cockpit (`packages/cli/src/standaloneServer.ts`, :5733)       |
|  - React 19 UI (`apps/web`, TopRibbon + ControlTowerPopover)                |
|  - Fast-path CLI (`packages/cli/src/dispatch.ts`, `apps/server/src/binMain`) |
|  - Python 3.12 Offline Worker (`scripts/tucana_trace_worker.py`)            |
+-----------------------------------------------------------------------------+
                                      |
                                      v
+-----------------------------------------------------------------------------+
|  Pure Node / TypeScript Core (`packages/guardian` + `packages/jev-core`)    |
|  Zero `effect` imports, zero external telemetry, sub-millisecond startup    |
|                                                                             |
|  - System 0 (`system0.ts`): <1ms deterministic allow/block/uncertain        |
|  - Budget Guard (`budget.ts`): USD/EUR/LATAM caps + kill-switch             |
|  - Dual System 1 (`system1.ts`): MLX / Ollama / LM Studio / jev-api         |
|    with strict post-verdict fail-safe for destructive/sensitive actions     |
|  - Efficiency Engine (`efficiency/`): PromptCache, DiffCompactor,           |
|    Noul LoopBreaker, Choice TaskRouter, Objective Verifiers                 |
|  - Isolation & Mesh (`isolation/`, `mesh/`): Seatbelt/bwrap + private Hub   |
|  - Control Tower (`controlTower.ts`, `feedbackCli.ts`): read-only snapshot  |
|    aggregation + separated `feedback.jsonl` writer                          |
+-----------------------------------------------------------------------------+
                                      |
                                      v
+-----------------------------------------------------------------------------+
|  Legacy Runtime Quarantine (`apps/server`)                                  |
|  - Effect 4 HTTP / SQLite / Git Worktree daemon (`server.ts`, `http.ts`)    |
|  - Telemetry modules (`AnalyticsService.ts`, `Identify.ts`) are no-ops      |
|  - Bridges `/api/tucana/telemetry` & `/api/tucana/feedback` to              |
|    `@tucana/guardian` without duplicating aggregation or storage logic      |
+-----------------------------------------------------------------------------+
```

---

## 2. Quarantine of Legacy `t3code` / Effect 4 Coupling

`tucana-code` originated with an Effect 4 control plane inside `apps/server` (`binCli.ts`, `server.ts`, `http.ts`). Under Option B:

1. **Zero Effect in Core & Fast-Paths:** `packages/jev-core`, `packages/guardian`, and `packages/cli` use pure Node.js (`node:fs/promises`, `node:http`, `node:crypto`, native `fetch`) with zero `effect` imports. Terminal guardrails (`guard`, `hook`, `budget`, `trace`, `feedback`) and the standalone cockpit (`localhost:5733`) never load the Effect module graph.
2. **Adapter-Only Server Integration:** `apps/server/src/tucanaStatus.ts` and `apps/server/src/http.ts` act solely as Effect HTTP/Schema adapters around `readControlTowerSnapshot` and `recordTraceFeedback`. `GET /api/tucana/status` remains unchanged for backwards compatibility.
3. **Zero Outbound Telemetry:** `apps/server/src/telemetry/AnalyticsService.ts` and `Identify.ts` are local no-ops. No analytics SDKs, background beacons, or remote ingestion endpoints exist anywhere in `tucana-code`.

---

## 3. Separated Traceability & Contract Bridge to `tucana-lab`

`tucana-code` **never** computes `ECE`, Brier scores, Active Learning selection, or LoRA fine-tuning weights. All learning and calibration live in `tucana-lab`.

| Artifact | Schema Contract (`0.1.0`) | Writer | Rule |
| :--- | :--- | :--- | :--- |
| `~/.tucana-code/traces/decision-trace.jsonl` | [`schemas/decision-trace.schema.json`](../schemas/decision-trace.schema.json) | `@tucana/guardian` (`O_APPEND`) | **Strictly append-only & immutable.** Never edited or rewritten when human feedback is recorded. |
| `~/.tucana-code/traces/feedback.jsonl` | [`schemas/feedback.schema.json`](../schemas/feedback.schema.json) | `controlTower.ts` / `feedbackCli.ts` / Control Tower UI | Separate sibling JSONL (`<dirname(traceFile)>/feedback.jsonl`). Appends `FeedbackRecord` rows (`approved`, `overridden`, `corrected_label`). |
| `~/.tucana-code/policy-calibration.json` | [`schemas/policy-calibration.schema.json`](../schemas/policy-calibration.schema.json) | `tucana-lab` (read-only by `policy.ts`) | Offline calibration artifact exporting tuned `Noul` thresholds and approved exact System 0 rules. |

### Offline Validation Handoff

Before exporting traces to `tucana-lab`, run the Python 3.12 stdlib worker (zero third-party dependencies):

```bash
python3 scripts/tucana_trace_worker.py validate \
  --traces ~/.tucana-code/traces/decision-trace.jsonl \
  --feedback ~/.tucana-code/traces/feedback.jsonl

python3 scripts/tucana_trace_worker.py summary \
  --traces ~/.tucana-code/traces/decision-trace.jsonl \
  --feedback ~/.tucana-code/traces/feedback.jsonl
```
