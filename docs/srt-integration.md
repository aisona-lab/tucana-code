# Defense in Depth: Anthropic `srt` (`@anthropic-ai/sandbox-runtime`) + Tucana Code

Running autonomous coding agents safely requires two distinct boundaries:

1. **OS / Kernel Isolation (`srt`):** Enforces *what files and network domains a subprocess can touch* at the operating-system level (macOS Seatbelt / Linux `bubblewrap`).
2. **Cross-Agent Autonomy Layer (Tucana Code):** Enforces *whether an action should run at all* before execution — across **Antigravity App**, **Claude Code**, **Codex CLI**, **Gemini CLI**, and **xAI Grok / Shell** — with `<1 ms` System 0 rules, Read/Edit/Write sensitive-path guards, Loop Guard, multi-currency spend caps, tamper-evident SHA-256 audit receipts, and the Headless Asymmetric Safety Ratchet.

Neither layer replaces the other. Combining them gives defense-in-depth without slowing down normal local development.

---

## Why Pair `srt` with Tucana Code

| Responsibility | Anthropic `srt` | Tucana Code |
| :--- | :---: | :---: |
| Kernel-enforced filesystem write/read boundaries for Bash subprocesses | ✅ | — (companion `tucana-code sandbox` uses Seatbelt/`bwrap` for explicit `sandbox run`) |
| Domain-allowlisted outbound network proxy for sandboxed commands | ✅ | — |
| `<1 ms` semantic pre-execution command gate (`allow` / `block` / `uncertain`) | — | ✅ (`System 0`) |
| Cross-agent `PreToolUse` sensitive-path file-write guard (`.env*`, `~/.ssh/*`, `*hooks.json`, `*settings.json`) | — | ✅ |
| Multi-turn Loop Breaker (`>=3x` retries, `repeated_error_signature`, `A -> B -> A -> B` oscillation) | — | ✅ |
| Multi-currency Spend Caps & Kill-Switch (`USD`, `EUR`, LATAM) + Subscription Cache Telemetry | — | ✅ |
| Tamper-evident SHA-256 `decision-trace.jsonl` + separated `feedback.jsonl` | — | ✅ |
| Per-repo 3-approval Headless Asymmetric Safety Ratchet & 5-category blocklist | — | ✅ |
| Unified across Antigravity, Claude Code, Codex CLI, Gemini CLI & Grok | — | ✅ |

---

## Step 1: Install Both Tools

Requires **Node.js `>=22.16.0`**.

```bash
# 1. Install Anthropic Sandbox Runtime (`srt`)
npm install -g @anthropic-ai/sandbox-runtime
srt --version

# 2. Install Tucana Code and initialize local hooks (Offline $0 default)
npm install -g tucana-code
tucana-code init --auto
```

> **Platform Note:** On macOS (`darwin/arm64`), both `srt` and `tucana-code sandbox` rely on Apple Seatbelt (`sandbox-exec`). On Linux, `srt` and `tucana-code sandbox` use `bubblewrap` (`bwrap`); note that Linux `bwrap` execution has not been tested on macOS ARM64, and native Windows/WSL2 CI is pending.

---

## Step 2: Keep `~/.tucana-code` Writable in `srt` Settings

`srt` blocks filesystem writes **by default** (`allowWrite` is an allowlist) and enforces `denyWrite` strictly ahead of `allowWrite`.

When `srt` wraps an agent session directly (e.g. `srt claude ...` or `srt codex ...`) — or whenever a hook or wrapped `tucana-code` command runs inside `srt` — Tucana Code must be able to write its local traces, feedback, session state, budgets, and per-repo policy files under `~/.tucana-code` (or `$TUCANA_HOME`).

Create or update `~/.srt-settings.json` (or pass `--settings ./srt-settings.json` per repository):

```json
{
  "network": {
    "allowedDomains": [
      "github.com",
      "registry.npmjs.org"
    ],
    "deniedDomains": []
  },
  "filesystem": {
    "denyRead": [
      "~/.ssh",
      "~/.aws",
      "~/.gnupg"
    ],
    "allowWrite": [
      ".",
      "/tmp",
      "~/.tucana-code"
    ],
    "denyWrite": [
      ".env",
      ".env.*",
      "*.pem",
      "*.key"
    ]
  }
}
```

