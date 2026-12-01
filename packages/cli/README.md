# tucana-code

> **The local-first safety & cost layer for Claude Code, Codex, and OpenCode.**
> Zero runtime dependencies. Offline-first (`<1 ms`, `$0`). Zero telemetry.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

## 1. Install (`npx` or global)

Requires Node.js `>=22.16.0`.

```bash
# Run directly with zero install
npx tucana-code --help

# Or install globally to get the `tucana-code` command
npm install -g tucana-code
tucana-code --help
```

## 2. Quick Setup (`init`, `--dry-run`, `doctor`)

Configure Claude Code (`~/.claude/settings.json`, creating a timestamped backup first) and inspect local readiness:

```bash
# Observe first without blocking commands (dry-run mode)
npx tucana-code init --dry-run --currency MXN

# Or enable active PreToolUse guard enforcement
npx tucana-code init --currency MXN

# Verify hook configuration, <1ms System 0 latency, budgets/policy, and trace writability
npx tucana-code doctor
```

1-line wrappers for **Codex**, **OpenCode**, **Gemini CLI**, and **local models**:

```bash
tucana-code guard check -- <cmd>
tucana-code guard check --dry-run -- <cmd>
```

Test deterministic System 0 command evaluation:

```bash
npx tucana-code guard check -- git status
npx tucana-code guard check -- rm -rf /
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

Gray-zone commands escalate (`ask`) offline by default, or optionally score via local `kev` / Ollama (`TUCANA_KEV_URL` / `OLLAMA_HOST`) or TypeSafe Jev (`JEV_API_KEY`).

## 3. Budget & Kill-Switch (LATAM Currencies + USD)

Supported currencies: `USD` (`$`), `MXN` (`MX$`), `COP` (`COL$`), `ARS` (`ARS$`), `BRL` (`R$`), `CLP` (`CLP$`), `PEN` (`S/`).

```bash
# Configure thread and daily limits (amounts passed in USD; displayed in local currency)
npx tucana-code budget set --currency MXN --thread-limit 0.15 --daily-limit 2.00

# Inspect current spend & kill-switch state
npx tucana-code budget status --currency MXN --thread-id session-1

# Record model usage against a thread
npx tucana-code budget record --model claude-sonnet-5-5 --input 10000 --output 2000 --thread-id session-1 --currency MXN

# Clear limits
npx tucana-code budget set --thread-limit none --daily-limit none
```

Once a thread or daily limit is crossed, `guard check` and `hook claude-pretool` immediately return `block` / `deny` with the formatted local-currency reason.

## 4. Trace & `tucana-lab` Calibration

Every decision is written locally to `~/.tucana-code/traces/decision-trace.jsonl` (override with `TUCANA_TRACE_FILE` or `--trace-file`):

```bash
npx tucana-code trace summary --currency MXN
```

Validate, review, measure ECE/Brier calibration, and export SFT JSONL datasets locally with [`tucana-lab`](https://github.com/aisona-lab/tucana-lab) ([`tucana-code`](https://github.com/aisona-lab/tucana-code)):

```bash
python3 /path/to/tucana-lab/python/tucana_lab_worker/cli.py validate-traces ~/.tucana-code/traces/decision-trace.jsonl
python3 /path/to/tucana-lab/python/tucana_lab_worker/cli.py calibration-metrics ~/.tucana-code/traces/decision-trace.jsonl --bins 10
python3 /path/to/tucana-lab/python/tucana_lab_worker/cli.py reliability-bins ~/.tucana-code/traces/decision-trace.jsonl --bins 10
python3 /path/to/tucana-lab/python/tucana_lab_worker/cli.py export-finetune ~/.tucana-code/traces/decision-trace.jsonl --only-reviewed --out finetune.jsonl
```
