<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/tucana-mark-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/tucana-mark-light.svg" />
    <img src="./assets/tucana-mark-light-1024.png" alt="Tucana Code" width="72" />
  </picture>
</p>

<h1 align="center">Tucana Code</h1>

<p align="center">
  <strong>Stop babysitting your AI coding agents.</strong><br/>
  <em>Safe Turbo mode that learns your repo across Antigravity, Claude Code, Codex, Gemini CLI, and Grok. 100% local, MIT, zero telemetry.</em>
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square" alt="License: MIT" /></a>
  <a href="./SECURITY.md"><img src="https://img.shields.io/badge/Telemetry-Zero-1D8A5B?style=flat-square" alt="Zero Telemetry" /></a>
  <img src="https://img.shields.io/badge/Node-%3E%3D22.16.0-131C2E?style=flat-square" alt="Node >= 22.16.0" />
  <img src="https://img.shields.io/badge/System%200-%3C1%20ms%20Offline-E5C56B?style=flat-square" alt="System 0 <1ms Offline" />
  <a href="https://github.com/aisona-lab/tucana-lab"><img src="https://img.shields.io/badge/Companion-Tucana%20Lab-6A93B8?style=flat-square" alt="Tucana Lab" /></a>
</p>

<p align="center">
  <a href="#why-tucana">Why</a> •
  <a href="#what-tucana-code-does">What</a> •
  <a href="#supported-agents">Agents</a> •
  <a href="#headless-asymmetric-safety-ratchet">Safety Ratchet</a> •
  <a href="#control-tower-ui">Control Tower UI</a> •
  <a href="#architecture">Architecture</a> •
  <a href="#how-quickstart--cli">Quickstart</a> •
  <a href="#reproducible-50-task-benchmark-no-api-keys-required">Benchmark</a> •
  <a href="#in-development-tucana-lab--tucana-zeta">Roadmap</a> •
  <a href="./SECURITY.md">Security</a> •
  <a href="./docs/srt-integration.md">srt Guide</a> •
  <a href="./NOTICE">Notice</a> •
  <a href="./README.es.md">Español</a>
</p>

**Think of Tucana Code as the seatbelt for your AI coding agents.**

Today you only have two bad options:

1. **Manual mode:** Click *"Approve"* 50 times an hour for safe commands like `git status` and tests.
2. **Blind Turbo mode:** Turn off prompts and hope your agent never deletes files, leaks `.env`/SSH keys, force-pushes, or loops forever burning tokens.

**Tucana gives you Safe Turbo mode — one simple traffic light:**

- **Green (Safe):** Read-only checks and commands your repo already trusts run automatically in **`<1 ms`** (offline, `$0`).
- **Red (Dangerous):** Destructive commands (`rm -rf /`, `git push --force`, `curl | sh`, reading `.env`/`~/.ssh`), stuck loops, and budget blowups are **blocked automatically**.
- **Yellow (Needs a human):** Risky changes pause and ask you. Approve a safe command **3 times** in the same repo (or click **Always Allow**) and Tucana remembers it for that repo — with **1-click Undo** and a **tamper-proof receipt** of every decision.

```bash
npm install -g tucana-code
tucana-code init --auto
tucana-code
```

*(Also installable via `curl -fsSL https://raw.githubusercontent.com/aisona-lab/tucana-code/main/install.sh | bash` · Run `tucana-code doctor` and `tucana-code trace verify` anytime.)*

- **How it connects:** Run `tucana-code init --auto` **once**. Tucana plugs automatically into **Antigravity App, Claude Code, Codex CLI, and Gemini CLI** via native hooks — you keep using your agents normally (no need to wrap commands). For raw terminal or **xAI Grok**, optionally prefix commands with `tucana-code run -- <cmd>`.
- **Pricing & plans:** Tucana Code itself is **100% free and MIT open-source** (no Tucana subscription or account). It works both with **your existing flat-rate plans** (Antigravity, Claude Pro, ChatGPT Plus — *Subscription Mode*) and with **pay-as-you-go API keys** (*API Spend Caps*).

---

## Why Tucana

