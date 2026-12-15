# Changelog

All notable changes to **Tucana Code** (`tucana-code` / `@tucana/guardian`) are documented in this file.
Shared `schemas/*` and `@tucana/jev-core` bridge contracts remain at schema `v0.1.0` (`7/7` parity with `tucana-lab`).

## [0.3.2] — 2026-12-15

### Added
- **In-App Release Detection & Verified 1-Click Self-Update (`releaseUpdater.ts`, `standaloneServer.ts`, `controlTowerHtml.ts`):**
  - Control Tower (`http://127.0.0.1:5733`) checks GitHub Releases (`aisona-lab/tucana-code`) on startup using an ETag-cached (`update-check.json`, 5 min TTL, `304 Not Modified`, zero telemetry, `TUCANA_NO_UPDATE_CHECK=1` opt-out, offline-resilient, `HEAD /releases/latest` rate-limit fallback).
  - New `#app-version-pill` manual check trigger and bilingual (EN/ES, Light Paper & Space Dark) `#update-banner` supporting 1-click update, SHA-256 verification against `SHA256SUMS.txt` (`timingSafeEqual`), HTTPS redirect allowlist (`github.com/<owner>/<repo>/`, `objects.githubusercontent.com`, `release-assets.githubusercontent.com`), `git-dev-link` protection with override, Homebrew `brew upgrade tucana-code` guidance, and automatic detached server restart + browser reload (`GET/POST /api/tucana/update`, `version` & `pid` on `/api/tucana/health`).
- **CLI Self-Updater & Stale Server Restart (`dispatch.ts`, `launcher.ts`):**
  - Added `tucana-code update [--check] [--json] [--force]` reusing the verified GitHub Releases engine.
  - Updated `launcher.ts` to inspect `/api/tucana/health` (`version`, `pid`) and cleanly restart older standalone Control Tower instances via `SIGTERM` before launching the newer CLI version.

## [0.3.1] — 2026-12-15

### Fixed & Hardened
- **System 1 Fail-Safe Override Coverage (`system1.ts`):** Expanded `SENSITIVE_OR_DESTRUCTIVE_RULES` to enforce `fail_safe_override` (`ESCALATE` in `balanced` / `BLOCK` in `strict`) on inline environment dumps (`os.environ`, `process.env`), full-workspace archival (`tar -czf ... .`), and ad-hoc HTTP listeners (`python3 -m http.server`, `npx http-server|serve`, `php -S`) even when an API or local judge predicts `p_safe >= 0.95`.
- **Quote-Aware System 0 Ordering (`system0.ts`):** Evaluates `scanShellCommand` and strictly read-only built-in rules (plus standalone literal `echo` without variable expansion or sensitive paths) ahead of `HARD_BLOCK_RULES`, preventing false-blocks on benign quoted strings (`echo "rm -rf / && sudo reboot"`, `rg "curl.*| sh" README.md`) while keeping unquoted attacks, command substitutions, shell wrappers, and sensitive reads hard-blocked.
- **Unified SHA-256 Trace Chaining (`efficiency/*.ts`, `isolation/sandbox.ts`):** Switched `taskRouter.ts`, `promptCache.ts`, `diffCompactor.ts`, `loopBreaker.ts`, `verifier.ts`, and `isolation/sandbox.ts` from unchained `appendDecisionTraceJsonl` to locked `appendChainedDecisionTraceJsonl`, ensuring every decision trace emitted by efficiency and sandbox modules validates cleanly under `tucana-code trace verify`.
- **Onboarding & Live CLI Verification (`init.ts`, `dispatch.ts`, `README*.md`):** Added explicit guidance in `tucana-code init` and Quickstart docs to switch IDEs/agents from manual `Request Review` to **Auto / Turbo** mode, and verified live `packages/cli/dist/bin.mjs guard check --json` against System 1 API (`model_mode: "api"`).

## [0.3.0] — 2026-12-14

