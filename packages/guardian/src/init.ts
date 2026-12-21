// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS CLI package.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import {
  isSupportedCurrency,
  localAmountToUsd,
  readBudgetState,
  resolveDefaultBudgetPath,
  setBudgetPolicy,
  SUPPORTED_CURRENCIES,
  type BillingMode,
  type LocalCurrency,
} from "./budget.ts";
import { updateTucanaModeConfig } from "./config.ts";
import {
  detectAntigravityApp,
  detectInstalledAgentClis,
  detectPreferredLocale,
  inspectExecutableShebang,
  isEphemeralNpxPath,
  resolveGuiSafeNodePath,
  resolveGuiSafeTucanaEntrypoint,
} from "./environmentDetect.ts";
import {
  installAntigravityHook,
  installCodexHook,
  installGeminiHook,
  type InstallHookResult,
} from "./hooks.ts";
import type { GuardianProfile } from "./policy.ts";
import { connectLocalSystem1, type ConnectLocalSystem1Result } from "./system1Cli.ts";

export const DEFAULT_CLAUDE_HOOK_COMMAND = "tucana-code hook claude-pretool";

export interface InitTucanaOptions {
  readonly dryRun?: boolean;
  readonly currency?: LocalCurrency;
  readonly billingMode?: BillingMode;
  readonly subscriptionMonthlyUsd?: number | null;
  readonly subscriptionPlanLabel?: string;
  readonly dailyLimitUsd?: number | null;
  readonly threadLimitUsd?: number | null;
  readonly profile?: GuardianProfile;
  readonly onboardingCompleted?: boolean;
  readonly language?: "es" | "en";
  readonly syncConfig?: boolean;
  readonly settingsFilePath?: string;
  readonly codexHooksFilePath?: string;
  readonly geminiSettingsFilePath?: string;
  readonly antigravityHooksFilePath?: string;
  readonly installCodexHook?: boolean;
  readonly installGeminiHook?: boolean;
  readonly installAntigravityHook?: boolean;
  readonly budgetFilePath?: string;
  readonly configFilePath?: string;
  readonly hookCommand?: string;
  readonly skipClaudeHook?: boolean;
  readonly lmstudio?: boolean;
  readonly ollama?: boolean;
  readonly xai?: boolean;
  readonly localUrl?: string;
  readonly localModel?: string;
  readonly pathEnv?: string;
  readonly argv1?: string;
  readonly execPath?: string;
  readonly homeDir?: string;
  readonly systemBinDirs?: ReadonlyArray<string>;
}

function quoteShellArg(arg: string): string {
  if (/^[a-zA-Z0-9_./:-]+$/.test(arg)) {
    return arg;
  }
  return `"${arg.replace(/(["\\$`])/g, "\\$1")}"`;
}

function isCompiledTucanaEntrypoint(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, "/").toLowerCase();
  const base = NodePath.basename(normalized);
  if (
    normalized.includes("/vitest/") ||
    base.includes("vitest") ||
    base.includes("vite") ||
    base === "forks.js" ||
    base === "worker.js"
  ) {
    return false;
  }
  return base === "bin.mjs" || base === "bin.js" || base === "bin.cjs" || base === "tucana-code";
}

export async function resolveHookCommandPrefix(options?: {
  readonly pathEnv?: string;
  readonly argv1?: string;
  readonly execPath?: string;
  readonly homeDir?: string;
  readonly platform?: NodeJS.Platform;
  readonly systemBinDirs?: ReadonlyArray<string>;
}): Promise<string> {
  const searchOpts = {
    ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
    ...(options?.execPath !== undefined ? { execPath: options.execPath } : {}),
    ...(options?.homeDir !== undefined ? { homeDir: options.homeDir } : {}),
    ...(options?.platform !== undefined ? { platform: options.platform } : {}),
    ...(options?.systemBinDirs !== undefined ? { systemBinDirs: options.systemBinDirs } : {}),
  };

  const entry = await resolveGuiSafeTucanaEntrypoint(searchOpts);
  if (entry) {
    if (entry.kind === "node_script") {
      const nodePath = await resolveGuiSafeNodePath({
        ...searchOpts,
        preferredDir: NodePath.dirname(entry.foundPath),
      });
      if (nodePath) {
        return `${quoteShellArg(nodePath)} ${quoteShellArg(entry.realPath)}`;
      }
      return `node ${quoteShellArg(entry.realPath)}`;
    }
    const nativeTarget =
      NodePath.basename(entry.foundPath) !== NodePath.basename(entry.realPath)
        ? entry.foundPath
        : entry.realPath;
    return quoteShellArg(nativeTarget);
  }

  const rawArgv1 = (options?.argv1 ?? process.argv[1] ?? "").trim();
  if (rawArgv1.length > 0) {
    const candidate = NodePath.resolve(rawArgv1);
    if (!isEphemeralNpxPath(candidate) && isCompiledTucanaEntrypoint(candidate)) {
      try {
        const stat = await NodeFSP.stat(candidate);
        if (stat.isFile()) {
          await NodeFSP.access(candidate, NodeFS.constants.R_OK);
          const realPath = await NodeFSP.realpath(candidate).catch(() => candidate);
          if (!isEphemeralNpxPath(realPath)) {
            const shebangInfo = await inspectExecutableShebang(realPath);
            if (shebangInfo.isNodeScript) {
              const nodePath = await resolveGuiSafeNodePath(searchOpts);
              if (nodePath) {
                return `${quoteShellArg(nodePath)} ${quoteShellArg(realPath)}`;
              }
              return `node ${quoteShellArg(realPath)}`;
            }
            return quoteShellArg(realPath);
          }
        }
      } catch {
        // Fall back to direct `tucana-code` binary name.
      }
    }
  }

  return "tucana-code";
}

