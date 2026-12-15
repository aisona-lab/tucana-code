// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS CLI package.
import * as NodeFSP from "node:fs/promises";
import { parseDecisionTraceLine, type DecisionTraceRecord } from "@tucana/jev-core";

import {
  checkKillSwitch,
  computeModelSpendUsd,
  formatLocalCurrency,
  isSupportedCurrency,
  localAmountToUsd,
  normalizeSoftWarnPct,
  readBudgetState,
  recordUsageSpend,
  resolveDefaultBudgetPath,
  resolveDefaultTracePath,
  resolveModelRateCard,
  setBudgetPolicy,
  SUPPORTED_CURRENCIES,
  type BillingMode,
  type LocalCurrency,
  type UsageSource,
} from "./budget.ts";
import { readControlTowerSnapshot } from "./controlTower.ts";
import { ingestUsageLogFile } from "./sessionUsage.ts";
import { formatTraceChainVerification, verifyDecisionTraceChain } from "./traceLedger.ts";

function readFlagValue(args: ReadonlyArray<string>, name: string): string | undefined {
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

function hasFlag(args: ReadonlyArray<string>, name: string): boolean {
  return args.some((token) => token === name || token.startsWith(`${name}=`));
}

function positionalArgs(args: ReadonlyArray<string>, valueFlags: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i]!;
    if (token === "--") {
      out.push(...args.slice(i + 1));
      break;
    }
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

function parseCurrencyFlag(rest: ReadonlyArray<string>): {
  readonly ok: boolean;
  readonly currency: LocalCurrency | undefined;
} {
  const raw = readFlagValue(rest, "--currency")?.toUpperCase();
  if (raw === undefined) {
    return { ok: true, currency: undefined };
  }
  if (!isSupportedCurrency(raw)) {
    process.stderr.write(
      `Unsupported currency ${raw}. Supported: ${SUPPORTED_CURRENCIES.join(", ")}\n`,
    );
    process.exitCode = 1;
    return { ok: false, currency: undefined };
  }
  return { ok: true, currency: raw };
}

function parseNonNegativeNumber(raw: string | undefined, flagName: string): number | undefined {
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(`Invalid non-negative number for ${flagName}: ${raw}`);
  }
  return n;
}

function printBudgetUsage(): void {
  process.stdout.write(
    [
      "Tucana Budget CLI (@tucana/guardian)",
      "",
      "Commands:",
      "  budget status [--currency <ISO>] [--thread-id <id>] [--budget-file <path>]",
      "  budget set [--currency <ISO>] [--billing-mode subscription|api] [--subscription-monthly-local <amt|none>] [--plan <name>] [--thread-limit <usd|none>] [--daily-limit <usd|none>] [--thread-limit-local <amt|none>] [--daily-limit-local <amt|none>] [--soft-warn-pct <pct|none>] [--budget-file <path>]",
      "  budget record --model <id> --input <n> --output <n> [--cached <n>] [--cost-usd <n>] [--source actual|estimated] [--thread-id <id>] [--currency <ISO>] [--budget-file <path>]",
      "  budget ingest <log-path> [--thread-id <id>] [--currency <ISO>] [--budget-file <path>]",
      "",
    ].join("\n"),
  );
}

function printTraceUsage(): void {
  process.stdout.write(
    [
      "Tucana Trace CLI (@tucana/guardian)",
      "",
      "Commands:",
      "  trace summary [--trace-file <path>] [--currency <ISO>]",
      "  trace telemetry [--trace-file <path>] [--feedback-file <path>] [--currency <ISO>]",
      "  trace verify [--trace-file <path>] [--json]",
      "",
    ].join("\n"),
  );
}

