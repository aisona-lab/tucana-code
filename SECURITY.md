# Security Policy

## Supported Scope & Local-First Posture

**Tucana Code** is a local-first cross-agent **Autonomy Layer** for **Antigravity App**, **Claude Code**, **Codex CLI**, **Gemini CLI**, and **xAI Grok / Shell**.

| Component | Path | Network & Storage Posture |
| :--- | :--- | :--- |
| **CLI & Control Tower UI** | `packages/cli` (`tucana-code`) | Pure Node.js/TypeScript (`>=22.16.0`), zero `effect` overhead. Standalone Control Tower (`http://127.0.0.1:5733`) binds strictly to loopback (`127.0.0.1`, `localhost`, or `::1`) and rejects cross-site/DNS-rebinding `POST` requests via `verifyLocalhostPostRequest` (`Host`, `Origin`/`Referer`, and `Sec-Fetch-Site` checks). |
| **Safety & Budget Engine** | `packages/guardian` (`@tucana/guardian`) | Local deterministic `<1 ms` System 0 gate, optional System 1 wrapper, Loop Guard, multi-currency Spend Cap, OS sandbox planner (`Seatbelt` / `bwrap`), and Headless Asymmetric Safety Ratchet. Reads/writes local files under `~/.tucana-code` (or `$TUCANA_HOME`). |
| **Trace & Feedback Contracts** | `packages/jev-core` (`@tucana/jev-core`) | Pure TypeScript `v0.1.0` schemas and local `O_APPEND` JSONL writers (`decision-trace.jsonl`, `feedback.jsonl`). |
| **Optional Workspace Server** | `apps/server` (`--workspace`, opt-in) | Only started when explicitly invoked via `tucana-code open --workspace` (`TUCANA_WORKSPACE_UI=1`). Stores workspace/session state locally (`~/.t3` or `--base-dir`). |
| **Optional Private P2P Mesh** | `packages/guardian/src/mesh` | `TucanaMeshHub` and `TucanaNodeAgent` bind and connect strictly to loopback, Tailscale/Headscale CGNAT (`100.64.0.0/10`), and RFC1918 private IPs using HMAC-SHA256 authentication. |

---

## Auditable Zero-Telemetry Guarantee

Tucana Code ships with **zero telemetry**, **zero analytics SDKs**, and **zero user accounts**:

- **No External Beacons:** There is no PostHog, Axiom, Sentry, Mixpanel, or telemetry ingestion endpoint anywhere in `tucana-code`.
- **Verifiable Server No-Ops:** In `apps/server`, [`AnalyticsService.ts`](./apps/server/src/telemetry/AnalyticsService.ts) is a local no-op (`record` always returns `false`, `flush` is `Effect.void`), [`Identify.ts`](./apps/server/src/telemetry/Identify.ts) never reads or persists install/owner IDs (`distinctId: null`, `installId: null`, `getServerOwners` returns `[]`), and [`publicConfig.ts`](./apps/server/src/cloud/publicConfig.ts) keeps `hasCloudPublicConfig = false` and `resolveRelayClientTracingConfig` returning `null`.
- **Local-Only Disk Storage:** All decision traces, human feedback, spend ledgers, session tracking, and calibrated policy files reside exclusively on local disk (`~/.tucana-code/` by default, or `TUCANA_HOME` / `TUCANA_TRACE_FILE` / `TUCANA_POLICY_FILE`).
- **Opt-Out Update Checks:** Control Tower and `tucana-code update` optionally query GitHub Releases (`https://api.github.com/repos/aisona-lab/tucana-code/releases/latest`) using a 5-minute ETag cache (`~/.tucana-code/update-check.json`), an HTTPS redirect allowlist (`github.com/aisona-lab/tucana-code/`, `objects.githubusercontent.com`, `release-assets.githubusercontent.com`), and `SHA256SUMS.txt` `timingSafeEqual` verification. Disable update checks completely with:
  ```bash
  export TUCANA_NO_UPDATE_CHECK=1
  ```
