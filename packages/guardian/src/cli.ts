// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS CLI package.
import * as NodeFSP from "node:fs/promises";
import { parseDecisionTraceLine, type DecisionTraceRecord } from "@tucana/jev-core";

import {
  formatLocalCurrency,
  isSupportedCurrency,
  resolveDefaultTracePath,
  type LocalCurrency,
} from "./budget.ts";
import { runBudgetCli, runTraceCli } from "./budgetCli.ts";
import { runDoctorCli } from "./doctor.ts";
import { runFeedbackCli } from "./feedbackCli.ts";
import { runGuardExecCli, runPauseResumeCli, runStatusCli } from "./friendlyCli.ts";
import { guardCommand, type GuardianVerdict } from "./guardian.ts";
import {
  classifyToolKind,
  handleNormalizedPreToolEvent,
  type HookCoreOptions,
} from "./hookCore.ts";
import {
  handleAntigravityPostToolHook,
  handleAntigravityPreToolHook,
  handleAntigravityStopHook,
  handleClaudePostToolHook,
  handleClaudeStopHook,
  handleCodexPostToolHook,
  handleCodexPreToolHook,
  handleGeminiAfterToolHook,
  handleGeminiBeforeToolHook,
} from "./hooks.ts";
import { runInitCli } from "./init.ts";
import { runSandboxCli } from "./isolation/index.ts";
import { runMeshCli } from "./mesh/index.ts";
import type { GuardianProfile } from "./policy.ts";
import { runPolicyCli } from "./policyCli.ts";
import { runSystem1Cli } from "./system1Cli.ts";

export interface ClaudePreToolHookPayload {
  readonly session_id?: string;
  readonly cwd?: string;
  readonly model?: string;
  readonly model_name?: string;
  readonly tool_name?: string;
  readonly tool_input?: {
    readonly command?: string;
    readonly file_path?: string;
    readonly path?: string;
    readonly notebook_path?: string;
    readonly target_file?: string;
  };
}

export interface ClaudePreToolHookOutput {
  readonly hookSpecificOutput?: {
    readonly hookEventName: "PreToolUse";
    readonly permissionDecision: "allow" | "deny" | "ask";
    readonly permissionDecisionReason: string;
  };
}

export function verdictToClaudePermission(verdict: GuardianVerdict): "allow" | "deny" | "ask" {
  if (verdict === "allow") return "allow";
  if (verdict === "block") return "deny";
  return "ask";
}

export async function handleClaudePreToolHook(
  rawStdin: string,
  options?: HookCoreOptions,
): Promise<ClaudePreToolHookOutput> {
  const trimmed = rawStdin.trim();
  if (!trimmed) return {};
  let payload: ClaudePreToolHookPayload;
  try {
    payload = JSON.parse(trimmed) as ClaudePreToolHookPayload;
  } catch {
    return {};
  }
  const toolName = payload.tool_name?.trim();
  if (!toolName) return {};
  const toolKind = classifyToolKind(toolName, "claude");
  const command =
    typeof payload.tool_input?.command === "string" ? payload.tool_input.command : undefined;
  const targetPath = [
    payload.tool_input?.file_path,
    payload.tool_input?.path,
    payload.tool_input?.notebook_path,
    payload.tool_input?.target_file,
  ].find((item): item is string => typeof item === "string" && item.trim().length > 0);

  if (toolKind === "shell" && command === undefined) {
    return {};
  }
  if (toolKind === "other") {
    return {};
  }

  const modelName =
    typeof payload.model === "string" && payload.model.trim().length > 0
      ? payload.model.trim()
      : typeof payload.model_name === "string" && payload.model_name.trim().length > 0
        ? payload.model_name.trim()
        : undefined;

  const result = await handleNormalizedPreToolEvent(
    {
      agent: "claude",
      sessionId: payload.session_id?.trim() || "claude-default",
      ...(payload.cwd ? { cwd: payload.cwd } : {}),
      ...(modelName ? { modelName } : {}),
      toolName,
      toolKind,
      ...(command !== undefined ? { command } : {}),
      ...(targetPath ? { targetPath } : {}),
    },
    {
      ...(options?.traceFilePath ? { traceFilePath: options.traceFilePath } : {}),
      ...(options?.budgetFilePath ? { budgetFilePath: options.budgetFilePath } : {}),
      ...(options?.policyFilePath ? { policyFilePath: options.policyFilePath } : {}),
      ...(options?.configFilePath ? { configFilePath: options.configFilePath } : {}),
      ...(options?.stateFilePath ? { stateFilePath: options.stateFilePath } : {}),
      ...(options?.feedbackFilePath ? { feedbackFilePath: options.feedbackFilePath } : {}),
      ...(options?.profile ? { profile: options.profile } : {}),
      ...(options?.language ? { language: options.language } : {}),
      ...(options?.dryRun !== undefined ? { dryRun: options.dryRun } : {}),
      ...(options?.nowMs !== undefined ? { nowMs: options.nowMs } : {}),
      ...(options?.homeDir ? { homeDir: options.homeDir } : {}),
    },
  );

  if (result.engine === "passthrough") {
    return {};
  }

  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: result.effectiveDecision,
      permissionDecisionReason: result.reason,
    },
  };
}