export async function runBudgetCli(
  subcommand: string | undefined,
  rest: ReadonlyArray<string>,
): Promise<void> {
  if (!subcommand || subcommand === "--help" || subcommand === "-h") {
    printBudgetUsage();
    return;
  }

  const budgetFilePath = readFlagValue(rest, "--budget-file") ?? resolveDefaultBudgetPath();
  const threadId = readFlagValue(rest, "--thread-id");
  const parsedCurrency = parseCurrencyFlag(rest);
  if (!parsedCurrency.ok) return;
  const currency = parsedCurrency.currency;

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
    const parseLimit = (raw: string | undefined, flagName: string): number | null | undefined => {
      if (raw === undefined) return undefined;
      if (raw === "none" || raw === "off" || raw === "null") return null;
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) {
        throw new Error(`Invalid limit for ${flagName}: ${raw}`);
      }
      return n;
    };

    const parseSoftWarn = (raw: string | undefined): number | null | undefined => {
      if (raw === undefined) return undefined;
      if (raw === "none" || raw === "off" || raw === "null") return null;
      const n = Number(raw);
      const normalized = normalizeSoftWarnPct(n);
      if (normalized === undefined) {
        throw new Error(
          `Invalid --soft-warn-pct "${raw}". Expected a percentage in (0, 100) or "none"/"off".`,
        );
      }
      return normalized;
    };

    let threadLimitUsd: number | null | undefined;
    let dailyLimitUsd: number | null | undefined;
    let softWarnPct: number | null | undefined;
    let billingMode: BillingMode | undefined;
    let subscriptionMonthlyUsd: number | null | undefined;
    let subscriptionPlanLabel: string | undefined;
    try {
      const rawBilling = readFlagValue(rest, "--billing-mode")?.trim().toLowerCase();
      if (rawBilling !== undefined) {
        if (rawBilling !== "subscription" && rawBilling !== "api") {
          throw new Error(`Invalid --billing-mode "${rawBilling}". Expected "subscription" or "api".`);
        }
        billingMode = rawBilling;
      }
      const rawPlan = readFlagValue(rest, "--plan");
      if (rawPlan !== undefined) {
        subscriptionPlanLabel = rawPlan.trim();
      }
      threadLimitUsd = parseLimit(readFlagValue(rest, "--thread-limit"), "--thread-limit");
      dailyLimitUsd = parseLimit(readFlagValue(rest, "--daily-limit"), "--daily-limit");
      const rawThreadLocal = readFlagValue(rest, "--thread-limit-local");
      const rawDailyLocal = readFlagValue(rest, "--daily-limit-local");
      const rawSubMonthlyLocal = readFlagValue(rest, "--subscription-monthly-local");
      if (
        rawThreadLocal !== undefined ||
        rawDailyLocal !== undefined ||
        rawSubMonthlyLocal !== undefined
      ) {
        const currentState = await readBudgetState(budgetFilePath);
        const effectiveCurrency = currency ?? currentState.currency;
        const parsedThreadLocal = parseLimit(rawThreadLocal, "--thread-limit-local");
        const parsedDailyLocal = parseLimit(rawDailyLocal, "--daily-limit-local");
        const parsedSubMonthlyLocal = parseLimit(
          rawSubMonthlyLocal,
          "--subscription-monthly-local",
        );
        if (parsedThreadLocal !== undefined) {
          threadLimitUsd =
            parsedThreadLocal === null
              ? null
              : localAmountToUsd(parsedThreadLocal, effectiveCurrency, currentState.fxRates);
        }
        if (parsedDailyLocal !== undefined) {
          dailyLimitUsd =
            parsedDailyLocal === null
              ? null
              : localAmountToUsd(parsedDailyLocal, effectiveCurrency, currentState.fxRates);
        }
        if (parsedSubMonthlyLocal !== undefined) {
          subscriptionMonthlyUsd =
            parsedSubMonthlyLocal === null
              ? null
              : localAmountToUsd(parsedSubMonthlyLocal, effectiveCurrency, currentState.fxRates);
        }
      }
      softWarnPct = parseSoftWarn(readFlagValue(rest, "--soft-warn-pct"));
    } catch (err) {
      process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
      process.exitCode = 1;
      return;
    }

    const updated = await setBudgetPolicy({
      ...(currency ? { currency } : {}),
      ...(billingMode ? { billingMode } : {}),
      ...(subscriptionMonthlyUsd !== undefined ? { subscriptionMonthlyUsd } : {}),
      ...(subscriptionPlanLabel !== undefined ? { subscriptionPlanLabel } : {}),
      ...(threadLimitUsd !== undefined ? { threadLimitUsd } : {}),
      ...(dailyLimitUsd !== undefined ? { dailyLimitUsd } : {}),
      ...(softWarnPct !== undefined ? { softWarnPct } : {}),
      budgetFilePath,
    });
    process.stdout.write(JSON.stringify(updated, null, 2) + "\n");
    return;
  }

  if (subcommand === "record") {
    const model = readFlagValue(rest, "--model") ?? "claude-sonnet-5-5";
    const rawSource = readFlagValue(rest, "--source");
    let explicitSource: UsageSource | undefined;
    if (rawSource !== undefined) {
      if (rawSource !== "actual" && rawSource !== "estimated") {
        process.stderr.write(`Invalid --source "${rawSource}". Expected "actual" or "estimated".\n`);
        process.exitCode = 1;
        return;
      }
      explicitSource = rawSource;
    }

    let uncachedInputTokens: number;
    let cachedInputTokens: number;
    let outputTokens: number;
    let explicitCostUsd: number | undefined;
    try {
      uncachedInputTokens = parseNonNegativeNumber(readFlagValue(rest, "--input"), "--input") ?? 0;
      cachedInputTokens = parseNonNegativeNumber(readFlagValue(rest, "--cached"), "--cached") ?? 0;
      outputTokens = parseNonNegativeNumber(readFlagValue(rest, "--output"), "--output") ?? 0;
      explicitCostUsd = parseNonNegativeNumber(readFlagValue(rest, "--cost-usd"), "--cost-usd");
    } catch (err) {
      process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
      process.exitCode = 1;
      return;
    }

    const hasTokenCounts =
      hasFlag(rest, "--input") || hasFlag(rest, "--output") || hasFlag(rest, "--cached");
    const exactCostProvided = explicitCostUsd !== undefined;
    const costUsd =
      explicitCostUsd ??
      computeModelSpendUsd({
        model,
        uncachedInputTokens,
        cachedInputTokens,
        outputTokens,
      });

    const modelKnown = resolveModelRateCard(model).matched;
    const resolvedSource: UsageSource =
      explicitSource ??
      (exactCostProvided || (hasTokenCounts && modelKnown) ? "actual" : "estimated");

    await recordUsageSpend({
      costUsd,
      model,
      source: resolvedSource,
      ...(hasTokenCounts ? { inputTokens: uncachedInputTokens, outputTokens, cachedInputTokens } : {}),
      ...(exactCostProvided ? { exactCostProvided: true } : {}),
      ...(threadId ? { threadId } : {}),
      budgetFilePath,
    });

    const check = await checkKillSwitch({
      ...(threadId ? { threadId } : {}),
      ...(currency ? { currencyOverride: currency } : {}),
      budgetFilePath,
    });
    process.stdout.write(
      JSON.stringify({ recordedUsd: costUsd, source: resolvedSource, ...check }, null, 2) + "\n",
    );
    if (check.halted) process.exitCode = 2;
    return;
  }

  if (subcommand === "ingest") {
    const valueFlags = new Set(["--thread-id", "--currency", "--budget-file"]);
    const positionals = positionalArgs(rest, valueFlags);
    const logFilePath = positionals[0];
    if (!logFilePath) {
      process.stderr.write("Missing <log-path> argument for budget ingest.\n");
      process.exitCode = 1;
      return;
    }

    let result;
    try {
      result = await ingestUsageLogFile({
        logFilePath,
        budgetFilePath,
        ...(threadId ? { threadId } : {}),
      });
    } catch (err) {
      process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
      process.exitCode = 1;
      return;
    }

    const effectiveThreadId =
      threadId ?? result.parsed.entries.find((e) => e.threadId)?.threadId;
    const check = await checkKillSwitch({
      ...(effectiveThreadId ? { threadId: effectiveThreadId } : {}),
      ...(currency ? { currencyOverride: currency } : {}),
      budgetFilePath,
    });

    process.stdout.write(
      JSON.stringify(
        {
          ingestedFile: logFilePath,
          recordCount: result.parsed.recordCount,
          actualCount: result.parsed.actualCount,
          estimatedCount: result.parsed.estimatedCount,
          recordedUsd: result.parsed.totalCostUsd,
          actualCostUsd: result.parsed.actualCostUsd,
          estimatedCostUsd: result.parsed.estimatedCostUsd,
          parsedSource: result.parsed.source,
          ...check,
        },
        null,
        2,
      ) + "\n",
    );
    if (check.halted) process.exitCode = 2;
    return;
  }

  printBudgetUsage();
  process.exitCode = 1;
}