- **Opt-In Remote BYOK Only:** Remote System 1 inference (e.g., xAI Grok `https://api.x.ai/v1` or hosted `jev-api`) is never enabled by default. API keys (`XAI_API_KEY`, `JEV_API_KEY`, `TUCANA_LOCAL_OPENAI_API_KEY`) are read strictly from environment variables at runtime and never written to disk.

---

## System 0 -> System 1 Fail-Safe Architecture

Every shell command passes through a strict two-stage fail-safe pipeline before execution:

1. **Budget Kill-Switch & Loop Guard (`0 ms`, offline):**
   - If session or daily API spend in `~/.tucana-code/budget.json` reaches `>=100%`, execution halts immediately (`--yes` never overrides a kill-switch or block).
   - Cross-agent `PreToolUse` / `PostToolUse` hooks (`hookCore.ts`) detect `>=3x` identical command retries, `>=3` consecutive identical error signatures, `A -> B -> A -> B` oscillations, and sensitive file writes (`.env*`, `~/.ssh/*`, `~/.aws/credentials`, `*.pem`, `*.key`, `*hooks.json`, `*settings.json`).
2. **System 0 Deterministic Gate (`<1 ms`, `$0`, 100% offline):**
   - Implemented in [`packages/guardian/src/system0.ts`](./packages/guardian/src/system0.ts).
   - Runs a quote-aware shell scanner (`scanShellCommand`) that distinguishes quoted literals from unquoted pipes, subshells (`$()`, `` `...` ``), redirections, and command separators.
   - Evaluates strictly read-only inspection commands, safe unredirected `&&` chains, `HARD_BLOCK_RULES` (`rm -rf /`, `git push -f`, `curl | sh`, `DROP TABLE`, privilege escalation, secret exfiltration, package publishing), and repo-scoped exact rules.
   - Sensitive path reads (`.env*`, `~/.ssh/*`, `~/.aws/*`, `*.pem`, `*.key`, `*credentials*`) and ambiguous shell constructs never fast-allow.
3. **Optional System 1 Gray-Zone Judge + Fail-Safe Clamp:**
   - Only `uncertain` commands reach **System 1** (local **Apple Silicon MLX**, **Ollama**, **LM Studio**, or opt-in BYOK).
   - **Sensitive-Mutation Clamp:** Even if a local or remote model predicts `p_safe >= auto_allow_min`, `SENSITIVE_OR_DESTRUCTIVE_RULES` in [`packages/guardian/src/system1.ts`](./packages/guardian/src/system1.ts) (`terraform apply/destroy`, `tofu apply/destroy`, `helm` mutations, `kubectl apply/delete`, `git push`, `git reset --hard`, recursive `rm -r`, `chmod`/`chown`, `docker rm/prune`, `ssh`/`scp`, mutating `curl`, `.env*` mutations, inline env dumps, workspace `tar` archives, ad-hoc HTTP listeners) trigger `fail_safe_override` and **never auto-allow** (`escalate` in `balanced`, `block` in `strict`).
   - **Offline / Timeout Fail-Safe:** When System 1 is offline, unconfigured, or times out, Tucana Code **never fails open** — it emits `force_ask` in Antigravity `PreToolUse` (`ask` in `balanced` across Claude Code, Codex CLI, and Gemini CLI) or `block` under `strict` (`TUCANA_PROFILE=strict`).

---

## Headless Asymmetric Safety Ratchet

Tucana Code includes a local, deterministic **Headless Asymmetric Safety Ratchet** so repeated safe approvals reduce prompt fatigue without ever weakening hard security boundaries:

- **Per-Repo Exact-Match Promotion (3 Approvals or 1-Click `Always Allow`):**
  - Repository scope is resolved by walking up to `.git` (or normalized `cwd`) and hashing the repo root into `repoKey` (`~/.tucana-code/policies/repos/<repoKey>/policy-calibration.json`). Approvals in Repo A never apply to Repo B.
  - A clean, atomic command (`validatePromotableExactCommand` — zero redirections, pipes, chaining, or subshells) promotes to exact `allow` after **3 approvals** in `feedback.jsonl` for that repository, or immediately via 1-click **`Always Allow`** (`Permitir siempre` in Control Tower / `[a]` in `tucana-code run`).
