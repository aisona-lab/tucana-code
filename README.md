<p align="center">
  <img src="./assets/tucana-demo.gif" alt="Tucana Code — Project kickoff, multi-agent orchestration, live System 0/1 decisions, and local budget guardrails" width="100%" />
</p>

<h1 align="center">Tucana Code</h1>

<p align="center">
  <strong>The local-first safety &amp; cost layer for Claude Code, Codex, and OpenCode.</strong><br/>
  Same agents. Hard spend caps. Sub-millisecond guardrails. Zero telemetry.
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square" alt="License: MIT" /></a>
  <a href="#radical-transparency--zero-telemetry"><img src="https://img.shields.io/badge/Telemetry-Zero-1D8A5B?style=flat-square" alt="Zero Telemetry" /></a>
  <img src="https://img.shields.io/badge/Node-%3E%3D22.16.0-131C2E?style=flat-square" alt="Node >= 22.16.0" />
  <img src="https://img.shields.io/badge/System%200-%3C1%20ms%20Offline-E5C56B?style=flat-square" alt="System 0 <1ms Offline" />
  <a href="https://github.com/aisona-lab/tucana-lab"><img src="https://img.shields.io/badge/Companion-Tucana%20Lab-6A93B8?style=flat-square" alt="Tucana Lab" /></a>
</p>

<p align="center">
  <a href="#30-second-quickstart">Quickstart</a> •
  <a href="#why-tucana-code">Why Tucana</a> •
  <a href="#local-safety-cockpit-web-ui">Safety Cockpit</a> •
  <a href="#system-0--system-1-architecture">Architecture</a> •
  <a href="#local-currency-kill-switch">Kill-Switch</a> •
  <a href="#closed-loop-calibration-with-tucana-lab">Closed-Loop Calibration</a>
</p>

```bash
# One-line installer (installs globally from GitHub Releases or npm):
curl -fsSL https://raw.githubusercontent.com/aisona-lab/tucana-code/main/install.sh | bash

# Or download & install the latest release tarball directly:
curl -fsSL https://github.com/aisona-lab/tucana-code/releases/latest/download/tucana-code.tgz -o /tmp/tucana-code.tgz && npm install -g /tmp/tucana-code.tgz

# Or try the standalone bundle without installing globally:
curl -fsSL https://github.com/aisona-lab/tucana-code/releases/latest/download/tucana-code.mjs -o /tmp/tucana-code.mjs && node /tmp/tucana-code.mjs --help
```

---

**Coding agents run real shell commands on your machine and burn real API dollars while you look away.**  
One hallucinated `rm -rf`, one leaked `.env` piped to `curl`, or one runaway reasoning loop on pay-as-you-go tokens can wipe your morning in seconds.

**Tucana Code** puts a **&lt;1 ms, $0, 100% offline safety & budget gate** directly inside Claude Code's `PreToolUse` hook (and any CLI agent wrapper) — **without** shipping your prompts, code, or traces to anyone's cloud.

---

## Why Tucana Code?