async function readTraceSummary(options: {
  readonly traceFilePath: string;
  readonly currency: LocalCurrency;
}): Promise<{
  readonly file: string;
  readonly total: number;
  readonly autoApproved: number;
  readonly blocked: number;
  readonly escalated: number;
  readonly killSwitchStops: number;
  readonly totalCostUsd: number;
  readonly formattedTotalCost: string;
  readonly currency: LocalCurrency;
}> {
  let lines: string[] = [];
  try {
    const content = await NodeFSP.readFile(options.traceFilePath, "utf8");
    lines = content
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  } catch {
    // Missing trace file cleanly summarizes as empty without mutating anything.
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
    file: options.traceFilePath,
    total: lines.length,
    autoApproved,
    blocked,
    escalated,
    killSwitchStops,
    totalCostUsd: Number(totalCostUsd.toFixed(6)),
    formattedTotalCost: formatLocalCurrency(totalCostUsd, options.currency),
    currency: options.currency,
  };
}

export async function runTraceCli(
  subcommand: string | undefined,
  rest: ReadonlyArray<string>,
): Promise<void> {
  if (!subcommand || subcommand === "--help" || subcommand === "-h") {
    printTraceUsage();
    return;
  }

  if (subcommand === "summary") {
    const parsedCurrency = parseCurrencyFlag(rest);
    if (!parsedCurrency.ok) return;
    const currency = parsedCurrency.currency ?? "USD";
    const traceFilePath = readFlagValue(rest, "--trace-file") ?? resolveDefaultTracePath();
    const summary = await readTraceSummary({ traceFilePath, currency });
    process.stdout.write(JSON.stringify(summary, null, 2) + "\n");
    return;
  }

  if (subcommand === "telemetry") {
    const parsedCurrency = parseCurrencyFlag(rest);
    if (!parsedCurrency.ok) return;
    const currency = parsedCurrency.currency ?? "USD";
    const traceFilePath = readFlagValue(rest, "--trace-file") ?? resolveDefaultTracePath();
    const feedbackFilePath = readFlagValue(rest, "--feedback-file");
    const snapshot = await readControlTowerSnapshot({
      traceFilePath,
      ...(feedbackFilePath ? { feedbackFilePath } : {}),
      currency,
    });
    process.stdout.write(JSON.stringify(snapshot, null, 2) + "\n");
    return;
  }

  if (subcommand === "verify") {
    const traceFilePath = readFlagValue(rest, "--trace-file") ?? resolveDefaultTracePath();
    const result = await verifyDecisionTraceChain(traceFilePath);
    if (hasFlag(rest, "--json")) {
      process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    } else {
      process.stdout.write(formatTraceChainVerification(result));
    }
    process.exitCode = result.valid ? 0 : 1;
    return;
  }

  printTraceUsage();
  process.exitCode = 1;
}