### Security Rules for `srt-settings.json`

1. **Keep `~/.tucana-code` in `allowWrite` only when agents invoke Tucana from inside `srt`:** This lets hooks append cleanly to `~/.tucana-code/traces/decision-trace.jsonl`, `~/.tucana-code/traces/feedback.jsonl`, `~/.tucana-code/session-state.json`, and `~/.tucana-code/policies/`.
2. **Never add agent hook configs to `allowWrite`:** Keep `~/.claude`, `~/.codex`, `~/.gemini/settings.json`, and `~/.gemini/config/hooks.json` **outside** `allowWrite` so a sandboxed subprocess cannot disable or alter Tucana hooks.
3. **Keep `.env*`, `~/.ssh`, and `~/.aws` denied:** Both `srt` (`denyRead`/`denyWrite`) and Tucana Code (`system0` + `sensitive_path_guard`) independently protect credentials and private keys.
4. **Offline System 0 requires zero network:** With Tucana Code's recommended **Offline ($0)** default, `srt` does not need any extra outbound domain allowances for Tucana itself (and `export TUCANA_NO_UPDATE_CHECK=1` disables optional GitHub release checks).

---

## Step 3: Two Recommended Execution Patterns

### Pattern A: Tucana Hooks Outside `srt` + Shell Commands Inside `srt` (Strictest)

If your agent runs normally on the host (with Tucana's native `PreToolUse` / `PostToolUse` / `Stop` hooks protecting every shell and file-write tool call), wrap individual high-risk shell commands or scripts with `srt` via `tucana-code run`:

```bash
# Tucana evaluates System 0/1 & budget caps first, records a SHA-256 trace,
# and then executes the command inside Anthropic's OS sandbox:
tucana-code run -- srt -c "npm test && npm run build"

# Inspect sandbox rejections or write violations with --debug:
tucana-code run -- srt --debug --settings ./srt-settings.json -c "npm test"
```

Under Pattern A, `~/.tucana-code` does **not** even need to be writable by the inner `srt` child process because Tucana Code runs outside `srt` before spawning `srt`.

### Pattern B: Wrapping an Entire Agent CLI Session Inside `srt`

To constrain an entire CLI agent session (plus its child processes) under `srt` while keeping Tucana's native hooks, Loop Guard, and SHA-256 audit ledger active:

```bash
# Ensure ~/.tucana-code is in filesystem.allowWrite in ~/.srt-settings.json, then launch:
TUCANA_NO_UPDATE_CHECK=1 srt claude
# or
TUCANA_NO_UPDATE_CHECK=1 srt codex
```

If you also use a local System 1 judge (`Ollama`, `LM Studio`, or Apple Silicon `MLX`) from inside `srt`, either keep Tucana in **Offline ($0)** mode (`tucana-code system1 set --off`) or verify your `srt` version/OS permits loopback connections to your local inference port.

---

## Step 4: Verify End-to-End Integrity

Run Tucana Code's offline diagnostics and ledger verifier after configuring `srt`:

```bash
# 1. Verify native hooks, GUI-safe absolute node/cli paths, System 0 <1 ms latency & trace writability
tucana-code doctor

# 2. Verify tamper-evident SHA-256 hash chain across decision-trace.jsonl
tucana-code trace verify

# 3. Inspect active per-repo safety ratchet policy, shadow mode & pending threshold status
tucana-code policy status
```

Quick functional smoke check:

```bash
# Safe command: System 0 allows in <1 ms, srt executes inside workspace
tucana-code run -- srt -c "git status"

# Hard-blocked destructive command: blocked by System 0 in <1 ms before srt even spawns (exit 2)
tucana-code run -- "rm -rf /"
```

Re-run `tucana-code trace verify` afterwards to confirm both decisions were appended cleanly to the SHA-256 hash chain.

---

## Enterprise Shadow Rollout Tip

When onboarding a new team repository with `srt` + Tucana Code, enable Enterprise shadow calibration first so you can inspect candidate ratchet promotions in `policy-calibration.shadow.json` before activating them:

```bash
tucana-code policy calibrate --shadow
tucana-code policy status --json
```

See [`SECURITY.md`](../SECURITY.md) for the full threat model, 5-category non-promotion blocklist, and platform support matrix.
