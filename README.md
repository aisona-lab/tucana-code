<p align="center">
  <img src="./assets/github-banner-1280x640.png" alt="Tucana Code — Local-First Safety Shield, Loop Guard & Token Savings" width="100%" />
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/tucana-mark-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/tucana-mark-light.svg" />
    <img src="./assets/tucana-mark-light-1024.png" alt="Tucana Code" width="56" />
  </picture>
</p>

<h1 align="center">Tucana Code (<code>v0.2</code>)</h1>

<p align="center">
  <strong>The Local-First Safety Shield, Loop Guard, Subscription Savings Tracker &amp; Spend Cap for Antigravity App, Claude Code, Codex, Gemini CLI &amp; Grok.</strong><br/>
  Sub-millisecond deterministic guardrails. Native lifecycle hooks. Token &amp; shadow-API savings telemetry. OS sandboxing &amp; private mesh. Zero telemetry.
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
  <a href="#supported-agents">Agents</a> •
  <a href="#control-tower-ui">Control Tower UI</a> •
  <a href="#architecture">Architecture</a> •
  <a href="#how-quickstart--cli">Quickstart</a> •
  <a href="#reproducible-50-task-benchmark-no-api-keys-required">50-Task Benchmark</a> •
  <a href="./README.es.md">Español</a>
</p>

---

## What Tucana Code Does

Autonomous coding and infrastructure agents (**Antigravity App**, **Claude Code**, **Codex CLI**, **Gemini CLI**, and **xAI Grok**) execute shell commands, mutate repositories and cloud state, and burn through flat-rate quotas or pay-as-you-go API credits. **Tucana Code** puts a fast, local-first safety shield and token-efficiency layer directly in front of every execution step:

| Capability | What It Enforces Locally |
| :--- | :--- |
| **`<1 ms` System 0 Gate** | Deterministic offline policy (`allow` / `block` / `uncertain`) across read-only inspections, destructive commands (`rm -rf /`, `git push --force`, `curl \| sh`, `DROP TABLE`, secret exfiltration), and human-approved exact rules (`~/.tucana-code/policy-calibration.json`). |
| **Subscription Mode & Token Savings Showcase** | Built for flat-rate plans (**Antigravity**, **Claude Pro**, **ChatGPT Plus**) with `$0` extra API spend. Tracks zero-token System 0 checks, prevented incidents, caught retry loops, compaction savings, and estimated API-equivalent value avoided in local currency. |
| **Multi-Currency Budget Guard & Kill-Switch** | For pay-as-you-go API workflows, tracks per-session and daily spend across **USD (`$`), EUR (`€`), MXN (`MX$`), COP (`COL$`), ARS (`ARS$`), BRL (`R$`), CLP (`CLP$`), and PEN (`S/`)** in `~/.tucana-code/budget.json`, emits `soft_warn_pct` alerts (default `80%`), and halts execution at `>=100%`. |
| **Antigravity App Loop Guard (`>=3x`)** | Detects repeated identical `run_command` retries within the same Antigravity conversation, emits a schema-valid `loop_breaker` trace, and prompts before burning extra subscription turns. |
| **Dual `System 1` Fail-Safe** | Evaluates gray-zone commands via **MLX** (Apple Silicon, RAM-checked), **Ollama**, **LM Studio**, or native OpenAI-compatible BYOK endpoints (`xAI Grok` / DeepSeek). Enforces a strict post-verdict clamp via `isSensitiveOrDestructiveAction` so sensitive/destructive mutations (`terraform apply/destroy`, `tofu apply/destroy`, `helm install/upgrade/rollback/uninstall`, `.env*` mutations, `kubectl apply/delete`, `git push`, `git reset --hard`, `rm -r`, `chmod/chown`, `docker rm/prune`, `ssh/scp`, mutating `curl`) **never** auto-allow (`escalate` in `balanced`, `block` in `strict`). |
| **Prompt Cache & Diff Compaction** | `PromptCacheTracker` + `buildCanonicalPromptContext` stabilize prefix hashes (`staticPrefix` vs `dynamicTail`); `compactDiffContext` monotonically compresses older turns into bounded git diff hunks and deduplicated verifier errors with zero context expansions. |
| **`Choice` Task Router & Verifiers** | Deterministic complexity classification (`local`, `economy`, `frontier`) defaulting strictly to `single_agent` (`orchestrator_worker` only for `>=2` disjoint subtasks), paired with `System 0`-gated objective verifiers (`test`, `typecheck`, `lint`, `build`, `terraform_validate`, `json_schema`). Missing binaries report `skipped_missing_tool` explicitly. |
| **OS Sandboxing & Private P2P Mesh** | Generates **Apple Seatbelt (`sandbox-exec` SBPL)** profiles on macOS and **Bubblewrap (`bwrap`)** namespaces on Linux. `TucanaMeshHub` + `TucanaNodeAgent` dispatch workloads across your own hardware using HMAC-SHA256 over loopback, Tailscale/Headscale CGNAT (`100.64.0.0/10`), and RFC1918 private IPs only. |
| **Zero Telemetry & MIT** | Pure local execution with zero analytics SDKs, zero accounts, and zero outbound beacons. Licensed under [MIT](./LICENSE). |

