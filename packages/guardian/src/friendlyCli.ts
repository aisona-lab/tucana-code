// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS CLI package.
import * as NodeChildProcess from "node:child_process";
import * as NodeReadlinePromises from "node:readline/promises";

import {
  checkKillSwitch,
  formatLocalCurrency,
  isSupportedCurrency,
  readBudgetState,
  resolveDefaultBudgetPath,
  resolveDefaultTracePath,
  usdToLocalAmount,
  type BillingMode,
  type LocalCurrency,
} from "./budget.ts";
import { readTucanaConfig, resolveDefaultConfigPath, updateTucanaModeConfig } from "./config.ts";
import {
  readControlTowerSnapshot,
  recordTraceFeedback,
  resolveDefaultFeedbackPath,
} from "./controlTower.ts";
import { detectAntigravityApp, detectInstalledAgentClis } from "./environmentDetect.ts";
import {
  guardCommand,
  type GuardCommandResult,
  type GuardianLanguage,
} from "./guardian.ts";
import {
  inspectAgentHookStatus,
  resolveEffectiveAgentHookStatus,
  syncAllNativeHooksDryRun,
} from "./hooks.ts";
import { initTucana, resolveDefaultClaudeSettingsPath } from "./init.ts";
import {
  appendApprovedSystem0Rule,
  type ApprovedSystem0Rule,
  type GuardianProfile,
} from "./policy.ts";
import {
  isPromotionBlockedCommand,
  maybeRunHeadlessCalibration,
} from "./ratchet.ts";
import { validatePromotableExactCommand } from "./system0.ts";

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
    if (token.startsWith("--") || token === "-y") {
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

function quotePosixToken(token: string): string {
  if (token.length === 0) return "''";
  if (/^[a-zA-Z0-9_./:@%+=,-]+$/.test(token)) {
    return token;
  }
  return `'${token.replace(/'/g, "'\\''")}'`;
}

/**
 * Produces one deterministic command string from CLI tokens so the exact string
 * evaluated by `guardCommand` is passed verbatim to the shell.
 */
export function buildExactShellCommand(tokens: ReadonlyArray<string>): string {
  if (tokens.length === 0) return "";
  if (tokens.length === 1) return tokens[0]!.trim();
  return tokens.map((token) => quotePosixToken(token)).join(" ").trim();
}

export type SpawnShellCommandFn = (
  command: string,
  options: { readonly cwd?: string },
) => Promise<number>;

export type EscalationPromptChoice = "allow" | "deny" | "always";

export type PromptEscalationFn = (
  question: string,
) => Promise<boolean | EscalationPromptChoice>;

async function defaultSpawnShellCommand(
  command: string,
  options: { readonly cwd?: string },
): Promise<number> {
  return await new Promise<number>((resolve, reject) => {
    const child = NodeChildProcess.spawn(command, {
      cwd: options.cwd,
      shell: true,
      stdio: "inherit",
    });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (signal) {
        resolve(1);
        return;
      }
      resolve(code ?? 0);
    });
  });
}

async function defaultPromptEscalation(question: string): Promise<EscalationPromptChoice> {
  const rl = NodeReadlinePromises.createInterface({
    input: process.stdin,
    output: process.stderr,
  });
  try {
    const answer = await rl.question(question);
    const normalized = answer.trim().toLowerCase();
    if (normalized === "a" || normalized === "always") {
      return "always";
    }
    if (normalized === "y" || normalized === "yes") {
      return "allow";
    }
    return "deny";
  } finally {
    rl.close();
  }
}

export interface ExecuteGuardedCommandOptions {
  readonly command: string;
  readonly cwd?: string;
  readonly threadId?: string;
  readonly traceFilePath?: string;
  readonly budgetFilePath?: string;
  readonly policyFilePath?: string;
  readonly configFilePath?: string;
  readonly feedbackFilePath?: string;
  readonly profile?: GuardianProfile;
  readonly language?: GuardianLanguage;
  readonly currencyOverride?: LocalCurrency;
  readonly dryRun?: boolean;
  readonly yes?: boolean;
  readonly nonInteractive?: boolean;
  readonly isTTY?: boolean;
  readonly spawnImpl?: SpawnShellCommandFn;
  readonly promptImpl?: PromptEscalationFn;
}

export interface ExecuteGuardedCommandOutcome {
  readonly executed: boolean;
  readonly exitCode: number;
  readonly evaluation: GuardCommandResult;
  readonly feedbackRecorded?: "approved" | "overridden";
  readonly promotedRule?: ApprovedSystem0Rule;
  readonly promotionError?: string;
}

