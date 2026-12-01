// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS CLI package.
import * as NodeFS from "node:fs/promises";
import { parseDecisionTraceLine, type DecisionTraceRecord } from "@tucana/jev-core";

import {
  checkKillSwitch,
  computeModelSpendUsd,
  formatLocalCurrency,
  isSupportedCurrency,
  recordUsageSpend,
  resolveDefaultBudgetPath,
  resolveDefaultTracePath,
  setBudgetPolicy,
  SUPPORTED_CURRENCIES,
  type LocalCurrency,
} from "./budget.ts";
import { guardCommand, type GuardianVerdict } from "./guardian.ts";

export interface ClaudePreToolHookPayload {
  readonly session_id?: string;
  readonly cwd?: string;
  readonly tool_name?: string;
  readonly tool_input?: {
    readonly command?: string;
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
  options?: { readonly traceFilePath?: string; readonly budgetFilePath?: string },
): Promise<ClaudePreToolHookOutput> {
  const trimmed = rawStdin.trim();
  if (!trimmed) return {};
  let payload: ClaudePreToolHookPayload;
  try {
    payload = JSON.parse(trimmed) as ClaudePreToolHookPayload;
  } catch {
    return {};
  }
  if (payload.tool_name !== "Bash" || typeof payload.tool_input?.command !== "string") {
    return {};
  }
  const result = await guardCommand({
    command: payload.tool_input.command,
    ...(payload.cwd ? { cwd: payload.cwd } : {}),
    ...(payload.session_id ? { threadId: payload.session_id } : {}),
    ...(options?.traceFilePath ? { traceFilePath: options.traceFilePath } : {}),
    ...(options?.budgetFilePath ? { budgetFilePath: options.budgetFilePath } : {}),
  });
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: verdictToClaudePermission(result.verdict),
      permissionDecisionReason: `${result.reason} (${result.engine}, conf=${result.confidence})`,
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
    const content = await NodeFS.readFile(traceFilePath, "utf8");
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
  const idx = args.indexOf(name);
  if (idx === -1 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

function hasFlag(args: readonly string[], name: string): boolean {
  return args.includes(name);
}

function positionalArgs(args: readonly string[], valueFlags: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i]!;
    if (token.startsWith("--")) {
      if (valueFlags.has(token)) i += 1;
      continue;
    }
    out.push(token);
  }
  return out;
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
      "Commands:",
      "  guard check <command> [--cwd <dir>] [--thread-id <id>] [--trace-file <path>] [--currency <ISO>] [--json]",
      "  hook claude-pretool [--trace-file <path>] [--budget-file <path>]",
      "  budget status [--currency <ISO>] [--thread-id <id>] [--budget-file <path>]",
      "  budget set [--currency <ISO>] [--thread-limit <usd|none>] [--daily-limit <usd|none>] [--budget-file <path>]",
      "  budget record --model <id> --input <n> --output <n> [--cached <n>] [--thread-id <id>] [--budget-file <path>]",
      "  trace summary [--trace-file <path>] [--currency <ISO>]",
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

  if (group === "guard" && subcommand === "check") {
    const valueFlags = new Set(["--cwd", "--thread-id", "--trace-file", "--budget-file", "--currency"]);
    const positionals = positionalArgs(rest, valueFlags);
    const command = positionals.join(" ").trim();
    if (!command) {
      process.stderr.write("Missing <command> argument.\n");
      process.exitCode = 1;
      return;
    }
    const rawCurrency = readFlagValue(rest, "--currency")?.toUpperCase();
    const currencyOverride =
      rawCurrency && isSupportedCurrency(rawCurrency) ? rawCurrency : undefined;
    const cwd = readFlagValue(rest, "--cwd");
    const threadId = readFlagValue(rest, "--thread-id");
    const traceFilePath = readFlagValue(rest, "--trace-file");
    const budgetFilePath = readFlagValue(rest, "--budget-file");
    const result = await guardCommand({
      command,
      ...(cwd ? { cwd } : {}),
      ...(threadId ? { threadId } : {}),
      ...(traceFilePath ? { traceFilePath } : {}),
      ...(budgetFilePath ? { budgetFilePath } : {}),
      ...(currencyOverride ? { currencyOverride } : {}),
    });
    if (hasFlag(rest, "--json")) {
      process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    } else {
      process.stdout.write(
        `${result.verdict.toUpperCase()} (${result.engine}, conf=${result.confidence}, ${result.latencyMs}ms): ${result.reason}\n`,
      );
    }
    process.exitCode = result.verdict === "allow" ? 0 : result.verdict === "block" ? 2 : 3;
    return;
  }

  if (group === "hook" && subcommand === "claude-pretool") {
    const traceFilePath = readFlagValue(rest, "--trace-file");
    const budgetFilePath = readFlagValue(rest, "--budget-file");
    const stdin = await readStdinAll();
    const out = await handleClaudePreToolHook(stdin, {
      ...(traceFilePath ? { traceFilePath } : {}),
      ...(budgetFilePath ? { budgetFilePath } : {}),
    });
    process.stdout.write(JSON.stringify(out) + "\n");
    return;
  }

  if (group === "budget") {
    const budgetFilePath = readFlagValue(rest, "--budget-file") ?? resolveDefaultBudgetPath();
    const threadId = readFlagValue(rest, "--thread-id");
    const rawCurrency = readFlagValue(rest, "--currency")?.toUpperCase();
    if (rawCurrency && !isSupportedCurrency(rawCurrency)) {
      process.stderr.write(
        `Unsupported currency ${rawCurrency}. Supported: ${SUPPORTED_CURRENCIES.join(", ")}\n`,
      );
      process.exitCode = 1;
      return;
    }
    const currency = rawCurrency as LocalCurrency | undefined;

    if (subcommand === "status") {
      const check = await checkKillSwitch({
        ...(threadId ? { threadId } : {}),
        ...(currency ? { currencyOverride: currency } : {}),
        budgetFilePath,
      });
      process.stdout.write(JSON.stringify(check, null, 2) + "\n");
      return;
    }

    if (subcommand === "set") {
      const parseLimit = (raw: string | undefined): number | null | undefined => {
        if (raw === undefined) return undefined;
        if (raw === "none" || raw === "off" || raw === "null") return null;
        const n = Number(raw);
        return Number.isFinite(n) && n >= 0 ? n : undefined;
      };
      const threadLimitUsd = parseLimit(readFlagValue(rest, "--thread-limit"));
      const dailyLimitUsd = parseLimit(readFlagValue(rest, "--daily-limit"));
      const updated = await setBudgetPolicy({
        ...(currency ? { currency } : {}),
        ...(threadLimitUsd !== undefined ? { threadLimitUsd } : {}),
        ...(dailyLimitUsd !== undefined ? { dailyLimitUsd } : {}),
        budgetFilePath,
      });
      process.stdout.write(JSON.stringify(updated, null, 2) + "\n");
      return;
    }

    if (subcommand === "record") {
      const model = readFlagValue(rest, "--model") ?? "claude-sonnet-5-5";
      const uncachedInputTokens = Number(readFlagValue(rest, "--input") ?? 0);
      const cachedInputTokens = Number(readFlagValue(rest, "--cached") ?? 0);
      const outputTokens = Number(readFlagValue(rest, "--output") ?? 0);
      const costUsd = computeModelSpendUsd({
        model,
        uncachedInputTokens,
        cachedInputTokens,
        outputTokens,
      });
      await recordUsageSpend({
        costUsd,
        ...(threadId ? { threadId } : {}),
        budgetFilePath,
      });
      const check = await checkKillSwitch({
        ...(threadId ? { threadId } : {}),
        ...(currency ? { currencyOverride: currency } : {}),
        budgetFilePath,
      });
      process.stdout.write(JSON.stringify({ recordedUsd: costUsd, ...check }, null, 2) + "\n");
      if (check.halted) process.exitCode = 2;
      return;
    }
  }

  if (group === "trace" && subcommand === "summary") {
    const traceFilePath = readFlagValue(rest, "--trace-file");
    const rawCurrency = readFlagValue(rest, "--currency")?.toUpperCase();
    const currency = rawCurrency && isSupportedCurrency(rawCurrency) ? rawCurrency : "USD";
    const summary = await summarizeTraceFile({
      ...(traceFilePath ? { traceFilePath } : {}),
      currency,
    });
    process.stdout.write(JSON.stringify(summary, null, 2) + "\n");
    return;
  }

  printUsage();
  process.exitCode = 1;
}