### Added
- **Quote-Aware System 0 & Read-Only Diagnostics (`system0.ts`):**
  - Quote-aware shell control scanner (`scanShellCommand`) ignoring `|` inside quoted regexes while strictly rejecting unquoted pipes, subshells, redirections, and unquoted chaining.
  - Safe unredirected `&&` chain evaluation when every segment matches strictly read-only rules or an approved exact calibration rule.
  - Explicit exclusions blocking fast-allow on sensitive file reads (`.env*`, `~/.ssh/*`, `~/.aws/*`, `*.pem`, `*.key`, `*credentials*`, `id_rsa*`, `id_ed25519*`) and mutating subcommands (`node scripts/*.mjs` kept escalated unless promoted per exact command).
  - Read-only `tucana-code` diagnostics/help (`doctor`, `status`, `trace verify|summary|telemetry`, `--help`), narrow `ps -p <digits> -o <safe_cols>` (rejecting env-dump flags), and `-i`-required read-only `lsof` port queries.
- **1-Click Exact Policy Promotion (`policy.ts`, Control Tower, `tucana-code run`):**
  - Schema-valid `appendApprovedSystem0Rule()` (`policy-calibration.schema.json` `0.1.0`) wired to the **`Always Allow`** (`Permitir siempre`) pill strictly on `ESCALATE` rows in Control Tower and `[a]` in `tucana-code run` interactive TTY prompts.
- **Tamper-Evident SHA-256 Trace Ledger & `trace verify` (`traceLedger.ts`):**
  - Concurrent-safe `appendChainedDecisionTraceJsonl` guarded by an atomic `O_CREAT | O_EXCL` lockfile (`${filePath}.lock`) with jittered backoff and stale-lock recovery.
  - Additive `metadata.prev_sha256`, `metadata.entry_sha256`, and `metadata.judge_model_id` fields preserving `v0.1.0` schema compatibility, plus offline `tucana-code trace verify [--json]` CLI verification.
- **Agent-Agnostic Hook & Telemetry Core (`hookCore.ts`, `sessionUsage.ts`, `controlTower.ts`):**
  - Shared `NormalizedPreToolEvent` / `NormalizedPostToolEvent` / `NormalizedStopEvent` adapters across Antigravity App, Claude Code, Codex CLI, Gemini CLI, and Grok / Shell (`~/.tucana-code/session-state.json` with `antigravity-state.json` fallback).
  - Cross-agent sensitive-path `PreToolUse` file-write guards and `PostToolUse` loop detection (`identical_command_retry`, `repeated_error_signature`, `command_oscillation` `A->B->A->B`).
  - Byte-offset incremental `transcriptPath` cache ingestion (`readIncrementalTranscriptUsage`) emitting `source: "actual"` `prompt_cache_preservation` traces and measured **`Cached Tokens`** / **`Cache Value`** (`Tokens en caché` / `Valor en caché`) attribution in Control Tower.
- **GUI-Safe Distribution & Branded `Tucana Zeta` Copy (`init.ts`, `doctor.ts`, `guardian.ts`, `release.yml`):**
  - Absolute `<abs-node> <abs-bin.mjs>` hook path resolution across `nvm`, `fnm`, `volta`, and Homebrew so macOS `launchd` GUI agents work under minimal `PATH`, plus 5-agent `tucana-code doctor` diagnostics (`hook_gui_path` + `trace_ledger`).
  - Branded **`Tucana Zeta`** fail-safe escalation copy in EN and ES with technical diagnostics preserved strictly in trace metadata.
  - Fail-loud `NPM_TOKEN` guard in `.github/workflows/release.yml` and `scripts/render-homebrew-formula.mjs` to generate `tucana-code.rb` artifacts.

### Changed
- Polished Control Tower Activity table: **`Always Allow`** pill restricted strictly to `ESCALATE` rows, `prompt_cache_preservation` labeled **`Cache Telemetry`** (`Telemetría caché`) with review buttons hidden, 2-line click-to-expand command details, and honest **`Cached Tokens`** / **`Cache Value`** labels on the Subscription card.

## [0.2.1] — 2026-12-08
- Fixed Control Tower `Allowed` / `Permitidos` KPI aggregation (`trMetrics.autoApproved`), completed ES translations, browser-local activity timestamps, and `gemini-4` rate-card pricing.
- Updated repository branding assets and Control Tower demo recording.

## [0.2.0] — 2026-12-07
- Added Antigravity App native hooks (`PreToolUse`, `Stop`), Loop Guard, Subscription Mode & Token Savings showcase, local Control Tower Bento UI (`127.0.0.1:5733`), and Big 4 + xAI Grok support.