export async function executeGuardedCommand(
  options: ExecuteGuardedCommandOptions,
): Promise<ExecuteGuardedCommandOutcome> {
  const evaluation = await guardCommand({
    command: options.command,
    ...(options.cwd ? { cwd: options.cwd } : {}),
    ...(options.threadId ? { threadId: options.threadId } : {}),
    ...(options.traceFilePath ? { traceFilePath: options.traceFilePath } : {}),
    ...(options.budgetFilePath ? { budgetFilePath: options.budgetFilePath } : {}),
    ...(options.policyFilePath ? { policyFilePath: options.policyFilePath } : {}),
    ...(options.configFilePath ? { configFilePath: options.configFilePath } : {}),
    ...(options.profile ? { profile: options.profile } : {}),
    ...(options.language ? { language: options.language } : {}),
    ...(options.currencyOverride ? { currencyOverride: options.currencyOverride } : {}),
    ...(options.dryRun !== undefined ? { dryRun: options.dryRun } : {}),
  });

  const spawnFn = options.spawnImpl ?? defaultSpawnShellCommand;

  if (evaluation.dryRun) {
    if (evaluation.verdict === "block" || evaluation.verdict === "escalate") {
      const actionLabel = evaluation.verdict === "block" ? "BLOCKED" : "ASKED";
      process.stderr.write(`[Tucana Observe] Would have ${actionLabel}: ${evaluation.reason}\n`);
    }
    const exitCode = await spawnFn(options.command, options.cwd ? { cwd: options.cwd } : {});
    return { executed: true, exitCode, evaluation };
  }

  // Guardrail: --yes NEVER overrides a deterministic System 0 / System 1 block or budget kill-switch.
  if (evaluation.verdict === "block") {
    const label = evaluation.killSwitchHalted ? "Spend Cap Reached" : "Tucana Shield Blocked";
    process.stderr.write(`[${label}] ${evaluation.reason}\n`);
    return { executed: false, exitCode: 2, evaluation };
  }

  if (evaluation.verdict === "allow") {
    const exitCode = await spawnFn(options.command, options.cwd ? { cwd: options.cwd } : {});
    return { executed: true, exitCode, evaluation };
  }

  // Gray-zone escalation
  let approved = false;
  let alwaysAllow = false;
  let feedbackStatus: "approved" | "overridden" = "overridden";
  if (options.yes === true) {
    approved = true;
    feedbackStatus = "approved";
  } else {
    const canPrompt =
      options.nonInteractive !== true &&
      (options.isTTY ?? Boolean(process.stdin.isTTY && process.stdout.isTTY));
    if (canPrompt) {
      const promptFn = options.promptImpl ?? defaultPromptEscalation;
      process.stderr.write(
        `\n[Tucana Check] Command requires confirmation:\n  ${options.command}\n  Reason: ${evaluation.reason}\n`,
      );
      const choice = await promptFn(
        "Allow execution? [y/N/a] (y=once, N=cancel, a=always allow exact command): ",
      );
      if (choice === "always") {
        approved = true;
        alwaysAllow = true;
      } else if (choice === true || choice === "allow") {
        approved = true;
      } else {
        approved = false;
      }
      feedbackStatus = approved ? "approved" : "overridden";
    } else {
      process.stderr.write(
        `[Tucana Check] Escalated command skipped (non-interactive): ${evaluation.reason}\nRe-run in an interactive terminal or pass --yes if you reviewed this command.\n`,
      );
      return { executed: false, exitCode: 3, evaluation };
    }
  }

  const explicitPolicyPath = options.policyFilePath?.trim() || undefined;
  let promotedRule: ApprovedSystem0Rule | undefined;
  let promotionError: string | undefined;
  let promotableCommandNormalized: string | undefined;

  if (alwaysAllow) {
    if (explicitPolicyPath) {
      try {
        const promoted = await appendApprovedSystem0Rule({
          command: options.command,
          traceId: evaluation.traceId,
          policyFilePath: explicitPolicyPath,
          sourceTraceFile: evaluation.traceFilePath,
          reason: "Approved via tucana-code run interactive [a] prompt",
        });
        promotedRule = promoted.rule;
        process.stderr.write(
          `[Tucana Check] Always-allow exact rule saved to ${promoted.filePath}\n`,
        );
      } catch (err) {
        promotionError = err instanceof Error ? err.message : String(err);
        process.stderr.write(
          `[Tucana Check] Could not save always-allow rule (${promotionError}); allowing this run once.\n`,
        );
      }
    } else {
      const exactCheck = validatePromotableExactCommand(options.command);
      if (!exactCheck.ok) {
        promotionError = exactCheck.reason;
      } else {
        const blockCheck = isPromotionBlockedCommand(exactCheck.normalized);
        if (blockCheck.blocked) {
          promotionError = `Refused to promote command blocked by safety ratchet (${blockCheck.category}): ${exactCheck.normalized}`;
        } else {
          promotableCommandNormalized = exactCheck.normalized;
        }
      }
      if (promotionError) {
        process.stderr.write(
          `[Tucana Check] Could not save always-allow rule (${promotionError}); allowing this run once.\n`,
        );
      }
    }
  }

  const alwaysAllowPromotable = alwaysAllow && !promotionError;
  const implicitNotes =
    options.yes === true
      ? "implicit:allow_once (--yes)"
      : alwaysAllow
        ? alwaysAllowPromotable
          ? "implicit:always_allow (tty)"
          : "implicit:allow_once (tty, exact promotion rejected by fail-safe)"
        : approved
          ? "implicit:allow_once (tty)"
          : "implicit:deny (tty)";
  const feedbackFilePath =
    options.feedbackFilePath ?? resolveDefaultFeedbackPath(evaluation.traceFilePath);
  const reviewedAt = new Date().toISOString();

  await recordTraceFeedback({
    traceId: evaluation.traceId,
    status: feedbackStatus,
    // Escalated traces carry prediction.value=false, so an explicit human approval flips the label to true.
    correctedLabel: approved,
    notes: implicitNotes,
    traceFilePath: evaluation.traceFilePath,
    feedbackFilePath,
    reviewedAt,
  }).catch(() => undefined);

  // Best-effort headless safety ratchet: skip duplicate calibration when an explicit policyFilePath
  // was already updated via appendApprovedSystem0Rule; otherwise calibrate repo-scoped/shadow-aware policy.
  const alreadyUpdatedExplicitPolicy = Boolean(explicitPolicyPath && alwaysAllow && promotedRule);
  if (!alreadyUpdatedExplicitPolicy) {
    const calibrationTrigger =
      alwaysAllowPromotable ? "always_allow" : approved ? "allow_once" : "deny";
    try {
      const calibration = await maybeRunHeadlessCalibration({
        trigger: calibrationTrigger,
        command: options.command,
        ...(options.cwd ? { cwd: options.cwd } : {}),
        traceFilePath: evaluation.traceFilePath,
        feedbackFilePath,
        ...(explicitPolicyPath ? { policyFilePath: explicitPolicyPath } : {}),
        ...(options.configFilePath ? { configFilePath: options.configFilePath } : {}),
        now: reviewedAt,
      });
      if (
        alwaysAllowPromotable &&
        !explicitPolicyPath &&
        calibration.calibrationMode !== "shadow" &&
        calibration.activePolicyTouched
      ) {
        const targetCmd = promotableCommandNormalized ?? options.command.trim();
        const candidate = calibration.document?.system0_rule_candidates.find(
          (cand) =>
            cand.approved &&
            cand.action === "allow" &&
            cand.match_type === "exact" &&
            cand.command === targetCmd,
        );
        if (candidate) {
          promotedRule = {
            id: candidate.id,
            action: candidate.action,
            match_type: candidate.match_type,
            command: candidate.command,
            approved: true,
            support_count: candidate.support_count,
            source_trace_ids: candidate.source_trace_ids,
            reason: candidate.reason,
          };
          process.stderr.write(
            `[Tucana Check] Always-allow exact rule saved to ${calibration.policyFilePath}\n`,
          );
        }
      } else if (
        alwaysAllowPromotable &&
        !explicitPolicyPath &&
        calibration.calibrationMode === "shadow" &&
        calibration.shadowWritten &&
        calibration.shadowPolicyPath
      ) {
        process.stderr.write(
          `[Tucana Check] Shadow candidate written to ${calibration.shadowPolicyPath} (active policy untouched)\n`,
        );
      }
    } catch {
      // Ratchet calibration must never block the user's command
    }
  }

  if (!approved) {
    process.stderr.write("[Tucana Check] Command cancelled.\n");
    return {
      executed: false,
      exitCode: 3,
      evaluation,
      feedbackRecorded: "overridden",
    };
  }

  const exitCode = await spawnFn(options.command, options.cwd ? { cwd: options.cwd } : {});
  return {
    executed: true,
    exitCode,
    evaluation,
    feedbackRecorded: "approved",
    ...(promotedRule ? { promotedRule } : {}),
    ...(promotionError ? { promotionError } : {}),
  };
}