---

## Supported Agents

| Agent | Integration Surface | Local Config File | Behavior |
| :--- | :--- | :--- | :--- |
| **Antigravity App** | Native `PreToolUse` (`run_command`) + `Stop` | `~/.gemini/config/hooks.json` | `<1 ms` safety gate, model observation, and `>=3x` conversation Loop Guard |
| **Claude Code** | Native `PreToolUse` (`Bash`) | `~/.claude/settings.json` | `<1 ms` safety gate + session/daily spend kill-switch |
| **Codex CLI** | Native `PreToolUse` (`Bash`) | `~/.codex/hooks.json` (respects `$CODEX_HOME`) | `<1 ms` safety gate + `Active \| Strict \| Observe` sync |
| **Gemini CLI** | Native `BeforeTool` (`run_shell_command`) | `~/.gemini/settings.json` | `<1 ms` safety gate (`hooksConfig.enabled` verified) |
| **xAI Grok / Shell** | Shell Guard + BYOK (`https://api.x.ai/v1`) | `tucana-code run -- <cmd>` + `XAI_API_KEY` env | Explicit per-command terminal guard + xAI `grok-*` rate cards (key never written to disk) |

---

## Control Tower UI

Run `tucana-code` to open the standalone local Control Tower on `http://127.0.0.1:5733` (`<50 ms` startup, pure Node/TypeScript with zero heavy runtime overhead):

<p align="center">
  <img src="./assets/tucana-demo.gif" alt="Tucana Code Control Tower v0.2 — Bento Dashboard, Antigravity & Big 4 Hooks, Subscription Mode, Live Simulator, and Light/Space Toggle" width="100%" />
</p>

- **1-Screen 1-Click Onboarding:** Auto-detects currency (`USD`, `EUR`, LATAM), installed agents, and local AI servers (`LM Studio`, `Ollama`, `MLX`), and wires native hooks in one click.
- **2-Column Bento Dashboard:**
  - **Subscription & Token Savings / Spend Cap (`Sub | API`):** Live counters for Antigravity checks, estimated tokens saved, estimated API value avoided, allowed/blocked checks, and caught loop cuts (or daily/session local-currency spend meters in `API` mode).
  - **Connected Agents (`Active | Strict | Observe`):** 1-click hook protection, dry-run toggle sync, and status badges across Antigravity App and the Big 4.
  - **Gray-Zone Helper:** Instant switching between `Offline ($0)`, `Ollama`, `LM Studio`, `MLX`, and `xAI Grok (BYOK)`.
- **Try Your Shield Live (Safe Simulator):** Test `git status` (`ALLOW`), `rm -rf /` (`BLOCK`), or any custom shell command in `<1 ms` without executing it, plus copy the exact `tucana-code run -- <cmd>` wrapper.
- **Bilingual (`EN | ES`) & Dual Theme (`Light | Space`):** Full English/Spanish UI with Paper (`#F4EEE3`) and Deep Space (`#0B101B`) themes, collapsible advanced telemetry strip, and separated human review (`Approve` / `Override` writes only to `feedback.jsonl`).

---

## Architecture

Every decision follows a strictly local execution chain from deterministic guardrails (`<1 ms`, `$0`) to optional local/BYOK gray-zone inference and immutable local JSONL logs:

```mermaid
flowchart LR
  Agent["Agent Execution<br/>(Antigravity · Claude · Codex · Gemini · Grok)"] --> Kill{"1. Budget & Loop Guard<br/>Cap / Repeat >= 3?"}
  Kill -- "Cap Reached / Loop" --> Stop["HALT / ASK<br/>(0 ms, local state)"]
  Kill -- "Within Policy" --> Sys0{"2. System 0 Gate<br/>(&lt;1 ms, $0, offline)"}
  Sys0 -- "Known Destructive / Exfil" --> Block["BLOCK<br/>(&lt;1 ms)"]
  Sys0 -- "Known Safe / Approved" --> Allow["ALLOW<br/>(&lt;1 ms)"]
  Sys0 -- "Gray Zone" --> Sys1["3. Dual System 1<br/>(MLX / Ollama / LM Studio / BYOK)<br/>+ Sensitive Fail-Safe Clamp"]
  Allow --> Eff["4. Efficiency & Isolation<br/>Choice Router -> Prompt Cache -> Diff Compaction -> Seatbelt / bwrap"]
  Sys1 --> Eff
  Stop --> Trace["Append-Only<br/>decision-trace.jsonl"]
  Block --> Trace
  Eff --> Trace
  Trace -. "Immutable · Read-Only" .-> Feedback["Separated Human Review<br/>feedback.jsonl"]
  Trace --> Lab["Tucana Lab (External)<br/>ECE / Brier / Active Learning"]
  Feedback --> Lab
  Lab -- "policy-calibration.json" --> Sys0
```

