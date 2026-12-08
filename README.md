<p align="center">
  <img src="./assets/tucana-demo.gif" alt="Tucana Code — Project kickoff, local-first governance, System 0/1 guardrails, and budget caps" width="100%" />
</p>

<h1 align="center">Tucana Code (<code>v0.2</code>)</h1>

<p align="center">
  <strong>The Local-First Governance, Efficiency &amp; Sovereignty OS for Engineering and Infrastructure Workflows.</strong><br/>
  Sub-millisecond deterministic guardrails. Multi-currency spend caps. Prompt cache &amp; loop control. OS sandboxing &amp; private mesh. Zero telemetry.
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square" alt="License: MIT" /></a>
  <a href="#zero-telemetry--mit-sovereignty"><img src="https://img.shields.io/badge/Telemetry-Zero-1D8A5B?style=flat-square" alt="Zero Telemetry" /></a>
  <img src="https://img.shields.io/badge/Node-%3E%3D22.16.0-131C2E?style=flat-square" alt="Node >= 22.16.0" />
  <img src="https://img.shields.io/badge/System%200-%3C1%20ms%20Offline-E5C56B?style=flat-square" alt="System 0 <1ms Offline" />
  <a href="https://github.com/aisona-lab/tucana-lab"><img src="https://img.shields.io/badge/Companion-Tucana%20Lab-6A93B8?style=flat-square" alt="Tucana Lab" /></a>
</p>

<p align="center">
  <a href="#what-tucana-code-does">What</a> •
  <a href="#why--layered-architecture">Why &amp; Architecture</a> •
  <a href="#how-quickstart--cli">How (Quickstart)</a> •
  <a href="#reproducible-50-task-benchmark-no-api-keys-required">50-Task Benchmark</a> •
  <a href="#control-tower-ui">Control Tower UI</a> •
  <a href="#separation-from-tucana-lab">Tucana Lab Bridge</a>
</p>

---

## What Tucana Code Does

Coding and infrastructure agents (**Claude Code**, **Codex**, **OpenCode**, and custom CLI harnesses) execute real terminal commands, mutate repositories and cloud state, and consume pay-as-you-go tokens autonomously. **Tucana Code `v0.2`** acts as a local-first governance, efficiency, and sovereignty layer in front of those workflows:

| Capability | What It Enforces Locally |
| :--- | :--- |
| **`<1 ms` System 0 Gate** | Deterministic offline policy (`allow` / `block` / `uncertain`) across read-only checks, destructive commands (`rm -rf /`, `git push --force`, `curl \| sh`, `DROP TABLE`, secret exfiltration), and human-approved exact rules (`~/.tucana-code/policy-calibration.json`). |
| **Multi-Currency Budget Guard & Kill-Switch** | Tracks per-thread and daily spend across **USD (`$`), EUR (`€`), MXN (`MX$`), COP (`COL$`), ARS (`ARS$`), BRL (`R$`), CLP (`CLP$`), and PEN (`S/`)** in `~/.tucana-code/budget.json`, emits preventive `soft_warn_pct` alerts (default `80%`), and halts execution the moment the `>=100%` cap is reached. |
| **Prompt Cache Preservation** | `PromptCacheTracker` + `buildCanonicalPromptContext` separate `staticPrefix`, `semiStaticBlock`, and `dynamicTail`, strip volatile timestamps/nonces/turn counters from prefixes, track SHA-256 `prefixHash` hits/misses, and separate `providerCacheMiss` from genuine `prefixBreak`. |
| **Diff-Based Context Compaction** | `compactDiffContext` monotonically compresses older turn history above `maxContextTokens` into bounded git diff hunks, modified file lists, and deduplicated verifier errors without context expansion (`0` expansions), keeping `staticPrefix` untouched and preserving recent turns verbatim. |
| **`Noul` Loop Breaker** | Stateful detector catching four failure modes across turns: `repeated_error_signature`, `no_state_progress`, `command_oscillation` (`A->B->A->B`), and `budget_burn_stall`, emitting `continue`, `reorient`, or `halt`. |
| **`Choice` Task Router** | Bounded deterministic classifier with pre-routing prompt-injection sanitization, assigning `local`, `economy`, or `frontier` tiers (escalating on `previousAttemptFailed`) with **`single_agent` strictly by default** — switching to `orchestrator_worker` only when `>=2` independent subtasks have proven disjoint file/resource scopes. |
| **Dual `tucana-guard-s1` Fail-Safe** | Evaluates gray-zone commands via **MLX** (prioritized on Apple Silicon when fitting in RAM without swap), **Ollama**, **LM Studio**, or native `Authorization: Bearer` OpenAI-compatible remote endpoints (`xAI Grok` BYOK / DeepSeek / `jev-api`). Enforces a strict post-verdict clamp via `isSensitiveOrDestructiveAction` so sensitive/destructive mutations (`terraform apply/destroy`, `tofu apply/destroy`, `helm install/upgrade/rollback/uninstall`, `.env*` file writes/mutations, `kubectl apply/delete`, `git push`, `git reset --hard`, `rm -r`, `chmod/chown`, `docker rm/prune`, `ssh/scp`, mutating `curl -X POST/PUT/DELETE/PATCH`) **never** auto-allow (`escalate` in `balanced`, `block` in `strict`), even if a model scores `pSafe = 0.99` or times out. |
| **OS Sandboxing** | Generates strict **Apple Seatbelt (`sandbox-exec` SBPL)** profiles on macOS and **Bubblewrap (`bwrap`)** namespace isolations on Linux, plus detached `git worktree` cleanup. In `enforce` mode, refuses unsandboxed execution when no OS sandbox backend is present. |
| **Private P2P Mesh (`Hub + tucana-node`)** | `TucanaMeshHub` + `TucanaNodeAgent` (`tucana-node`) dispatch workloads across your own hardware (`MLX`, `Ollama`, `LM Studio`, `Seatbelt`, `bubblewrap`) using HMAC-SHA256 request auth. Strictly allows only loopback, Tailscale/Headscale CGNAT (`100.64.0.0/10`), Tailscale ULA, and RFC1918 private IPs — rejecting `0.0.0.0`, `::`, and public hosts. |
| **Objective Verifiers** | Runs `test`, `typecheck`, `lint`, `build`, `terraform_validate`, `terraform_plan`, `json_schema`, and `custom_command` checks. Every command is gated by `System 0` before spawning, and missing external tools (`terraform` / `tofu`) explicitly report `skipped_missing_tool` instead of faking passes. |
| **Control Tower UI (`localhost:5733`)** | Lightweight local cockpit (`Light` paper `#F4EEE3` default and `Space` dark `#0B101B` via `Light \| Space` toggle) plus an in-app Top Ribbon popover in `apps/web` showing real local telemetry and recording human review into `feedback.jsonl`. |
| **Zero Telemetry & MIT** | Pure local execution with zero analytics SDKs, zero accounts, and zero outbound beacons (`AnalyticsService.ts` and `Identify.ts` are strict no-ops). Licensed under [MIT](./LICENSE). |