const RECOMMENDED_NPX_GLOBAL_INIT_COMMAND = "npm install -g tucana-code && tucana-code init";

export interface EphemeralNpxInitGuardOptions {
  readonly argv1?: string;
  readonly pathEnv?: string;
  readonly execPath?: string;
  readonly homeDir?: string;
  readonly systemBinDirs?: ReadonlyArray<string>;
  readonly antigravityAppPaths?: ReadonlyArray<string>;
  readonly hookCommand?: string;
}

export interface EphemeralNpxInitGuardResult {
  readonly blocked: boolean;
  readonly error?: string;
  readonly recommendedCommand: string;
}

export async function checkEphemeralNpxInitGuard(
  options?: EphemeralNpxInitGuardOptions,
): Promise<EphemeralNpxInitGuardResult> {
  if (options?.hookCommand && options.hookCommand.trim().length > 0) {
    return {
      blocked: false,
      recommendedCommand: RECOMMENDED_NPX_GLOBAL_INIT_COMMAND,
    };
  }
  const argv1 = (options?.argv1 !== undefined ? options.argv1 : (process.argv[1] ?? "")).trim();
  if (!argv1 || !isEphemeralNpxPath(argv1)) {
    return {
      blocked: false,
      recommendedCommand: RECOMMENDED_NPX_GLOBAL_INIT_COMMAND,
    };
  }
  const persistent = await resolveGuiSafeTucanaEntrypoint({
    ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
    ...(options?.execPath !== undefined ? { execPath: options.execPath } : {}),
    ...(options?.homeDir !== undefined ? { homeDir: options.homeDir } : {}),
    ...(options?.systemBinDirs !== undefined ? { systemBinDirs: options.systemBinDirs } : {}),
  });
  if (persistent) {
    return {
      blocked: false,
      recommendedCommand: RECOMMENDED_NPX_GLOBAL_INIT_COMMAND,
    };
  }
  return {
    blocked: true,
    error: `Refusing to write agent hooks pointing to an ephemeral npx cache path (${argv1}). Install tucana-code globally first: ${RECOMMENDED_NPX_GLOBAL_INIT_COMMAND}`,
    recommendedCommand: RECOMMENDED_NPX_GLOBAL_INIT_COMMAND,
  };
}

/** Resolves a zero-npx, GUI-safe absolute command for Claude Code `PreToolUse`. */
export async function resolveDefaultClaudeHookCommand(options?: {
  readonly dryRun?: boolean;
  readonly pathEnv?: string;
  readonly argv1?: string;
  readonly execPath?: string;
  readonly homeDir?: string;
  readonly platform?: NodeJS.Platform;
  readonly systemBinDirs?: ReadonlyArray<string>;
}): Promise<string> {
  const prefix = await resolveHookCommandPrefix(options);
  const resolvedBase = `${prefix} hook claude-pretool`;
  return options?.dryRun ? `${resolvedBase} --dry-run` : resolvedBase;
}