function printRunUsage(): void {
  process.stdout.write(
    [
      "Tucana Run CLI (@tucana/guardian)",
      "",
      "Guards an individual shell command with System 0/1 & budget caps, then executes it.",
      "",
      "Usage:",
      "  run [options] [--] <command...>",
      "",
      "Options:",
      "  -y, --yes               Approve gray-zone escalation (never overrides blocks or budget caps)",
      "      --non-interactive   Never prompt on stdin; exit 3 on escalation",
      "      --dry-run           Observe and log without blocking",
      "      --profile <mode>    balanced | strict",
      "      --currency <ISO>    USD | EUR | MXN | COP | ARS | BRL | CLP | PEN",
      "      --cwd <dir>         Working directory for check and command",
      "      --thread-id <id>    Session/thread budget scope",
      "      --json              Print JSON summary when blocked or cancelled",
      "",
    ].join("\n"),
  );
}

export async function runGuardExecCli(
  args: ReadonlyArray<string>,
  overrides?: {
    readonly spawnImpl?: SpawnShellCommandFn;
    readonly promptImpl?: PromptEscalationFn;
    readonly isTTY?: boolean;
  },
): Promise<void> {
  const dashIdx = args.indexOf("--");
  const flagArgs = dashIdx === -1 ? args : args.slice(0, dashIdx);
  const afterDash = dashIdx === -1 ? [] : args.slice(dashIdx + 1);

  if (
    (args.length === 0 || hasFlag(flagArgs, "--help") || hasFlag(flagArgs, "-h")) &&
    afterDash.length === 0
  ) {
    printRunUsage();
    return;
  }

  const valueFlags = new Set([
    "--cwd",
    "--thread-id",
    "--trace-file",
    "--budget-file",
    "--policy-file",
    "--config-file",
    "--feedback-file",
    "--profile",
    "--currency",
  ]);
  const positionalsBefore = positionalArgs(flagArgs, valueFlags);
  const command = buildExactShellCommand([...positionalsBefore, ...afterDash]);
  if (!command) {
    process.stderr.write("Missing <command> argument. Example: tucana-code run -- git status\n");
    process.exitCode = 1;
    return;
  }

  let profile: GuardianProfile | undefined;
  if (hasFlag(flagArgs, "--profile")) {
    const raw = readFlagValue(flagArgs, "--profile")?.trim().toLowerCase();
    if (raw !== "balanced" && raw !== "strict") {
      process.stderr.write(`Invalid --profile "${raw ?? ""}". Expected "balanced" or "strict".\n`);
      process.exitCode = 1;
      return;
    }
    profile = raw;
  }

  let currencyOverride: LocalCurrency | undefined;
  if (hasFlag(flagArgs, "--currency")) {
    const raw = readFlagValue(flagArgs, "--currency")?.trim().toUpperCase();
    if (!raw || !isSupportedCurrency(raw)) {
      process.stderr.write(`Unsupported currency "${raw ?? ""}".\n`);
      process.exitCode = 1;
      return;
    }
    currencyOverride = raw;
  }

  const cwd = readFlagValue(flagArgs, "--cwd");
  const threadId = readFlagValue(flagArgs, "--thread-id");
  const traceFilePath = readFlagValue(flagArgs, "--trace-file");
  const budgetFilePath = readFlagValue(flagArgs, "--budget-file");
  const policyFilePath = readFlagValue(flagArgs, "--policy-file");
  const configFilePath = readFlagValue(flagArgs, "--config-file");
  const feedbackFilePath = readFlagValue(flagArgs, "--feedback-file");
  const dryRun = hasFlag(flagArgs, "--dry-run") ? true : undefined;
  const yes = hasFlag(flagArgs, "--yes") || flagArgs.includes("-y");
  const nonInteractive = hasFlag(flagArgs, "--non-interactive");
  const asJson = hasFlag(flagArgs, "--json");

  const outcome = await executeGuardedCommand({
    command,
    ...(cwd ? { cwd } : {}),
    ...(threadId ? { threadId } : {}),
    ...(traceFilePath ? { traceFilePath } : {}),
    ...(budgetFilePath ? { budgetFilePath } : {}),
    ...(policyFilePath ? { policyFilePath } : {}),
    ...(configFilePath ? { configFilePath } : {}),
    ...(feedbackFilePath ? { feedbackFilePath } : {}),
    ...(profile ? { profile } : {}),
    ...(currencyOverride ? { currencyOverride } : {}),
    ...(dryRun !== undefined ? { dryRun } : {}),
    yes,
    nonInteractive,
    ...(overrides?.isTTY !== undefined ? { isTTY: overrides.isTTY } : {}),
    ...(overrides?.spawnImpl ? { spawnImpl: overrides.spawnImpl } : {}),
    ...(overrides?.promptImpl ? { promptImpl: overrides.promptImpl } : {}),
  });

  if (asJson && !outcome.executed) {
    process.stdout.write(JSON.stringify(outcome, null, 2) + "\n");
  }
  process.exitCode = outcome.exitCode;
}