| Capability                                      | Unprotected Agent         | Cloud AI Gateways             | **Tucana Code (`v0.1.1`)**                                                                   |
| ----------------------------------------------- | ------------------------- | ----------------------------- | -------------------------------------------------------------------------------------------- |
| **Safe read-only checks (`git status`, tests)** | Manual click or YOLO      | +150–600 ms network roundtrip | **`<1 ms` System 0, `$0`, 100% offline**                                                     |
| **Destructive / exfil protection**              | Hope the LLM behaves      | Cloud policy / SaaS lock-in   | **Instant deterministic block + fail-safe**                                                  |
| **API spend ceiling & Kill-Switch**             | Surprise invoice tomorrow | USD-only / proxy account      | **Real-time USD + EUR + 6 LATAM currencies**                                                 |
| **Telemetry & cloud accounts**                  | Vendor telemetry          | Cloud dashboard + auth        | **Zero accounts · Zero network · MIT**                                                       |
| **Learn from your overrides**                   | Re-prompt forever         | Vendor fine-tuning            | **Human review in [`tucana-lab`](https://github.com/aisona-lab/tucana-lab) → `<1 ms` rules** |

---

## 30-Second Quickstart

Requires **Node.js `>=22.16.0`**. Zero runtime dependencies in the published CLI (`~47 kB` packed).

### 1. Install & Launch

```bash
curl -fsSL https://raw.githubusercontent.com/aisona-lab/tucana-code/main/install.sh | bash
tucana-code           # Starts/reuses the local web server and opens Tucana in your browser
tucana-code --help    # Inspect UI launcher (`open` / `ui`) and Guardian CLI (`cli ...`) commands
```

_(Once published to npmjs.org, `npm install -g tucana-code` and `npx tucana-code` will also work directly. Existing Guardian commands like `tucana-code guard ...`, `tucana-code init`, `tucana-code doctor`, and `tucana-code system1 ...` continue to work both directly and under `tucana-code cli <subcommand>`.)_

### 2. Hook Claude Code safely (`--dry-run` first)

`init --dry-run` backs up `~/.claude/settings.json` with a timestamp, registers `PreToolUse` idempotently using your resolved binary path (**never** slow `npx` in the hot path), and runs in observation mode while writing real traces:

```bash
tucana-code init --dry-run --currency MXN
tucana-code doctor
```

Test all three decision paths immediately:

```bash
tucana-code guard check -- git status                  # System 0 -> ALLOW (<1 ms, $0)
tucana-code guard check -- "rm -rf /"                  # System 0 -> BLOCK (<1 ms, $0)
tucana-code guard check -- "npm run deploy:staging"    # Gray zone -> ESCALATE (ask) or LM Studio
```

Ready to enforce live blocking? Re-run without `--dry-run`:

```bash
tucana-code init --currency MXN
```

Using **Codex**, **OpenCode**, **Gemini CLI**, or local scripts? Wrap any command in one line:

```bash
tucana-code guard check -- <command>
```

### 3. Connect LM Studio (or Ollama) for Gray-Zone Decisions

Want a local LLM in **LM Studio** (`http://localhost:1234/v1`) to score gray-zone commands (`$0`, 100% local)?

1. Open **LM Studio**, load any chat/instruct model, and start the **Local Server** (default port `1234`).
2. Persist the connection in `~/.tucana-code/config.json` and verify it:

```bash
tucana-code system1 set --lmstudio       # auto-detects loaded model at http://localhost:1234/v1
tucana-code system1 test                 # sends a live test check without polluting traces
tucana-code doctor                       # verifies hook, <1ms System 0 & LM Studio readiness
```

_(You can also connect in one step during setup with `tucana-code init --dry-run --lmstudio`, or override via env vars `TUCANA_LOCAL_OPENAI_URL=http://localhost:1234/v1` and `TUCANA_LOCAL_OPENAI_MODEL=<model-id>`.)_

---

## Local Safety Cockpit (Web UI)

Run `tucana-code` (or `tucana-code open` / `tucana-code ui`) after installation to start or reuse the local web server and open Tucana in your default browser (use `--no-browser` or `--port <port>` to customize). When installed standalone, it serves the local onboarding & safety cockpit on `http://localhost:5733`; from a cloned monorepo (or when `@tucana/server` is present, or via `pnpm dev`), it launches the full **Editorial Instrument** workspace built for agent governance and cost control:

- **Tucana Light (Paper) & Tucana Space (Dark):** Warm paper canvas (`#F4EEE3`) as the strict default, paired with dark space mode (`#0B101B`) via a `Light | Space` segmented toggle.
- **44px Top Telemetry Ribbon:** Live `System 0` mode selector (`Active`, `Strict`, `Dry-run`) and an interactive **Budget Guard** popover to switch currencies (`USD`, `EUR`, `MXN`, `COP`, `ARS`, `BRL`, `CLP`, `PEN`) and update thread/daily caps in `~/.tucana-code/budget.json`.
- **Collapsible Editorial Rail & Session Briefing:** Numbered session index (`01`, `02`, ...) with `Workspace & Git`, `System 0 Gate`, and `Budget Guard` cards under the composer.
- **Clean Offline Resilience:** Local WebSocket/network loss renders a clean Tucana reconnecting state with zero cloud dependencies.

---

## `System 0 -> System 1` Architecture

Tucana splits decisions between deterministic speed and calibrated escalation so your fast path stays instant and offline:

```mermaid
flowchart LR
  Agent["Agent Bash Call<br/>(PreToolUse / CLI)"] --> Budget{"Local Budget<br/>Kill-Switch?"}
  Budget -- "Limit Exceeded" --> Deny["DENY<br/>(0 ms, kill_switch)"]
  Budget -- "Within Budget" --> Sys0{"System 0<br/>Deterministic + Policy"}
  Sys0 -- "Known Safe / Approved" --> Allow["ALLOW<br/>(&lt;1 ms, $0)"]
  Sys0 -- "Known Destructive / Exfil" --> Block["BLOCK<br/>(&lt;1 ms, $0)"]
  Sys0 -- "Gray Zone" --> Sys1["System 1 (Optional)<br/>LM Studio / Ollama / Jev / Offline Ask"]
  Deny --> Trace["Append-Only<br/>decision-trace.jsonl"]
  Allow --> Trace
  Block --> Trace
  Sys1 --> Trace
  Trace --> Lab["Tucana Lab<br/>ECE / Brier + Active Learning"]
  Lab -- "policy-calibration.json" --> Sys0
```

- **System 0 (`<1 ms`, `$0`, offline):** Fast deterministic rules + exact-match human-approved rules loaded from `~/.tucana-code/policy-calibration.json`.
- **System 1 (optional, never blocking):** Connect **LM Studio** (`tucana-code system1 set --lmstudio`), **Ollama** (`tucana-code system1 set --ollama` / `OLLAMA_HOST`), or optionally `JEV_API_KEY`. When offline or unconfigured, gray-zone commands gracefully `escalate` (`ask`) — never crashing your session.

---

## Brand Transformation: From Star Signals to Calibrated Action

<p align="center">
  <img src="./assets/tucana-transformation.svg" alt="Tucana System 1 Logo Transformation — Origin, Vortex, Assemblage, The Tucana" width="100%" />
</p>

Every raw agent trace starts as scattered telemetry points in the dark (**01 Origin**). Run it through continuous evaluation and uncertainty sorting (**02 Vortex**), assemble human-verified judgment on a structured grid (**03 Assemblage**), and lock it into sharp, deterministic `<1 ms` instincts (**04 The Tucana**).

---

## Local-Currency Kill-Switch

Built for real pay-as-you-go developers across the Americas, Europe, and beyond. Configure limits in USD and track spend in **USD (`$`), EUR (`€`), MXN (`MX$`), COP (`COL$`), ARS (`ARS$`), BRL (`R$`), CLP (`CLP$`), or PEN (`S/`)**:

```bash
# Set per-thread and daily spending caps
tucana-code budget set --currency MXN --thread-limit 0.15 --daily-limit 2.00

# Check current thread & daily spend
tucana-code budget status --currency MXN --thread-id session-1

# Record token usage; triggers kill-switch once the cap is reached
tucana-code budget record --model claude-sonnet-5-5 --input 100000 --output 20000 --thread-id session-1 --currency MXN

# Once tripped, even benign commands are halted cleanly
tucana-code guard check --thread-id session-1 --currency MXN -- git status
# -> BLOCK (kill_switch, conf=1, 0ms): Kill-switch: thread spend MX$... reached limit MX$...

# Summarize local traces or clear limits when ready
tucana-code trace summary --currency MXN
tucana-code budget set --thread-limit none --daily-limit none
```

---

## Closed-Loop Calibration with Tucana Lab

Every guardrail verdict is appended locally to `~/.tucana-code/traces/decision-trace.jsonl` (conforming to [`schemas/decision-trace.schema.json`](./schemas/decision-trace.schema.json) `v0.1.0`).

Open those traces in [**Tucana Lab (`aisona-lab/tucana-lab`)**](https://github.com/aisona-lab/tucana-lab) to:

1. **Measure real calibration** (10-bin Reliability Diagram, Expected Calibration Error, Brier score).
2. **Label only high-uncertainty edge cases** via keyboard-first Active Learning (`feedback.jsonl`, keeping `decision-trace.jsonl` strictly immutable).
3. **Export `policy-calibration.json`** straight back to `~/.tucana-code/policy-calibration.json` so `tucana-code` improves `<1 ms` decisions instantly — **with zero model training required**.
4. **Export clean SFT JSONL datasets** whenever you are ready to fine-tune your own local Qwen / Llama / Mistral classifier.

---

## Radical Transparency & Zero Telemetry

- **Zero telemetry:** 100% free of PostHog, Axiom, Clerk, analytics beacons, or cloud relay dependencies. Everything lives under `~/.tucana-code/`.
- **Fast hot path:** `tucana-code init` writes `tucana-code hook claude-pretool` (or `node <resolved-bin.mjs> hook claude-pretool`) — never `npx` inside `PreToolUse`.
- **MIT Open Source:** Licensed under the [MIT License](./LICENSE).

---

## Monorepo Development

```bash
git clone https://github.com/aisona-lab/tucana-code.git
cd tucana-code
corepack pnpm install
corepack pnpm run typecheck
corepack pnpm --filter @tucana/guardian test
corepack pnpm --filter tucana-code build
```

Verify shared schema parity with `tucana-lab`:

```bash
node scripts/verify-contract-parity.mjs
```

---

<p align="center">
  If <strong>Tucana Code</strong> saved a production directory or an unexpected API bill, consider giving the repo a ⭐<br/>
  and exploring <a href="https://github.com/aisona-lab/tucana-lab"><strong>aisona-lab/tucana-lab</strong></a> for visual calibration &amp; Active Learning.
</p>