export interface InitTucanaResult {
  readonly settingsFilePath: string | null;
  readonly backupFilePath: string | null;
  readonly hookCommand: string | null;
  readonly dryRun: boolean;
  readonly action: "created" | "updated" | "added" | "skipped";
  readonly currencyConfigured: LocalCurrency | null;
  readonly budgetFilePath: string | null;
  readonly system1?: ConnectLocalSystem1Result | null;
  readonly codexHook?: InstallHookResult | null;
  readonly geminiHook?: InstallHookResult | null;
  readonly antigravityHook?: InstallHookResult | null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function resolveDefaultClaudeSettingsPath(explicitPath?: string): string {
  const trimmed = explicitPath?.trim();
  if (trimmed && trimmed.length > 0) {
    return trimmed;
  }
  return NodePath.join(NodeOS.homedir(), ".claude", "settings.json");
}

export function isTucanaHookCommand(command: string, targetCommand?: string): boolean {
  if (targetCommand !== undefined && command === targetCommand) {
    return true;
  }
  return /@tucana\/code\b|tucana-code\b|\bclaude-(?:pretool|posttool|stop)\b|\bcodex-(?:pretool|posttool)\b|\bgemini-(?:beforetool|aftertool)\b|\bantigravity-(?:pretool|posttool|stop)\b/i.test(
    command,
  );
}

async function writeBackupSibling(settingsFilePath: string, rawContent: string): Promise<string> {
  const isoSafeTs = new Date().toISOString().replace(/[:.]/g, "-");
  const baseBackupPath = `${settingsFilePath}.tucana-backup-${isoSafeTs}`;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = attempt === 0 ? baseBackupPath : `${baseBackupPath}-${attempt}`;
    try {
      await NodeFSP.writeFile(candidate, rawContent, { encoding: "utf8", flag: "wx" });
      return candidate;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EEXIST") {
        throw error;
      }
    }
  }
  const fallback = `${baseBackupPath}-${NodeCrypto.randomUUID().slice(0, 8)}`;
  await NodeFSP.writeFile(fallback, rawContent, { encoding: "utf8", flag: "wx" });
  return fallback;
}