export interface TucanaCliStatusSummary {
  readonly mode: "active" | "strict" | "dry-run";
  readonly shieldLabel: string;
  readonly billingMode: BillingMode;
  readonly currency: LocalCurrency;
  readonly todaySpendUsd: number;
  readonly dailyLimitUsd: number | null;
  readonly threadLimitUsd: number | null;
  readonly dailyLimitLocal: number | null;
  readonly threadLimitLocal: number | null;
  readonly formattedDailySpend: string;
  readonly formattedDailyLimit: string | null;
  readonly utilizationPct: number | null;
  readonly system1: {
    readonly configured: boolean;
    readonly label: string;
  };
  readonly agents: ReadonlyArray<{
    readonly id: "antigravity" | "claude" | "codex" | "gemini" | "grok";
    readonly label: string;
    readonly installed: boolean;
    readonly integrationKind: "native_hook" | "shell_guard_byok";
    readonly status: string;
    readonly detail: string;
  }>;
  readonly traces: {
    readonly total: number;
    readonly allowed: number;
    readonly blocked: number;
    readonly escalated: number;
    readonly killSwitchStops: number;
  };
  readonly subscriptionShowcase: {
    readonly antigravityChecks: number;
    readonly antigravityTurns: number;
    readonly loopsCaught: number;
    readonly estimatedTokensSaved: number;
    readonly formattedEstimatedApiValueSaved: string;
    readonly dominantObservedModel: string | null;
  };
}

