# tucana-code

> **Stop babysitting your coding agents.**
> The local-first control plane that auto-approves safe commands in `<1 ms`, blocks destructive actions, and logs every decision to a SHA-256 audit trail — for Antigravity App, Claude Code, Codex CLI, Gemini CLI & Grok.
> Zero runtime dependencies. Offline-first (`<1 ms`, `$0`). Zero telemetry.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

## 1. Install & Open Control Tower (`<50 ms`)

Requires **Node.js `>=22.16.0`**.

```bash
npm install -g tucana-code
tucana-code init --auto     # Auto-detects currency, GUI-safe hooks & local AI
tucana-code                 # Opens local Control Tower on http://127.0.0.1:5733 (EN/ES, Light/Space)
```

> **IDE / Agent Mode:** After `tucana-code init`, switch your IDE or agent from manual review (**Request Review**) to **Auto / Turbo** mode so Tucana governs shell executions without duplicate manual IDE prompts.

Alternate shell installer:

```bash
curl -fsSL https://raw.githubusercontent.com/aisona-lab/tucana-code/main/install.sh | bash
tucana-code --help
```

## 2. Everyday CLI (`init`, `status`, `run`, `pause`, `resume`)

```bash
# Protect Antigravity App (~/.gemini/config/hooks.json) + track Subscription Mode savings
tucana-code init --antigravity --subscription --monthly-local 20

# Or auto-detect local currency, installed agent hooks (Claude/Codex/Gemini) & local AI
tucana-code init

# Inspect live shield mode, subscription savings, spend meter & connected agents
tucana-code status

# Guard and execute an individual shell command (ideal for Grok or manual shell steps)
tucana-code run -- git status
tucana-code run -- "rm -rf /"    # Blocked immediately in <1 ms (exit 2)

# Pause blocking (observe only) or resume active protection across config & hooks
tucana-code pause
tucana-code resume

# Check hooks, <1ms latency, local AI & trace files
tucana-code doctor
```

Connect **`Tucana Zeta`** (`LM Studio`, `Ollama`, `MLX`) or `xAI Grok (BYOK)` anytime:

```bash
tucana-code system1 set --lmstudio
tucana-code system1 set --ollama
tucana-code system1 set --mlx --lora-adapter tucana-zeta
tucana-code system1 set --xai --model grok-code-fast-1   # reads XAI_API_KEY from env only
tucana-code system1 test
```

## 3. Subscription Mode & Multi-Currency Caps (`USD`, `EUR` + LATAM)

Supported currencies: `USD` (`$`), `EUR` (`€`), `MXN` (`MX$`), `COP` (`COL$`), `ARS` (`ARS$`), `BRL` (`R$`), `CLP` (`CLP$`), `PEN` (`S/`).

```bash
# Enable Subscription Mode showcase (tracks System 0 checks, blocks, loop cuts & API value avoided)
tucana-code budget set --billing-mode subscription --currency EUR --subscription-monthly-local 20

# Or enforce pay-as-you-go thread & daily limits (displayed in local currency)
tucana-code budget set --currency MXN --daily-limit-local 100 --thread-limit-local 25

# Inspect current spend & kill-switch state
tucana-code budget status --currency MXN --thread-id session-1

# Clear API limits
tucana-code budget set --thread-limit none --daily-limit none
```

Once a thread or daily limit is crossed, `guard check` and agent hooks immediately return `block` / `deny` with the formatted local-currency reason.

## 4. Tamper-Evident Traces & `tucana-lab` Calibration

Every decision is hash-chained (`metadata.prev_sha256` / `metadata.entry_sha256`) and appended locally (`O_APPEND` under an atomic `.lock` guard) to `~/.tucana-code/traces/decision-trace.jsonl` (override with `TUCANA_TRACE_FILE` or `--trace-file`), while human approvals/overrides write strictly to sibling `feedback.jsonl`:

```bash
tucana-code trace verify
tucana-code trace summary --currency EUR
tucana-code trace telemetry
```

Validate locally with Python stdlib or calibrate/export SFT datasets with [`tucana-lab`](https://github.com/aisona-lab/tucana-lab):

```bash
python3 scripts/tucana_trace_worker.py validate \
  --traces ~/.tucana-code/traces/decision-trace.jsonl \
  --feedback ~/.tucana-code/traces/feedback.jsonl
```