export interface TraceSummary {
  readonly file: string;
  readonly total: number;
  readonly autoApproved: number;
  readonly blocked: number;
  readonly escalated: number;
  readonly killSwitchStops: number;
  readonly totalCostUsd: number;
  readonly formattedTotalCost: string;
  readonly currency: LocalCurrency;
}

export async function summarizeTraceFile(options?: {
  readonly traceFilePath?: string;
  readonly currency?: LocalCurrency;
}): Promise<TraceSummary> {
  const traceFilePath = options?.traceFilePath ?? resolveDefaultTracePath();
  const currency = options?.currency ?? "USD";
  let lines: string[] = [];
  try {
    const content = await NodeFSP.readFile(traceFilePath, "utf8");
    lines = content
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  } catch {
    // Missing trace file cleanly summarizes as empty
  }

  let autoApproved = 0;
  let blocked = 0;
  let escalated = 0;
  let killSwitchStops = 0;
  let totalCostUsd = 0;

  for (const line of lines) {
    const rec: DecisionTraceRecord = parseDecisionTraceLine(line);
    totalCostUsd += rec.cost_usd;
    const tags = rec.metadata?.tags ?? [];
    if (rec.schema_name === "budget_kill_switch_guard") {
      killSwitchStops += 1;
      continue;
    }
    if (tags.includes("allow")) {
      autoApproved += 1;
    } else if (tags.includes("block")) {
      blocked += 1;
    } else if (tags.includes("escalate")) {
      escalated += 1;
    } else {
      const conf = rec.prediction.confidence ?? 0.5;
      if (rec.prediction.value === true && conf >= 0.95) autoApproved += 1;
      else if (rec.prediction.value === false && conf >= 0.75) blocked += 1;
      else escalated += 1;
    }
  }

  return {
    file: traceFilePath,
    total: lines.length,
    autoApproved,
    blocked,
    escalated,
    killSwitchStops,
    totalCostUsd: Number(totalCostUsd.toFixed(6)),
    formattedTotalCost: formatLocalCurrency(totalCostUsd, currency),
    currency,
  };
}

function readFlagValue(args: readonly string[], name: string): string | undefined {
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i]!;
    if (token === name) {
      return i + 1 < args.length ? args[i + 1] : undefined;
    }
    if (token.startsWith(`${name}=`)) {
      return token.slice(name.length + 1);
    }
  }
  return undefined;
}

function hasFlag(args: readonly string[], name: string): boolean {
  return args.some((token) => token === name || token.startsWith(`${name}=`));
}

function positionalArgs(args: readonly string[], valueFlags: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i]!;
    if (token.startsWith("--")) {
      const eqIdx = token.indexOf("=");
      if (eqIdx === -1 && valueFlags.has(token)) {
        i += 1;
      }
      continue;
    }
    out.push(token);
  }
  return out;
}