export async function readFriendlyStatusSummary(options?: {
  readonly currencyOverride?: LocalCurrency;
  readonly budgetFilePath?: string;
  readonly traceFilePath?: string;
  readonly configFilePath?: string;
  readonly claudeSettingsPath?: string;
  readonly codexHooksPath?: string;
  readonly geminiSettingsPath?: string;
  readonly antigravityHooksPath?: string;
  readonly homeDir?: string;
  readonly pathEnv?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly platform?: NodeJS.Platform;
  readonly systemBinDirs?: ReadonlyArray<string>;
  readonly antigravityAppPaths?: ReadonlyArray<string>;
}): Promise<TucanaCliStatusSummary> {
  const configFilePath = resolveDefaultConfigPath(options?.configFilePath);
  const budgetFilePath = options?.budgetFilePath ?? resolveDefaultBudgetPath();
  const traceFilePath = options?.traceFilePath ?? resolveDefaultTracePath();
  const homeDir = options?.homeDir?.trim() || undefined;
  const env = options?.env ?? process.env;

  const [
    config,
    budgetState,
    budgetCheck,
    detectedAgents,
    detectedAntigravity,
    claudeHook,
    codexHook,
    geminiHook,
    antigravityHook,
  ] = await Promise.all([
    readTucanaConfig(configFilePath),
    readBudgetState(budgetFilePath),
    checkKillSwitch({
      budgetFilePath,
      ...(options?.currencyOverride ? { currencyOverride: options.currencyOverride } : {}),
    }),
    detectInstalledAgentClis({
      ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
      ...(homeDir ? { homeDir } : {}),
      env,
      ...(options?.platform !== undefined ? { platform: options.platform } : {}),
      ...(options?.systemBinDirs !== undefined ? { systemBinDirs: options.systemBinDirs } : {}),
      ...(options?.claudeSettingsPath ? { claudeSettingsPath: options.claudeSettingsPath } : {}),
      ...(options?.codexHooksPath ? { codexHooksPath: options.codexHooksPath } : {}),
      ...(options?.geminiSettingsPath ? { geminiSettingsPath: options.geminiSettingsPath } : {}),
    }),
    detectAntigravityApp({
      ...(homeDir ? { homeDir } : {}),
      env,
      ...(options?.antigravityHooksPath ? { hooksFilePath: options.antigravityHooksPath } : {}),
      ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
      ...(options?.platform !== undefined ? { platform: options.platform } : {}),
      ...(options?.systemBinDirs !== undefined ? { systemBinDirs: options.systemBinDirs } : {}),
      ...(options?.antigravityAppPaths !== undefined
        ? { appPaths: options.antigravityAppPaths }
        : {}),
    }),
    inspectAgentHookStatus({
      agent: "claude",
      ...(options?.claudeSettingsPath ? { configPath: options.claudeSettingsPath } : {}),
      ...(homeDir ? { homeDir } : {}),
      env,
    }),
    inspectAgentHookStatus({
      agent: "codex",
      ...(options?.codexHooksPath ? { configPath: options.codexHooksPath } : {}),
      ...(homeDir ? { homeDir } : {}),
      env,
    }),
    inspectAgentHookStatus({
      agent: "gemini",
      ...(options?.geminiSettingsPath ? { configPath: options.geminiSettingsPath } : {}),
      ...(homeDir ? { homeDir } : {}),
      env,
    }),
    inspectAgentHookStatus({
      agent: "antigravity",
      ...(options?.antigravityHooksPath ? { configPath: options.antigravityHooksPath } : {}),
      ...(homeDir ? { homeDir } : {}),
      env,
    }),
  ]);

  const snapshot = await readControlTowerSnapshot({
    traceFilePath,
    currency: budgetCheck.currency,
    limit: 0,
  });

  const mode: TucanaCliStatusSummary["mode"] =
    config.system0 === "dry-run"
      ? "dry-run"
      : config.profile === "strict"
        ? "strict"
        : "active";

  const shieldLabel =
    mode === "dry-run"
      ? "PAUSED (Observe Only: logging without blocking)"
      : mode === "strict"
        ? "PROTECTING (Strict Shield, <1 ms)"
        : "PROTECTING (Active Shield, <1 ms)";

  const hookByAgent = {
    claude: claudeHook,
    codex: codexHook,
    gemini: geminiHook,
  };
  const effectiveAntigravityHook = resolveEffectiveAgentHookStatus(
    antigravityHook,
    detectedAntigravity.installed,
  );
  const xaiConfigured = Boolean(env.XAI_API_KEY?.trim());
  const agents = [
    {
      id: "antigravity" as const,
      label: detectedAntigravity.label,
      installed: detectedAntigravity.installed,
      integrationKind: "native_hook" as const,
      status: effectiveAntigravityHook.status,
      detail: effectiveAntigravityHook.detail,
    },
    ...detectedAgents.map((agent) => {
      if (agent.id === "grok") {
        return {
          id: agent.id,
          label: agent.label,
          installed: agent.installed,
          integrationKind: agent.integrationKind,
          status: "shell_guard_byok",
          detail: xaiConfigured
            ? "Shell Guard (`tucana-code run`) + xAI BYOK ready"
            : "Shell Guard (`tucana-code run`) + xAI rate cards ready",
        };
      }
      const effectiveHook = resolveEffectiveAgentHookStatus(hookByAgent[agent.id], agent.installed);
      return {
        id: agent.id,
        label: agent.label,
        installed: agent.installed,
        integrationKind: agent.integrationKind,
        status: effectiveHook.status,
        detail: effectiveHook.detail,
      };
    }),
  ];

  const billingMode: BillingMode =
    budgetState.billingMode ?? (budgetState.dailyLimitUsd !== null ? "api" : "subscription");

  const s1 = config.system1;
  const system1Label = s1?.baseUrl
    ? `${s1.runtimePreference ?? s1.adapter ?? "local"} @ ${s1.baseUrl}${s1.model ? ` (${s1.model})` : ""}`
    : "Offline Ask-Me ($0, zero network)";

  const formattedDailyLimit =
    budgetCheck.dailyLimitUsd !== null
      ? formatLocalCurrency(budgetCheck.dailyLimitUsd, budgetCheck.currency)
      : null;

  return {
    mode,
    shieldLabel,
    billingMode,
    currency: budgetCheck.currency,
    todaySpendUsd: budgetCheck.dailyUsd,
    dailyLimitUsd: budgetCheck.dailyLimitUsd,
    threadLimitUsd: budgetCheck.threadLimitUsd,
    dailyLimitLocal:
      budgetCheck.dailyLimitUsd !== null
        ? usdToLocalAmount(budgetCheck.dailyLimitUsd, budgetCheck.currency)
        : null,
    threadLimitLocal:
      budgetCheck.threadLimitUsd !== null
        ? usdToLocalAmount(budgetCheck.threadLimitUsd, budgetCheck.currency)
        : null,
    formattedDailySpend: budgetCheck.formattedDaily,
    formattedDailyLimit,
    utilizationPct: budgetCheck.utilizationPct,
    system1: {
      configured: Boolean(s1?.baseUrl),
      label: system1Label,
    },
    agents,
    traces: {
      total: snapshot.traces.total,
      allowed: snapshot.traces.autoApproved,
      blocked: snapshot.traces.blocked,
      escalated: snapshot.traces.escalated,
      killSwitchStops: snapshot.traces.killSwitchStops,
    },
    subscriptionShowcase: {
      antigravityChecks: snapshot.subscriptionShowcase.antigravityChecks,
      antigravityTurns: snapshot.subscriptionShowcase.antigravityTurns,
      loopsCaught: snapshot.subscriptionShowcase.loopsCaught,
      estimatedTokensSaved: snapshot.subscriptionShowcase.estimatedTokensSaved,
      formattedEstimatedApiValueSaved: snapshot.subscriptionShowcase.formattedEstimatedApiValueSaved,
      dominantObservedModel: snapshot.subscriptionShowcase.dominantObservedModel,
    },
  };
}

