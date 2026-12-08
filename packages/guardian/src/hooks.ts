// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS CLI package.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import {
  DECISION_TRACE_SCHEMA_VERSION,
  type DecisionTraceRecord,
} from "@tucana/jev-core";
import { appendDecisionTraceJsonl } from "@tucana/jev-core/jsonl";

import { resolveDefaultTracePath, resolveTucanaHome } from "./budget.ts";
import { readTucanaConfigCached } from "./config.ts";
import type { Big4AgentId } from "./environmentDetect.ts";
import {
  resolveAntigravityHooksFilePath,
  resolveCodexHooksFilePath,
  resolveGeminiSettingsFilePath,
} from "./environmentDetect.ts";
import { guardCommand, type GuardianVerdict } from "./guardian.ts";
import {
  isTucanaHookCommand,
  resolveDefaultClaudeSettingsPath,
  resolveHookCommandPrefix,
} from "./init.ts";
import type { GuardianProfile } from "./policy.ts";

export type NativeHookAgentId = Exclude<Big4AgentId, "grok">;
export type HookAgentId = NativeHookAgentId | "antigravity";

export type AgentHookProtectionState =
  | "protected"
  | "observing"
  | "not_configured"
  | "disabled_in_agent";

export interface AgentHookStatus {
  readonly agent: HookAgentId;
  readonly configPath: string;
  readonly fileExists: boolean;
  readonly hookConfigured: boolean;
  readonly dryRun: boolean;
  readonly status: AgentHookProtectionState;
  readonly command: string | null;
  readonly detail: string;
  readonly hooksDisabledInConfig?: boolean;
}

export interface InstallHookResult {
  readonly agent: HookAgentId;
  readonly configPath: string;
  readonly backupFilePath: string | null;
  readonly hookCommand: string;
  readonly dryRun: boolean;
  readonly action: "created" | "updated" | "added";
  readonly hooksDisabledInGeminiConfig?: boolean;
}

export interface CodexPreToolHookPayload {
  readonly session_id?: string;
  readonly cwd?: string;
  readonly tool_name?: string;
  readonly tool_input?: {
    readonly command?: string | ReadonlyArray<string>;
    readonly cmd?: string;
  };
}

export interface CodexPreToolHookOutput {
  readonly hookSpecificOutput?: {
    readonly hookEventName: "PreToolUse";
    readonly permissionDecision: "allow" | "deny" | "ask";
    readonly permissionDecisionReason: string;
  };
}

export interface GeminiBeforeToolHookPayload {
  readonly session_id?: string;
  readonly cwd?: string;
  readonly tool_name?: string;
  readonly tool_input?: {
    readonly command?: string;
  };
}

export interface GeminiBeforeToolHookOutput {
  readonly decision?: "allow" | "deny" | "ask";
  readonly reason?: string;
  readonly systemMessage?: string;
}

export const ANTIGRAVITY_HOOK_KEY = "tucana-guardian";

export interface AntigravityPreToolHookPayload {
  readonly conversationId?: string;
  readonly cwd?: string;
  readonly modelName?: string;
  readonly lastUserInput?: string;
  readonly stepIdx?: number;
  readonly toolCall?: {
    readonly id?: string;
    readonly name?: string;
    readonly args?: {
      readonly CommandLine?: string;
      readonly WaitMsBeforeAsync?: number;
    };
  };
}

export interface AntigravityPreToolHookOutput {
  readonly decision: "allow" | "deny" | "ask" | "force_ask";
  readonly reason?: string;
}

export interface AntigravityStopHookPayload {
  readonly conversationId?: string;
  readonly executionNum?: number;
  readonly terminationReason?: string;
  readonly modelName?: string;
  readonly fullyIdle?: boolean;
}

export interface AntigravitySessionStateFile {
  readonly schemaVersion: "0.1.0";
  readonly updatedAt: string;
  readonly turnsObserved: number;
  readonly loopsCaught: number;
  readonly modelCounts: Readonly<Record<string, number>>;
  readonly terminationReasons: Readonly<Record<string, number>>;
  readonly recentByConversation: Readonly<
    Record<
      string,
      {
        readonly lastCommand: string;
        readonly repeatCount: number;
        readonly lastSeenMs: number;
      }
    >
  >;
}

