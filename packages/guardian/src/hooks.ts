// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS CLI package.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import type { Big4AgentId } from "./environmentDetect.ts";
import {
  detectAntigravityApp,
  detectInstalledAgentClis,
  resolveAntigravityHooksFilePath,
  resolveCodexHooksFilePath,
  resolveGeminiSettingsFilePath,
} from "./environmentDetect.ts";
import type { GuardianLanguage } from "./guardian.ts";
import {
  classifyToolKind,
  extractPatchTargetPaths,
  handleNormalizedPostToolEvent,
  handleNormalizedPreToolEvent,
  handleNormalizedStopEvent,
  matchSensitiveWritePath,
  type HookCoreOptions,
  type NormalizedToolKind,
} from "./hookCore.ts";
import {
  isTucanaHookCommand,
  resolveDefaultClaudeSettingsPath,
  resolveHookCommandPrefix,
} from "./init.ts";
import type { GuardianProfile } from "./policy.ts";

export * from "./hookCore.ts";

export type NativeHookAgentId = Exclude<Big4AgentId, "grok">;
export type HookAgentId = NativeHookAgentId | "antigravity";

export type AgentHookProtectionState =
  | "protected"
  | "observing"
  | "not_configured"
  | "disabled_in_agent"
  | "stale_hook";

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
  readonly model?: string;
  readonly model_name?: string;
  readonly tool_name?: string;
  readonly tool_input?: {
    readonly command?: string | ReadonlyArray<string>;
    readonly cmd?: string;
    readonly file_path?: string;
    readonly path?: string;
    readonly target_file?: string;
    readonly filepath?: string;
    readonly patch?: string;
    readonly input?: string;
    readonly diff?: string;
  };
}

export interface CodexPreToolHookOutput {
  readonly hookSpecificOutput?: {
    readonly hookEventName: "PreToolUse";
    readonly permissionDecision: "allow" | "deny" | "ask";
    readonly permissionDecisionReason: string;
  };
}

export interface CodexPostToolHookPayload extends CodexPreToolHookPayload {
  readonly tool_response?: unknown;
  readonly exit_code?: number;
  readonly exitCode?: number;
  readonly stderr?: string;
  readonly error?: unknown;
  readonly is_error?: boolean;
  readonly isError?: boolean;
}

export interface CodexPostToolHookOutput {
  readonly systemMessage?: string;
  readonly hookSpecificOutput?: {
    readonly hookEventName: "PostToolUse";
    readonly additionalContext?: string;
  };
}

export interface ClaudePostToolHookPayload {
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
  readonly tool_response?: unknown;
  readonly exit_code?: number;
  readonly exitCode?: number;
  readonly stderr?: string;
  readonly error?: unknown;
  readonly is_error?: boolean;
  readonly isError?: boolean;
}

export interface ClaudePostToolHookOutput {
  readonly systemMessage?: string;
  readonly hookSpecificOutput?: {
    readonly hookEventName: "PostToolUse";
    readonly additionalContext?: string;
  };
}

export interface ClaudeStopHookPayload {
  readonly session_id?: string;
  readonly cwd?: string;
  readonly model?: string;
  readonly model_name?: string;
  readonly transcript_path?: string;
  readonly transcriptPath?: string;
  readonly termination_reason?: string;
  readonly reason?: string;
  readonly stop_hook_active?: boolean;
}

export interface GeminiBeforeToolHookPayload {
  readonly session_id?: string;
  readonly cwd?: string;
  readonly model?: string;
  readonly model_name?: string;
  readonly tool_name?: string;
  readonly tool_input?: {
    readonly command?: string;
    readonly file_path?: string;
    readonly path?: string;
    readonly target_file?: string;
    readonly filename?: string;
  };
}

export interface GeminiBeforeToolHookOutput {
  readonly decision?: "allow" | "deny" | "ask";
  readonly reason?: string;
  readonly systemMessage?: string;
}

export interface GeminiAfterToolHookPayload extends GeminiBeforeToolHookPayload {
  readonly tool_response?: unknown;
  readonly exit_code?: number;
  readonly exitCode?: number;
  readonly stderr?: string;
  readonly error?: unknown;
  readonly is_error?: boolean;
  readonly isError?: boolean;
}

export interface GeminiAfterToolHookOutput {
  readonly decision?: "allow" | "deny" | "ask";
  readonly systemMessage?: string;
  readonly hookSpecificOutput?: {
    readonly hookEventName: "AfterTool";
    readonly additionalContext?: string;
  };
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
      readonly TargetFile?: string;
      readonly targetFile?: string;
      readonly target_file?: string;
      readonly Path?: string;
      readonly path?: string;
      readonly FilePath?: string;
      readonly filePath?: string;
      readonly file_path?: string;
    };
  };
}

export interface AntigravityPreToolHookOutput {
  readonly decision: "allow" | "deny" | "ask" | "force_ask";
  readonly reason?: string;
}

export interface AntigravityPostToolHookPayload extends AntigravityPreToolHookPayload {
  readonly toolResult?: unknown;
  readonly exitCode?: number;
  readonly exit_code?: number;
  readonly stderr?: string;
  readonly error?: unknown;
  readonly isError?: boolean;
  readonly is_error?: boolean;
}

export interface AntigravityPostToolHookOutput {
  readonly decision?: "allow" | "deny" | "ask";
  readonly reason?: string;
  readonly systemMessage?: string;
  readonly reorientationHint?: string;
}

