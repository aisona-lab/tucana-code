// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS CLI package.
import { resolveTucanaHome } from "@tucana/guardian";
import { runGuardianCli } from "@tucana/guardian/cli";
import { DECISION_TRACE_SCHEMA_VERSION } from "@tucana/jev-core";

import { runTucanaLauncher } from "./launcher.ts";
import { applyReleaseUpdate, checkForReleaseUpdate } from "./releaseUpdater.ts";

const GUARDIAN_GROUPS = new Set([
  "init",
  "status",
  "run",
  "pause",
  "resume",
  "doctor",
  "system1",
  "guard",
  "hook",
  "budget",
  "trace",
  "feedback",
  "policy",
  "sandbox",
  "mesh",
]);

export function printTopLevelHelp(version: string): void {
  process.stdout.write(`Tucana Code CLI v${version} (trace-schema v${DECISION_TRACE_SCHEMA_VERSION})
Safe Turbo mode that learns your repo across Antigravity, Claude, Codex, Gemini & Grok (local-first, zero telemetry).

Everyday Quickstart:
  tucana-code                         Open the Control Tower UI (http://127.0.0.1:5733)
  tucana-code init                    1-command setup (auto-detects currency & hooks; Offline $0 default)
  tucana-code status [--json]         Check shield status, spend meter & all 5 agents
  tucana-code run -- <cmd>            Guard and run an individual shell command
  tucana-code pause | resume          Pause blocking (observe only) or re-arm active shield
  tucana-code update [--check]        Check GitHub Releases and install verified vNext updates

Tip: After \`tucana-code init\`, switch your IDE/agent from Request Review to Auto / Turbo mode so Tucana governs executions without manual IDE prompts.

Advanced & Hook Commands:
  tucana-code open [--workspace]      Open Control Tower (or --workspace for legacy worktree UI)
  tucana-code doctor [--json]         Inspect hooks, <1ms latency, System 1 & trace paths
  tucana-code system1 <subcommand>    Connect/test MLX, LM Studio, Ollama, or xAI Grok (BYOK)
  tucana-code guard check|run -- <cmd> Check or run a terminal command through System 0/1 & budget
  tucana-code hook <claude-pretool|claude-posttool|claude-stop|codex-pretool|codex-posttool|gemini-beforetool|gemini-aftertool|antigravity-pretool|antigravity-posttool|antigravity-stop>
                                      Native agent PreToolUse / PostToolUse / Stop hook entrypoints
  tucana-code budget <subcommand>     Manage local currency & spend caps (USD/EUR/LATAM)
  tucana-code trace <summary|telemetry|verify> Inspect & verify SHA-256 chain of local JSONL decision traces
  tucana-code feedback <add|summary>  Record separated human feedback into feedback.jsonl
  tucana-code policy <status|calibrate|undo|rollback> Inspect & manage learned rules, snapshots & thresholds
  tucana-code sandbox <status|plan|run> Inspect/plan/run OS-isolated commands (Seatbelt/bubblewrap)
  tucana-code mesh <status|hub|node>  Private P2P mesh status, Hub, and tucana-node worker

Global Options:
  -h, --help                          Show this help message (use \`tucana-code cli --help\` for Guardian details)
  -v, --version                       Show CLI and trace-schema version
`);
}

function printUpdateHelp(): void {
  process.stdout.write(`Tucana Code Self-Updater

Usage:
  tucana-code update [--check] [--force] [--json]

Options:
  --check   Check GitHub Releases without installing
  --force   Bypass git-dev-link guard and install latest GitHub Release globally
  --json    Print machine-readable JSON result
  -h, --help Show this help message
`);
}

