# tucana-code

> **The local-first safety shield, loop guard, subscription savings tracker & spend cap for Antigravity App, Claude, Codex, Gemini & Grok.**
> Zero runtime dependencies. Offline-first (`<1 ms`, `$0`). Zero telemetry.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

## 1. Install & Open Control Tower (`<50 ms`)

Requires Node.js `>=22.16.0`.

```bash
# One-line installer (GitHub Releases or npm)
curl -fsSL https://raw.githubusercontent.com/aisona-lab/tucana-code/main/install.sh | bash

# Open the 1-click Control Tower UI on http://127.0.0.1:5733
tucana-code

# Show everyday & advanced commands
tucana-code --help
```

## 2. Everyday CLI (`init`, `status`, `run`, `pause`, `resume`)

```bash
# 1-command smart setup (auto-detects local currency, Antigravity/Claude/Codex/Gemini hooks & local AI)
tucana-code init
tucana-code init --antigravity --subscription --monthly-local 20   # Antigravity App + Subscription Token Savings Mode

# Inspect live shield mode, local-currency spend meter & Big 4 agent hooks
tucana-code status

# Guard and execute an individual shell command (e.g., for Grok or shell steps)
tucana-code run -- git status
tucana-code run -- "rm -rf /"    # Blocked immediately in <1 ms (exit 2)

# Pause blocking (observe only) or resume active protection across config & hooks
tucana-code pause
tucana-code resume

# Check hooks, <1ms latency, local AI & trace files
tucana-code doctor
```

Connect **LM Studio**, **Ollama**, **MLX**, or **xAI Grok (BYOK)** anytime:

```bash
tucana-code system1 set --lmstudio
tucana-code system1 set --ollama
tucana-code system1 set --xai --model grok-code-fast-1   # reads XAI_API_KEY from env
tucana-code system1 test
```

## 3. Budget & Kill-Switch (USD, EUR + LATAM Currencies)

Supported currencies: `USD` (`$`), `EUR` (`€`), `MXN` (`MX$`), `COP` (`COL$`), `ARS` (`ARS$`), `BRL` (`R$`), `CLP` (`CLP$`), `PEN` (`S/`).

```bash
# Configure thread and daily limits (amounts passed in USD; displayed in local currency)
tucana-code budget set --currency MXN --thread-limit 0.15 --daily-limit 2.00

# Inspect current spend & kill-switch state
tucana-code budget status --currency MXN --thread-id session-1

# Record model usage against a thread
tucana-code budget record --model claude-sonnet-5-5 --input 10000 --output 2000 --thread-id session-1 --currency MXN

# Clear limits
tucana-code budget set --thread-limit none --daily-limit none
```

Once a thread or daily limit is crossed, `guard check` and `hook claude-pretool` immediately return `block` / `deny` with the formatted local-currency reason.

## 4. Trace & `tucana-lab` Calibration

Every decision is written locally to `~/.tucana-code/traces/decision-trace.jsonl` (override with `TUCANA_TRACE_FILE` or `--trace-file`):

```bash
tucana-code trace summary --currency MXN
```

Validate, review, measure ECE/Brier calibration, and export SFT JSONL datasets locally with [`tucana-lab`](https://github.com/aisona-lab/tucana-lab) ([`tucana-code`](https://github.com/aisona-lab/tucana-code)):

```bash
python3 /path/to/tucana-lab/python/tucana_lab_worker/cli.py validate-traces ~/.tucana-code/traces/decision-trace.jsonl
python3 /path/to/tucana-lab/python/tucana_lab_worker/cli.py calibration-metrics ~/.tucana-code/traces/decision-trace.jsonl --bins 10
python3 /path/to/tucana-lab/python/tucana_lab_worker/cli.py reliability-bins ~/.tucana-code/traces/decision-trace.jsonl --bins 10
python3 /path/to/tucana-lab/python/tucana_lab_worker/cli.py export-finetune ~/.tucana-code/traces/decision-trace.jsonl --only-reviewed --out finetune.jsonl
```