export interface AntigravityStopHookPayload {
  readonly conversationId?: string;
  readonly cwd?: string;
  readonly executionNum?: number;
  readonly terminationReason?: string;
  readonly modelName?: string;
  readonly fullyIdle?: boolean;
  readonly transcriptPath?: string;
  readonly transcript_path?: string;
}

const DRY_RUN_FLAG_PATTERN = /(?:^|\s)--dry-run(?=\s|$)/;

const EXTRA_TUCANA_HOOK_PATTERN =
  /\b(?:claude-posttool|claude-stop|codex-posttool|gemini-aftertool|antigravity-posttool)\b/i;

function isAnyTucanaHookCommand(command: string, targetCommand?: string): boolean {
  if (isTucanaHookCommand(command, targetCommand)) {
    return true;
  }
  return EXTRA_TUCANA_HOOK_PATTERN.test(command);
}

type HookPrefixForwardOptions = {
  readonly pathEnv?: string;
  readonly argv1?: string;
  readonly homeDir?: string;
  readonly execPath?: string;
};

async function resolveHookPrefixWithOverrides(
  options?: HookPrefixForwardOptions,
): Promise<string> {
  const forwarded: HookPrefixForwardOptions = {
    ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
    ...(options?.argv1 !== undefined ? { argv1: options.argv1 } : {}),
    ...(options?.homeDir !== undefined ? { homeDir: options.homeDir } : {}),
    ...(options?.execPath !== undefined ? { execPath: options.execPath } : {}),
  };
  return resolveHookCommandPrefix(forwarded);
}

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
        isAnyTucanaHookCommand(hookItem.command, resolvedHookCommand)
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
        !isAnyTucanaHookCommand(hookItem.command)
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
  readonly event?: "pretool" | "posttool";
  readonly pathEnv?: string;
  readonly argv1?: string;
  readonly homeDir?: string;
  readonly execPath?: string;
}): Promise<string> {
  const prefix = await resolveHookPrefixWithOverrides(options);
  if (options?.event === "posttool") {
    return `${prefix} hook codex-posttool`;
  }
  return options?.dryRun ? `${prefix} hook codex-pretool --dry-run` : `${prefix} hook codex-pretool`;
}

export async function resolveDefaultGeminiHookCommand(options?: {
  readonly dryRun?: boolean;
  readonly event?: "beforetool" | "aftertool";
  readonly pathEnv?: string;
  readonly argv1?: string;
  readonly homeDir?: string;
  readonly execPath?: string;
}): Promise<string> {
  const prefix = await resolveHookPrefixWithOverrides(options);
  if (options?.event === "aftertool") {
    return `${prefix} hook gemini-aftertool`;
  }
  return options?.dryRun
    ? `${prefix} hook gemini-beforetool --dry-run`
    : `${prefix} hook gemini-beforetool`;
}