export function formatFriendlyStatusOutput(summary: TucanaCliStatusSummary): string {
  const spendLine =
    summary.billingMode === "subscription"
      ? `Subscription Mode ($0 extra API) · Est. ~${summary.subscriptionShowcase.estimatedTokensSaved.toLocaleString("en-US")} tok saved (~${summary.subscriptionShowcase.formattedEstimatedApiValueSaved} API equiv.)`
      : summary.formattedDailyLimit !== null
        ? `${summary.formattedDailySpend} / ${summary.formattedDailyLimit}${
            summary.utilizationPct !== null ? ` (${summary.utilizationPct}%)` : ""
          }`
        : `${summary.formattedDailySpend} (no cap set)`;

  const agentTags = summary.agents.map((agent) => {
    const shortStatus =
      agent.status === "stale_hook"
        ? "not installed (stale hook)"
        : agent.status === "shell_guard_byok"
          ? "Shell Guard / BYOK"
          : !agent.installed
            ? "not installed"
            : agent.status === "protected"
              ? "protected"
              : agent.status === "observing"
                ? "observing"
                : agent.status === "disabled_in_agent"
                  ? "hooks disabled"
                  : "needs init";
    return `${agent.label} [${shortStatus}]`;
  });

  return [
    `Tucana Shield:  ${summary.shieldLabel}`,
    `Cost & Savings: ${spendLine} (${summary.currency})`,
    `Agents & IDE:   ${agentTags.join(" · ")}`,
    `Gray-Zone AI:   ${summary.system1.label}`,
    `Activity:       ${summary.traces.total} checks (${summary.traces.allowed} allowed, ${summary.traces.blocked} blocked, ${summary.traces.escalated} asked, ${summary.subscriptionShowcase.loopsCaught} loop cuts)`,
    "",
  ].join("\n");
}