| What you get | Why it matters |
| :--- | :--- |
| **Works with every agent (Neutral)** | One safety policy, loop guard, and spend cap across **Antigravity**, **Claude Code**, **Codex**, **Gemini CLI**, and **Grok** — never locked into one vendor. |
| **Learns your repo safely** | Remembers safe commands you repeatedly approve per repo (30-day expiry, 1-click Undo). Never auto-allows destructive, network, secret-reading, or mutating infra commands; a single Deny revokes it immediately. |
| **Saves tokens & stops loops** | Catches stuck retry loops (`>=3x`), tracks real subscription cache savings or local-currency spend caps (`USD`, `EUR`, LATAM), and cuts wasted turns. |
| **100% local & auditable** | Zero telemetry, zero cloud accounts, MIT license, and an offline SHA-256 receipt log (`tucana-code trace verify`). Pairs cleanly *on top of* OS sandboxes like Anthropic [`srt`](./docs/srt-integration.md). |

---

## What Tucana Code Does

Tucana Code is a **neutral, local-first Autonomy Layer** that sits in front of your coding and infrastructure agents (**Antigravity App**, **Claude Code**, **Codex CLI**, **Gemini CLI**, and **xAI Grok**) — letting safe work fly, blocking bad commands offline, and logging verifiable receipts:

| Capability | What It Enforces Locally |
| :--- | :--- |
| **`<1 ms` System 0 Gate** | Quote-aware deterministic offline policy (`allow` / `block` / `uncertain`) across read-only inspections, safe unredirected `&&` chains, read-only diagnostics (`tucana-code doctor/status/trace verify`, narrow `ps`, `-i` `lsof`), destructive commands (`rm -rf /`, `git push --force`, `curl \| sh`, `DROP TABLE`, sensitive-file reads), and 1-click exact rules (`~/.tucana-code/policy-calibration.json`). |
| **Subscription Mode & Actual Cache Telemetry** | Built for flat-rate plans (**Antigravity**, **Claude Pro**, **ChatGPT Plus**) with `$0` extra API spend. Tracks measured `source: "actual"` transcript **`Cached Tokens`** and **`Cache Value`** alongside System 0 checks, prevented incidents, caught loops, and compaction estimates in local currency. |
| **Multi-Currency Budget Guard & Kill-Switch** | For pay-as-you-go API workflows, tracks per-session and daily spend across **USD (`$`), EUR (`€`), MXN (`MX$`), COP (`COL$`), ARS (`ARS$`), BRL (`R$`), CLP (`CLP$`), and PEN (`S/`)** in `~/.tucana-code/budget.json`, emits `soft_warn_pct` alerts (default `80%`), and halts execution at `>=100%`. |
| **Cross-Agent `PostToolUse` & Loop Guard** | Unified `hookCore.ts` detects identical `>=3x` retries, consecutive `repeated_error_signature` failures, `A→B→A→B` oscillation, and sensitive-path file writes (`.env*`, `~/.ssh/*`, `*hooks.json`), emitting schema-valid traces before wasting extra turns. |
| **Fail-Safe Gray-Zone Helper (`Tucana Zeta`)** | Evaluates gray-zone commands via **MLX** (Apple Silicon, RAM-checked), **Ollama**, **LM Studio**, or native OpenAI-compatible BYOK endpoints (`xAI Grok` / DeepSeek), with branded **`Tucana Zeta`** fail-safe escalation when offline and a strict post-verdict clamp so sensitive mutations (`terraform apply/destroy`, `tofu apply/destroy`, `helm install/upgrade/rollback/uninstall`, `.env*`, `kubectl apply/delete`, `git push`, `git reset --hard`, `rm -r`, `chmod/chown`, `docker rm/prune`, `ssh/scp`, mutating `curl`) **never** auto-allow (`escalate` in `balanced`, `block` in `strict`). |
| **Prompt Cache & Diff Compaction** | `PromptCacheTracker` + `buildCanonicalPromptContext` stabilize prefix hashes (`staticPrefix` vs `dynamicTail`); `compactDiffContext` monotonically compresses older turns into bounded git diff hunks and deduplicated verifier errors with zero context expansions. |
| **`Choice` Task Router & Verifiers** | Deterministic complexity classification (`local`, `economy`, `frontier`) defaulting strictly to `single_agent` (`orchestrator_worker` only for `>=2` disjoint subtasks), paired with `System 0`-gated objective verifiers (`test`, `typecheck`, `lint`, `build`, `terraform_validate`, `json_schema`). Missing binaries report `skipped_missing_tool` explicitly. |
| **OS Sandboxing & Defense-in-Depth** | Generates **Apple Seatbelt (`sandbox-exec` SBPL)** profiles on macOS and **Bubblewrap (`bwrap`)** namespaces on Linux, and complements kernel/egress sandboxes like Anthropic [`srt`](./docs/srt-integration.md) cleanly. `TucanaMeshHub` + `TucanaNodeAgent` dispatch workloads across your own hardware using HMAC-SHA256 over loopback, Tailscale/Headscale CGNAT (`100.64.0.0/10`), and RFC1918 private IPs only. |
| **Headless Asymmetric Safety Ratchet** | Captures implicit `force_ask` / `ask` approvals and denials into `feedback.jsonl`, promotes safe exact commands per repository after 3 approvals (or 1-click `Always Allow`) with a 30-day TTL, permanently blocks 5 dangerous categories from promotion, applies immediate Deny veto & revocation, and supports 1-click Undo/Rollback and Enterprise `shadow` mode. |
| **Zero Telemetry & MIT** | Pure local execution with zero analytics SDKs, zero accounts, and zero outbound beacons ([`SECURITY.md`](./SECURITY.md)). Licensed under [MIT](./LICENSE) ([`NOTICE`](./NOTICE)). |

