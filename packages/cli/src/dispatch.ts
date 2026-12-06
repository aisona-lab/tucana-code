// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS CLI package.
import { runGuardianCli } from "@tucana/guardian/cli";
import { DECISION_TRACE_SCHEMA_VERSION } from "@tucana/jev-core";

import { runTucanaLauncher } from "./launcher.ts";

const GUARDIAN_GROUPS = new Set([
  "init",
  "doctor",
  "system1",
  "guard",
  "hook",
  "budget",
  "trace",
  "feedback",
  "sandbox",
  "mesh",
]);

export function printTopLevelHelp(version: string): void {
  process.stdout.write(`Tucana Code CLI v${version} (trace-schema v${DECISION_TRACE_SCHEMA_VERSION})

Usage:
  tucana-code                         Ensure local Tucana server is running and open web app in browser
  tucana-code open [options]          Start/reuse local web server and open Tucana in browser
  tucana-code ui [options]            Alias for \`tucana-code open\`

  tucana-code cli <subcommand>        Run Guardian CLI commands (or run subcommands directly):
  tucana-code init [options]          Register Claude Code PreToolUse hook safely
  tucana-code doctor [--json]         Check hook setup, <1ms System 0 latency, LM Studio & traces
  tucana-code system1 <subcommand>    Connect/test MLX, LM Studio, Ollama, or OpenAI-compatible System 1
  tucana-code guard check -- <cmd>    Evaluate terminal command through System 0/1 & budget gate
  tucana-code hook claude-pretool     Claude Code PreToolUse hook entrypoint (reads stdin JSON)
  tucana-code budget <subcommand>     Manage local currency & spend caps (USD/EUR/LATAM)
  tucana-code trace <summary|telemetry> Inspect local JSONL decision traces & Control Tower telemetry
  tucana-code feedback <add|summary>  Record separated human feedback into feedback.jsonl
  tucana-code sandbox <status|plan|run> Inspect/plan/run OS-isolated commands (Seatbelt/bubblewrap)
  tucana-code mesh <status|hub|node>  Private P2P mesh status, Hub, and tucana-node worker

Global Options:
  -h, --help                          Show this help message (use \`tucana-code cli --help\` for Guardian details)
  -v, --version                       Show CLI and trace-schema version
`);
}

export async function dispatchTucanaCli(
  argv: ReadonlyArray<string>,
  options?: {
    readonly version?: string;
    readonly runGuardianCliImpl?: typeof runGuardianCli;
    readonly runLauncherImpl?: typeof runTucanaLauncher;
  },
): Promise<void> {
  const version = options?.version ?? "0.2.0";
  const invokeGuardian = options?.runGuardianCliImpl ?? runGuardianCli;
  const invokeLauncher = options?.runLauncherImpl ?? runTucanaLauncher;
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
    await invokeLauncher(argv);
    return;
  }

  process.stderr.write(
    `Unknown command "${first}". Run \`tucana-code --help\` for available commands.\n`,
  );
  process.exitCode = 1;
}