const DRY_RUN_FLAG_PATTERN = /(?:^|\s)--dry-run(?=\s|$)/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function writeBackupSibling(filePath: string, rawContent: string): Promise<string> {
  const isoSafeTs = new Date().toISOString().replace(/[:.]/g, "-");
  const baseBackupPath = `${filePath}.tucana-backup-${isoSafeTs}`;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = attempt === 0 ? baseBackupPath : `${baseBackupPath}-${attempt}`;
    try {
      await NodeFSP.writeFile(candidate, rawContent, { encoding: "utf8", flag: "wx" });
      return candidate;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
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

async function readExistingJsonObject(filePath: string, label: string): Promise<{
  readonly existed: boolean;
  readonly raw: string | null;
  readonly parsed: Record<string, unknown>;
}> {
  let raw: string | null = null;
  try {
    raw = await NodeFSP.readFile(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
    return { existed: false, raw: null, parsed: {} };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(
      `Unable to parse existing ${label} JSON at ${filePath}: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  if (!isPlainObject(parsed)) {
    throw new Error(`Existing ${label} at ${filePath} must be a JSON object.`);
  }
  return { existed: true, raw, parsed };
}

function upsertHookMatcherArray(
  existingList: ReadonlyArray<unknown>,
  resolvedHookCommand: string,
  matcherName: string,
  extraHookFields?: Readonly<Record<string, unknown>>,
): { readonly entries: unknown[]; readonly updatedExisting: boolean } {
  let updatedExisting = false;
  const nextEntries: unknown[] = [];

  for (const entry of existingList) {
    if (!isPlainObject(entry) || !Array.isArray(entry.hooks)) {
      nextEntries.push(entry);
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
            ...extraHookFields,
            type: "command",
            command: resolvedHookCommand,
          });
          updatedExisting = true;
        }
        continue;
      }
      nextEntryHooks.push(hookItem);
    }

    if (entryContainedTucana && nextEntryHooks.length === 0) {
      continue;
    }

    nextEntries.push({
      ...entry,
      ...(entryContainedTucana && entry.matcher === undefined ? { matcher: matcherName } : {}),
      hooks: nextEntryHooks,
    });
  }

  if (!updatedExisting) {
    nextEntries.push({
      matcher: matcherName,
      hooks: [
        {
          ...extraHookFields,
          type: "command",
          command: resolvedHookCommand,
        },
      ],
    });
  }

  return { entries: nextEntries, updatedExisting };
}

function syncDryRunFlagOnCommand(command: string, mode: "active" | "dry-run"): string {
  if (mode === "dry-run") {
    if (DRY_RUN_FLAG_PATTERN.test(command)) return command;
    return `${command.trimEnd()} --dry-run`;
  }
  if (!DRY_RUN_FLAG_PATTERN.test(command)) return command;
  return command
    .replace(/(?:^|\s)--dry-run(?=\s|$)/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function syncHookMatcherArrayDryRun(
  entries: ReadonlyArray<unknown>,
  mode: "active" | "dry-run",
): { readonly modified: boolean; readonly nextEntries: unknown[] } {
  let modified = false;
  const nextEntries = entries.map((entry) => {
    if (!isPlainObject(entry) || !Array.isArray(entry.hooks)) {
      return entry;
    }
    let entryChanged = false;
    const nextHooks = entry.hooks.map((hookItem) => {
      if (
        !isPlainObject(hookItem) ||
        typeof hookItem.command !== "string" ||
        !isTucanaHookCommand(hookItem.command)
      ) {
        return hookItem;
      }
      const nextCommand = syncDryRunFlagOnCommand(hookItem.command, mode);
      if (nextCommand !== hookItem.command) {
        entryChanged = true;
        modified = true;
        return { ...hookItem, command: nextCommand };
      }
      return hookItem;
    });
    return entryChanged ? { ...entry, hooks: nextHooks } : entry;
  });
  return { modified, nextEntries };
}

export async function resolveDefaultCodexHookCommand(options?: {
  readonly dryRun?: boolean;
  readonly pathEnv?: string;
  readonly argv1?: string;
}): Promise<string> {
  const prefix = await resolveHookCommandPrefix(options);
  return options?.dryRun ? `${prefix} hook codex-pretool --dry-run` : `${prefix} hook codex-pretool`;
}

export async function resolveDefaultGeminiHookCommand(options?: {
  readonly dryRun?: boolean;
  readonly pathEnv?: string;
  readonly argv1?: string;
}): Promise<string> {
  const prefix = await resolveHookCommandPrefix(options);
  return options?.dryRun
    ? `${prefix} hook gemini-beforetool --dry-run`
    : `${prefix} hook gemini-beforetool`;
}

export async function resolveDefaultAntigravityHookCommand(options?: {
  readonly dryRun?: boolean;
  readonly event?: "pretool" | "stop";
  readonly pathEnv?: string;
  readonly argv1?: string;
}): Promise<string> {
  const prefix = await resolveHookCommandPrefix(options);
  if (options?.event === "stop") {
    return `${prefix} hook antigravity-stop`;
  }
  return options?.dryRun
    ? `${prefix} hook antigravity-pretool --dry-run`
    : `${prefix} hook antigravity-pretool`;
}

export async function installCodexHook(options?: {
  readonly dryRun?: boolean;
  readonly hooksFilePath?: string;
  readonly hookCommand?: string;
  readonly pathEnv?: string;
  readonly argv1?: string;
  readonly homeDir?: string;
  readonly env?: NodeJS.ProcessEnv;
}): Promise<InstallHookResult> {
  const dryRun = options?.dryRun === true;
  const configPath = resolveCodexHooksFilePath({
    ...(options?.hooksFilePath ? { explicitPath: options.hooksFilePath } : {}),
    ...(options?.homeDir ? { homeDir: options.homeDir } : {}),
    ...(options?.env ? { env: options.env } : {}),
  });
  const custom = options?.hookCommand?.trim();
  const hookCommand =
    custom && custom.length > 0
      ? custom
      : await resolveDefaultCodexHookCommand({
          dryRun,
          ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
          ...(options?.argv1 !== undefined ? { argv1: options.argv1 } : {}),
        });

  const existing = await readExistingJsonObject(configPath, "Codex hooks");
  const backupFilePath =
    existing.raw !== null ? await writeBackupSibling(configPath, existing.raw) : null;

  const useNestedHooks =
    isPlainObject(existing.parsed.hooks) &&
    existing.parsed.PreToolUse === undefined &&
    Array.isArray(existing.parsed.hooks.PreToolUse);

  const rawPreToolUse = useNestedHooks
    ? (existing.parsed.hooks as Record<string, unknown>).PreToolUse
    : existing.parsed.PreToolUse;
  if (rawPreToolUse !== undefined && !Array.isArray(rawPreToolUse)) {
    throw new Error(`Expected "PreToolUse" in ${configPath} to be a JSON array.`);
  }

  const { entries: nextPreToolUse, updatedExisting } = upsertHookMatcherArray(
    rawPreToolUse ?? [],
    hookCommand,
    "Bash",
  );

  const nextObj: Record<string, unknown> = useNestedHooks
    ? {
        ...existing.parsed,
        hooks: {
          ...(existing.parsed.hooks as Record<string, unknown>),
          PreToolUse: nextPreToolUse,
        },
      }
    : {
        ...existing.parsed,
        PreToolUse: nextPreToolUse,
      };

  await writeFileAtomic(configPath, JSON.stringify(nextObj, null, 2) + "\n");
  return {
    agent: "codex",
    configPath,
    backupFilePath,
    hookCommand,
    dryRun,
    action: !existing.existed ? "created" : updatedExisting ? "updated" : "added",
  };
}

export async function installGeminiHook(options?: {
  readonly dryRun?: boolean;
  readonly settingsFilePath?: string;
  readonly hookCommand?: string;
  readonly pathEnv?: string;
  readonly argv1?: string;
  readonly homeDir?: string;
}): Promise<InstallHookResult> {
  const dryRun = options?.dryRun === true;
  const configPath = resolveGeminiSettingsFilePath({
    ...(options?.settingsFilePath ? { explicitPath: options.settingsFilePath } : {}),
    ...(options?.homeDir ? { homeDir: options.homeDir } : {}),
  });
  const custom = options?.hookCommand?.trim();
  const hookCommand =
    custom && custom.length > 0
      ? custom
      : await resolveDefaultGeminiHookCommand({
          dryRun,
          ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
          ...(options?.argv1 !== undefined ? { argv1: options.argv1 } : {}),
        });

  const existing = await readExistingJsonObject(configPath, "Gemini settings");
  const backupFilePath =
    existing.raw !== null ? await writeBackupSibling(configPath, existing.raw) : null;

  const rawHooks = existing.parsed.hooks;
  if (rawHooks !== undefined && !isPlainObject(rawHooks)) {
    throw new Error(`Expected "hooks" in ${configPath} to be a JSON object.`);
  }
  const existingHooks: Record<string, unknown> = rawHooks ? { ...rawHooks } : {};
  const rawBeforeTool = existingHooks.BeforeTool;
  if (rawBeforeTool !== undefined && !Array.isArray(rawBeforeTool)) {
    throw new Error(`Expected "hooks.BeforeTool" in ${configPath} to be a JSON array.`);
  }

  const hooksDisabledInGeminiConfig =
    isPlainObject(existing.parsed.hooksConfig) && existing.parsed.hooksConfig.enabled === false;

  const { entries: nextBeforeTool, updatedExisting } = upsertHookMatcherArray(
    rawBeforeTool ?? [],
    hookCommand,
    "run_shell_command",
    { name: "tucana-guard" },
  );

  const nextSettings: Record<string, unknown> = {
    ...existing.parsed,
    hooks: {
      ...existingHooks,
      BeforeTool: nextBeforeTool,
    },
  };

  await writeFileAtomic(configPath, JSON.stringify(nextSettings, null, 2) + "\n");
  return {
    agent: "gemini",
    configPath,
    backupFilePath,
    hookCommand,
    dryRun,
    action: !existing.existed ? "created" : updatedExisting ? "updated" : "added",
    ...(hooksDisabledInGeminiConfig ? { hooksDisabledInGeminiConfig: true } : {}),
  };
}

export async function installAntigravityHook(options?: {
  readonly dryRun?: boolean;
  readonly hooksFilePath?: string;
  readonly preToolCommand?: string;
  readonly stopCommand?: string;
  readonly pathEnv?: string;
  readonly argv1?: string;
  readonly homeDir?: string;
}): Promise<InstallHookResult> {
  const dryRun = options?.dryRun === true;
  const configPath = resolveAntigravityHooksFilePath({
    ...(options?.hooksFilePath ? { explicitPath: options.hooksFilePath } : {}),
    ...(options?.homeDir ? { homeDir: options.homeDir } : {}),
  });
  const customPre = options?.preToolCommand?.trim();
  const preToolCommand =
    customPre && customPre.length > 0
      ? customPre
      : await resolveDefaultAntigravityHookCommand({
          dryRun,
          event: "pretool",
          ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
          ...(options?.argv1 !== undefined ? { argv1: options.argv1 } : {}),
        });
  const customStop = options?.stopCommand?.trim();
  const stopCommand =
    customStop && customStop.length > 0
      ? customStop
      : await resolveDefaultAntigravityHookCommand({
          event: "stop",
          ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
          ...(options?.argv1 !== undefined ? { argv1: options.argv1 } : {}),
        });

  const existing = await readExistingJsonObject(configPath, "Antigravity hooks");
  const backupFilePath =
    existing.raw !== null ? await writeBackupSibling(configPath, existing.raw) : null;

  const prevNamed = isPlainObject(existing.parsed[ANTIGRAVITY_HOOK_KEY])
    ? existing.parsed[ANTIGRAVITY_HOOK_KEY]
    : undefined;
  const hooksDisabledInConfig = prevNamed?.enabled === false;
  const rawPreToolUse =
    prevNamed && Array.isArray(prevNamed.PreToolUse) ? prevNamed.PreToolUse : [];

  const { entries: nextPreToolUse, updatedExisting } = upsertHookMatcherArray(
    rawPreToolUse,
    preToolCommand,
    "run_command",
    { timeout: 10 },
  );

  const prevStopList = prevNamed && Array.isArray(prevNamed.Stop) ? prevNamed.Stop : [];
  const otherStopHandlers = prevStopList.filter(
    (item) =>
      !(
        isPlainObject(item) &&
        typeof item.command === "string" &&
        isTucanaHookCommand(item.command)
      ),
  );
  const nextStopList = [
    ...otherStopHandlers,
    {
      type: "command",
      command: stopCommand,
      timeout: 5,
    },
  ];

  const nextObj: Record<string, unknown> = {
    ...existing.parsed,
    [ANTIGRAVITY_HOOK_KEY]: {
      ...prevNamed,
      enabled: true,
      PreToolUse: nextPreToolUse,
      Stop: nextStopList,
    },
  };

  await writeFileAtomic(configPath, JSON.stringify(nextObj, null, 2) + "\n");
  return {
    agent: "antigravity",
    configPath,
    backupFilePath,
    hookCommand: preToolCommand,
    dryRun,
    action: !existing.existed ? "created" : updatedExisting || Boolean(prevNamed) ? "updated" : "added",
    ...(hooksDisabledInConfig ? { hooksDisabledInGeminiConfig: true } : {}),
  };
}

function findTucanaHookCommandInMatcherArray(entries: ReadonlyArray<unknown>): string | null {
  for (const entry of entries) {
    if (!isPlainObject(entry) || !Array.isArray(entry.hooks)) continue;
    for (const item of entry.hooks) {
      if (isPlainObject(item) && typeof item.command === "string" && isTucanaHookCommand(item.command)) {
        return item.command;
      }
    }
  }
  return null;
}

export async function inspectAgentHookStatus(options: {
  readonly agent: HookAgentId;
  readonly configPath?: string;
  readonly homeDir?: string;
  readonly env?: NodeJS.ProcessEnv;
}): Promise<AgentHookStatus> {
  const homeDir = options.homeDir?.trim() || NodeOS.homedir();
  const configPath =
    options.configPath?.trim() ||
    (options.agent === "claude"
      ? resolveDefaultClaudeSettingsPath(
          options.homeDir ? NodePath.join(homeDir, ".claude", "settings.json") : undefined,
        )
      : options.agent === "codex"
        ? resolveCodexHooksFilePath({ homeDir, ...(options.env ? { env: options.env } : {}) })
        : options.agent === "antigravity"
          ? resolveAntigravityHooksFilePath({ homeDir })
          : resolveGeminiSettingsFilePath({ homeDir }));

  let raw: string;
  try {
    raw = await NodeFSP.readFile(configPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return {
        agent: options.agent,
        configPath,
        fileExists: false,
        hookConfigured: false,
        dryRun: false,
        status: "not_configured",
        command: null,
        detail: `No hook configured yet (${configPath})`,
      };
    }
    return {
      agent: options.agent,
      configPath,
      fileExists: false,
      hookConfigured: false,
      dryRun: false,
      status: "not_configured",
      command: null,
      detail: `Unable to read ${configPath}: ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      agent: options.agent,
      configPath,
      fileExists: true,
      hookConfigured: false,
      dryRun: false,
      status: "not_configured",
      command: null,
      detail: `Invalid JSON in ${configPath}`,
    };
  }
  if (!isPlainObject(parsed)) {
    return {
      agent: options.agent,
      configPath,
      fileExists: true,
      hookConfigured: false,
      dryRun: false,
      status: "not_configured",
      command: null,
      detail: `Invalid JSON object in ${configPath}`,
    };
  }

  let matcherArray: ReadonlyArray<unknown> | null = null;
  let antigravityHookDisabled = false;
  if (options.agent === "claude") {
    if (isPlainObject(parsed.hooks) && Array.isArray(parsed.hooks.PreToolUse)) {
      matcherArray = parsed.hooks.PreToolUse;
    }
  } else if (options.agent === "codex") {
    if (Array.isArray(parsed.PreToolUse)) {
      matcherArray = parsed.PreToolUse;
    } else if (isPlainObject(parsed.hooks) && Array.isArray(parsed.hooks.PreToolUse)) {
      matcherArray = parsed.hooks.PreToolUse;
    }
  } else if (options.agent === "antigravity") {
    const agyGroup = isPlainObject(parsed[ANTIGRAVITY_HOOK_KEY])
      ? parsed[ANTIGRAVITY_HOOK_KEY]
      : undefined;
    if (agyGroup) {
      antigravityHookDisabled = agyGroup.enabled === false;
      if (Array.isArray(agyGroup.PreToolUse)) {
        matcherArray = agyGroup.PreToolUse;
      }
    }
  } else {
    if (isPlainObject(parsed.hooks) && Array.isArray(parsed.hooks.BeforeTool)) {
      matcherArray = parsed.hooks.BeforeTool;
    }
  }

  const hooksDisabledInConfig =
    antigravityHookDisabled ||
    (options.agent === "gemini" &&
      isPlainObject(parsed.hooksConfig) &&
      parsed.hooksConfig.enabled === false);

  const command = matcherArray ? findTucanaHookCommandInMatcherArray(matcherArray) : null;
  if (!command) {
    return {
      agent: options.agent,
      configPath,
      fileExists: true,
      hookConfigured: false,
      dryRun: false,
      status: hooksDisabledInConfig ? "disabled_in_agent" : "not_configured",
      command: null,
      ...(hooksDisabledInConfig ? { hooksDisabledInConfig: true } : {}),
      detail: hooksDisabledInConfig
        ? `Hooks disabled in ${configPath} (enabled = false)`
        : `No Tucana hook configured in ${configPath}`,
    };
  }

  const dryRun = DRY_RUN_FLAG_PATTERN.test(command);
  if (hooksDisabledInConfig) {
    return {
      agent: options.agent,
      configPath,
      fileExists: true,
      hookConfigured: true,
      dryRun,
      status: "disabled_in_agent",
      command,
      hooksDisabledInConfig: true,
      detail: `Hook saved in ${configPath}, but hook/hooksConfig is disabled`,
    };
  }

  return {
    agent: options.agent,
    configPath,
    fileExists: true,
    hookConfigured: true,
    dryRun,
    status: dryRun ? "observing" : "protected",
    command,
    detail: dryRun ? `Observing (dry-run) via ${configPath}` : `Protected via ${configPath}`,
  };
}

export async function syncAllNativeHooksDryRun(options: {
  readonly mode: "active" | "dry-run";
  readonly claudeSettingsPath?: string;
  readonly codexHooksPath?: string;
  readonly geminiSettingsPath?: string;
  readonly antigravityHooksPath?: string;
  readonly homeDir?: string;
  readonly env?: NodeJS.ProcessEnv;
}): Promise<{
  readonly updatedFiles: ReadonlyArray<string>;
}> {
  const homeDir = options.homeDir?.trim() || NodeOS.homedir();
  const claudePath =
    options.claudeSettingsPath?.trim() ||
    resolveDefaultClaudeSettingsPath(
      options.homeDir ? NodePath.join(homeDir, ".claude", "settings.json") : undefined,
    );
  const codexPath = resolveCodexHooksFilePath({
    ...(options.codexHooksPath ? { explicitPath: options.codexHooksPath } : {}),
    homeDir,
    ...(options.env ? { env: options.env } : {}),
  });
  const geminiPath = resolveGeminiSettingsFilePath({
    ...(options.geminiSettingsPath ? { explicitPath: options.geminiSettingsPath } : {}),
    homeDir,
  });
  const antigravityPath = resolveAntigravityHooksFilePath({
    ...(options.antigravityHooksPath ? { explicitPath: options.antigravityHooksPath } : {}),
    homeDir,
  });

  const updatedFiles: string[] = [];

  // 1. Claude (~/.claude/settings.json -> hooks.PreToolUse)
  try {
    const raw = await NodeFSP.readFile(claudePath, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (isPlainObject(parsed) && isPlainObject(parsed.hooks) && Array.isArray(parsed.hooks.PreToolUse)) {
      const synced = syncHookMatcherArrayDryRun(parsed.hooks.PreToolUse, options.mode);
      if (synced.modified) {
        const next = { ...parsed, hooks: { ...parsed.hooks, PreToolUse: synced.nextEntries } };
        await writeFileAtomic(claudePath, JSON.stringify(next, null, 2) + "\n");
        updatedFiles.push(claudePath);
      }
    }
  } catch {
    // Ignore absent or malformed user config during sync
  }

  // 2. Codex (${CODEX_HOME}/hooks.json -> PreToolUse or hooks.PreToolUse)
  try {
    const raw = await NodeFSP.readFile(codexPath, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (isPlainObject(parsed)) {
      if (Array.isArray(parsed.PreToolUse)) {
        const synced = syncHookMatcherArrayDryRun(parsed.PreToolUse, options.mode);
        if (synced.modified) {
          const next = { ...parsed, PreToolUse: synced.nextEntries };
          await writeFileAtomic(codexPath, JSON.stringify(next, null, 2) + "\n");
          updatedFiles.push(codexPath);
        }
      } else if (isPlainObject(parsed.hooks) && Array.isArray(parsed.hooks.PreToolUse)) {
        const synced = syncHookMatcherArrayDryRun(parsed.hooks.PreToolUse, options.mode);
        if (synced.modified) {
          const next = { ...parsed, hooks: { ...parsed.hooks, PreToolUse: synced.nextEntries } };
          await writeFileAtomic(codexPath, JSON.stringify(next, null, 2) + "\n");
          updatedFiles.push(codexPath);
        }
      }
    }
  } catch {
    // Ignore absent or malformed user config during sync
  }

  // 3. Gemini (~/.gemini/settings.json -> hooks.BeforeTool)
  try {
    const raw = await NodeFSP.readFile(geminiPath, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (isPlainObject(parsed) && isPlainObject(parsed.hooks) && Array.isArray(parsed.hooks.BeforeTool)) {
      const synced = syncHookMatcherArrayDryRun(parsed.hooks.BeforeTool, options.mode);
      if (synced.modified) {
        const next = { ...parsed, hooks: { ...parsed.hooks, BeforeTool: synced.nextEntries } };
        await writeFileAtomic(geminiPath, JSON.stringify(next, null, 2) + "\n");
        updatedFiles.push(geminiPath);
      }
    }
  } catch {
    // Ignore absent or malformed user config during sync
  }

  // 4. Antigravity (~/.gemini/config/hooks.json -> tucana-guardian.PreToolUse)
  try {
    const raw = await NodeFSP.readFile(antigravityPath, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (isPlainObject(parsed) && isPlainObject(parsed[ANTIGRAVITY_HOOK_KEY])) {
      const group = parsed[ANTIGRAVITY_HOOK_KEY];
      if (Array.isArray(group.PreToolUse)) {
        const synced = syncHookMatcherArrayDryRun(group.PreToolUse, options.mode);
        if (synced.modified) {
          const next = {
            ...parsed,
            [ANTIGRAVITY_HOOK_KEY]: { ...group, PreToolUse: synced.nextEntries },
          };
          await writeFileAtomic(antigravityPath, JSON.stringify(next, null, 2) + "\n");
          updatedFiles.push(antigravityPath);
        }
      }
    }
  } catch {
    // Ignore absent or malformed user config during sync
  }

  return { updatedFiles };
}

function verdictToPermissionDecision(verdict: GuardianVerdict): "allow" | "deny" | "ask" {
  if (verdict === "allow") return "allow";
  if (verdict === "block") return "deny";
  return "ask";
}

function isCodexShellToolName(toolName: string | undefined): boolean {
  if (!toolName) return false;
  const normalized = toolName.trim().toLowerCase();
  return (
    normalized === "bash" ||
    normalized === "shell" ||
    normalized === "shell_command" ||
    normalized === "local_shell" ||
    normalized === "exec_command"
  );
}

function extractCodexCommand(payload: CodexPreToolHookPayload): string | null {
  const raw = payload.tool_input?.command ?? payload.tool_input?.cmd;
  if (typeof raw === "string") {
    return raw;
  }
  if (Array.isArray(raw) && raw.every((part) => typeof part === "string")) {
    return raw.join(" ");
  }
  return null;
}

export async function handleCodexPreToolHook(
  rawStdin: string,
  options?: {
    readonly traceFilePath?: string;
    readonly budgetFilePath?: string;
    readonly policyFilePath?: string;
    readonly configFilePath?: string;
    readonly profile?: GuardianProfile;
    readonly dryRun?: boolean;
  },
): Promise<CodexPreToolHookOutput> {
  const trimmed = rawStdin.trim();
  if (!trimmed) return {};
  let payload: CodexPreToolHookPayload;
  try {
    payload = JSON.parse(trimmed) as CodexPreToolHookPayload;
  } catch {
    return {};
  }
  if (!isCodexShellToolName(payload.tool_name)) {
    return {};
  }
  const command = extractCodexCommand(payload);
  if (command === null) {
    return {};
  }

  const result = await guardCommand({
    command,
    ...(payload.cwd ? { cwd: payload.cwd } : {}),
    ...(payload.session_id ? { threadId: payload.session_id } : {}),
    ...(options?.traceFilePath ? { traceFilePath: options.traceFilePath } : {}),
    ...(options?.budgetFilePath ? { budgetFilePath: options.budgetFilePath } : {}),
    ...(options?.policyFilePath ? { policyFilePath: options.policyFilePath } : {}),
    ...(options?.configFilePath ? { configFilePath: options.configFilePath } : {}),
    ...(options?.profile ? { profile: options.profile } : {}),
    ...(options?.dryRun !== undefined ? { dryRun: options.dryRun } : {}),
    extraTags: ["agent:codex"],
  });

  if (result.dryRun) {
    if (result.verdict === "block" || result.verdict === "escalate") {
      const actionLabel = result.verdict === "block" ? "BLOCKED" : "ESCALATED";
      process.stderr.write(`[tucana dry-run] Would have ${actionLabel}: ${result.reason}\n`);
    }
    return {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "allow",
        permissionDecisionReason:
          result.verdict === "allow"
            ? `[dry-run] ${result.reason} (${result.engine}, conf=${result.confidence})`
            : `[dry-run] Would have ${result.verdict === "block" ? "BLOCKED" : "ESCALATED"}: ${result.reason} (${result.engine}, conf=${result.confidence})`,
      },
    };
  }

  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: verdictToPermissionDecision(result.verdict),
      permissionDecisionReason: `${result.reason} (${result.engine}, conf=${result.confidence})`,
    },
  };
}

export async function handleGeminiBeforeToolHook(
  rawStdin: string,
  options?: {
    readonly traceFilePath?: string;
    readonly budgetFilePath?: string;
    readonly policyFilePath?: string;
    readonly configFilePath?: string;
    readonly profile?: GuardianProfile;
    readonly dryRun?: boolean;
  },
): Promise<GeminiBeforeToolHookOutput> {
  const trimmed = rawStdin.trim();
  if (!trimmed) return { decision: "allow" };
  let payload: GeminiBeforeToolHookPayload;
  try {
    payload = JSON.parse(trimmed) as GeminiBeforeToolHookPayload;
  } catch {
    return { decision: "allow" };
  }
  const toolName = payload.tool_name?.trim();
  if (
    (toolName !== "run_shell_command" && toolName !== "shell") ||
    typeof payload.tool_input?.command !== "string"
  ) {
    return { decision: "allow" };
  }

  const result = await guardCommand({
    command: payload.tool_input.command,
    ...(payload.cwd ? { cwd: payload.cwd } : {}),
    ...(payload.session_id ? { threadId: payload.session_id } : {}),
    ...(options?.traceFilePath ? { traceFilePath: options.traceFilePath } : {}),
    ...(options?.budgetFilePath ? { budgetFilePath: options.budgetFilePath } : {}),
    ...(options?.policyFilePath ? { policyFilePath: options.policyFilePath } : {}),
    ...(options?.configFilePath ? { configFilePath: options.configFilePath } : {}),
    ...(options?.profile ? { profile: options.profile } : {}),
    ...(options?.dryRun !== undefined ? { dryRun: options.dryRun } : {}),
    extraTags: ["agent:gemini"],
  });

  if (result.dryRun) {
    if (result.verdict === "block" || result.verdict === "escalate") {
      const actionLabel = result.verdict === "block" ? "BLOCKED" : "ESCALATED";
      process.stderr.write(`[tucana dry-run] Would have ${actionLabel}: ${result.reason}\n`);
    }
    return {
      decision: "allow",
      reason:
        result.verdict === "allow"
          ? `[dry-run] ${result.reason} (${result.engine}, conf=${result.confidence})`
          : `[dry-run] Would have ${result.verdict === "block" ? "BLOCKED" : "ESCALATED"}: ${result.reason} (${result.engine}, conf=${result.confidence})`,
    };
  }

  const decision = verdictToPermissionDecision(result.verdict);
  const reason = `${result.reason} (${result.engine}, conf=${result.confidence})`;
  if (decision === "deny") {
    return {
      decision: "deny",
      reason,
      systemMessage: `Tucana Shield blocked command: ${result.reason}`,
    };
  }
  if (decision === "ask") {
    return {
      decision: "ask",
      reason,
      systemMessage: `Tucana Gray-Zone Check: ${result.reason}`,
    };
  }
  return {
    decision: "allow",
    reason,
  };
}

const ANTIGRAVITY_LOOP_WINDOW_MS = 120_000;
const ANTIGRAVITY_LOOP_THRESHOLD = 3;

export function resolveDefaultAntigravityStatePath(explicitTraceFilePath?: string): string {
  const customEnv = process.env.TUCANA_ANTIGRAVITY_STATE_FILE?.trim();
  if (customEnv && customEnv.length > 0) {
    return customEnv;
  }
  if (explicitTraceFilePath && explicitTraceFilePath.trim().length > 0) {
    const dir = NodePath.dirname(explicitTraceFilePath.trim());
    return NodePath.basename(dir) === "traces"
      ? NodePath.join(NodePath.dirname(dir), "antigravity-state.json")
      : NodePath.join(dir, "antigravity-state.json");
  }
  return NodePath.join(resolveTucanaHome(), "antigravity-state.json");
}

function defaultAntigravityState(): AntigravitySessionStateFile {
  return {
    schemaVersion: "0.1.0",
    updatedAt: new Date().toISOString(),
    turnsObserved: 0,
    loopsCaught: 0,
    modelCounts: {},
    terminationReasons: {},
    recentByConversation: {},
  };
}

export async function readAntigravitySessionState(
  stateFilePath = resolveDefaultAntigravityStatePath(),
): Promise<AntigravitySessionStateFile> {
  try {
    const raw = await NodeFSP.readFile(stateFilePath, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed)) return defaultAntigravityState();
    const modelCounts: Record<string, number> = {};
    if (isPlainObject(parsed.modelCounts)) {
      for (const [k, v] of Object.entries(parsed.modelCounts)) {
        if (typeof v === "number" && Number.isFinite(v) && v >= 0) modelCounts[k] = v;
      }
    }
    const terminationReasons: Record<string, number> = {};
    if (isPlainObject(parsed.terminationReasons)) {
      for (const [k, v] of Object.entries(parsed.terminationReasons)) {
        if (typeof v === "number" && Number.isFinite(v) && v >= 0) terminationReasons[k] = v;
      }
    }
    const recentByConversation: Record<
      string,
      { readonly lastCommand: string; readonly repeatCount: number; readonly lastSeenMs: number }
    > = {};
    if (isPlainObject(parsed.recentByConversation)) {
      for (const [k, v] of Object.entries(parsed.recentByConversation)) {
        if (
          isPlainObject(v) &&
          typeof v.lastCommand === "string" &&
          typeof v.repeatCount === "number" &&
          typeof v.lastSeenMs === "number"
        ) {
          recentByConversation[k] = {
            lastCommand: v.lastCommand,
            repeatCount: v.repeatCount,
            lastSeenMs: v.lastSeenMs,
          };
        }
      }
    }
    return {
      schemaVersion: "0.1.0",
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
      turnsObserved:
        typeof parsed.turnsObserved === "number" && Number.isFinite(parsed.turnsObserved)
          ? Math.max(0, parsed.turnsObserved)
          : 0,
      loopsCaught:
        typeof parsed.loopsCaught === "number" && Number.isFinite(parsed.loopsCaught)
          ? Math.max(0, parsed.loopsCaught)
          : 0,
      modelCounts,
      terminationReasons,
      recentByConversation,
    };
  } catch {
    return defaultAntigravityState();
  }
}

function pruneConversationMap<T>(record: Record<string, T>, maxEntries = 20): Record<string, T> {
  const keys = Object.keys(record);
  if (keys.length <= maxEntries) return record;
  const trimmed: Record<string, T> = {};
  for (const k of keys.slice(-maxEntries)) {
    trimmed[k] = record[k]!;
  }
  return trimmed;
}

function normalizeModelName(rawModel: string | undefined): string | null {
  if (!rawModel) return null;
  const trimmed = rawModel.trim();
  if (!trimmed || trimmed.toLowerCase() === "auto" || trimmed.toLowerCase() === "unknown") {
    return null;
  }
  return trimmed.slice(0, 80);
}

export async function handleAntigravityPreToolHook(
  rawStdin: string,
  options?: {
    readonly traceFilePath?: string;
    readonly budgetFilePath?: string;
    readonly policyFilePath?: string;
    readonly configFilePath?: string;
    readonly stateFilePath?: string;
    readonly profile?: GuardianProfile;
    readonly dryRun?: boolean;
  },
): Promise<AntigravityPreToolHookOutput> {
  const trimmed = rawStdin.trim();
  if (!trimmed) return { decision: "allow" };
  let payload: AntigravityPreToolHookPayload;
  try {
    payload = JSON.parse(trimmed) as AntigravityPreToolHookPayload;
  } catch {
    return { decision: "allow" };
  }

  const toolName = payload.toolCall?.name?.trim();
  const command = payload.toolCall?.args?.CommandLine;
  if (toolName !== "run_command" || typeof command !== "string") {
    return { decision: "allow" };
  }

  const traceFilePath = options?.traceFilePath ?? resolveDefaultTracePath();
  const stateFilePath =
    options?.stateFilePath ?? resolveDefaultAntigravityStatePath(options?.traceFilePath);
  const convId = payload.conversationId?.trim() || "antigravity-default";
  const normalizedCmd = command.trim().replace(/\s+/g, " ");
  const modelName = normalizeModelName(payload.modelName);
  const savedCfg = options?.dryRun === undefined ? await readTucanaConfigCached(options?.configFilePath) : undefined;
  const effectiveDryRun = options?.dryRun ?? savedCfg?.system0 === "dry-run";

  // Check for identical retry loop within the same Antigravity conversation
  const nowMs = Date.now();
  let repeatCount = 1;
  try {
    const state = await readAntigravitySessionState(stateFilePath);
    const prev = state.recentByConversation[convId];
    if (
      prev &&
      prev.lastCommand === normalizedCmd &&
      nowMs - prev.lastSeenMs <= ANTIGRAVITY_LOOP_WINDOW_MS
    ) {
      repeatCount = prev.repeatCount + 1;
    }
    const isLoopBreak = repeatCount >= ANTIGRAVITY_LOOP_THRESHOLD;
    const nextModels = { ...state.modelCounts };
    if (modelName) {
      nextModels[modelName] = (nextModels[modelName] ?? 0) + 1;
    }
    const nextConversations = pruneConversationMap({
      ...state.recentByConversation,
      [convId]: {
        lastCommand: normalizedCmd,
        repeatCount,
        lastSeenMs: nowMs,
      },
    });
    const nextState: AntigravitySessionStateFile = {
      ...state,
      updatedAt: new Date(nowMs).toISOString(),
      loopsCaught: state.loopsCaught + (isLoopBreak ? 1 : 0),
      modelCounts: nextModels,
      recentByConversation: nextConversations,
    };
    await writeFileAtomic(stateFilePath, JSON.stringify(nextState, null, 2) + "\n");

    if (isLoopBreak) {
      const cmdHash = NodeCrypto.createHash("sha256").update(normalizedCmd, "utf8").digest("hex").slice(0, 12);
      const loopTrace: DecisionTraceRecord = {
        schema_version: DECISION_TRACE_SCHEMA_VERSION,
        trace_id: `tucana-loop-${NodeCrypto.randomUUID()}`,
        timestamp: new Date(nowMs).toISOString(),
        source: "tucana-code",
        model: "noul-loop-breaker",
        model_mode: "local",
        latency_ms: 0.2,
        cost_usd: 0,
        primitive: "noul",
        schema_name: "loop_breaker",
        input_state: {
          action_fingerprint: `run_command:${cmdHash}`,
          repeat_count: repeatCount,
          command: normalizedCmd.slice(0, 240),
        },
        prediction: {
          value: true,
          probabilities: { stuck: 0.86, progressing: 0.14 },
          confidence: 0.86,
        },
        human_feedback: null,
        metadata: {
          thread_id: convId,
          action: "reorient",
          loop_kind: "identical_command_retry",
          reorientation_hint:
            "Identical shell command repeated in this conversation; pause to inspect root cause and save subscription quota.",
          tags: [
            "efficiency",
            "loop_breaker",
            "reorient",
            "identical_command_retry",
            "agent:antigravity",
            ...(effectiveDryRun ? ["dry_run"] : []),
          ],
        },
      };
      await appendDecisionTraceJsonl(traceFilePath, loopTrace);
    }
  } catch {
    // State/loop persistence is best-effort and must never stall Antigravity
  }

  const result = await guardCommand({
    command,
    ...(payload.cwd ? { cwd: payload.cwd } : {}),
    threadId: convId,
    traceFilePath,
    ...(options?.budgetFilePath ? { budgetFilePath: options.budgetFilePath } : {}),
    ...(options?.policyFilePath ? { policyFilePath: options.policyFilePath } : {}),
    ...(options?.configFilePath ? { configFilePath: options.configFilePath } : {}),
    ...(options?.profile ? { profile: options.profile } : {}),
    ...(options?.dryRun !== undefined ? { dryRun: options.dryRun } : {}),
    extraTags: ["agent:antigravity", ...(modelName ? [`model:${modelName}`] : [])],
  });

  const loopWarned = repeatCount >= ANTIGRAVITY_LOOP_THRESHOLD;
  if (result.dryRun) {
    if (result.verdict === "block" || result.verdict === "escalate" || loopWarned) {
      const actionLabel =
        result.verdict === "block" ? "BLOCKED" : loopWarned ? "LOOP-GUARDED" : "ESCALATED";
      process.stderr.write(`[tucana dry-run] Would have ${actionLabel}: ${result.reason}\n`);
    }
    return {
      decision: "allow",
      reason: loopWarned
        ? `[dry-run] Loop Guard: identical command repeated ${repeatCount}x (${result.engine})`
        : `[dry-run] ${result.verdict.toUpperCase()}: ${result.reason}`,
    };
  }

  if (result.verdict === "block") {
    return {
      decision: "deny",
      reason: `${result.reason} (${result.engine}, conf=${result.confidence})`,
    };
  }

  if (loopWarned) {
    return {
      decision: "ask",
      reason: `Tucana Loop Guard: same command repeated ${repeatCount} times in this session. Approve only if intentional to avoid wasting subscription turns.`,
    };
  }

  if (result.verdict === "escalate") {
    return {
      decision: "ask",
      reason: `${result.reason} (${result.engine}, conf=${result.confidence})`,
    };
  }

  return {
    decision: "allow",
    reason: `${result.reason} (${result.engine}, conf=${result.confidence})`,
  };
}

export async function handleAntigravityStopHook(
  rawStdin: string,
  options?: {
    readonly stateFilePath?: string;
    readonly traceFilePath?: string;
  },
): Promise<Record<string, never>> {
  const trimmed = rawStdin.trim();
  if (!trimmed) return {};
  let payload: AntigravityStopHookPayload;
  try {
    payload = JSON.parse(trimmed) as AntigravityStopHookPayload;
  } catch {
    return {};
  }

  const stateFilePath =
    options?.stateFilePath ?? resolveDefaultAntigravityStatePath(options?.traceFilePath);
  try {
    const state = await readAntigravitySessionState(stateFilePath);
    const modelName = normalizeModelName(payload.modelName);
    const nextModels = { ...state.modelCounts };
    if (modelName) {
      nextModels[modelName] = (nextModels[modelName] ?? 0) + 1;
    }
    const termReason = payload.terminationReason?.trim() || "UNKNOWN";
    const nextReasons = {
      ...state.terminationReasons,
      [termReason]: (state.terminationReasons[termReason] ?? 0) + 1,
    };
    const nextState: AntigravitySessionStateFile = {
      ...state,
      updatedAt: new Date().toISOString(),
      turnsObserved: state.turnsObserved + 1,
      modelCounts: nextModels,
      terminationReasons: nextReasons,
    };
    await writeFileAtomic(stateFilePath, JSON.stringify(nextState, null, 2) + "\n");
  } catch {
    // Stop hook never blocks turn completion
  }
  return {};
}