---

## Headless Asymmetric Safety Ratchet

Tucana Code eliminates repetitive prompts without ever silently relaxing security:

- **Implicit `force_ask` Capture (`feedback.jsonl`):** Every human decision on `force_ask` / `ask` escalations — plus interactive `tucana-code run` prompts, Control Tower `Approve` / `Override` / `Always Allow` reviews, and `tucana-code feedback add` — appends (`O_APPEND`) to `~/.tucana-code/traces/feedback.jsonl` (`schema_version: "0.1.0"`), leaving `decision-trace.jsonl` strictly immutable.
- **Per-Repo 3-Approval Exact Promotion:** Clean atomic commands promote after **3 approvals** within the same `.git` repository (`~/.tucana-code/policies/repos/<repoKey>/policy-calibration.json`) or via 1-click **`Always Allow`** (`Permitir siempre` / `[a]`). Approvals in Repo A never leak into Repo B.
- **5-Category Permanent Non-Promotion Blocklist:** Commands matching `destructive_fs_or_privilege`, `network_or_remote_exec`, `shell_injection_or_inline_eval`, `secrets_or_env_exposure`, or `mutating_git_infra_or_db` can **never** be promoted to exact `allow`.
- **Immediate Deny Veto & Revocation:** A single denial immediately emits an exact `block` rule (conflicts always resolve `block > allow`) and revokes any previously promoted `allow` rule for that command.
- **30-Day TTL & 1-Click Undo / Rollback:** Promoted `allow` rules expire after **30 days** by default (lifecycle metadata lives in sidecar `policy-ratchet-state.json` so `policy-calibration.json` stays strictly `0.1.0` schema-valid), and up to 20 snapshots support instant Undo/Rollback.
- **Tighten-Only Thresholds & Enterprise `shadow` Mode:** Automatic runs only tighten Noul thresholds; threshold relaxation requires `>= 50` clean samples, `ECE <= 0.04`, and `0` false positives with explicit confirmation (`apply-thresholds` / `--allow-relax`). Setting `calibration_mode: "shadow"` writes candidates to `policy-calibration.shadow.json` without touching active policies.

```bash
tucana-code policy status              # Inspect active repo policy, TTLs, shadow file & pending suggestions
tucana-code policy calibrate           # Run headless Asymmetric Safety Ratchet (add --shadow for dry candidate)
tucana-code policy undo --command "npm run build"
tucana-code policy rollback            # Restore prior snapshot atomically
```

> **Defense in Depth with Anthropic `srt`:** Pair Tucana Code's Autonomy Layer with kernel-level Bash filesystem/network isolation (`@anthropic-ai/sandbox-runtime`) via [`docs/srt-integration.md`](./docs/srt-integration.md).