export async function runStatusCli(args: ReadonlyArray<string>): Promise<void> {
  if (hasFlag(args, "--help") || hasFlag(args, "-h")) {
    process.stdout.write(
      [
        "Tucana Status CLI (@tucana/guardian)",
        "",
        "Usage:",
        "  status [--currency <ISO>] [--json]",
        "",
      ].join("\n"),
    );
    return;
  }

  let currencyOverride: LocalCurrency | undefined;
  if (hasFlag(args, "--currency")) {
    const raw = readFlagValue(args, "--currency")?.trim().toUpperCase();
    if (!raw || !isSupportedCurrency(raw)) {
      process.stderr.write(`Unsupported currency "${raw ?? ""}".\n`);
      process.exitCode = 1;
      return;
    }
    currencyOverride = raw;
  }

  const budgetFilePath = readFlagValue(args, "--budget-file");
  const traceFilePath = readFlagValue(args, "--trace-file");
  const configFilePath = readFlagValue(args, "--config-file");
  const claudeSettingsPath = readFlagValue(args, "--settings-file");
  const codexHooksPath = readFlagValue(args, "--codex-hooks-file");
  const geminiSettingsPath = readFlagValue(args, "--gemini-settings-file");
  const antigravityHooksPath = readFlagValue(args, "--antigravity-hooks-file");

  const summary = await readFriendlyStatusSummary({
    ...(currencyOverride ? { currencyOverride } : {}),
    ...(budgetFilePath ? { budgetFilePath } : {}),
    ...(traceFilePath ? { traceFilePath } : {}),
    ...(configFilePath ? { configFilePath } : {}),
    ...(claudeSettingsPath ? { claudeSettingsPath } : {}),
    ...(codexHooksPath ? { codexHooksPath } : {}),
    ...(geminiSettingsPath ? { geminiSettingsPath } : {}),
    ...(antigravityHooksPath ? { antigravityHooksPath } : {}),
  });

  if (hasFlag(args, "--json")) {
    process.stdout.write(JSON.stringify(summary, null, 2) + "\n");
  } else {
    process.stdout.write(formatFriendlyStatusOutput(summary));
  }
}