export async function resolveDefaultAntigravityHookCommand(options?: {
  readonly dryRun?: boolean;
  readonly event?: "pretool" | "posttool" | "stop";
  readonly pathEnv?: string;
  readonly argv1?: string;
  readonly homeDir?: string;
  readonly execPath?: string;
}): Promise<string> {
  const prefix = await resolveHookPrefixWithOverrides(options);
  if (options?.event === "stop") {
    return `${prefix} hook antigravity-stop`;
  }
  if (options?.event === "posttool") {
    return `${prefix} hook antigravity-posttool`;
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
  readonly execPath?: string;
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
          ...(options?.homeDir !== undefined ? { homeDir: options.homeDir } : {}),
          ...(options?.execPath !== undefined ? { execPath: options.execPath } : {}),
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
  readonly execPath?: string;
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
          ...(options?.homeDir !== undefined ? { homeDir: options.homeDir } : {}),
          ...(options?.execPath !== undefined ? { execPath: options.execPath } : {}),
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
  readonly postToolCommand?: string;
  readonly stopCommand?: string;
  readonly pathEnv?: string;
  readonly argv1?: string;
  readonly homeDir?: string;
  readonly execPath?: string;
}): Promise<InstallHookResult> {
  const dryRun = options?.dryRun === true;
  const configPath = resolveAntigravityHooksFilePath({
    ...(options?.hooksFilePath ? { explicitPath: options.hooksFilePath } : {}),
    ...(options?.homeDir ? { homeDir: options.homeDir } : {}),
  });
  const sharedPrefixOpts = {
    ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
    ...(options?.argv1 !== undefined ? { argv1: options.argv1 } : {}),
    ...(options?.homeDir !== undefined ? { homeDir: options.homeDir } : {}),
    ...(options?.execPath !== undefined ? { execPath: options.execPath } : {}),
  };
  const customPre = options?.preToolCommand?.trim();
  const preToolCommand =
    customPre && customPre.length > 0
      ? customPre
      : await resolveDefaultAntigravityHookCommand({
          dryRun,
          event: "pretool",
          ...sharedPrefixOpts,
        });
  const customPost = options?.postToolCommand?.trim();
  const postToolCommand =
    customPost && customPost.length > 0
      ? customPost
      : await resolveDefaultAntigravityHookCommand({
          event: "posttool",
          ...sharedPrefixOpts,
        });
  const customStop = options?.stopCommand?.trim();
  const stopCommand =
    customStop && customStop.length > 0
      ? customStop
      : await resolveDefaultAntigravityHookCommand({
          event: "stop",
          ...sharedPrefixOpts,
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
  const rawPostToolUse =
    prevNamed && Array.isArray(prevNamed.PostToolUse) ? prevNamed.PostToolUse : [];

  const { entries: nextPreToolUse, updatedExisting } = upsertHookMatcherArray(
    rawPreToolUse,
    preToolCommand,
    "run_command",
    { timeout: 10 },
  );

  const { entries: nextPostToolUse } = upsertHookMatcherArray(
    rawPostToolUse,
    postToolCommand,
    "run_command|write_to_file|replace_file_content|multi_replace_file_content",
    { timeout: 5 },
  );

  const prevStopList = prevNamed && Array.isArray(prevNamed.Stop) ? prevNamed.Stop : [];
  const otherStopHandlers = prevStopList.filter(
    (item) =>
      !(
        isPlainObject(item) &&
        typeof item.command === "string" &&
        isAnyTucanaHookCommand(item.command)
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
      PostToolUse: nextPostToolUse,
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
      if (isPlainObject(item) && typeof item.command === "string" && isAnyTucanaHookCommand(item.command)) {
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

export function resolveEffectiveAgentHookStatus(
  hookStatus: AgentHookStatus,
  installed: boolean,
): AgentHookStatus {
  if (!installed) {
    if (hookStatus.hookConfigured) {
      return {
        ...hookStatus,
        status: "stale_hook",
        detail: `Not installed (stale hook in ${hookStatus.configPath})`,
      };
    }
    if (hookStatus.status !== "not_configured") {
      return {
        ...hookStatus,
        status: "not_configured",
      };
    }
  }
  return hookStatus;
}

export interface ReconcileOrphanedHooksOptions {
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
}

export interface ReconcileOrphanedHooksResult {
  readonly prunedAgents: ReadonlyArray<HookAgentId>;
  readonly removedFiles: ReadonlyArray<string>;
  readonly updatedFiles: ReadonlyArray<string>;
}

function pruneTucanaFromHookList(entries: ReadonlyArray<unknown>): {
  readonly modified: boolean;
  readonly nextEntries: unknown[];
} {
  let modified = false;
  const nextEntries: unknown[] = [];

  for (const entry of entries) {
    if (!isPlainObject(entry)) {
      nextEntries.push(entry);
      continue;
    }

    if (
      typeof entry.command === "string" &&
      !Array.isArray(entry.hooks) &&
      isAnyTucanaHookCommand(entry.command)
    ) {
      modified = true;
      continue;
    }

    if (Array.isArray(entry.hooks)) {
      let entryModified = false;
      const nextHooks: unknown[] = [];
      for (const hookItem of entry.hooks) {
        if (
          isPlainObject(hookItem) &&
          typeof hookItem.command === "string" &&
          isAnyTucanaHookCommand(hookItem.command)
        ) {
          entryModified = true;
          modified = true;
          continue;
        }
        nextHooks.push(hookItem);
      }

      if (entryModified) {
        if (nextHooks.length === 0) {
          continue;
        }
        nextEntries.push({
          ...entry,
          hooks: nextHooks,
        });
      } else {
        nextEntries.push(entry);
      }
      continue;
    }

    nextEntries.push(entry);
  }

  return { modified, nextEntries };
}

function pruneTucanaFromEventsObject(
  container: Record<string, unknown>,
  eventKeys: ReadonlyArray<string>,
): {
  readonly modified: boolean;
  readonly nextContainer: Record<string, unknown>;
} {
  let modified = false;
  const nextContainer: Record<string, unknown> = { ...container };

  for (const key of eventKeys) {
    const value = nextContainer[key];
    if (!Array.isArray(value)) continue;
    const pruned = pruneTucanaFromHookList(value);
    if (!pruned.modified) continue;
    modified = true;
    if (pruned.nextEntries.length === 0) {
      delete nextContainer[key];
    } else {
      nextContainer[key] = pruned.nextEntries;
    }
  }

  return { modified, nextContainer };
}

async function persistOrRemovePrunedJsonFile(
  filePath: string,
  nextRoot: Record<string, unknown>,
): Promise<"removed" | "updated"> {
  if (Object.keys(nextRoot).length === 0) {
    await NodeFSP.unlink(filePath);
    return "removed";
  }
  await writeFileAtomic(filePath, JSON.stringify(nextRoot, null, 2) + "\n");
  return "updated";
}

export async function reconcileOrphanedAgentHooks(
  options?: ReconcileOrphanedHooksOptions,
): Promise<ReconcileOrphanedHooksResult> {
  const homeDir = options?.homeDir?.trim() || NodeOS.homedir();
  const env = options?.env ?? process.env;
  const claudePath =
    options?.claudeSettingsPath?.trim() ||
    resolveDefaultClaudeSettingsPath(
      options?.homeDir ? NodePath.join(homeDir, ".claude", "settings.json") : undefined,
    );
  const codexPath = resolveCodexHooksFilePath({
    ...(options?.codexHooksPath ? { explicitPath: options.codexHooksPath } : {}),
    homeDir,
    env,
  });
  const geminiPath = resolveGeminiSettingsFilePath({
    ...(options?.geminiSettingsPath ? { explicitPath: options.geminiSettingsPath } : {}),
    homeDir,
  });
  const antigravityPath = resolveAntigravityHooksFilePath({
    ...(options?.antigravityHooksPath ? { explicitPath: options.antigravityHooksPath } : {}),
    homeDir,
  });

  const [detectedAgents, detectedAntigravity] = await Promise.all([
    detectInstalledAgentClis({
      homeDir,
      env,
      claudeSettingsPath: claudePath,
      codexHooksPath: codexPath,
      geminiSettingsPath: geminiPath,
      ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
      ...(options?.platform !== undefined ? { platform: options.platform } : {}),
      ...(options?.systemBinDirs !== undefined ? { systemBinDirs: options.systemBinDirs } : {}),
    }),
    detectAntigravityApp({
      homeDir,
      env,
      hooksFilePath: antigravityPath,
      ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
      ...(options?.platform !== undefined ? { platform: options.platform } : {}),
      ...(options?.systemBinDirs !== undefined ? { systemBinDirs: options.systemBinDirs } : {}),
      ...(options?.antigravityAppPaths !== undefined
        ? { appPaths: options.antigravityAppPaths }
        : {}),
    }),
  ]);

  const installedByAgent: Record<HookAgentId, boolean> = {
    antigravity: detectedAntigravity.installed,
    claude: detectedAgents.find((a) => a.id === "claude")?.installed ?? false,
    codex: detectedAgents.find((a) => a.id === "codex")?.installed ?? false,
    gemini: detectedAgents.find((a) => a.id === "gemini")?.installed ?? false,
  };

  const prunedAgents: HookAgentId[] = [];
  const removedFiles: string[] = [];
  const updatedFiles: string[] = [];

  // 1. Antigravity (~/.gemini/config/hooks.json -> tucana-guardian)
  if (!installedByAgent.antigravity) {
    try {
      const raw = await NodeFSP.readFile(antigravityPath, "utf8");
      const parsed: unknown = JSON.parse(raw);
      if (isPlainObject(parsed) && isPlainObject(parsed[ANTIGRAVITY_HOOK_KEY])) {
        const prunedGroup = pruneTucanaFromEventsObject(parsed[ANTIGRAVITY_HOOK_KEY], [
          "PreToolUse",
          "PostToolUse",
          "Stop",
        ]);
        if (prunedGroup.modified) {
          const nextRoot: Record<string, unknown> = { ...parsed };
          const remainingGroupKeys = Object.keys(prunedGroup.nextContainer).filter(
            (key) => key !== "enabled",
          );
          if (remainingGroupKeys.length === 0) {
            delete nextRoot[ANTIGRAVITY_HOOK_KEY];
          } else {
            nextRoot[ANTIGRAVITY_HOOK_KEY] = prunedGroup.nextContainer;
          }
          const outcome = await persistOrRemovePrunedJsonFile(antigravityPath, nextRoot);
          prunedAgents.push("antigravity");
          if (outcome === "removed") removedFiles.push(antigravityPath);
          else updatedFiles.push(antigravityPath);
        }
      }
    } catch {
      // Best-effort: ignore absent, corrupt, or read-only files
    }
  }

  // 2. Claude (~/.claude/settings.json -> hooks.PreToolUse|PostToolUse|Stop)
  if (!installedByAgent.claude) {
    try {
      const raw = await NodeFSP.readFile(claudePath, "utf8");
      const parsed: unknown = JSON.parse(raw);
      if (isPlainObject(parsed) && isPlainObject(parsed.hooks)) {
        const prunedHooks = pruneTucanaFromEventsObject(parsed.hooks, [
          "PreToolUse",
          "PostToolUse",
          "Stop",
        ]);
        if (prunedHooks.modified) {
          const nextRoot: Record<string, unknown> = { ...parsed };
          if (Object.keys(prunedHooks.nextContainer).length === 0) {
            delete nextRoot.hooks;
          } else {
            nextRoot.hooks = prunedHooks.nextContainer;
          }
          const outcome = await persistOrRemovePrunedJsonFile(claudePath, nextRoot);
          prunedAgents.push("claude");
          if (outcome === "removed") removedFiles.push(claudePath);
          else updatedFiles.push(claudePath);
        }
      }
    } catch {
      // Best-effort: ignore absent, corrupt, or read-only files
    }
  }

  // 3. Codex (${CODEX_HOME}/hooks.json -> PreToolUse|PostToolUse or hooks.*)
  if (!installedByAgent.codex) {
    try {
      const raw = await NodeFSP.readFile(codexPath, "utf8");
      const parsed: unknown = JSON.parse(raw);
      if (isPlainObject(parsed)) {
        const prunedTop = pruneTucanaFromEventsObject(parsed, ["PreToolUse", "PostToolUse"]);
        let modified = prunedTop.modified;
        const nextRoot: Record<string, unknown> = prunedTop.nextContainer;
        if (isPlainObject(nextRoot.hooks)) {
          const prunedNested = pruneTucanaFromEventsObject(nextRoot.hooks, [
            "PreToolUse",
            "PostToolUse",
          ]);
          if (prunedNested.modified) {
            modified = true;
            if (Object.keys(prunedNested.nextContainer).length === 0) {
              delete nextRoot.hooks;
            } else {
              nextRoot.hooks = prunedNested.nextContainer;
            }
          }
        }
        if (modified) {
          const outcome = await persistOrRemovePrunedJsonFile(codexPath, nextRoot);
          prunedAgents.push("codex");
          if (outcome === "removed") removedFiles.push(codexPath);
          else updatedFiles.push(codexPath);
        }
      }
    } catch {
      // Best-effort: ignore absent, corrupt, or read-only files
    }
  }

  // 4. Gemini (~/.gemini/settings.json -> hooks.BeforeTool|AfterTool)
  if (!installedByAgent.gemini) {
    try {
      const raw = await NodeFSP.readFile(geminiPath, "utf8");
      const parsed: unknown = JSON.parse(raw);
      if (isPlainObject(parsed) && isPlainObject(parsed.hooks)) {
        const prunedHooks = pruneTucanaFromEventsObject(parsed.hooks, [
          "BeforeTool",
          "AfterTool",
        ]);
        if (prunedHooks.modified) {
          const nextRoot: Record<string, unknown> = { ...parsed };
          if (Object.keys(prunedHooks.nextContainer).length === 0) {
            delete nextRoot.hooks;
          } else {
            nextRoot.hooks = prunedHooks.nextContainer;
          }
          const outcome = await persistOrRemovePrunedJsonFile(geminiPath, nextRoot);
          prunedAgents.push("gemini");
          if (outcome === "removed") removedFiles.push(geminiPath);
          else updatedFiles.push(geminiPath);
        }
      }
    } catch {
      // Best-effort: ignore absent, corrupt, or read-only files
    }
  }

  return { prunedAgents, removedFiles, updatedFiles };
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

function readNonEmptyString(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.length > 0) return trimmed;
  }
  return undefined;
}

function readNumericCode(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.trunc(value);
  }
  return undefined;
}

function extractCommandString(
  raw: string | ReadonlyArray<string> | undefined,
): string | undefined {
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw) && raw.every((part) => typeof part === "string")) {
    return raw.join(" ");
  }
  return undefined;
}

function pickTargetPath(
  candidates: ReadonlyArray<string | undefined>,
  options?: { readonly cwd?: string; readonly homeDir?: string },
): string | undefined {
  const clean = candidates
    .map((item) => readNonEmptyString(item))
    .filter((item): item is string => item !== undefined);
  if (clean.length === 0) return undefined;
  for (const candidate of clean) {
    if (matchSensitiveWritePath(candidate, options).matched) {
      return candidate;
    }
  }
  return clean[0];
}

function extractCodexTargetPath(
  toolInput: CodexPreToolHookPayload["tool_input"],
  options?: { readonly cwd?: string; readonly homeDir?: string },
): string | undefined {
  if (!toolInput) return undefined;
  const direct = pickTargetPath(
    [toolInput.file_path, toolInput.path, toolInput.target_file, toolInput.filepath],
    options,
  );
  if (direct) return direct;
  const patchText =
    readNonEmptyString(toolInput.patch) ??
    readNonEmptyString(toolInput.input) ??
    readNonEmptyString(toolInput.diff);
  if (!patchText) return undefined;
  const patchPaths = extractPatchTargetPaths(patchText);
  return pickTargetPath(patchPaths, options);
}

function extractErrorFieldText(raw: unknown): string | undefined {
  const direct = readNonEmptyString(raw);
  if (direct) return direct;
  if (isPlainObject(raw)) {
    return (
      readNonEmptyString(raw.message) ??
      readNonEmptyString(raw.error) ??
      readNonEmptyString(raw.detail)
    );
  }
  return undefined;
}

function extractToolErrorDetails(
  payload: {
    readonly exit_code?: number;
    readonly exitCode?: number;
    readonly stderr?: string;
    readonly error?: unknown;
    readonly is_error?: boolean;
    readonly isError?: boolean;
  },
  nestedResponse: unknown,
): {
  readonly exitCode?: number;
  readonly stderrSnippet?: string;
  readonly isError: boolean;
} {
  const respObj = isPlainObject(nestedResponse) ? nestedResponse : undefined;
  const exitCode =
    readNumericCode(payload.exitCode) ??
    readNumericCode(payload.exit_code) ??
    readNumericCode(respObj?.exitCode) ??
    readNumericCode(respObj?.exit_code) ??
    readNumericCode(respObj?.returnCode) ??
    readNumericCode(respObj?.return_code);

  const errorFieldText =
    extractErrorFieldText(payload.error) ??
    extractErrorFieldText(respObj?.error) ??
    readNonEmptyString(respObj?.errorMessage);

  const explicitErrorFlag =
    payload.is_error === true ||
    payload.isError === true ||
    respObj?.is_error === true ||
    respObj?.isError === true ||
    respObj?.interrupted === true ||
    respObj?.ok === false ||
    respObj?.success === false;

  const isError =
    explicitErrorFlag ||
    (exitCode !== undefined && exitCode !== 0) ||
    errorFieldText !== undefined;

  const stderrSnippet =
    readNonEmptyString(payload.stderr) ??
    readNonEmptyString(respObj?.stderr) ??
    errorFieldText ??
    (isError
      ? readNonEmptyString(respObj?.output) ??
        readNonEmptyString(respObj?.llmContent) ??
        readNonEmptyString(respObj?.message) ??
        readNonEmptyString(nestedResponse)
      : undefined);

  return {
    ...(exitCode !== undefined ? { exitCode } : {}),
    ...(stderrSnippet ? { stderrSnippet: stderrSnippet.slice(0, 1024) } : {}),
    isError,
  };
}

function buildHookCoreOptions(options?: {
  readonly traceFilePath?: string;
  readonly budgetFilePath?: string;
  readonly policyFilePath?: string;
  readonly configFilePath?: string;
  readonly stateFilePath?: string;
  readonly profile?: GuardianProfile;
  readonly language?: GuardianLanguage;
  readonly dryRun?: boolean;
  readonly nowMs?: number;
  readonly homeDir?: string;
}): HookCoreOptions {
  return {
    ...(options?.traceFilePath ? { traceFilePath: options.traceFilePath } : {}),
    ...(options?.budgetFilePath ? { budgetFilePath: options.budgetFilePath } : {}),
    ...(options?.policyFilePath ? { policyFilePath: options.policyFilePath } : {}),
    ...(options?.configFilePath ? { configFilePath: options.configFilePath } : {}),
    ...(options?.stateFilePath ? { stateFilePath: options.stateFilePath } : {}),
    ...(options?.profile ? { profile: options.profile } : {}),
    ...(options?.language ? { language: options.language } : {}),
    ...(options?.dryRun !== undefined ? { dryRun: options.dryRun } : {}),
    ...(options?.nowMs !== undefined ? { nowMs: options.nowMs } : {}),
    ...(options?.homeDir ? { homeDir: options.homeDir } : {}),
  };
}

export async function handleClaudePostToolHook(
  rawStdin: string,
  options?: HookCoreOptions,
): Promise<ClaudePostToolHookOutput> {
  const trimmed = rawStdin.trim();
  if (!trimmed) return {};
  let payload: ClaudePostToolHookPayload;
  try {
    payload = JSON.parse(trimmed) as ClaudePostToolHookPayload;
  } catch {
    return {};
  }

  const toolName = readNonEmptyString(payload.tool_name);
  if (!toolName) return {};
  const toolKind: NormalizedToolKind = classifyToolKind(toolName, "claude");
  const command = readNonEmptyString(payload.tool_input?.command);
  const targetPath = pickTargetPath(
    [
      payload.tool_input?.file_path,
      payload.tool_input?.path,
      payload.tool_input?.notebook_path,
      payload.tool_input?.target_file,
    ],
    {
      ...(payload.cwd ? { cwd: payload.cwd } : {}),
      ...(options?.homeDir ? { homeDir: options.homeDir } : {}),
    },
  );
  const errorDetails = extractToolErrorDetails(payload, payload.tool_response);
  const modelName = readNonEmptyString(payload.model) ?? readNonEmptyString(payload.model_name);

  const result = await handleNormalizedPostToolEvent(
    {
      agent: "claude",
      sessionId: readNonEmptyString(payload.session_id) ?? "claude-default",
      ...(payload.cwd ? { cwd: payload.cwd } : {}),
      ...(modelName ? { modelName } : {}),
      toolName,
      toolKind,
      ...(command ? { command } : {}),
      ...(targetPath ? { targetPath } : {}),
      ...errorDetails,
    },
    buildHookCoreOptions(options),
  );

  if (result.action !== "reorient" || !result.warningMessage) {
    return {};
  }
  const combined = result.reorientationHint
    ? `${result.warningMessage} ${result.reorientationHint}`
    : result.warningMessage;
  return {
    systemMessage: result.warningMessage,
    hookSpecificOutput: {
      hookEventName: "PostToolUse",
      additionalContext: combined,
    },
  };
}

export async function handleClaudeStopHook(
  rawStdin: string,
  options?: HookCoreOptions,
): Promise<Record<string, never>> {
  const trimmed = rawStdin.trim();
  if (!trimmed) return {};
  let payload: ClaudeStopHookPayload;
  try {
    payload = JSON.parse(trimmed) as ClaudeStopHookPayload;
  } catch {
    return {};
  }

  const modelName = readNonEmptyString(payload.model) ?? readNonEmptyString(payload.model_name);
  const terminationReason =
    readNonEmptyString(payload.termination_reason) ?? readNonEmptyString(payload.reason);
  const transcriptPath =
    readNonEmptyString(payload.transcript_path) ?? readNonEmptyString(payload.transcriptPath);

  await handleNormalizedStopEvent(
    {
      agent: "claude",
      sessionId: readNonEmptyString(payload.session_id) ?? "claude-default",
      ...(payload.cwd ? { cwd: payload.cwd } : {}),
      ...(modelName ? { modelName } : {}),
      ...(terminationReason ? { terminationReason } : {}),
      ...(transcriptPath ? { transcriptPath } : {}),
    },
    buildHookCoreOptions(options),
  );
  return {};
}

export async function handleCodexPreToolHook(
  rawStdin: string,
  options?: {
    readonly traceFilePath?: string;
    readonly budgetFilePath?: string;
    readonly policyFilePath?: string;
    readonly configFilePath?: string;
    readonly stateFilePath?: string;
    readonly profile?: GuardianProfile;
    readonly language?: GuardianLanguage;
    readonly dryRun?: boolean;
    readonly nowMs?: number;
    readonly homeDir?: string;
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

  const toolName = readNonEmptyString(payload.tool_name);
  if (!toolName) return {};
  const toolKind = classifyToolKind(toolName, "codex");
  const command = extractCommandString(payload.tool_input?.command ?? payload.tool_input?.cmd);
  const targetPath = extractCodexTargetPath(payload.tool_input, {
    ...(payload.cwd ? { cwd: payload.cwd } : {}),
    ...(options?.homeDir ? { homeDir: options.homeDir } : {}),
  });
  if (toolKind === "shell" && command === undefined) {
    return {};
  }
  if (toolKind === "other") {
    return {};
  }

  const modelName = readNonEmptyString(payload.model) ?? readNonEmptyString(payload.model_name);
  const result = await handleNormalizedPreToolEvent(
    {
      agent: "codex",
      sessionId: readNonEmptyString(payload.session_id) ?? "codex-default",
      ...(payload.cwd ? { cwd: payload.cwd } : {}),
      ...(modelName ? { modelName } : {}),
      toolName,
      toolKind,
      ...(command !== undefined ? { command } : {}),
      ...(targetPath ? { targetPath } : {}),
    },
    buildHookCoreOptions(options),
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

export async function handleCodexPostToolHook(
  rawStdin: string,
  options?: HookCoreOptions,
): Promise<CodexPostToolHookOutput> {
  const trimmed = rawStdin.trim();
  if (!trimmed) return {};
  let payload: CodexPostToolHookPayload;
  try {
    payload = JSON.parse(trimmed) as CodexPostToolHookPayload;
  } catch {
    return {};
  }

  const toolName = readNonEmptyString(payload.tool_name);
  if (!toolName) return {};
  const toolKind = classifyToolKind(toolName, "codex");
  const command = extractCommandString(payload.tool_input?.command ?? payload.tool_input?.cmd);
  const targetPath = extractCodexTargetPath(payload.tool_input, {
    ...(payload.cwd ? { cwd: payload.cwd } : {}),
    ...(options?.homeDir ? { homeDir: options.homeDir } : {}),
  });
  const errorDetails = extractToolErrorDetails(payload, payload.tool_response);
  const modelName = readNonEmptyString(payload.model) ?? readNonEmptyString(payload.model_name);

  const result = await handleNormalizedPostToolEvent(
    {
      agent: "codex",
      sessionId: readNonEmptyString(payload.session_id) ?? "codex-default",
      ...(payload.cwd ? { cwd: payload.cwd } : {}),
      ...(modelName ? { modelName } : {}),
      toolName,
      toolKind,
      ...(command !== undefined ? { command } : {}),
      ...(targetPath ? { targetPath } : {}),
      ...errorDetails,
    },
    buildHookCoreOptions(options),
  );

  if (result.action !== "reorient" || !result.warningMessage) {
    return {};
  }
  const combined = result.reorientationHint
    ? `${result.warningMessage} ${result.reorientationHint}`
    : result.warningMessage;
  return {
    systemMessage: result.warningMessage,
    hookSpecificOutput: {
      hookEventName: "PostToolUse",
      additionalContext: combined,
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
    readonly stateFilePath?: string;
    readonly profile?: GuardianProfile;
    readonly language?: GuardianLanguage;
    readonly dryRun?: boolean;
    readonly nowMs?: number;
    readonly homeDir?: string;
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

  const toolName = readNonEmptyString(payload.tool_name);
  if (!toolName) return { decision: "allow" };
  const toolKind = classifyToolKind(toolName, "gemini");
  const command =
    typeof payload.tool_input?.command === "string" ? payload.tool_input.command : undefined;
  const targetPath = pickTargetPath(
    [
      payload.tool_input?.file_path,
      payload.tool_input?.path,
      payload.tool_input?.target_file,
      payload.tool_input?.filename,
    ],
    {
      ...(payload.cwd ? { cwd: payload.cwd } : {}),
      ...(options?.homeDir ? { homeDir: options.homeDir } : {}),
    },
  );
  if (toolKind === "shell" && command === undefined) {
    return { decision: "allow" };
  }
  if (toolKind === "other") {
    return { decision: "allow" };
  }

  const modelName = readNonEmptyString(payload.model) ?? readNonEmptyString(payload.model_name);
  const result = await handleNormalizedPreToolEvent(
    {
      agent: "gemini",
      sessionId: readNonEmptyString(payload.session_id) ?? "gemini-default",
      ...(payload.cwd ? { cwd: payload.cwd } : {}),
      ...(modelName ? { modelName } : {}),
      toolName,
      toolKind,
      ...(command !== undefined ? { command } : {}),
      ...(targetPath ? { targetPath } : {}),
    },
    buildHookCoreOptions(options),
  );

  if (result.engine === "passthrough") {
    return { decision: "allow" };
  }

  if (result.dryRun) {
    return {
      decision: "allow",
      reason: result.reason,
    };
  }

  if (result.effectiveDecision === "deny") {
    return {
      decision: "deny",
      reason: result.reason,
      systemMessage:
        result.engine === "system0_fallback"
          ? result.reason
          : result.engine === "sensitive_path_guard"
            ? `Tucana Shield blocked sensitive file write: ${result.reason}`
            : `Tucana Shield blocked command: ${result.reason}`,
    };
  }
  if (result.effectiveDecision === "ask") {
    return {
      decision: "ask",
      reason: result.reason,
      systemMessage:
        result.loopDetected || result.engine === "system0_fallback"
          ? result.reason
          : result.engine === "sensitive_path_guard"
            ? `Tucana Sensitive-Path Guard: ${result.reason}`
            : `Tucana Gray-Zone Check: ${result.reason}`,
    };
  }
  return {
    decision: "allow",
    reason: result.reason,
  };
}

export async function handleGeminiAfterToolHook(
  rawStdin: string,
  options?: HookCoreOptions,
): Promise<GeminiAfterToolHookOutput> {
  const trimmed = rawStdin.trim();
  if (!trimmed) return { decision: "allow" };
  let payload: GeminiAfterToolHookPayload;
  try {
    payload = JSON.parse(trimmed) as GeminiAfterToolHookPayload;
  } catch {
    return { decision: "allow" };
  }

  const toolName = readNonEmptyString(payload.tool_name);
  if (!toolName) return { decision: "allow" };
  const toolKind = classifyToolKind(toolName, "gemini");
  const command = readNonEmptyString(payload.tool_input?.command);
  const targetPath = pickTargetPath(
    [
      payload.tool_input?.file_path,
      payload.tool_input?.path,
      payload.tool_input?.target_file,
      payload.tool_input?.filename,
    ],
    {
      ...(payload.cwd ? { cwd: payload.cwd } : {}),
      ...(options?.homeDir ? { homeDir: options.homeDir } : {}),
    },
  );
  const errorDetails = extractToolErrorDetails(payload, payload.tool_response);
  const modelName = readNonEmptyString(payload.model) ?? readNonEmptyString(payload.model_name);

  const result = await handleNormalizedPostToolEvent(
    {
      agent: "gemini",
      sessionId: readNonEmptyString(payload.session_id) ?? "gemini-default",
      ...(payload.cwd ? { cwd: payload.cwd } : {}),
      ...(modelName ? { modelName } : {}),
      toolName,
      toolKind,
      ...(command ? { command } : {}),
      ...(targetPath ? { targetPath } : {}),
      ...errorDetails,
    },
    buildHookCoreOptions(options),
  );

  if (result.action !== "reorient" || !result.warningMessage) {
    return { decision: "allow" };
  }
  const combined = result.reorientationHint
    ? `${result.warningMessage} ${result.reorientationHint}`
    : result.warningMessage;
  return {
    decision: "allow",
    systemMessage: result.warningMessage,
    hookSpecificOutput: {
      hookEventName: "AfterTool",
      additionalContext: combined,
    },
  };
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
    readonly language?: GuardianLanguage;
    readonly dryRun?: boolean;
    readonly nowMs?: number;
    readonly homeDir?: string;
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

  const toolName = readNonEmptyString(payload.toolCall?.name);
  if (!toolName) return { decision: "allow" };
  const toolKind = classifyToolKind(toolName, "antigravity");
  const args = payload.toolCall?.args;
  const command = typeof args?.CommandLine === "string" ? args.CommandLine : undefined;
  const targetPath = pickTargetPath(
    [
      args?.TargetFile,
      args?.targetFile,
      args?.target_file,
      args?.Path,
      args?.path,
      args?.FilePath,
      args?.filePath,
      args?.file_path,
    ],
    {
      ...(payload.cwd ? { cwd: payload.cwd } : {}),
      ...(options?.homeDir ? { homeDir: options.homeDir } : {}),
    },
  );
  if (toolKind === "shell" && command === undefined) {
    return { decision: "allow" };
  }
  if (toolKind === "other") {
    return { decision: "allow" };
  }

  const result = await handleNormalizedPreToolEvent(
    {
      agent: "antigravity",
      sessionId: readNonEmptyString(payload.conversationId) ?? "antigravity-default",
      ...(payload.cwd ? { cwd: payload.cwd } : {}),
      ...(payload.modelName ? { modelName: payload.modelName } : {}),
      toolName,
      toolKind,
      ...(command !== undefined ? { command } : {}),
      ...(targetPath ? { targetPath } : {}),
    },
    buildHookCoreOptions(options),
  );

  if (result.engine === "passthrough") {
    return { decision: "allow" };
  }

  return {
    decision: result.effectiveDecision === "ask" ? "force_ask" : result.effectiveDecision,
    reason: result.reason,
  };
}

export async function handleAntigravityPostToolHook(
  rawStdin: string,
  options?: HookCoreOptions,
): Promise<AntigravityPostToolHookOutput> {
  const trimmed = rawStdin.trim();
  if (!trimmed) return {};
  let payload: AntigravityPostToolHookPayload;
  try {
    payload = JSON.parse(trimmed) as AntigravityPostToolHookPayload;
  } catch {
    return {};
  }

  const toolName = readNonEmptyString(payload.toolCall?.name);
  if (!toolName) return {};
  const toolKind = classifyToolKind(toolName, "antigravity");
  const args = payload.toolCall?.args;
  const command = readNonEmptyString(args?.CommandLine);
  const targetPath = pickTargetPath(
    [
      args?.TargetFile,
      args?.targetFile,
      args?.target_file,
      args?.Path,
      args?.path,
      args?.FilePath,
      args?.filePath,
      args?.file_path,
    ],
    {
      ...(payload.cwd ? { cwd: payload.cwd } : {}),
      ...(options?.homeDir ? { homeDir: options.homeDir } : {}),
    },
  );
  const errorDetails = extractToolErrorDetails(payload, payload.toolResult);

  const result = await handleNormalizedPostToolEvent(
    {
      agent: "antigravity",
      sessionId: readNonEmptyString(payload.conversationId) ?? "antigravity-default",
      ...(payload.cwd ? { cwd: payload.cwd } : {}),
      ...(payload.modelName ? { modelName: payload.modelName } : {}),
      toolName,
      toolKind,
      ...(command ? { command } : {}),
      ...(targetPath ? { targetPath } : {}),
      ...errorDetails,
    },
    buildHookCoreOptions(options),
  );

  if (result.action !== "reorient" || !result.warningMessage) {
    return {};
  }
  return {
    decision: "allow",
    reason: result.warningMessage,
    systemMessage: result.warningMessage,
    ...(result.reorientationHint ? { reorientationHint: result.reorientationHint } : {}),
  };
}

export async function handleAntigravityStopHook(
  rawStdin: string,
  options?: {
    readonly stateFilePath?: string;
    readonly traceFilePath?: string;
    readonly nowMs?: number;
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

  const transcriptPath =
    readNonEmptyString(payload.transcriptPath) ?? readNonEmptyString(payload.transcript_path);

  await handleNormalizedStopEvent(
    {
      agent: "antigravity",
      sessionId: readNonEmptyString(payload.conversationId) ?? "antigravity-default",
      ...(payload.cwd ? { cwd: payload.cwd } : {}),
      ...(payload.modelName ? { modelName: payload.modelName } : {}),
      ...(payload.terminationReason ? { terminationReason: payload.terminationReason } : {}),
      ...(transcriptPath ? { transcriptPath } : {}),
    },
    buildHookCoreOptions(options),
  );
  return {};
}