---

## Supported Agents

| Agent | Integration Surface | Local Config File | Behavior |
| :--- | :--- | :--- | :--- |
| **Antigravity App** | Native `PreToolUse` + `PostToolUse` + `Stop` | `~/.gemini/config/hooks.json` | GUI-safe `<1 ms` gate, Loop Guard, sensitive-path write guard & transcript cache telemetry |
| **Claude Code** | Native `PreToolUse` (`Bash`) + `PostToolUse` / `Stop` | `~/.claude/settings.json` | `<1 ms` safety gate + session/daily spend kill-switch |
| **Codex CLI** | Native `PreToolUse` (`Bash`) + `PostToolUse` | `~/.codex/hooks.json` (respects `$CODEX_HOME`) | `<1 ms` safety gate + `Active \| Strict \| Observe` sync |
| **Gemini CLI** | Native `BeforeTool` / `AfterTool` (`run_shell_command`) | `~/.gemini/settings.json` | `<1 ms` safety gate (`hooksConfig.enabled` verified) |
| **xAI Grok / Shell** | Shell Guard + BYOK (`https://api.x.ai/v1`) | `tucana-code run -- <cmd>` + `XAI_API_KEY` env | Explicit per-command terminal guard + xAI `grok-*` rate cards (key never written to disk) |

---

## Control Tower UI

Run `tucana-code` to open the standalone local Control Tower on `http://127.0.0.1:5733` (`<50 ms` startup, pure Node/TypeScript with zero heavy runtime overhead):

<p align="center">
  <img src="./assets/tucana-demo.gif" alt="Tucana Code Control Tower — Bento Dashboard, Antigravity & Big 4 Hooks, Subscription Mode, Live Simulator, and Light/Space Toggle" width="100%" />
</p>

- **1-Screen 1-Click Onboarding:** Auto-detects currency (`USD`, `EUR`, LATAM), installed agents, and local AI servers (`LM Studio`, `Ollama`, `MLX`), and wires GUI-safe absolute hooks in one click.
- **2-Column Bento Dashboard:**
  - **Subscription & Token Savings / Spend Cap (`Sub | API`):** Live counters for Antigravity checks, measured **`Cached Tokens`** & **`Cache Value`** (from actual transcript cache hits) or estimated shield savings, allowed/blocked checks, and caught loop cuts (plus local-currency spend meters in `API` mode).
  - **Connected Agents (`Active | Strict | Observe`):** 1-click hook protection, dry-run toggle sync, and status badges across Antigravity App and the Big 4.
  - **Gray-Zone Helper (`Tucana Zeta`):** Instant switching between `Offline ($0)`, `Ollama`, `LM Studio`, `MLX`, and `xAI Grok (BYOK)`.
- **Try Your Shield Live (Safe Simulator):** Test `git status` (`ALLOW`), `rm -rf /` (`BLOCK`), or any custom shell command in `<1 ms` without executing it, plus copy the exact `tucana-code run -- <cmd>` wrapper.
- **Recent Shield Activity & 1-Click Promotion:** Shows **`Always Allow`** strictly on `ESCALATE` rows (`policy-calibration.json`), **`Cache Telemetry`** on non-decision `HIT` rows (without Approve/Override clutter), 2-line click-to-expand command details, EN/ES UI, Paper/Deep Space themes, and separated human review (`feedback.jsonl`).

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

Every decision trace is appended locally (`O_APPEND`) with an atomic lockfile (`${filePath}.lock`) and SHA-256 hash chain (`metadata.prev_sha256` / `metadata.entry_sha256` + `metadata.judge_model_id`) to `~/.tucana-code/traces/decision-trace.jsonl`, while human approvals/overrides from the Control Tower UI or CLI write strictly to sibling `~/.tucana-code/traces/feedback.jsonl` — never mutating `decision-trace.jsonl`:

- **Shared Bridge Schemas (`v0.1.0`):** [`schemas/decision-trace.schema.json`](./schemas/decision-trace.schema.json), [`schemas/feedback.schema.json`](./schemas/feedback.schema.json), and [`schemas/policy-calibration.schema.json`](./schemas/policy-calibration.schema.json).
- **Offline Chain & Python Validators:** Verify the tamper-evident hash chain directly via CLI (`tucana-code trace verify`) or validate bridge parity before handing traces to [`tucana-lab`](https://github.com/aisona-lab/tucana-lab):

```bash
tucana-code trace verify
python3 scripts/tucana_trace_worker.py validate \
  --traces ~/.tucana-code/traces/decision-trace.jsonl \
  --feedback ~/.tucana-code/traces/feedback.jsonl
```

---

## How: Quickstart & CLI

Requires **Node.js `>=22.16.0`**. Pure guardian hot paths (`@tucana/guardian`, `@tucana/jev-core`, `packages/cli`) run directly on Node.js with zero heavy runtime dependencies.

### 1. Install & Open Control Tower (`<50 ms`)

```bash
npm install -g tucana-code
tucana-code init --auto     # Auto-detects currency, GUI-safe hooks & local AI
tucana-code                 # Opens local Control Tower on http://127.0.0.1:5733
tucana-code --help          # Show everyday & advanced CLI commands
```

> **IDE / Agent Mode:** After `tucana-code init`, switch your IDE or agent from manual review (**Request Review**) to **Auto / Turbo** mode so Tucana governs shell executions without duplicate manual IDE prompts.

### 2. Everyday Setup & Terminal Commands

```bash
# Antigravity App + Subscription Mode (e.g. $20 or EUR 20/month plan)
tucana-code init --antigravity --subscription --monthly-local 20

# Check live shield mode, actual cache telemetry, spend meter & connected agents:
tucana-code status

# Guard and execute individual shell commands (great for Grok or manual shell steps):
tucana-code run -- git status
tucana-code run -- "rm -rf /"                 # Blocked in <1 ms (exit 2)

# Verify SHA-256 ledger integrity, hooks, and <1ms System 0 latency:
tucana-code trace verify
tucana-code doctor

# Pause blocking temporarily (observe only) or re-arm active protection:
tucana-code pause
tucana-code resume
```

### 3. Optional Gray-Zone AI (`Tucana Zeta`: `LM Studio`, `Ollama`, `MLX`, or `xAI Grok BYOK`)

```bash
tucana-code system1 set --lmstudio                         # LM Studio on http://localhost:1234/v1
tucana-code system1 set --ollama                           # Ollama on http://127.0.0.1:11434
tucana-code system1 set --mlx --lora-adapter tucana-zeta   # Apple Silicon MLX (Tucana Zeta, RAM-checked)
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

# Headless Asymmetric Safety Ratchet (per-repo policies, 30d TTL, undo/rollback, Enterprise shadow mode)
tucana-code policy status
tucana-code policy calibrate --shadow
tucana-code policy undo --command "npm run build"
tucana-code policy rollback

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

## In Development: Tucana Lab & Tucana Zeta

- **[Tucana Lab](https://github.com/aisona-lab/tucana-lab)** *(on-demand companion)* — Optional local calibration and evaluation workspace with live `ECE` / `Brier` charts, keyboard Active Learning review, the 50-task benchmark, and sanitized SFT export. `tucana-code` runs 100% standalone with zero Python dependency.
- **Tucana Zeta** *(in active development)* — Our upcoming small local safety model (`0.8B–1.5B`, Apple Silicon MLX / GGUF) trained strictly on verified, sanitized local traces (zero telemetry) to evaluate gray-zone commands faster and offline. It will only be released publicly once it clears our open gates (`>=500–1,000` verified examples, `ECE <= 0.05`, `0%` refusals, `<250 ms` local latency, and `0` critical escapes with System 0 underneath).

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
  <a href="./SECURITY.md"><strong>SECURITY.md</strong></a> • <a href="./NOTICE"><strong>NOTICE</strong></a> • <a href="./docs/srt-integration.md"><strong>Anthropic <code>srt</code> Integration</strong></a> • <a href="https://github.com/aisona-lab/tucana-lab"><strong>aisona-lab/tucana-lab</strong></a> • <a href="./README.es.md">Leer resumen en Español (<code>README.es.md</code>)</a>
</p>