export async function runPauseResumeCli(
  action: "pause" | "resume",
  args: ReadonlyArray<string>,
): Promise<void> {
  if (hasFlag(args, "--help") || hasFlag(args, "-h")) {
    process.stdout.write(
      [
        `Tucana ${action === "pause" ? "Pause" : "Resume"} CLI (@tucana/guardian)`,
        "",
        "Usage:",
        action === "pause"
          ? "  pause [--config-file <path>] [--settings-file <path>] [--json]"
          : "  resume [--strict|--balanced] [--config-file <path>] [--settings-file <path>] [--json]",
        "",
      ].join("\n"),
    );
    return;
  }

  const configFilePath = readFlagValue(args, "--config-file");
  const claudeSettingsPath = readFlagValue(args, "--settings-file");
  const codexHooksPath = readFlagValue(args, "--codex-hooks-file");
  const geminiSettingsPath = readFlagValue(args, "--gemini-settings-file");
  const antigravityHooksPath = readFlagValue(args, "--antigravity-hooks-file");
  const asJson = hasFlag(args, "--json");

  const nextSystem0 = action === "pause" ? "dry-run" : "active";
  const nextProfile: GuardianProfile | undefined =
    action === "resume"
      ? hasFlag(args, "--strict")
        ? "strict"
        : hasFlag(args, "--balanced")
          ? "balanced"
          : undefined
      : undefined;

  const updated = await updateTucanaModeConfig(
    {
      system0: nextSystem0,
      ...(nextProfile ? { profile: nextProfile } : {}),
    },
    configFilePath,
  );

  // On resume, ensure Claude hook is installed if no Claude settings exist yet.
  if (action === "resume") {
    const claudeStatus = await inspectAgentHookStatus({
      agent: "claude",
      ...(claudeSettingsPath ? { configPath: claudeSettingsPath } : {}),
    });
    if (!claudeStatus.hookConfigured) {
      await initTucana({
        dryRun: false,
        settingsFilePath: claudeSettingsPath ?? resolveDefaultClaudeSettingsPath(),
        ...(configFilePath ? { configFilePath } : {}),
      });
    }
  }

  const synced = await syncAllNativeHooksDryRun({
    mode: nextSystem0,
    ...(claudeSettingsPath ? { claudeSettingsPath } : {}),
    ...(codexHooksPath ? { codexHooksPath } : {}),
    ...(geminiSettingsPath ? { geminiSettingsPath } : {}),
    ...(antigravityHooksPath ? { antigravityHooksPath } : {}),
  });

  if (asJson) {
    process.stdout.write(
      JSON.stringify(
        {
          ok: true,
          action,
          system0: nextSystem0,
          profile: updated.config.profile ?? "balanced",
          configFilePath: updated.filePath,
          syncedHookFiles: synced.updatedFiles,
        },
        null,
        2,
      ) + "\n",
    );
    return;
  }

  if (action === "pause") {
    process.stdout.write(
      "Shield paused (Observe Only mode). Commands are logged without blocking.\nRun `tucana-code resume` anytime to re-arm protection.\n",
    );
  } else {
    const profileNote = updated.config.profile === "strict" ? " (Strict)" : "";
    process.stdout.write(
      `Shield active${profileNote}. Blocking destructive commands & enforcing spend caps (<1 ms).\n`,
    );
  }
}