function parseProfileFlag(args: readonly string[]): {
  readonly ok: boolean;
  readonly profile: GuardianProfile | undefined;
} {
  if (!hasFlag(args, "--profile")) {
    return { ok: true, profile: undefined };
  }
  const raw = readFlagValue(args, "--profile");
  if (!raw) {
    process.stderr.write('Missing value for --profile. Expected "balanced" or "strict".\n');
    process.exitCode = 1;
    return { ok: false, profile: undefined };
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === "balanced" || normalized === "strict") {
    return { ok: true, profile: normalized };
  }
  process.stderr.write(`Invalid --profile "${raw}". Expected "balanced" or "strict".\n`);
  process.exitCode = 1;
  return { ok: false, profile: undefined };
}

async function readStdinAll(): Promise<string> {
  if (process.stdin.isTTY) return "";
  const chunks: Array<Buffer> = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

function printUsage(): void {
  process.stdout.write(
    [
      "Tucana Guardian CLI (@tucana/guardian)",
      "",
      "Everyday Quickstart:",
      "  init                       1-command setup (auto-detects currency, Claude/Codex/Gemini & local AI)",
      "  status [--currency <ISO>] [--json]  Show shield status, local spend meter & Big 4 agent hooks",
      "  run [-y] [--dry-run] [--] <cmd...>  Guard and run a shell command (or Grok/shell step)",
      "  pause                      Switch shield to Observe Only (dry-run) across config & hooks",
      "  resume [--strict|--balanced]        Re-arm active shield across config & hooks",
      "",
      "Advanced & Hook Commands:",
      "  doctor [--settings-file <path>] [--budget-file <path>] [--policy-file <path>] [--trace-file <path>] [--config-file <path>] [--json]",
      "  system1 status|set|test [--lmstudio] [--ollama] [--mlx] [--xai] [--url <url>] [--model <id>] [--off] [--json]",
      "  guard check [--cwd <dir>] [--thread-id <id>] [--trace-file <path>] [--budget-file <path>] [--policy-file <path>] [--config-file <path>] [--profile balanced|strict] [--currency <ISO>] [--dry-run] [--json] [--] <command>",
      "  guard run [-y] [--dry-run] [--] <command...>",
      "  hook claude-pretool|claude-posttool|claude-stop|codex-pretool|codex-posttool|gemini-beforetool|gemini-aftertool|antigravity-pretool|antigravity-posttool|antigravity-stop [--trace-file <path>] [--budget-file <path>] [--policy-file <path>] [--config-file <path>] [--state-file <path>] [--feedback-file <path>] [--profile balanced|strict] [--dry-run] [--exit-code-2 (claude-pretool only: also print deny reason to stderr and exit 2)]",
      "  policy status|calibrate|undo|rollback|apply-thresholds [--cwd <dir>] [--repo|--global] [--policy-file <path>] [--trace-file <path>] [--feedback-file <path>] [--json]  Learned exact-rule ratchet: inspect, calibrate, undo, rollback",
      "  budget status [--currency <ISO>] [--thread-id <id>] [--budget-file <path>]",
      "  budget set [--currency <ISO>] [--thread-limit <usd|none>] [--daily-limit <usd|none>] [--thread-limit-local <amt|none>] [--daily-limit-local <amt|none>] [--soft-warn-pct <pct|none>] [--budget-file <path>]",
      "  budget record --model <id> --input <n> --output <n> [--cached <n>] [--cost-usd <n>] [--source actual|estimated] [--thread-id <id>] [--currency <ISO>] [--budget-file <path>]",
      "  budget ingest <log-path> [--thread-id <id>] [--currency <ISO>] [--budget-file <path>]",
      "  trace summary [--trace-file <path>] [--currency <ISO>]",
      "  trace telemetry [--trace-file <path>] [--feedback-file <path>] [--currency <ISO>]",
      "  trace verify [--trace-file <path>] [--json]",
      "  feedback add --trace-id <id> --status approved|overridden|corrected_label [--corrected-label <val>] [--notes <text>] [--feedback-file <path>] [--trace-file <path>] [--json]",
      "  feedback summary [--feedback-file <path>] [--trace-file <path>] [--json]",
      "  sandbox status|plan|run [--mode enforce|best-effort] [--workspace <dir>] [--allow-network] [--trace-file <path>] [--json] [--] <command>",
      "  mesh status|hub|node [--host <private-ip>] [--port <n>] [--hub <private-url>] [--token <secret>] [--mesh-file <path>] [--json]",
      "",
    ].join("\n"),
  );
}

export async function runGuardianCli(argv: ReadonlyArray<string>): Promise<void> {
  const [group, subcommand, ...rest] = argv;
  if (!group || group === "--help" || group === "-h") {
    printUsage();
    return;
  }

  if (group === "status") {
    await runStatusCli(argv.slice(1));
    return;
  }

  if (group === "run") {
    await runGuardExecCli(argv.slice(1));
    return;
  }

  if (group === "pause") {
    await runPauseResumeCli("pause", argv.slice(1));
    return;
  }

  if (group === "resume") {
    await runPauseResumeCli("resume", argv.slice(1));
    return;
  }

  if (group === "init") {
    await runInitCli(argv.slice(1));
    return;
  }

  if (group === "doctor") {
    await runDoctorCli(argv.slice(1));
    return;
  }

  if (group === "policy") {
    await runPolicyCli(subcommand, rest);
    return;
  }

  if (group === "system1") {
    await runSystem1Cli(subcommand, rest);
    return;
  }

  if (group === "guard" && subcommand === "run") {
    await runGuardExecCli(rest);
    return;
  }

  if (group === "guard" && subcommand === "check") {
    const dashIdx = rest.indexOf("--");
    const flagArgs = dashIdx === -1 ? rest : rest.slice(0, dashIdx);
    const afterDash = dashIdx === -1 ? [] : rest.slice(dashIdx + 1);
    const valueFlags = new Set([
      "--cwd",
      "--thread-id",
      "--trace-file",
      "--budget-file",
      "--policy-file",
      "--config-file",
      "--profile",
      "--currency",
    ]);
    const positionalsBefore = positionalArgs(flagArgs, valueFlags);
    const command = [...positionalsBefore, ...afterDash].join(" ").trim();
    if (!command) {
      process.stderr.write("Missing <command> argument.\n");
      process.exitCode = 1;
      return;
    }

    const parsedProfile = parseProfileFlag(flagArgs);
    if (!parsedProfile.ok) return;

    const rawCurrency = readFlagValue(flagArgs, "--currency")?.toUpperCase();
    const currencyOverride =
      rawCurrency && isSupportedCurrency(rawCurrency) ? rawCurrency : undefined;
    const cwd = readFlagValue(flagArgs, "--cwd");
    const threadId = readFlagValue(flagArgs, "--thread-id");
    const traceFilePath = readFlagValue(flagArgs, "--trace-file");
    const budgetFilePath = readFlagValue(flagArgs, "--budget-file");
    const policyFilePath = readFlagValue(flagArgs, "--policy-file");
    const configFilePath = readFlagValue(flagArgs, "--config-file");
    const dryRun = hasFlag(flagArgs, "--dry-run");

    const result = await guardCommand({
      command,
      ...(cwd ? { cwd } : {}),
      ...(threadId ? { threadId } : {}),
      ...(traceFilePath ? { traceFilePath } : {}),
      ...(budgetFilePath ? { budgetFilePath } : {}),
      ...(policyFilePath ? { policyFilePath } : {}),
      ...(configFilePath ? { configFilePath } : {}),
      ...(parsedProfile.profile ? { profile: parsedProfile.profile } : {}),
      ...(currencyOverride ? { currencyOverride } : {}),
      ...(dryRun ? { dryRun: true } : {}),
    });
    if (dryRun && (result.verdict === "block" || result.verdict === "escalate")) {
      const actionLabel = result.verdict === "block" ? "BLOCKED" : "ESCALATED";
      process.stderr.write(`[tucana dry-run] Would have ${actionLabel}: ${result.reason}\n`);
    }
    if (hasFlag(flagArgs, "--json")) {
      process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    } else if (result.engine === "system0_fallback") {
      if (dryRun) {
        process.stdout.write(`[dry-run] ${result.reason}\n`);
      } else {
        process.stdout.write(`${result.verdict.toUpperCase()}: ${result.reason}\n`);
      }
    } else if (dryRun) {
      process.stdout.write(
        `[dry-run] ALLOW (underlying ${result.verdict.toUpperCase()}, ${result.engine}, conf=${result.confidence}, ${result.latencyMs}ms): ${result.reason}\n`,
      );
    } else {
      process.stdout.write(
        `${result.verdict.toUpperCase()} (${result.engine}, conf=${result.confidence}, ${result.latencyMs}ms): ${result.reason}\n`,
      );
    }
    process.exitCode = dryRun
      ? 0
      : result.verdict === "allow"
        ? 0
        : result.verdict === "block"
          ? 2
          : 3;
    return;
  }

  if (
    group === "hook" &&
    (subcommand === "claude-pretool" ||
      subcommand === "claude-posttool" ||
      subcommand === "claude-stop" ||
      subcommand === "codex-pretool" ||
      subcommand === "codex-posttool" ||
      subcommand === "gemini-beforetool" ||
      subcommand === "gemini-aftertool" ||
      subcommand === "antigravity-pretool" ||
      subcommand === "antigravity-posttool" ||
      subcommand === "antigravity-stop")
  ) {
    const parsedProfile = parseProfileFlag(rest);
    if (!parsedProfile.ok) return;

    const traceFilePath = readFlagValue(rest, "--trace-file");
    const budgetFilePath = readFlagValue(rest, "--budget-file");
    const policyFilePath = readFlagValue(rest, "--policy-file");
    const configFilePath = readFlagValue(rest, "--config-file");
    const stateFilePath = readFlagValue(rest, "--state-file");
    const feedbackFilePath = readFlagValue(rest, "--feedback-file");
    const exitCode2 = subcommand === "claude-pretool" && hasFlag(rest, "--exit-code-2");
    const dryRun = hasFlag(rest, "--dry-run") ? true : undefined;
    const stdin = await readStdinAll();
    const hookOpts = {
      ...(traceFilePath ? { traceFilePath } : {}),
      ...(budgetFilePath ? { budgetFilePath } : {}),
      ...(policyFilePath ? { policyFilePath } : {}),
      ...(configFilePath ? { configFilePath } : {}),
      ...(stateFilePath ? { stateFilePath } : {}),
      ...(feedbackFilePath ? { feedbackFilePath } : {}),
      ...(parsedProfile.profile ? { profile: parsedProfile.profile } : {}),
      ...(dryRun !== undefined ? { dryRun } : {}),
    };
    const out =
      subcommand === "claude-pretool"
        ? await handleClaudePreToolHook(stdin, hookOpts)
        : subcommand === "claude-posttool"
          ? await handleClaudePostToolHook(stdin, hookOpts)
          : subcommand === "claude-stop"
            ? await handleClaudeStopHook(stdin, hookOpts)
            : subcommand === "codex-pretool"
              ? await handleCodexPreToolHook(stdin, hookOpts)
              : subcommand === "codex-posttool"
                ? await handleCodexPostToolHook(stdin, hookOpts)
                : subcommand === "gemini-beforetool"
                  ? await handleGeminiBeforeToolHook(stdin, hookOpts)
                  : subcommand === "gemini-aftertool"
                    ? await handleGeminiAfterToolHook(stdin, hookOpts)
                    : subcommand === "antigravity-pretool"
                      ? await handleAntigravityPreToolHook(stdin, hookOpts)
                      : subcommand === "antigravity-posttool"
                        ? await handleAntigravityPostToolHook(stdin, hookOpts)
                        : await handleAntigravityStopHook(stdin, hookOpts);
    process.stdout.write(JSON.stringify(out) + "\n");
    if (exitCode2) {
      // Opt-in Claude Code exit-code-2 protocol: stderr carries the reason fed back to the agent.
      const hookOut = out as ClaudePreToolHookOutput;
      if (hookOut.hookSpecificOutput?.permissionDecision === "deny") {
        process.stderr.write(`${hookOut.hookSpecificOutput.permissionDecisionReason}\n`);
        process.exitCode = 2;
      }
    }
    return;
  }

  if (group === "budget") {
    await runBudgetCli(subcommand, rest);
    return;
  }

  if (group === "trace") {
    await runTraceCli(subcommand, rest);
    return;
  }

  if (group === "feedback") {
    await runFeedbackCli(subcommand, rest);
    return;
  }

  if (group === "sandbox") {
    await runSandboxCli(subcommand, rest);
    return;
  }

  if (group === "mesh") {
    await runMeshCli(subcommand, rest);
    return;
  }

  printUsage();
  process.exitCode = 1;
}
