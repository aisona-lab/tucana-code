# tucana-code

> **The local-first safety & cost layer for Claude Code, Codex, and OpenCode.**
> Zero runtime dependencies. Offline-first (`<1 ms`, `$0`). Zero telemetry.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

## 1. Install & Launch

Requires Node.js `>=22.16.0`.

```bash
# One-line installer (GitHub Releases or npm)
curl -fsSL https://raw.githubusercontent.com/aisona-lab/tucana-code/main/install.sh | bash

# Or download the GitHub Release tarball directly and install globally
curl -fsSL https://github.com/aisona-lab/tucana-code/releases/latest/download/tucana-code.tgz -o /tmp/tucana-code.tgz
npm install -g /tmp/tucana-code.tgz

# Launch Tucana Code in your default browser (starts/reuses the local web server on http://localhost:5733)
tucana-code

# Explicit UI launcher aliases & options
tucana-code open --port 5733 --no-browser
tucana-code ui

# Show launcher + Guardian commands (all Guardian commands work directly or under `tucana-code cli ...`)
tucana-code --help
tucana-code cli --help
```

## 2. Quick Setup (`init`, `system1`, `--dry-run`, `doctor`)

Configure Claude Code (`~/.claude/settings.json`, creating a timestamped backup first) and inspect local readiness:

```bash
# Observe first without blocking commands (dry-run mode)
tucana-code init --dry-run --currency MXN

# Or include LM Studio (http://localhost:1234/v1) in one step
tucana-code init --dry-run --currency MXN --lmstudio

# Or enable active PreToolUse guard enforcement
tucana-code init --currency MXN

# Verify hook configuration, <1ms System 0 latency, LM Studio, budgets/policy, and trace writability
tucana-code doctor
```

Connect or test **LM Studio** (`http://localhost:1234/v1`) or **Ollama** anytime:

```bash
tucana-code system1 set --lmstudio       # saves endpoint + auto-detects loaded model
tucana-code system1 test                 # runs a live System 1 evaluation check
tucana-code system1 status               # inspects active System 1 backend
```

1-line wrappers for **Codex**, **OpenCode**, **Gemini CLI**, and **local models**:

```bash
tucana-code guard check -- <cmd>
tucana-code guard check --dry-run -- <cmd>
```

Test deterministic System 0 command evaluation:

```bash
tucana-code guard check -- git status
tucana-code guard check -- "rm -rf /"
```

Or add manually to `.claude/settings.json` (project or `~/.claude/settings.json`):

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          {
            "type": "command",
            "command": "tucana-code hook claude-pretool"
          }
        ]
      }
    ]
  }
}
```

> **Note:** Never put `npx` inside `PreToolUse` (it adds ~400 ms–2 s and npm lookups per tool call). Run `tucana-code init` (or `node <abs-path-to-bin.mjs> init`) to auto-register `tucana-code` or the resolved `node <path-to-bin.mjs>` command.

Gray-zone commands escalate (`ask`) offline by default, or score via **LM Studio** (`tucana-code system1 set --lmstudio` / `TUCANA_LOCAL_OPENAI_URL=http://localhost:1234/v1`), **Ollama** (`tucana-code system1 set --ollama` / `OLLAMA_HOST`), or TypeSafe Jev (`JEV_API_KEY`).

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