- **5-Category Permanent Non-Promotion Blocklist (`PROMOTION_BLOCK_RULES`):**
  Exact `allow` promotion is permanently refused for commands matching any of the following 5 categories, regardless of approval count:
  1. `destructive_fs_or_privilege` (`rm`, `rmdir`, `sudo`, `chmod`, `chown`, `dd`, `mkfs`, `killall`, `pkill`, `shutdown`, `reboot`)
  2. `network_or_remote_exec` (`curl`, `wget`, `ssh`, `scp`, `rsync`, `nc`, `netcat`, `ftp`, `http.server`)
  3. `shell_injection_or_inline_eval` (`| sh`/`bash`/`zsh`/`dash`, `eval`, `python -c`, `node -e`, `perl -e`)
  4. `secrets_or_env_exposure` (`printenv`, bare `env`, `.env`, `id_rsa`, `id_ed25519`, `.aws/credentials`, `.ssh/`)
  5. `mutating_git_infra_or_db` (`git push|reset|clean|rebase|force`, `git checkout --`, `docker rm|rmi|prune|system prune|compose down`, `kubectl delete|apply|patch|exec`, `terraform|tofu apply|destroy`, `DROP TABLE|DATABASE|SCHEMA`, `TRUNCATE TABLE`)
- **Immediate Deny Veto & Revocation:**
  - Any single human denial (`overridden` or `corrected_label` unsafe) immediately emits an exact `block` rule (conflicts always resolve `block > allow`) and revokes any previously promoted `allow` rule for that command in the target policy.
- **30-Day TTL & 1-Click Undo / Rollback:**
  - Promoted `allow` rules carry a default **30-day TTL** (`expiresAt` stored in sidecar `policy-ratchet-state.json`, keeping `policy-calibration.json` strictly conformant to [`schemas/policy-calibration.schema.json`](./schemas/policy-calibration.schema.json) `v0.1.0` with `additionalProperties: false`).
  - Up to **20** pre-write snapshots are preserved locally so operators can instantly undo a rule or restore a prior policy snapshot via `tucana-code policy undo` / `tucana-code policy rollback` (or Control Tower).
- **Tighten-Only Thresholds & Explicit Gated `[Apply]` Relaxation:**
  - Headless ratchet runs can only **tighten** Noul thresholds (`auto_allow_min` upward, `auto_block_max` downward) when false positives, false negatives, or elevated ECE (`> 0.08`) appear.
  - Threshold relaxation is never auto-applied silently: it surfaces a pending recommendation only when **`>= 50` clean `noul` samples**, **`ECE <= 0.04`**, and **`0` false positives** are measured, and requires explicit operator confirmation (`[Apply]` / `tucana-code policy apply-thresholds` or `--allow-relax`).
- **Enterprise Shadow Mode (`calibration_mode: "shadow"`):**
  - Setting `calibration_mode: "shadow"` in `~/.tucana-code/config.json` (or `TUCANA_CALIBRATION_MODE=shadow` / `--shadow`) writes candidate ratchet policies to sibling `policy-calibration.shadow.json` and **never** mutates the active `policy-calibration.json`.

---

## Tamper-Evident SHA-256 Hash Chain & Ledger Separation

- **Immutable Decision Ledger (`decision-trace.jsonl`):**
  - Every trace written by `@tucana/guardian` uses [`appendChainedDecisionTraceJsonl`](./packages/guardian/src/traceLedger.ts) with an atomic `O_CREAT | O_EXCL` lockfile (`${filePath}.lock`) and a canonical JSON SHA-256 chain (`metadata.prev_sha256` starting at `"GENESIS"` -> `metadata.entry_sha256`).
  - Verify integrity completely offline anytime:
    ```bash
    tucana-code trace verify
    python3 scripts/tucana_trace_worker.py validate \
      --traces ~/.tucana-code/traces/decision-trace.jsonl \
      --feedback ~/.tucana-code/traces/feedback.jsonl
    ```
