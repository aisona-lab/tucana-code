// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS CLI package.
import { constants as FSConstants } from "node:fs";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import {
  isSupportedCurrency,
  setBudgetPolicy,
  SUPPORTED_CURRENCIES,
  type LocalCurrency,
} from "./budget.ts";
import { connectLocalSystem1, type ConnectLocalSystem1Result } from "./system1Cli.ts";

export const DEFAULT_CLAUDE_HOOK_COMMAND = "tucana-code hook claude-pretool";

export interface InitTucanaOptions {
  readonly dryRun?: boolean;
  readonly currency?: LocalCurrency;
  readonly settingsFilePath?: string;
  readonly budgetFilePath?: string;
  readonly configFilePath?: string;
  readonly hookCommand?: string;
  readonly skipClaudeHook?: boolean;
  readonly lmstudio?: boolean;
  readonly localUrl?: string;
  readonly localModel?: string;
  readonly pathEnv?: string;
  readonly argv1?: string;
}

function quoteShellArg(arg: string): string {
  if (/^[a-zA-Z0-9_./:-]+$/.test(arg)) {
    return arg;
  }
  return `"${arg.replace(/(["\\$`])/g, "\\$1")}"`;
}

async function isExecutableFile(filePath: string): Promise<boolean> {
  try {
    const stat = await NodeFS.stat(filePath);
    if (!stat.isFile()) return false;
    await NodeFS.access(filePath, FSConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function resolveExecutableInPath(binName: string, pathEnv: string): Promise<string | null> {
  for (const dir of pathEnv.split(NodePath.delimiter)) {
    if (!dir) continue;
    const candidate = NodePath.join(dir, binName);
    if (await isExecutableFile(candidate)) {
      return candidate;
    }
  }
  return null;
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

/**
 * Resolves a zero-npx, direct executable command for Claude Code `PreToolUse`.
 * 1) If `tucana-code` exists in PATH -> `tucana-code hook claude-pretool`
 * 2) If invoked from a compiled local/monorepo entrypoint -> `node <realpath-to-bin.mjs> hook claude-pretool`
 * 3) Fallback to `tucana-code hook claude-pretool` (never `npx` in hot path)
 */
export async function resolveDefaultClaudeHookCommand(options?: {
  readonly dryRun?: boolean;
  readonly pathEnv?: string;
  readonly argv1?: string;
}): Promise<string> {
  const pathEnv = options?.pathEnv ?? process.env.PATH ?? "";
  const inPath = await resolveExecutableInPath("tucana-code", pathEnv);
  let baseCommand: string | null = inPath ? DEFAULT_CLAUDE_HOOK_COMMAND : null;

  if (!baseCommand) {
    const rawArgv1 = (options?.argv1 ?? process.argv[1] ?? "").trim();
    if (rawArgv1.length > 0) {
      const candidate = NodePath.resolve(rawArgv1);
      if (isCompiledTucanaEntrypoint(candidate)) {
        try {
          const stat = await NodeFS.stat(candidate);
          if (stat.isFile()) {
            await NodeFS.access(candidate, FSConstants.R_OK);
            const realPath = await NodeFS.realpath(candidate).catch(() => candidate);
            baseCommand = `node ${quoteShellArg(realPath)} hook claude-pretool`;
          }
        } catch {
          // Fall back to direct `tucana-code` binary name.
        }
      }
    }
  }

  const resolvedBase = baseCommand ?? DEFAULT_CLAUDE_HOOK_COMMAND;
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
  return /@tucana\/code\b|tucana-code\b|\bclaude-pretool\b/i.test(command);
}

async function writeBackupSibling(settingsFilePath: string, rawContent: string): Promise<string> {
  const isoSafeTs = new Date().toISOString().replace(/[:.]/g, "-");
  const baseBackupPath = `${settingsFilePath}.tucana-backup-${isoSafeTs}`;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = attempt === 0 ? baseBackupPath : `${baseBackupPath}-${attempt}`;
    try {
      await NodeFS.writeFile(candidate, rawContent, { encoding: "utf8", flag: "wx" });
      return candidate;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EEXIST") {
        throw error;
      }
    }
  }
  const fallback = `${baseBackupPath}-${NodeCrypto.randomUUID().slice(0, 8)}`;
  await NodeFS.writeFile(fallback, rawContent, { encoding: "utf8", flag: "wx" });
  return fallback;
}

async function writeFileAtomic(filePath: string, content: string): Promise<void> {
  await NodeFS.mkdir(NodePath.dirname(filePath), { recursive: true });
  const rand = NodeCrypto.randomUUID().slice(0, 8);
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${rand}`;
  await NodeFS.writeFile(tmpPath, content, "utf8");
  await NodeFS.rename(tmpPath, filePath);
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
          });
    hookCommand = resolvedHookCommand;

    let fileExisted = false;
    let existingSettings: Record<string, unknown> = {};

    let rawExisting: string | null = null;
    try {
      rawExisting = await NodeFS.readFile(resolvedSettingsPath, "utf8");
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
  if (options?.currency) {
    await setBudgetPolicy({
      currency: options.currency,
      ...(options.budgetFilePath ? { budgetFilePath: options.budgetFilePath } : {}),
    });
    currencyConfigured = options.currency;
    configuredBudgetPath = options.budgetFilePath ?? null;
  }

  let system1: ConnectLocalSystem1Result | null = null;
  if (options?.lmstudio || options?.localUrl || options?.localModel) {
    system1 = await connectLocalSystem1({
      ...(options.lmstudio ? { preset: "lmstudio" } : {}),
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
  };
}

export function formatInitOutput(result: InitTucanaResult): string {
  const modeLabel = result.dryRun ? "dry-run (observation)" : "active guard";
  const lines = [
    `Tucana initialized (${result.action}) [${modeLabel}]`,
    ...(result.settingsFilePath ? [`  Settings: ${result.settingsFilePath}`] : []),
    ...(result.backupFilePath ? [`  Backup:   ${result.backupFilePath}`] : []),
    ...(result.hookCommand ? [`  Hook:     PreToolUse[Bash] -> ${result.hookCommand}`] : []),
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
    "1-line wrappers for Codex, OpenCode, Gemini CLI, and local models:",
    "  Codex / OpenCode / Gemini CLI / Local models: tucana-code guard check -- <cmd>",
    ...(result.dryRun
      ? [
          "  Observation mode (never blocks):               tucana-code guard check --dry-run -- <cmd>",
        ]
      : []),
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
      "  init [--dry-run] [--currency USD|EUR|MXN|COP|ARS|BRL|CLP|PEN] [--lmstudio] [--local-url <url>] [--local-model <id>] [--skip-claude] [--settings-file <path>] [--budget-file <path>] [--config-file <path>] [--hook-command <cmd>] [--json]",
      "",
    ].join("\n"),
  );
}

export async function runInitCli(args: ReadonlyArray<string>): Promise<void> {
  if (hasFlag(args, "--help") || hasFlag(args, "-h")) {
    printInitUsage();
    return;
  }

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

  const configFilePath = readFlagValue(args, "--config-file");
  const lmstudio = hasFlag(args, "--lmstudio");
  const skipClaudeHook = hasFlag(args, "--skip-claude");
  const dryRun = hasFlag(args, "--dry-run");

  try {
    const result = await initTucana({
      dryRun,
      ...(currency ? { currency } : {}),
      ...(settingsFilePath ? { settingsFilePath } : {}),
      ...(budgetFilePath ? { budgetFilePath } : {}),
      ...(configFilePath ? { configFilePath } : {}),
      ...(hookCommand ? { hookCommand } : {}),
      ...(skipClaudeHook ? { skipClaudeHook: true } : {}),
      ...(lmstudio ? { lmstudio: true } : {}),
      ...(localUrl ? { localUrl } : {}),
      ...(localModel ? { localModel } : {}),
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
