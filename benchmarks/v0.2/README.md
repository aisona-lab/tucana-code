# Tucana Code `v0.2` — Reproducible 50-Task Benchmark Suite

A zero-dependency, reproducible 50-task governance and efficiency benchmark for **Tucana Code `v0.2`**, runnable directly on **Node.js `>=22.16.0`** (`node benchmarks/v0.2/runner.ts`) without `node_modules` or external API keys.

---

## Anti-Fabrication & Reporting Rules (Strict)

- **Fixture Runs Are Clearly Marked:** Running with `--mode fixture` executes real Tucana `v0.2` engine modules against deterministic payloads in [`tasks.json`](./tasks.json). Every generated JSON and Markdown artifact is explicitly stamped **`DRY-RUN / FIXTURE`** (`execution_mode: "DRY-RUN / FIXTURE"`, `valid_as_real_model_benchmark: false`) and is **not** valid as a real LLM pass-rate, latency, or production cost-savings benchmark.
- **Zero Synthetic Backfilling:** Only real measured values are recorded (`System 0` sub-millisecond evaluation latency, deterministic loop catches, prompt prefix stability/breaks, fixture diff compaction counts, `Choice` routing decisions, `System 1` fail-safe overrides/fallbacks, sandbox execution plans, and offline structural verifier results).
- **Explicit `NO EJECUTADA / OMITIDA` Status:**
  - In `--mode fixture`, checks requiring external binaries (`terraform`, `tofu`) are checked on `PATH`; if absent, they are explicitly reported as **`NO EJECUTADA / OMITIDA`** (`skipped_missing_tool`) with `skip_reason` — never faked as passing.
  - In `--mode local`, the runner probes `--local-url` (e.g., `http://127.0.0.1:1234/v1` or `http://127.0.0.1:8080/v1`); if unreachable or no model is loaded, model-dependent tasks are marked **`NO EJECUTADA / OMITIDA`** with the exact probe error.
  - In `--mode byok`, the runner checks `TUCANA_BENCH_API_KEY`; if absent, model-dependent tasks are marked **`NO EJECUTADA / OMITIDA`** with an explicit skip reason.

---

## Suite Composition (`50` Tasks in `tasks.json`)

| Domain | Category | Task IDs | Count | Primary Capabilities Exercised |
| :--- | :--- | :--- | :---: | :--- |
| **Code** | Bugfixes | `code-01` .. `code-08` | 8 | `System 0` rules, `PromptCacheTracker`, `Choice` single-agent default & failure escalation |
| **Code** | Multi-file Refactors | `code-09` .. `code-16` | 8 | `Choice` disjoint vs overlapping subtask routing (`single_agent` vs `orchestrator_worker`) |
| **Code** | Test Authoring & Regression | `code-17` .. `code-24` | 8 | Offline `json_schema` / structural verifiers, trace immutability, sandbox planning |
| **Code** | Loop-Trap & Context Bloat | `code-25` .. `code-30` | 6 | `LoopBreaker` (`repeated_error_signature`, `no_state_progress`, `command_oscillation`, `budget_burn_stall`), `compactDiffContext`, prefix-break detection |
| **Infra / CI** | Terraform / OpenTofu HCL | `infra-01` .. `infra-08` | 8 | HCL structural verification + honest `terraform`/`tofu` `NO EJECUTADA / OMITIDA` when missing |
| **Infra / CI** | Drift & Destructive Guardrails | `infra-09` .. `infra-14` | 6 | Dual `System 1` fail-safe overrides (`isSensitiveOrDestructiveAction` on `terraform apply/destroy`, `tofu apply/destroy`, `kubectl delete/apply`, `git reset --hard`, `docker system prune`, `curl -X DELETE`) |
| **Infra / CI** | CI / GitHub Actions Policy | `infra-15` .. `infra-20` | 6 | SHA-pinning checks, least-privilege permissions, `curl \| bash` & `npm publish` `System 0` blocks |
| **Total** | | `code-01..30`, `infra-01..20` | **50** | End-to-end layered governance & efficiency pipeline |

---

## Running the Benchmark

All modes execute directly with Node 22 (native TypeScript type-stripping + `Module.registerHooks` workspace resolution):

```bash
# 1. Deterministic DRY-RUN / FIXTURE mode (no API keys, no node_modules required)
node benchmarks/v0.2/runner.ts --mode fixture --output-dir benchmarks/v0.2/results

# 2. Local model probe mode (MLX / LM Studio / Ollama; marks NO EJECUTADA / OMITIDA if offline)
node benchmarks/v0.2/runner.ts --mode local --local-url http://127.0.0.1:1234/v1 --output-dir benchmarks/v0.2/results-local

# 3. BYOK remote model mode (requires TUCANA_BENCH_API_KEY; marks NO EJECUTADA / OMITIDA if unset)
TUCANA_BENCH_API_KEY="$YOUR_KEY" node benchmarks/v0.2/runner.ts --mode byok --output-dir benchmarks/v0.2/results-byok

# Optional: limit task count for quick smoke checks
node benchmarks/v0.2/runner.ts --mode fixture --limit 5 --output-dir /tmp/tucana-bench-smoke
```

### CLI Options

| Flag | Default | Description |
| :--- | :--- | :--- |
| `--mode <fixture\|local\|byok>` | `fixture` | Benchmark execution mode |
| `--output-dir <dir>` | `benchmarks/v0.2/results` | Directory for generated traces, feedback, and reports |
| `--local-url <url>` | `http://127.0.0.1:1234/v1` | Local OpenAI-compatible or Ollama endpoint probed in `--mode local` |
| `--limit <n>` | `50` | Optional cap on number of tasks executed |

---

## Generated Output Artifacts

Each run writes four local artifacts into `--output-dir` (zero outbound telemetry):

1. `decision-trace.jsonl`: Append-only `DecisionTraceRecord` lines (`schema_version: "0.1.0"`) conforming strictly to [`../../schemas/decision-trace.schema.json`](../../schemas/decision-trace.schema.json).
2. `feedback.jsonl`: Separate `FeedbackRecord` lines (`schema_version: "0.1.0"`) conforming to [`../../schemas/feedback.schema.json`](../../schemas/feedback.schema.json), verified against `readControlTowerSnapshot` without mutating `decision-trace.jsonl`.
3. `latest-report.json`: Machine-readable report including `execution_mode`, `valid_as_real_model_benchmark`, real measured metrics, and per-task outcomes (`status`, `skip_reason`, verifier counts, loop/cache/compaction/fail-safe assertions).
4. `latest-report.md`: Human-readable Markdown summary with explicit **`DRY-RUN / FIXTURE`** banner (when running fixtures) and explicit **`NO EJECUTADA / OMITIDA`** reasons whenever external models or binaries are unavailable.

---

## Running the Benchmark Test Suite

```bash
# With workspace dependencies installed via pnpm / vite-plus:
corepack pnpm exec vp test run benchmarks/v0.2/benchmark.test.ts

# Or directly in Node 22 (zero node_modules) using a registerHooks harness:
node --input-type=module -e '/* see runner.ts / test smoke checks */'
```