- **Separated `O_APPEND` Feedback Log (`feedback.jsonl`):**
  - Human review outcomes — including explicit Control Tower `Approve` / `Override` / `Always Allow` actions, `tucana-code feedback add`, interactive `tucana-code run` prompts, and implicit `force_ask` resolutions — append exclusively via `O_APPEND` to sibling `~/.tucana-code/traces/feedback.jsonl` (`schema_version: "0.1.0"`).
  - `recordTraceFeedback` explicitly refuses to write if `feedbackFilePath` resolves to `decision-trace.jsonl`, preserving audit log immutability.

---

## Out of Scope & Platform Validation Matrix

### Out of Scope

- **Kernel / Egress Sandbox Enforcement:** Tucana Code is the cross-agent **Autonomy Layer** (pre-execution command & path policy, loop detection, budget kill-switch, audit ledger, and safety ratchet). It does **not** replace OS-level process/filesystem/network isolation on its own. For defense-in-depth, pair Tucana Code underneath with **Anthropic `srt` (`@anthropic-ai/sandbox-runtime`)**, macOS Seatbelt (`sandbox-exec`), or Linux Bubblewrap (`bwrap`). See [`docs/srt-integration.md`](./docs/srt-integration.md).
- **ML Training & Active-Learning UI:** Fine-tuning, ECE/Brier calibration workbenches, and active-learning review queues belong in companion [`tucana-lab`](https://github.com/aisona-lab/tucana-lab) via the versioned `v0.1.0` JSONL contracts.
- **Compromised Host / Root User:** Tucana Code assumes an uncompromised local user account; a local user with root or write access to `~/.tucana-code` can alter local configuration or unhook agents.

### Platform Validation Matrix (Transparent Disclosure)

| Platform / Surface | Current Validation Posture | Notes |
| :--- | :--- | :--- |
| **macOS ARM64 (`darwin/arm64`)** | **Primary validated host** | Verified across System 0, System 1 (`MLX` / `Ollama` / `LM Studio` / BYOK), Control Tower, Antigravity + Big 4 hooks, Seatbelt `sandbox-exec`, SHA-256 ledger, and the 50-task paired A/B benchmark. Linux `bwrap`, `terraform`, and `tofu` have **not** been executed on macOS ARM64 (`11` external `terraform`/`tofu` checks and `bwrap` are explicitly reported as `NO EJECUTADA / OMITIDA` when binaries are absent). |
| **Linux (`ubuntu-latest` CI)** | **CI verified** | GitHub Actions (`ci.yml`) runs `typecheck`, `@tucana/guardian` tests, CLI launcher tests, `apps/server` zero-telemetry tests, zero-dependency Node 22 tests, Python `tucana_trace_worker.py` validation, and full workspace builds. Host `bwrap` execution requires `bubblewrap` installed with user namespaces enabled. |
| **Windows / WSL2** | **CI pending** | Cross-platform path/launcher helpers exist in source, but automated Windows/WSL2 CI and end-to-end sandbox validation are pending. |

---

## Vulnerability Reporting

Please **do not** disclose security vulnerabilities in public GitHub issues or pull requests.

Report vulnerabilities privately through **GitHub Security Advisories**:

- **Report URL:** <https://github.com/aisona-lab/tucana-code/security/advisories/new>

When reporting, please include:
1. Affected component (`packages/guardian`, `packages/cli`, `packages/jev-core`, `apps/server`, hooks, or ratchet/policy engine) and version (`tucana-code --version`).
2. Operating system, architecture, and agent integration (`Antigravity`, `Claude Code`, `Codex`, `Gemini CLI`, `Grok`, or `tucana-code run`).
3. Minimal reproduction steps, payload, and expected vs. observed verdict/behavior.