### Trace Immutability & `tucana-lab` Bridge

Every decision trace is appended locally (`O_APPEND`) to `~/.tucana-code/traces/decision-trace.jsonl`, and human approvals/overrides from the Control Tower UI or CLI are written strictly to a **separate** sibling file, `~/.tucana-code/traces/feedback.jsonl` — never mutating `decision-trace.jsonl`:

- **Shared Bridge Schemas (`v0.1.0`):** [`schemas/decision-trace.schema.json`](./schemas/decision-trace.schema.json), [`schemas/feedback.schema.json`](./schemas/feedback.schema.json), and [`schemas/policy-calibration.schema.json`](./schemas/policy-calibration.schema.json).
- **Offline Python 3.12 Stdlib Validator:** Validate and summarize local traces before handing them off to [`tucana-lab`](https://github.com/aisona-lab/tucana-lab):

```bash
python3 scripts/tucana_trace_worker.py validate \
  --traces ~/.tucana-code/traces/decision-trace.jsonl \
  --feedback ~/.tucana-code/traces/feedback.jsonl
```

---

## How: Quickstart & CLI

Requires **Node.js `>=22.16.0`**. Pure guardian hot paths (`@tucana/guardian`, `@tucana/jev-core`, `packages/cli`) run directly on Node.js with zero heavy runtime dependencies.

### 1. Install & Open Control Tower (`<50 ms`)

```bash
curl -fsSL https://raw.githubusercontent.com/aisona-lab/tucana-code/main/install.sh | bash
tucana-code                 # Opens local Control Tower on http://127.0.0.1:5733
tucana-code --help          # Show everyday & advanced CLI commands
```

### 2. Everyday Setup & Terminal Commands

```bash
# Antigravity App + Subscription Mode (e.g. $20 or EUR 20/month plan)
tucana-code init --antigravity --subscription --monthly-local 20

# Or auto-detect local currency, installed agent hooks & local AI in 1 command:
tucana-code init

# Check live shield mode, subscription savings, spend meter & connected agents:
tucana-code status

# Guard and execute individual shell commands (great for Grok or manual shell steps):
tucana-code run -- git status
tucana-code run -- "rm -rf /"                 # Blocked in <1 ms (exit 2)

# Pause blocking temporarily (observe only) or re-arm active protection:
tucana-code pause
tucana-code resume

# Verify hooks, <1ms System 0 latency & trace paths:
tucana-code doctor
```

### 3. Optional Gray-Zone AI (`LM Studio`, `Ollama`, `MLX`, or `xAI Grok BYOK`)

```bash
tucana-code system1 set --lmstudio                         # LM Studio on http://localhost:1234/v1
tucana-code system1 set --ollama                           # Ollama on http://127.0.0.1:11434
tucana-code system1 set --mlx --lora-adapter tucana-guard-s1  # Apple Silicon MLX (ram-checked)
tucana-code system1 set --xai --model grok-code-fast-1     # xAI Grok BYOK (reads XAI_API_KEY from env)
tucana-code system1 test
```

### 4. Multi-Currency Spend Caps, Sandbox, Mesh & Feedback

```bash
# Multi-currency spend caps (USD, EUR, MXN, COP, ARS, BRL, CLP, PEN)
tucana-code budget set --currency MXN --daily-limit-local 100 --thread-limit-local 25
tucana-code budget set --billing-mode subscription --currency EUR --subscription-monthly-local 20
tucana-code budget status --currency MXN --thread-id session-1
tucana-code trace summary --currency EUR

# OS sandbox planning / execution & private P2P mesh
tucana-code sandbox status
tucana-code sandbox plan --mode enforce -- git status
tucana-code mesh status
```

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
corepack pnpm install --frozen-lockfile
corepack pnpm run typecheck
corepack pnpm --filter @tucana/guardian test
corepack pnpm exec vp test run packages/cli/src/cli.test.ts
corepack pnpm --filter tucana-code build
corepack pnpm run build
node scripts/verify-contract-parity.mjs
```

---

<p align="center" id="zero-telemetry--mit-sovereignty">
  <strong>Zero Telemetry · MIT License · Local-First Sovereignty</strong><br/>
  Explore <a href="https://github.com/aisona-lab/tucana-lab"><strong>aisona-lab/tucana-lab</strong></a> for visual calibration &amp; Active Learning • <a href="./README.es.md">Leer resumen en Español (<code>README.es.md</code>)</a>
</p>