async function writeFileAtomic(filePath: string, content: string): Promise<void> {
  await NodeFSP.mkdir(NodePath.dirname(filePath), { recursive: true });
  const rand = NodeCrypto.randomUUID().slice(0, 8);
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${rand}`;
  await NodeFSP.writeFile(tmpPath, content, "utf8");
  await NodeFSP.rename(tmpPath, filePath);
}

export async function initTucana(options?: InitTucanaOptions): Promise<InitTucanaResult> {
  const dryRun = options?.dryRun === true;
  const skipClaudeHook = options?.skipClaudeHook === true;

  let settingsFilePath: string | null = null;
  let backupFilePath: string | null = null;
  let hookCommand: string | null = null;
  let action: InitTucanaResult["action"] = "skipped";

  if (!skipClaudeHook) {
    const resolvedSettingsPath = resolveDefaultClaudeSettingsPath(options?.settingsFilePath);
    settingsFilePath = resolvedSettingsPath;
    const customCommand = options?.hookCommand?.trim();
    const resolvedHookCommand =
      customCommand && customCommand.length > 0
        ? customCommand
        : await resolveDefaultClaudeHookCommand({
            dryRun,
            ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
            ...(options?.argv1 !== undefined ? { argv1: options.argv1 } : {}),
            ...(options?.execPath !== undefined ? { execPath: options.execPath } : {}),
            ...(options?.homeDir !== undefined ? { homeDir: options.homeDir } : {}),
            ...(options?.systemBinDirs !== undefined
              ? { systemBinDirs: options.systemBinDirs }
              : {}),
          });
    hookCommand = resolvedHookCommand;

    let fileExisted = false;
    let existingSettings: Record<string, unknown> = {};

    let rawExisting: string | null = null;
    try {
      rawExisting = await NodeFSP.readFile(resolvedSettingsPath, "utf8");
      fileExisted = true;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "ENOENT") {
        throw error;
      }
    }

    if (rawExisting !== null) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawExisting);
      } catch (error) {
        throw new Error(
          `Unable to parse existing Claude settings JSON at ${resolvedSettingsPath}: ${error instanceof Error ? error.message : String(error)}`,
          { cause: error },
        );
      }
      if (!isPlainObject(parsed)) {
        throw new Error(
          `Existing Claude settings at ${resolvedSettingsPath} must be a JSON object.`,
        );
      }
      existingSettings = parsed;
      backupFilePath = await writeBackupSibling(resolvedSettingsPath, rawExisting);
    }

    const rawHooks = existingSettings.hooks;
    if (rawHooks !== undefined && !isPlainObject(rawHooks)) {
      throw new Error(`Expected "hooks" in ${resolvedSettingsPath} to be a JSON object.`);
    }
    const existingHooks: Record<string, unknown> = rawHooks ? { ...rawHooks } : {};

    const rawPreToolUse = existingHooks.PreToolUse;
    if (rawPreToolUse !== undefined && !Array.isArray(rawPreToolUse)) {
      throw new Error(`Expected "hooks.PreToolUse" in ${resolvedSettingsPath} to be a JSON array.`);
    }
    const existingPreToolUse: ReadonlyArray<unknown> = rawPreToolUse ?? [];

    let updatedExisting = false;
    const nextPreToolUse: unknown[] = [];

    for (const entry of existingPreToolUse) {
      if (!isPlainObject(entry) || !Array.isArray(entry.hooks)) {
        nextPreToolUse.push(entry);
        continue;
      }

      const nextEntryHooks: unknown[] = [];
      let entryContainedTucana = false;

      for (const hookItem of entry.hooks) {
        if (
          isPlainObject(hookItem) &&
          typeof hookItem.command === "string" &&
          isTucanaHookCommand(hookItem.command, resolvedHookCommand)
        ) {
          entryContainedTucana = true;
          if (!updatedExisting) {
            nextEntryHooks.push({
              ...hookItem,
              type: "command",
              command: resolvedHookCommand,
            });
            updatedExisting = true;
          }
          // Any additional duplicate Tucana hook entries are dropped to guarantee idempotence.
          continue;
        }
        nextEntryHooks.push(hookItem);
      }

      if (entryContainedTucana && nextEntryHooks.length === 0) {
        // Drop emptied duplicate Tucana wrapper entries.
        continue;
      }

      nextPreToolUse.push({
        ...entry,
        ...(entryContainedTucana && entry.matcher === undefined ? { matcher: "Bash" } : {}),
        hooks: nextEntryHooks,
      });
    }

    if (!updatedExisting) {
      nextPreToolUse.push({
        matcher: "Bash",
        hooks: [
          {
            type: "command",
            command: resolvedHookCommand,
          },
        ],
      });
    }

    const nextSettings: Record<string, unknown> = {
      ...existingSettings,
      hooks: {
        ...existingHooks,
        PreToolUse: nextPreToolUse,
      },
    };

    await writeFileAtomic(resolvedSettingsPath, JSON.stringify(nextSettings, null, 2) + "\n");
    action = !fileExisted ? "created" : updatedExisting ? "updated" : "added";
  }

  let currencyConfigured: LocalCurrency | null = null;
  let configuredBudgetPath: string | null = null;
  if (
    options?.currency ||
    options?.billingMode !== undefined ||
    options?.subscriptionMonthlyUsd !== undefined ||
    options?.subscriptionPlanLabel !== undefined ||
    options?.dailyLimitUsd !== undefined ||
    options?.threadLimitUsd !== undefined
  ) {
    const savedBudget = await setBudgetPolicy({
      ...(options.currency ? { currency: options.currency } : {}),
      ...(options.billingMode !== undefined ? { billingMode: options.billingMode } : {}),
      ...(options.subscriptionMonthlyUsd !== undefined
        ? { subscriptionMonthlyUsd: options.subscriptionMonthlyUsd }
        : {}),
      ...(options.subscriptionPlanLabel !== undefined
        ? { subscriptionPlanLabel: options.subscriptionPlanLabel }
        : {}),
      ...(options.dailyLimitUsd !== undefined ? { dailyLimitUsd: options.dailyLimitUsd } : {}),
      ...(options.threadLimitUsd !== undefined ? { threadLimitUsd: options.threadLimitUsd } : {}),
      ...(options.budgetFilePath ? { budgetFilePath: options.budgetFilePath } : {}),
    });
    currencyConfigured = savedBudget.currency;
    configuredBudgetPath = options.budgetFilePath ?? null;
  }

  if (
    options?.syncConfig === true ||
    options?.profile !== undefined ||
    options?.onboardingCompleted !== undefined ||
    options?.language !== undefined
  ) {
    await updateTucanaModeConfig(
      {
        system0: dryRun ? "dry-run" : "active",
        ...(options?.profile !== undefined ? { profile: options.profile } : {}),
        ...(options?.onboardingCompleted !== undefined
          ? { onboardingCompleted: options.onboardingCompleted }
          : {}),
        ...(options?.language !== undefined ? { language: options.language } : {}),
      },
      options?.configFilePath,
    );
  }

  let codexHook: InstallHookResult | null = null;
  if (options?.installCodexHook) {
    codexHook = await installCodexHook({
      dryRun,
      ...(options.codexHooksFilePath ? { hooksFilePath: options.codexHooksFilePath } : {}),
      ...(options.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
      ...(options.argv1 !== undefined ? { argv1: options.argv1 } : {}),
      ...(options.homeDir !== undefined ? { homeDir: options.homeDir } : {}),
      ...(options.execPath !== undefined ? { execPath: options.execPath } : {}),
    });
  }

  let geminiHook: InstallHookResult | null = null;
  if (options?.installGeminiHook) {
    geminiHook = await installGeminiHook({
      dryRun,
      ...(options.geminiSettingsFilePath
        ? { settingsFilePath: options.geminiSettingsFilePath }
        : {}),
      ...(options.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
      ...(options.argv1 !== undefined ? { argv1: options.argv1 } : {}),
      ...(options.homeDir !== undefined ? { homeDir: options.homeDir } : {}),
      ...(options.execPath !== undefined ? { execPath: options.execPath } : {}),
    });
  }

  let antigravityHook: InstallHookResult | null = null;
  if (options?.installAntigravityHook) {
    antigravityHook = await installAntigravityHook({
      dryRun,
      ...(options.antigravityHooksFilePath
        ? { hooksFilePath: options.antigravityHooksFilePath }
        : {}),
      ...(options.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
      ...(options.argv1 !== undefined ? { argv1: options.argv1 } : {}),
      ...(options.homeDir !== undefined ? { homeDir: options.homeDir } : {}),
      ...(options.execPath !== undefined ? { execPath: options.execPath } : {}),
    });
  }

  let system1: ConnectLocalSystem1Result | null = null;
  if (
    options?.lmstudio ||
    options?.ollama ||
    options?.xai ||
    options?.localUrl ||
    options?.localModel
  ) {
    system1 = await connectLocalSystem1({
      ...(options.xai
        ? { preset: "xai" as const }
        : options.lmstudio
          ? { preset: "lmstudio" as const }
          : options.ollama
            ? { preset: "ollama" as const }
            : {}),
      ...(options.localUrl ? { url: options.localUrl } : {}),
      ...(options.localModel ? { model: options.localModel } : {}),
      ...(options.configFilePath ? { configFilePath: options.configFilePath } : {}),
    });
  }

  return {
    settingsFilePath,
    backupFilePath,
    hookCommand,
    dryRun,
    action,
    currencyConfigured,
    budgetFilePath: configuredBudgetPath,
    ...(system1 !== null ? { system1 } : {}),
    ...(codexHook !== null ? { codexHook } : {}),
    ...(geminiHook !== null ? { geminiHook } : {}),
    ...(antigravityHook !== null ? { antigravityHook } : {}),
  };
}

export function formatInitOutput(result: InitTucanaResult): string {
  const modeLabel = result.dryRun ? "dry-run (observation)" : "active shield";
  const noAgentHooksConfigured =
    !result.settingsFilePath &&
    !result.codexHook &&
    !result.geminiHook &&
    !result.antigravityHook;
  const lines = [
    `Tucana initialized (${result.action}) [${modeLabel}]`,
    ...(result.settingsFilePath ? [`  Claude:   ${result.settingsFilePath}`] : []),
    ...(result.backupFilePath ? [`  Backup:   ${result.backupFilePath}`] : []),
    ...(result.hookCommand ? [`  Hook:     PreToolUse[Bash] -> ${result.hookCommand}`] : []),
    ...(result.codexHook
      ? [`  Codex:    PreToolUse[Bash] -> ${result.codexHook.configPath} (${result.codexHook.action})`]
      : []),
    ...(result.geminiHook
      ? [
          `  Gemini:   BeforeTool[run_shell_command] -> ${result.geminiHook.configPath} (${result.geminiHook.action})${
            result.geminiHook.hooksDisabledInGeminiConfig
              ? " [WARN: hooksConfig.enabled=false]"
              : ""
          }`,
        ]
      : []),
    ...(result.antigravityHook
      ? [
          `  Antigravity: PreToolUse[run_command] + Stop -> ${result.antigravityHook.configPath} (${result.antigravityHook.action})`,
        ]
      : []),
    ...(noAgentHooksConfigured
      ? [
          "  Agents:   No agent hooks installed yet; local CLI guarding (`tucana-code run -- <cmd>`) is ready now. Sync hooks via `tucana-code init` once an agent is installed.",
        ]
      : []),
    ...(result.currencyConfigured ? [`  Currency: ${result.currencyConfigured}`] : []),
    ...(result.system1
      ? [
          `  System 1: ${result.system1.system1.adapter} @ ${result.system1.system1.baseUrl}${
            result.system1.system1.model ? ` (model=${result.system1.system1.model})` : ""
          } [${
            result.system1.reachable
              ? result.system1.detectedModels.length > 0
                ? "connected"
                : "reachable, no model loaded"
              : "saved, server offline"
          }]`,
        ]
      : []),
    "",
    "Everyday commands:",
    "  tucana-code                Open the Control Tower UI (http://127.0.0.1:5733)",
    "  tucana-code status         Check shield status & daily spend in local currency",
    "  tucana-code run -- <cmd>   Guard and run a shell command (or Grok/shell step)",
    "  tucana-code pause|resume   Pause blocking (observe only) or resume protection",
    "",
    "1-line wrappers for Codex, OpenCode, Gemini CLI, Grok, and local models:",
    "  Guard-and-run:             tucana-code run -- <cmd>",
    "  Check-only:                tucana-code guard check -- <cmd>",
    ...(result.dryRun
      ? ["  Observation mode active    Commands are logged without blocking."]
      : []),
    "",
    "Next step (IDE / Agent Mode):",
    "  Switch your IDE/agent from manual review (Request Review) to Auto / Turbo mode",
    "  so Tucana governs shell executions without duplicate manual IDE prompts.",
  ];
  return lines.join("\n") + "\n";
}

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

function printInitUsage(): void {
  process.stdout.write(
    [
      "Tucana Init CLI (@tucana/guardian)",
      "",
      "Usage:",
      "  init                       Zero-flag smart setup (auto-detects currency & Antigravity/Claude/Codex/Gemini hooks; Offline $0 default)",
      "  init [--auto] [--dry-run] [--profile balanced|strict] [--currency USD|EUR|MXN|COP|ARS|BRL|CLP|PEN]",
      "       [--subscription] [--monthly-local <amt>] [--plan <name>] [--daily-limit-local <amt>] [--thread-limit-local <amt>]",
      "       [--codex] [--gemini] [--antigravity]",
      "       [--lmstudio] [--ollama] [--xai] [--local-url <url>] [--local-model <id>]",
      "       [--skip-claude] [--settings-file <path>] [--budget-file <path>] [--config-file <path>] [--hook-command <cmd>] [--json]",
      "",
    ].join("\n"),
  );
}

async function fileExistsAsync(filePath: string): Promise<boolean> {
  try {
    await NodeFSP.access(filePath, NodeFS.constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function dirExistsAsync(dirPath: string): Promise<boolean> {
  try {
    const stat = await NodeFSP.stat(dirPath);
    return stat.isDirectory();
  } catch {
    return false;
  }
}

export async function runInitCli(
  args: ReadonlyArray<string>,
  guardOptions?: EphemeralNpxInitGuardOptions,
): Promise<void> {
  if (hasFlag(args, "--help") || hasFlag(args, "-h")) {
    printInitUsage();
    return;
  }

  const autoMode = args.length === 0 || hasFlag(args, "--auto");
  const preferredLocale = detectPreferredLocale();

  let currency: LocalCurrency | undefined;
  if (hasFlag(args, "--currency")) {
    const rawCurrency = readFlagValue(args, "--currency")?.trim().toUpperCase();
    if (!rawCurrency || !isSupportedCurrency(rawCurrency)) {
      process.stderr.write(
        `Unsupported currency "${rawCurrency ?? ""}". Supported: ${SUPPORTED_CURRENCIES.join(", ")}\n`,
      );
      process.exitCode = 1;
      return;
    }
    currency = rawCurrency;
  }

  const settingsFilePath = readFlagValue(args, "--settings-file");
  if (
    hasFlag(args, "--settings-file") &&
    (!settingsFilePath || settingsFilePath.trim().length === 0)
  ) {
    process.stderr.write("Missing value for --settings-file.\n");
    process.exitCode = 1;
    return;
  }

  const budgetFilePath = readFlagValue(args, "--budget-file");
  if (hasFlag(args, "--budget-file") && (!budgetFilePath || budgetFilePath.trim().length === 0)) {
    process.stderr.write("Missing value for --budget-file.\n");
    process.exitCode = 1;
    return;
  }

  const hookCommand = readFlagValue(args, "--hook-command");
  if (hasFlag(args, "--hook-command") && (!hookCommand || hookCommand.trim().length === 0)) {
    process.stderr.write("Missing value for --hook-command.\n");
    process.exitCode = 1;
    return;
  }

  const npxGuard = await checkEphemeralNpxInitGuard({
    ...guardOptions,
    ...(hookCommand ? { hookCommand } : {}),
  });
  if (npxGuard.blocked) {
    if (hasFlag(args, "--json")) {
      process.stdout.write(
        JSON.stringify(
          {
            ok: false,
            ephemeralNpx: true,
            error: npxGuard.error,
            recommendedCommand: npxGuard.recommendedCommand,
          },
          null,
          2,
        ) + "\n",
      );
    } else {
      process.stderr.write(`${npxGuard.error}\n`);
    }
    process.exitCode = 1;
    return;
  }

  const localUrl = readFlagValue(args, "--local-url");
  if (hasFlag(args, "--local-url") && (!localUrl || localUrl.trim().length === 0)) {
    process.stderr.write("Missing value for --local-url.\n");
    process.exitCode = 1;
    return;
  }

  const localModel = readFlagValue(args, "--local-model");
  if (hasFlag(args, "--local-model") && (!localModel || localModel.trim().length === 0)) {
    process.stderr.write("Missing value for --local-model.\n");
    process.exitCode = 1;
    return;
  }

  let profile: GuardianProfile | undefined;
  if (hasFlag(args, "--profile")) {
    const rawProfile = readFlagValue(args, "--profile")?.trim().toLowerCase();
    if (rawProfile !== "balanced" && rawProfile !== "strict") {
      process.stderr.write(`Invalid --profile "${rawProfile ?? ""}". Expected "balanced" or "strict".\n`);
      process.exitCode = 1;
      return;
    }
    profile = rawProfile;
  }

  const resolvedBudgetPath = budgetFilePath ?? resolveDefaultBudgetPath();
  const budgetExisted = await fileExistsAsync(resolvedBudgetPath);
  const existingBudget = budgetExisted ? await readBudgetState(resolvedBudgetPath) : null;

  let dailyLimitUsd: number | null | undefined;
  let threadLimitUsd: number | null | undefined;
  const rawDailyLocal = readFlagValue(args, "--daily-limit-local");
  const rawThreadLocal = readFlagValue(args, "--thread-limit-local");
  const effectiveCurrencyForLimits = currency ?? existingBudget?.currency ?? preferredLocale.currency;
  if (rawDailyLocal !== undefined) {
    const parsed = Number(rawDailyLocal);
    if (!Number.isFinite(parsed) || parsed < 0) {
      process.stderr.write(`Invalid --daily-limit-local "${rawDailyLocal}".\n`);
      process.exitCode = 1;
      return;
    }
    dailyLimitUsd = localAmountToUsd(parsed, effectiveCurrencyForLimits, existingBudget?.fxRates);
  }
  if (rawThreadLocal !== undefined) {
    const parsed = Number(rawThreadLocal);
    if (!Number.isFinite(parsed) || parsed < 0) {
      process.stderr.write(`Invalid --thread-limit-local "${rawThreadLocal}".\n`);
      process.exitCode = 1;
      return;
    }
    threadLimitUsd = localAmountToUsd(parsed, effectiveCurrencyForLimits, existingBudget?.fxRates);
  }

  const configFilePath = readFlagValue(args, "--config-file");
  const lmstudio = hasFlag(args, "--lmstudio");
  const ollama = hasFlag(args, "--ollama");
  const xai = hasFlag(args, "--xai");
  let skipClaudeHook = hasFlag(args, "--skip-claude");
  const dryRun = hasFlag(args, "--dry-run");
  let installCodex = hasFlag(args, "--codex");
  let installGemini = hasFlag(args, "--gemini");
  let installAntigravity = hasFlag(args, "--antigravity");
  const subscriptionFlag = hasFlag(args, "--subscription");
  let billingMode: BillingMode | undefined = subscriptionFlag ? "subscription" : undefined;
  const rawPlan = readFlagValue(args, "--plan")?.trim();
  const rawMonthlyLocal = readFlagValue(args, "--monthly-local");
  let subscriptionMonthlyUsd: number | null | undefined;
  if (rawMonthlyLocal !== undefined) {
    const parsedMonthly = Number(rawMonthlyLocal);
    if (!Number.isFinite(parsedMonthly) || parsedMonthly < 0) {
      process.stderr.write(`Invalid --monthly-local "${rawMonthlyLocal}".\n`);
      process.exitCode = 1;
      return;
    }
    subscriptionMonthlyUsd = localAmountToUsd(
      parsedMonthly,
      effectiveCurrencyForLimits,
      existingBudget?.fxRates,
    );
    billingMode = billingMode ?? "subscription";
  }

  const hasLimitFlag = rawDailyLocal !== undefined || rawThreadLocal !== undefined;
  if (autoMode && !budgetExisted) {
    currency = currency ?? preferredLocale.currency;
    if (!hasLimitFlag) {
      billingMode = billingMode ?? "subscription";
      dailyLimitUsd = null;
      threadLimitUsd = null;
    } else if (!subscriptionFlag) {
      billingMode = billingMode ?? "api";
    }
  } else if (hasLimitFlag && !subscriptionFlag) {
    billingMode = billingMode ?? "api";
  }

  if (autoMode) {
    const [detectedAgents, detectedAntigravity] = await Promise.all([
      detectInstalledAgentClis({
        ...(guardOptions?.homeDir !== undefined ? { homeDir: guardOptions.homeDir } : {}),
        ...(guardOptions?.pathEnv !== undefined ? { pathEnv: guardOptions.pathEnv } : {}),
        ...(guardOptions?.systemBinDirs !== undefined
          ? { systemBinDirs: guardOptions.systemBinDirs }
          : {}),
      }),
      detectAntigravityApp({
        ...(guardOptions?.homeDir !== undefined ? { homeDir: guardOptions.homeDir } : {}),
        ...(guardOptions?.pathEnv !== undefined ? { pathEnv: guardOptions.pathEnv } : {}),
        ...(guardOptions?.systemBinDirs !== undefined
          ? { systemBinDirs: guardOptions.systemBinDirs }
          : {}),
        ...(guardOptions?.antigravityAppPaths !== undefined
          ? { appPaths: guardOptions.antigravityAppPaths }
          : {}),
      }),
    ]);
    const claudeAgent = detectedAgents.find((a) => a.id === "claude");
    if (!skipClaudeHook && !settingsFilePath && !hookCommand) {
      const claudeSettingsPath =
        claudeAgent?.hookConfigPath ?? resolveDefaultClaudeSettingsPath();
      const claudeDirPath = NodePath.dirname(claudeSettingsPath);
      const [hasClaudeSettings, hasClaudeDir] = await Promise.all([
        fileExistsAsync(claudeSettingsPath),
        dirExistsAsync(claudeDirPath),
      ]);
      const claudePresent = Boolean(claudeAgent?.installed) || hasClaudeSettings || hasClaudeDir;
      if (!claudePresent) {
        skipClaudeHook = true;
      }
    }
    const codexAgent = detectedAgents.find((a) => a.id === "codex");
    const geminiAgent = detectedAgents.find((a) => a.id === "gemini");
    if (!installCodex && codexAgent && (codexAgent.installed || (codexAgent.hookConfigPath && (await fileExistsAsync(codexAgent.hookConfigPath))))) {
      installCodex = true;
    }
    if (!installGemini && geminiAgent && (geminiAgent.installed || (geminiAgent.hookConfigPath && (await fileExistsAsync(geminiAgent.hookConfigPath))))) {
      installGemini = true;
    }
    if (!installAntigravity && detectedAntigravity.installed) {
      installAntigravity = true;
    }
  }

  try {
    const result = await initTucana({
      dryRun,
      syncConfig: true,
      onboardingCompleted: true,
      language: preferredLocale.language,
      ...(profile ? { profile } : {}),
      ...(currency ? { currency } : {}),
      ...(billingMode ? { billingMode } : {}),
      ...(subscriptionMonthlyUsd !== undefined ? { subscriptionMonthlyUsd } : {}),
      ...(rawPlan ? { subscriptionPlanLabel: rawPlan } : {}),
      ...(dailyLimitUsd !== undefined ? { dailyLimitUsd } : {}),
      ...(threadLimitUsd !== undefined ? { threadLimitUsd } : {}),
      ...(settingsFilePath ? { settingsFilePath } : {}),
      ...(budgetFilePath ? { budgetFilePath } : {}),
      ...(configFilePath ? { configFilePath } : {}),
      ...(hookCommand ? { hookCommand } : {}),
      ...(skipClaudeHook ? { skipClaudeHook: true } : {}),
      ...(installCodex ? { installCodexHook: true } : {}),
      ...(installGemini ? { installGeminiHook: true } : {}),
      ...(installAntigravity ? { installAntigravityHook: true } : {}),
      ...(lmstudio ? { lmstudio: true } : {}),
      ...(ollama ? { ollama: true } : {}),
      ...(xai ? { xai: true } : {}),
      ...(localUrl ? { localUrl } : {}),
      ...(localModel ? { localModel } : {}),
      ...(guardOptions?.pathEnv !== undefined ? { pathEnv: guardOptions.pathEnv } : {}),
      ...(guardOptions?.argv1 !== undefined ? { argv1: guardOptions.argv1 } : {}),
      ...(guardOptions?.execPath !== undefined ? { execPath: guardOptions.execPath } : {}),
      ...(guardOptions?.homeDir !== undefined ? { homeDir: guardOptions.homeDir } : {}),
      ...(guardOptions?.systemBinDirs !== undefined
        ? { systemBinDirs: guardOptions.systemBinDirs }
        : {}),
    });

    if (hasFlag(args, "--json")) {
      process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    } else {
      process.stdout.write(formatInitOutput(result));
    }
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