export async function runUpdateCli(
  args: ReadonlyArray<string>,
  options: { readonly version: string },
): Promise<void> {
  let checkOnly = false;
  let jsonOutput = false;
  let forceGlobal = false;

  for (const token of args) {
    if (token === "--help" || token === "-h") {
      printUpdateHelp();
      return;
    }
    if (token === "--check") {
      checkOnly = true;
      continue;
    }
    if (token === "--json") {
      jsonOutput = true;
      continue;
    }
    if (token === "--force") {
      forceGlobal = true;
      continue;
    }
    process.stderr.write(`Unknown update option "${token}". Run \`tucana-code update --help\`.\n`);
    process.exitCode = 1;
    return;
  }

  const tucanaHome = resolveTucanaHome();
  if (checkOnly) {
    const result = await checkForReleaseUpdate({
      currentVersion: options.version,
      tucanaHome,
      force: true,
    });
    if (jsonOutput) {
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      return;
    }
    if (result.status === "disabled") {
      process.stdout.write("Update checks are disabled via TUCANA_NO_UPDATE_CHECK.\n");
      return;
    }
    if (result.status === "offline") {
      process.stdout.write("Unable to reach GitHub Releases right now (offline mode).\n");
      return;
    }
    if (result.updateAvailable && result.latestVersion) {
      process.stdout.write(
        `Update available: v${result.currentVersion} -> v${result.latestVersion} (${result.installMethod}).\n`,
      );
      if (result.releaseUrl) {
        process.stdout.write(`Release notes: ${result.releaseUrl}\n`);
      }
      if (result.canSelfUpdate) {
        process.stdout.write("Run `tucana-code update` to install with SHA-256 verification.\n");
      } else {
        process.stdout.write(`Run: ${result.fallbackCommand}\n`);
      }
      return;
    }
    process.stdout.write(`Tucana Code v${result.currentVersion} is up to date.\n`);
    return;
  }

  const applied = await applyReleaseUpdate({
    currentVersion: options.version,
    tucanaHome,
    forceGlobal,
  });
  if (jsonOutput) {
    process.stdout.write(`${JSON.stringify(applied, null, 2)}\n`);
    if (!applied.ok) process.exitCode = 1;
    return;
  }

  if (applied.ok && !applied.updated) {
    process.stdout.write(`Tucana Code v${applied.fromVersion} is already up to date.\n`);
    return;
  }
  if (applied.ok && applied.updated) {
    process.stdout.write(
      `Updated Tucana Code: v${applied.fromVersion} -> v${String(applied.toVersion)} (${applied.installMethod}).\n`,
    );
    process.stdout.write("Run `tucana-code` to open or refresh Control Tower.\n");
    return;
  }

  process.stderr.write(`Update not applied: ${applied.error ?? "unknown error"}\n`);
  if (applied.fallbackCommand) {
    process.stderr.write(`Manual update command: ${applied.fallbackCommand}\n`);
  }
  process.exitCode = 1;
}

export async function dispatchTucanaCli(
  argv: ReadonlyArray<string>,
  options?: {
    readonly version?: string;
    readonly runGuardianCliImpl?: typeof runGuardianCli;
    readonly runLauncherImpl?: typeof runTucanaLauncher;
    readonly runUpdateCliImpl?: typeof runUpdateCli;
  },
): Promise<void> {
  const version = options?.version ?? "0.3.4";
  const invokeGuardian = options?.runGuardianCliImpl ?? runGuardianCli;
  const invokeLauncher = options?.runLauncherImpl ?? runTucanaLauncher;
  const invokeUpdate = options?.runUpdateCliImpl ?? runUpdateCli;
  const first = argv[0];

  if (first === "--version" || first === "-v") {
    process.stdout.write(
      `tucana-code v${version} (trace-schema v${DECISION_TRACE_SCHEMA_VERSION})\n`,
    );
    return;
  }

  if (first === "--help" || first === "-h" || first === "help") {
    printTopLevelHelp(version);
    return;
  }

  if (first === "update") {
    await invokeUpdate(argv.slice(1), { version });
    return;
  }

  if (first === "cli") {
    await invokeGuardian(argv.slice(1));
    return;
  }

  if (first !== undefined && GUARDIAN_GROUPS.has(first)) {
    await invokeGuardian([...argv]);
    return;
  }

  if (
    argv.length === 0 ||
    first === "open" ||
    first === "ui" ||
    (first !== undefined && first.startsWith("-"))
  ) {
    await invokeLauncher(argv, { version });
    return;
  }

  process.stderr.write(
    `Unknown command "${first}". Run \`tucana-code --help\` for available commands.\n`,
  );
  process.exitCode = 1;
}