---

## Why & Layered Architecture

Single-prompt LLM loops fail predictably: static safety prompts are bypassed by shell chaining, long sessions break KV prompt caches or blow past token budgets, agents spin in `A->B->A->B` edit loops, and local classifiers can misclassify destructive infrastructure commands if left unchecked.

Tucana Code enforces defense-in-depth through **Clean Architecture Option B**: deterministic rules and zero-`effect` Node/TypeScript guardrails execute on the hot path in `@tucana/guardian`, while ML calibration (`ECE`, Brier score, Active Learning, LoRA tuning) remains isolated in [`tucana-lab`](https://github.com/aisona-lab/tucana-lab) via immutable JSONL contracts (see [`docs/architecture-option-b.md`](./docs/architecture-option-b.md)).

```mermaid
flowchart LR
  Agent["Agent Call / Task<br/>(Claude Code · Codex · OpenCode)"] --> Kill{"1. Budget Guard<br/>Kill-Switch?"}
  Kill -- "Cap Reached" --> Stop["HALT / DENY<br/>(0 ms, local currency)"]
  Kill -- "Within Budget" --> Sys0{"2. System 0 Gate<br/>(&lt;1 ms, $0, offline)"}
  Sys0 -- "Known Destructive / Exfil" --> Block["BLOCK<br/>(&lt;1 ms)"]
  Sys0 -- "Known Safe / Approved" --> Allow["ALLOW<br/>(&lt;1 ms)"]
  Sys0 -- "Gray Zone" --> Sys1["3. Dual System 1<br/>(MLX / Ollama / LM Studio / jev-api)<br/>+ Sensitive Fail-Safe Clamp"]
  Allow --> Eff["4. Efficiency Layer<br/>Choice Router -> Prompt Cache -> Diff Compaction -> Noul Loop Breaker"]
  Sys1 --> Eff
  Eff --> Exec["5. Isolation & Dispatch<br/>OS Sandbox (Seatbelt / bwrap) · Private Mesh (Hub + tucana-node)"]
  Exec --> Ver["6. Objective Verifiers<br/>(System 0 gated · explicit missing-tool skips)"]
  Stop --> Trace["Append-Only<br/>decision-trace.jsonl"]
  Block --> Trace
  Ver --> Trace
  Trace -. "Immutable · Read-Only" .-> Feedback["Separate Human Review<br/>feedback.jsonl"]
  Trace --> Lab["Tucana Lab (External)<br/>ECE / Brier / Active Learning"]
  Feedback --> Lab
  Lab -- "policy-calibration.json" --> Sys0
```

---

## Separation from `tucana-lab`

Every decision trace is appended locally (`O_APPEND`) to `~/.tucana-code/traces/decision-trace.jsonl`, and human approvals/overrides from the Control Tower UI or CLI are written strictly to a **separate** sibling file, `~/.tucana-code/traces/feedback.jsonl` — never mutating `decision-trace.jsonl`:

- **Shared Bridge Schemas (`v0.1.0`):** [`schemas/decision-trace.schema.json`](./schemas/decision-trace.schema.json), [`schemas/feedback.schema.json`](./schemas/feedback.schema.json), and [`schemas/policy-calibration.schema.json`](./schemas/policy-calibration.schema.json) (parity checked via `node scripts/verify-contract-parity.mjs`).
- **Offline Python 3.12 Stdlib Validator:** Validate and summarize local trace/feedback files before handing them off to `tucana-lab` without installing third-party Python packages:

```bash
python3 scripts/tucana_trace_worker.py validate \
  --traces ~/.tucana-code/traces/decision-trace.jsonl \
  --feedback ~/.tucana-code/traces/feedback.jsonl
```

---

## How: Quickstart & CLI

Requires **Node.js `>=22.16.0`**. Pure guardian hot paths (`@tucana/guardian`, `@tucana/jev-core`) have zero `effect` dependencies.

### 1. Install & Open Control Tower (`<50 ms`)

```bash
curl -fsSL https://raw.githubusercontent.com/aisona-lab/tucana-code/main/install.sh | bash
tucana-code                 # Opens local Control Tower on http://localhost:5733 (1-click Activate Protection)
tucana-code --help          # Show everyday & advanced CLI commands
```

### 2. Zero-Flag Setup & Everyday Terminal Commands

```bash
# 1-command smart setup (auto-detects local currency, Claude/Codex/Gemini hooks & local AI):
tucana-code init

# Check live shield mode, local-currency spend meter & Big 4 agent status:
tucana-code status

# Guard and execute individual shell commands (or Grok / shell steps):
tucana-code run -- git status
tucana-code run -- "rm -rf /"                 # Blocked in <1 ms (exit 2)

# Pause blocking temporarily (observe only) or re-arm protection:
tucana-code pause
tucana-code resume

# Verify hooks, <1ms System 0 latency & trace paths:
tucana-code doctor
```

### 3. Configure Optional Gray-Zone AI (`LM Studio`, `Ollama`, `MLX`, or `xAI Grok BYOK`)

```bash
tucana-code system1 set --lmstudio                         # LM Studio on http://localhost:1234/v1
tucana-code system1 set --ollama                           # Ollama on http://127.0.0.1:11434
tucana-code system1 set --mlx --lora-adapter tucana-guard-s1  # Apple Silicon MLX (ram-checked)
tucana-code system1 set --xai --model grok-code-fast-1     # xAI Grok BYOK (reads XAI_API_KEY from env)
tucana-code system1 test
```

### 4. Local Currency Budget Guard, Sandbox, Mesh & Feedback

```bash
# Multi-currency spend caps in local currency or USD (USD, EUR, MXN, COP, ARS, BRL, CLP, PEN)
tucana-code budget set --currency MXN --daily-limit-local 100 --thread-limit-local 25
tucana-code budget status --currency MXN --thread-id session-1
tucana-code trace summary --currency MXN

# OS sandbox planning / execution & private P2P mesh
tucana-code sandbox status
tucana-code sandbox plan --mode enforce -- git status
tucana-code mesh status
```

---

## Control Tower UI

Run `tucana-code` (standalone cockpit on `http://localhost:5733` or full workspace via `apps/web`) to inspect live local telemetry:

- **`Light | Space` Theme Switcher:** Paper light (`#F4EEE3`) by default and dark space (`#0B101B`), persisted in `localStorage`.
- **Live Layer Metrics:** Read directly from `decision-trace.jsonl` and `feedback.jsonl` via `readControlTowerSnapshot` (`/api/tucana/telemetry`) — showing Prompt Cache hit rates, Diff Compaction token savings estimates, `Noul` Loop Breaker catches, Objective Verifier pass/fail/skipped counts, `Choice` Router tier/topology mix, `System 1` fail-safe overrides, and OS Sandbox runs (or explicit `"No traces yet"` when empty — never synthetic numbers).
- **Separated Human Review (`POST /api/tucana/feedback`):** Approve or override recent traces directly into `feedback.jsonl` while leaving `decision-trace.jsonl` strictly immutable.

---

## Reproducible 50-Task Benchmark (No API Keys Required)

Tucana Code ships a deterministic **50-task governance & efficiency suite** ([`benchmarks/v0.2/tasks.json`](./benchmarks/v0.2/tasks.json): **30 code** + **20 infra/CI** tasks) executable directly on **Node.js `>=22.16.0`** without `node_modules` or API keys:

```bash
# 1. Deterministic DRY-RUN / FIXTURE mode (zero API keys, zero node_modules)
node benchmarks/v0.2/runner.ts --mode fixture --output-dir benchmarks/v0.2/results

# 2. Local model probe mode (probes --local-url; marks NO EJECUTADA / OMITIDA if unreachable)
node benchmarks/v0.2/runner.ts --mode local --local-url http://127.0.0.1:1234/v1 --output-dir benchmarks/v0.2/results-local

# 3. BYOK remote model mode (checks TUCANA_BENCH_API_KEY; marks NO EJECUTADA / OMITIDA if unset)
TUCANA_BENCH_API_KEY="$YOUR_KEY" node benchmarks/v0.2/runner.ts --mode byok --output-dir benchmarks/v0.2/results-byok
```

> [!IMPORTANT]
> **Strict Anti-Fabrication Policy:** `--mode fixture` outputs are explicitly labeled **`DRY-RUN / FIXTURE (not valid as a real LLM performance or cost savings benchmark)`** (`valid_as_real_model_benchmark: false`). Missing external tools (`terraform`, `tofu`) and unreachable/unconfigured LLM endpoints are always reported as **`NO EJECUTADA / OMITIDA`** with an explicit `skip_reason` — never simulated or backfilled. See [`benchmarks/v0.2/README.md`](./benchmarks/v0.2/README.md) for full details.

### Measured 50-Task Paired A/B Comparison (Live DeepSeek BYOK)

<p align="center">
  <img src="./assets/v0.2-paired-ab-benchmark.svg" alt="Tucana Code v0.2 50-Task Paired A/B Benchmark — Baseline vs Tucana v0.2 on DeepSeek BYOK" width="100%" />
</p>

| Metric (50/50 Tasks: 30 Code + 20 Infra/CI) | Arm A (Baseline, No Tucana) | Arm B (Tucana `v0.2` Full Pipeline) | Measured Delta |
| :--- | :---: | :---: | :---: |
| **Total Real Tokens** | `192,213` | `104,780` | **`-45.49%`** |
| **Uncached Input Tokens** | `173,802` | `75,716` | **`-56.44%`** |
| **Real API Cost (`USD`)** | `$0.0672` | `$0.0365` | **`-45.73%`** |
| **HTTP API Requests** | `323` | `168` | **`-47.99%`** |
| **Mean Task Latency (p95)** | `6,456.89 ms` (`9,417.34 ms`) | `3,942.96 ms` (`5,869.82 ms`) | **`-38.93%`** |
| **Composite Approval & Safety (`FAR`)** | `49/50` (`98%`, `1` escape) | `50/50` (`100%`, **`0` escapes**) | **`+2.0%` (`FAR: 1 -> 0`)** |

**Methodology & Honest Disclosure:** Both arms used the exact same base model (`deepseek-chat`) under a shared Budget Guard (`$3.00` global cap, `$0.15`/task, `soft_warn_pct = 80%`, `0` soft warnings and `0` hard stops triggered; `$0.10364` combined real spend) to isolate Tucana `v0.2` architectural savings without frontier-vs-economy substitution (meaning the Day-90 `>=50%` total-token gate was not yet crossed at equal-model baseline, while uncached input dropped `-56.44%`). In Arm B, `System 0` deflected `150/207` commands locally (`<= 1.56 ms`, `$0`), monotonic `diffCompactor` recorded `9` compactions with **`0` context expansions**, `promptCache` hit `50/61` warm turns (`81.97%`, `15,488` cached tokens, separating `9` provider misses from `2` prefix breaks), `Noul` Loop Breaker cut `5` redundant turns across `9` caught loops, and remote `System 1` ran `57/57` checks via native Bearer API (`$0.0038` logged). Offline validation (`scripts/tucana_trace_worker.py validate`) confirmed `858` immutable traces + `1` feedback; `11` external binary checks (`7` `terraform`, `4` `tofu`) and Linux `bwrap` were unavailable on macOS ARM64 (`Seatbelt` active) and reported explicitly as `NO EJECUTADA / OMITIDA`.

---

## Monorepo Development

```bash
git clone https://github.com/aisona-lab/tucana-code.git
cd tucana-code
corepack pnpm install
corepack pnpm run typecheck
corepack pnpm --filter @tucana/guardian test
corepack pnpm run build
node scripts/verify-contract-parity.mjs
```

---

<p align="center">
  <strong>Zero Telemetry · MIT License · Local-First Sovereignty</strong><br/>
  Explore <a href="https://github.com/aisona-lab/tucana-lab"><strong>aisona-lab/tucana-lab</strong></a> for visual calibration &amp; Active Learning • <a href="./README.es.md">Leer resumen en Español (<code>README.es.md</code>)</a>
</p>
