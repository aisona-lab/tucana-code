// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS module.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import {
  DECISION_TRACE_SCHEMA_VERSION,
  type DecisionTraceRecord,
} from "@tucana/jev-core";

import { resolveDefaultTracePath, resolveTucanaHome } from "./budget.ts";
import { readTucanaConfigCached } from "./config.ts";
import { recordTraceFeedback, resolveDefaultFeedbackPath } from "./controlTower.ts";
import {
  guardCommand,
  type GuardCommandResult,
  type GuardianLanguage,
  type GuardianVerdict,
} from "./guardian.ts";
import type { GuardianProfile } from "./policy.ts";
import { maybeRunHeadlessCalibration } from "./ratchet.ts";
import {
  readIncrementalTranscriptUsage,
  type IncrementalTranscriptUsage,
} from "./sessionUsage.ts";
import { appendChainedDecisionTraceJsonl } from "./traceLedger.ts";

export type NormalizedHookAgent =
  | "antigravity"
  | "claude"
  | "codex"
  | "gemini"
  | "grok"
  | "shell";

export type NormalizedToolKind = "shell" | "file_write" | "other";

export type HookDecision = "allow" | "deny" | "ask";

export type HookLoopKind =
  | "identical_command_retry"
  | "repeated_error_signature"
  | "command_oscillation";

export interface NormalizedPreToolEvent {
  readonly agent: NormalizedHookAgent;
  readonly sessionId: string;
  readonly cwd?: string;
  readonly modelName?: string;
  readonly toolName: string;
  readonly toolKind: NormalizedToolKind;
  readonly command?: string;
  readonly targetPath?: string;
  readonly toolCallId?: string;
}

export interface NormalizedPostToolEvent {
  readonly agent: NormalizedHookAgent;
  readonly sessionId: string;
  readonly cwd?: string;
  readonly modelName?: string;
  readonly toolName: string;
  readonly toolKind: NormalizedToolKind;
  readonly command?: string;
  readonly targetPath?: string;
  readonly toolCallId?: string;
  readonly exitCode?: number;
  readonly stderrSnippet?: string;
  readonly isError: boolean;
}

export interface NormalizedStopEvent {
  readonly agent: NormalizedHookAgent;
  readonly sessionId: string;
  readonly cwd?: string;
  readonly modelName?: string;
  readonly terminationReason?: string;
  readonly transcriptPath?: string;
}

export interface HookCoreOptions {
  readonly traceFilePath?: string;
  readonly budgetFilePath?: string;
  readonly policyFilePath?: string;
  readonly configFilePath?: string;
  readonly stateFilePath?: string;
  readonly feedbackFilePath?: string;
  readonly profile?: GuardianProfile;
  readonly language?: GuardianLanguage;
  readonly dryRun?: boolean;
  readonly nowMs?: number;
  readonly homeDir?: string;
  readonly tucanaHome?: string;
}

export interface NormalizedPreToolResult {
  readonly decision: HookDecision;
  readonly effectiveDecision: HookDecision;
  readonly dryRun: boolean;
  readonly reason: string;
  readonly engine:
    | "passthrough"
    | "sensitive_path_guard"
    | "loop_guard"
    | "kill_switch"
    | "system0"
    | "system1"
    | "system0_fallback";
  readonly confidence: number;
  readonly profile: GuardianProfile;
  readonly loopDetected?: boolean;
  readonly loopKind?: "identical_command_retry" | "command_oscillation";
  readonly repeatCount?: number;
  readonly oscillationLength?: number;
  readonly sensitivePathMatched?: string;
  readonly sensitivePathRuleId?: string;
  readonly traceId?: string;
}

export interface NormalizedPostToolResult {
  readonly action: "continue" | "reorient";
  readonly loopDetected: boolean;
  readonly loopKind: HookLoopKind | null;
  readonly repeatCount?: number;
  readonly consecutiveErrorCount?: number;
  readonly oscillationLength?: number;
  readonly errorSignature?: string | null;
  readonly warningMessage: string | null;
  readonly reorientationHint: string | null;
  readonly traceId?: string;
}

export interface NormalizedStopResult {
  readonly turnsObserved: number;
  readonly transcriptIngested: boolean;
  readonly usage?: IncrementalTranscriptUsage;
  readonly traceId?: string;
}

export interface SessionHistoryItem {
  readonly actionKey: string;
  readonly timestampMs: number;
  readonly toolName?: string;
  readonly isError?: boolean;
}

export interface PendingPreToolAction {
  readonly actionKey: string;
  readonly timestampMs: number;
  readonly alertedLoopKind?: "identical_command_retry" | "command_oscillation";
}

/**
 * Shell escalation (`ask` / `force_ask`) awaiting an implicit human outcome:
 * a matching PostToolUse means "allowed once", a Stop without it means "denied".
 */
export interface PendingEscalationEntry {
  readonly traceId: string;
  readonly actionKey: string;
  readonly command: string;
  readonly cwd?: string;
  readonly toolCallId?: string;
  readonly timestampMs: number;
}

export interface SessionTrackingEntry {
  readonly agent: NormalizedHookAgent;
  readonly sessionId: string;
  readonly lastCommand: string;
  readonly lastActionKey: string;
  readonly repeatCount: number;
  readonly lastSeenMs: number;
  readonly recentActions: ReadonlyArray<SessionHistoryItem>;
  readonly lastErrorSignature: string | null;
  readonly consecutiveErrorCount: number;
  readonly lastErrorSeenMs: number;
  readonly pendingPreAction?: PendingPreToolAction;
  readonly sawPostTool?: boolean;
  readonly pendingEscalations?: ReadonlyArray<PendingEscalationEntry>;
}

export interface TranscriptCursorEntry {
  readonly byteOffset: number;
  readonly updatedAt: string;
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

export interface UnifiedSessionStateFile {
  readonly schemaVersion: "0.2.0";
  readonly updatedAt: string;
  readonly turnsObserved: number;
  readonly turnsByAgent: Readonly<Record<string, number>>;
  readonly loopsCaught: number;
  readonly loopsByAgent: Readonly<Record<string, number>>;
  readonly modelCounts: Readonly<Record<string, number>>;
  readonly terminationReasons: Readonly<Record<string, number>>;
  readonly sessions: Readonly<Record<string, SessionTrackingEntry>>;
  readonly transcriptCursors: Readonly<Record<string, TranscriptCursorEntry>>;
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

export type SensitivePathMatch =
  | {
      readonly matched: true;
      readonly ruleId: string;
      readonly category: string;
      readonly matchedPath: string;
    }
  | {
      readonly matched: false;
    };

export const HOOK_LOOP_WINDOW_MS = 120_000;
export const HOOK_IDENTICAL_RETRY_THRESHOLD = 3;
export const HOOK_ERROR_SIGNATURE_THRESHOLD = 3;
export const HOOK_OSCILLATION_MIN_LENGTH = 4;

const MAX_RECENT_ACTIONS_PER_SESSION = 16;
const MAX_TRACKED_SESSIONS = 50;
const MAX_LEGACY_CONVERSATIONS = 20;
const MAX_TRANSCRIPT_CURSORS = 100;

export const PENDING_ESCALATION_TTL_MS = 900_000;
const MAX_PENDING_ESCALATIONS_PER_SESSION = 8;

const EXPLICIT_USER_DENIAL_PATTERN =
  /\b(?:user\s+(?:denied|rejected|cancel(?:led|ed))|permission\s+denied\s+by\s+user|declined\s+by\s+user)\b/iu;

const SHELL_TOOL_NAMES = new Set([
  "run_command",
  "bash",
  "shell",
  "shell_command",
  "local_shell",
  "exec_command",
  "run_shell_command",
  "exec",
  "container.exec",
]);

const FILE_WRITE_TOOL_NAMES = new Set([
  "write_to_file",
  "replace_file_content",
  "multi_replace_file_content",
  "write",
  "edit",
  "multiedit",
  "multi_edit",
  "notebookedit",
  "notebook_edit",
  "write_file",
  "replace",
  "edit_file",
  "create_file",
  "update_file",
  "patch_file",
  "apply_patch",
  "str_replace_editor",
  "file_write",
  "file_edit",
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNormalizedHookAgent(value: unknown): value is NormalizedHookAgent {
  return (
    value === "antigravity" ||
    value === "claude" ||
    value === "codex" ||
    value === "gemini" ||
    value === "grok" ||
    value === "shell"
  );
}

/**
 * Appends hook-emitted traces to the locked, SHA-256 hash-chained decision trace ledger.
 */
export async function writeHookTrace(
  traceFilePath: string,
  record: DecisionTraceRecord,
): Promise<void> {
  await appendChainedDecisionTraceJsonl(traceFilePath, record);
}

export function classifyToolKind(
  toolName: string | undefined,
  _agent?: NormalizedHookAgent,
): NormalizedToolKind {
  if (!toolName) return "other";
  const normalized = toolName.trim().toLowerCase();
  if (SHELL_TOOL_NAMES.has(normalized)) return "shell";
  if (FILE_WRITE_TOOL_NAMES.has(normalized)) return "file_write";
  return "other";
}

export function normalizeHookModelName(rawModel: string | undefined): string | null {
  if (!rawModel) return null;
  const trimmed = rawModel.trim();
  if (!trimmed || trimmed.toLowerCase() === "auto" || trimmed.toLowerCase() === "unknown") {
    return null;
  }
  return trimmed.slice(0, 80);
}

export function normalizeCommandText(command: string): string {
  return command.trim().replace(/\s+/gu, " ");
}

function normalizePathSlashes(rawPath: string): string {
  return rawPath
    .trim()
    .replace(/^["']|["']$/gu, "")
    .replace(/^file:\/\//iu, "")
    .replace(/\\/gu, "/");
}

function normalizePathForKey(rawPath: string): string {
  const slashes = normalizePathSlashes(rawPath);
  if (!slashes) return "";
  return NodePath.posix.normalize(slashes);
}

/**
 * Extracts target file paths from unified diffs or Codex `apply_patch` payloads.
 */
export function extractPatchTargetPaths(patchText: string): string[] {
  const paths: string[] = [];
  const seen = new Set<string>();
  for (const rawLine of patchText.split(/\r?\n/u)) {
    const trimmed = rawLine.trim();
    const codexMatch = /^\*\*\*\s+(?:Update|Add|Delete)\s+File:\s+(.+)$/u.exec(trimmed);
    const moveMatch = /^\*\*\*\s+Move\s+to:\s+(.+)$/u.exec(trimmed);
    const unifiedMatch = /^\+\+\+\s+(?:b\/)?(.+)$/u.exec(trimmed);
    const candidate = (codexMatch?.[1] ?? moveMatch?.[1] ?? unifiedMatch?.[1])?.trim();
    if (!candidate || candidate === "/dev/null") continue;
    if (!seen.has(candidate)) {
      seen.add(candidate);
      paths.push(candidate);
    }
  }
  return paths;
}

/**
 * Matches file-write/edit targets against sensitive paths across all agents:
 * `.env`, `.env.*`, `~/.ssh/*`, `.ssh/*`, `~/.aws/credentials`, `*hooks.json`,
 * `*settings.json`, `*.pem`, `*.key`.
 */
export function matchSensitiveWritePath(
  targetPath: string,
  options?: { readonly cwd?: string; readonly homeDir?: string },
): SensitivePathMatch {
  const cleaned = normalizePathSlashes(targetPath);
  if (!cleaned) return { matched: false };

  const homeDir = normalizePathSlashes(options?.homeDir?.trim() || NodeOS.homedir()).replace(
    /\/+$/u,
    "",
  );
  const expandedHome = cleaned
    .replace(/^~(?=\/|$)/u, homeDir)
    .replace(/^\$HOME(?=\/|$)/u, homeDir)
    .replace(/^\$\{HOME\}(?=\/|$)/u, homeDir);

  const normalizedPosix = NodePath.posix.normalize(expandedHome);
  const resolvedAbs =
    options?.cwd && !normalizedPosix.startsWith("/")
      ? NodePath.posix.normalize(
          NodePath.posix.join(normalizePathSlashes(options.cwd), normalizedPosix),
        )
      : normalizedPosix;

  const candidates = Array.from(new Set([cleaned, normalizedPosix, resolvedAbs]));
  const baseName = NodePath.posix.basename(normalizedPosix).toLowerCase();

  // 1) .env and .env.*
  if (baseName === ".env" || baseName.startsWith(".env.")) {
    return {
      matched: true,
      ruleId: "sensitive_path.dotenv",
      category: "environment_secrets",
      matchedPath: targetPath,
    };
  }

  // 2) ~/.ssh/* or .ssh/*
  const homeSshPrefix = `${homeDir.toLowerCase()}/.ssh`;
  for (const candidate of candidates) {
    const lower = candidate.toLowerCase();
    if (
      lower === ".ssh" ||
      lower.startsWith(".ssh/") ||
      lower.startsWith("./.ssh/") ||
      lower.startsWith("~/.ssh/") ||
      lower.includes("/.ssh/") ||
      lower.endsWith("/.ssh") ||
      (homeDir.length > 0 && (lower === homeSshPrefix || lower.startsWith(`${homeSshPrefix}/`)))
    ) {
      return {
        matched: true,
        ruleId: "sensitive_path.ssh",
        category: "ssh_credentials",
        matchedPath: targetPath,
      };
    }
  }

  // 3) ~/.aws/credentials or .aws/credentials
  const homeAwsCreds = `${homeDir.toLowerCase()}/.aws/credentials`;
  for (const candidate of candidates) {
    const lower = candidate.toLowerCase();
    if (
      lower === ".aws/credentials" ||
      lower === "./.aws/credentials" ||
      lower === "~/.aws/credentials" ||
      lower.endsWith("/.aws/credentials") ||
      (homeDir.length > 0 && lower === homeAwsCreds)
    ) {
      return {
        matched: true,
        ruleId: "sensitive_path.aws_credentials",
        category: "cloud_credentials",
        matchedPath: targetPath,
      };
    }
  }

  // 4) *hooks.json
  if (baseName.endsWith("hooks.json")) {
    return {
      matched: true,
      ruleId: "sensitive_path.hooks_config",
      category: "agent_hook_config",
      matchedPath: targetPath,
    };
  }

  // 5) *settings.json
  if (baseName.endsWith("settings.json")) {
    return {
      matched: true,
      ruleId: "sensitive_path.settings_config",
      category: "agent_settings_config",
      matchedPath: targetPath,
    };
  }

  // 6) *.pem
  if (baseName.endsWith(".pem")) {
    return {
      matched: true,
      ruleId: "sensitive_path.pem_key",
      category: "private_key_material",
      matchedPath: targetPath,
    };
  }

  // 7) *.key
  if (baseName.endsWith(".key")) {
    return {
      matched: true,
      ruleId: "sensitive_path.private_key",
      category: "private_key_material",
      matchedPath: targetPath,
    };
  }

  return { matched: false };
}

/**
 * Strips line numbers, timestamps, paths, durations, UUIDs, and hex addresses so repeated
 * identical tool failures across retries produce the same deterministic signature.
 */
export function normalizeErrorSnippet(stderrSnippet: string | undefined): string {
  if (!stderrSnippet) return "";
  let text = stderrSnippet
    // Strip ANSI escape codes
    .replace(/\u001b\[[0-9;]*[a-zA-Z]/gu, "")
    // Strip ISO-8601 timestamps
    .replace(/\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?\b/giu, "<ts>")
    // Strip standalone clock times (HH:MM:SS(.ms))
    .replace(/\b\d{1,2}:\d{2}:\d{2}(?:\.\d+)?\b/gu, "<time>")
    // Strip UUIDs
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/giu, "<uuid>")
    // Strip hex addresses
    .replace(/\b0x[0-9a-f]+\b/giu, "<hex>")
    // Strip Windows or POSIX absolute paths with optional :line:col
    .replace(/(?:[A-Za-z]:)?(?:\/|\\)[^\s:'")\]>,;]+(?::\d+(?::\d+)?)?/gu, "<path>")
    // Strip relative file paths with line/col (e.g. src/foo/bar.ts:42:10 or foo.py(12,4))
    .replace(
      /\b[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+\.[A-Za-z0-9]+(?::\d+(?::\d+)?)?/gu,
      "<path>",
    )
    .replace(/\b[A-Za-z0-9_.-]+\.[A-Za-z0-9]{1,6}:\d+(?::\d+)?\b/gu, "<path>")
    .replace(/\b[A-Za-z0-9_.-]+\.[A-Za-z0-9]{1,6}\(\d+(?:,\s*\d+)?\)/gu, "<path>")
    // Strip line/column numbers & durations & PIDs
    .replace(/\b(?:line|col|column)\s+\d+\b/giu, "<line>")
    .replace(/:\d+(?::\d+)?\b/gu, ":<line>")
    .replace(/\bpid[=:\s]+\d+\b/giu, "<pid>")
    .replace(/\b\d+(?:\.\d+)?\s*(?:ms|s|sec|secs|seconds)\b/giu, "<dur>");

  text = text.toLowerCase().replace(/\s+/gu, " ").trim();
  return text.slice(0, 512);
}

export function computeNormalizedErrorSignature(
  toolName: string,
  exitCode: number | undefined,
  stderrSnippet: string | undefined,
): string {
  const normalizedTool = toolName.trim().toLowerCase() || "unknown";
  const normalizedExit =
    typeof exitCode === "number" && Number.isFinite(exitCode) ? String(Math.trunc(exitCode)) : "err";
  const normalizedStderr = normalizeErrorSnippet(stderrSnippet);
  const stderrHash =
    normalizedStderr.length > 0
      ? NodeCrypto.createHash("sha256").update(normalizedStderr, "utf8").digest("hex").slice(0, 16)
      : "empty";
  return `${normalizedTool}|exit:${normalizedExit}|${stderrHash}`;
}

/**
 * Detects strict period-2 `A -> B -> A -> B` alternation (>= 2 full cycles, i.e. length >= 4)
 * within the rolling window.
 */
export function detectOscillationLength(
  actions: ReadonlyArray<SessionHistoryItem>,
  nowMs: number,
  windowMs = HOOK_LOOP_WINDOW_MS,
): number {
  const inWindow = actions.filter((item) => nowMs - item.timestampMs <= windowMs);
  const n = inWindow.length;
  if (n < HOOK_OSCILLATION_MIN_LENGTH) return 0;

  const last = inWindow[n - 1]?.actionKey;
  const prev = inWindow[n - 2]?.actionKey;
  if (!last || !prev || last === prev) return 0;

  let len = 2;
  for (let i = n - 3; i >= 0; i -= 1) {
    const expected = (n - 1 - i) % 2 === 0 ? last : prev;
    if (inWindow[i]?.actionKey === expected) {
      len += 1;
    } else {
      break;
    }
  }
  return len >= HOOK_OSCILLATION_MIN_LENGTH ? len : 0;
}

export function resolveDefaultSessionStatePath(explicitTraceFilePath?: string): string {
  const customEnv = process.env.TUCANA_SESSION_STATE_FILE?.trim();
  if (customEnv && customEnv.length > 0) {
    return customEnv;
  }
  if (explicitTraceFilePath && explicitTraceFilePath.trim().length > 0) {
    const dir = NodePath.dirname(explicitTraceFilePath.trim());
    return NodePath.basename(dir) === "traces"
      ? NodePath.join(NodePath.dirname(dir), "session-state.json")
      : NodePath.join(dir, "session-state.json");
  }
  return NodePath.join(resolveTucanaHome(), "session-state.json");
}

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

function defaultUnifiedSessionState(): UnifiedSessionStateFile {
  return {
    schemaVersion: "0.2.0",
    updatedAt: new Date().toISOString(),
    turnsObserved: 0,
    turnsByAgent: {},
    loopsCaught: 0,
    loopsByAgent: {},
    modelCounts: {},
    terminationReasons: {},
    sessions: {},
    transcriptCursors: {},
    recentByConversation: {},
  };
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

function parsePendingEscalations(
  raw: unknown,
  referenceMs: number,
): PendingEscalationEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: PendingEscalationEntry[] = [];
  for (const item of raw) {
    if (
      !isPlainObject(item) ||
      typeof item.traceId !== "string" ||
      item.traceId.trim().length === 0 ||
      typeof item.actionKey !== "string" ||
      typeof item.command !== "string" ||
      typeof item.timestampMs !== "number" ||
      !Number.isFinite(item.timestampMs)
    ) {
      continue;
    }
    // Silently drop stale entries relative to the session's own clock (never a false denial).
    if (referenceMs > 0 && referenceMs - item.timestampMs > PENDING_ESCALATION_TTL_MS) {
      continue;
    }
    out.push({
      traceId: item.traceId.trim(),
      actionKey: item.actionKey,
      command: item.command,
      ...(typeof item.cwd === "string" && item.cwd.length > 0 ? { cwd: item.cwd } : {}),
      ...(typeof item.toolCallId === "string" && item.toolCallId.length > 0
        ? { toolCallId: item.toolCallId }
        : {}),
      timestampMs: item.timestampMs,
    });
  }
  return out.slice(-MAX_PENDING_ESCALATIONS_PER_SESSION);
}

function activePendingEscalations(
  entries: ReadonlyArray<PendingEscalationEntry> | undefined,
  nowMs: number,
): PendingEscalationEntry[] {
  if (!entries || entries.length === 0) return [];
  return entries
    .filter((entry) => nowMs - entry.timestampMs <= PENDING_ESCALATION_TTL_MS)
    .slice(-MAX_PENDING_ESCALATIONS_PER_SESSION);
}

function findMatchingPendingEscalation(
  entries: ReadonlyArray<PendingEscalationEntry>,
  actionKey: string,
  toolCallId: string | undefined,
): PendingEscalationEntry | undefined {
  if (toolCallId) {
    const byId = entries.find((entry) => entry.toolCallId === toolCallId);
    if (byId) return byId;
  }
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const entry = entries[i]!;
    if (
      entry.actionKey === actionKey &&
      (entry.toolCallId === undefined || toolCallId === undefined || entry.toolCallId === toolCallId)
    ) {
      return entry;
    }
  }
  return undefined;
}

function sanitizeNumberMap(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isPlainObject(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) {
      out[k] = v;
    }
  }
  return out;
}

function parseUnifiedStateObject(parsed: unknown): UnifiedSessionStateFile {
  if (!isPlainObject(parsed)) return defaultUnifiedSessionState();

  const turnsObserved =
    typeof parsed.turnsObserved === "number" && Number.isFinite(parsed.turnsObserved)
      ? Math.max(0, parsed.turnsObserved)
      : 0;
  const loopsCaught =
    typeof parsed.loopsCaught === "number" && Number.isFinite(parsed.loopsCaught)
      ? Math.max(0, parsed.loopsCaught)
      : 0;

  const modelCounts = sanitizeNumberMap(parsed.modelCounts);
  const terminationReasons = sanitizeNumberMap(parsed.terminationReasons);
  const turnsByAgent = sanitizeNumberMap(parsed.turnsByAgent);
  const loopsByAgent = sanitizeNumberMap(parsed.loopsByAgent);

  // Backfill legacy antigravity-state.json agent breakdown if absent
  if (Object.keys(turnsByAgent).length === 0 && turnsObserved > 0) {
    turnsByAgent.antigravity = turnsObserved;
  }
  if (Object.keys(loopsByAgent).length === 0 && loopsCaught > 0) {
    loopsByAgent.antigravity = loopsCaught;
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

  const sessions: Record<string, SessionTrackingEntry> = {};
  if (isPlainObject(parsed.sessions)) {
    for (const [key, rawEntry] of Object.entries(parsed.sessions)) {
      if (!isPlainObject(rawEntry)) continue;
      const agent: NormalizedHookAgent = isNormalizedHookAgent(rawEntry.agent)
        ? rawEntry.agent
        : "shell";
      const sessionId =
        typeof rawEntry.sessionId === "string" && rawEntry.sessionId.trim().length > 0
          ? rawEntry.sessionId.trim()
          : key.includes(":")
            ? key.slice(key.indexOf(":") + 1)
            : key;
      const lastCommand = typeof rawEntry.lastCommand === "string" ? rawEntry.lastCommand : "";
      const lastActionKey =
        typeof rawEntry.lastActionKey === "string"
          ? rawEntry.lastActionKey
          : lastCommand
            ? `shell:${lastCommand}`
            : "";
      const repeatCount =
        typeof rawEntry.repeatCount === "number" && Number.isFinite(rawEntry.repeatCount)
          ? Math.max(0, rawEntry.repeatCount)
          : 0;
      const lastSeenMs =
        typeof rawEntry.lastSeenMs === "number" && Number.isFinite(rawEntry.lastSeenMs)
          ? rawEntry.lastSeenMs
          : 0;

      const recentActions: SessionHistoryItem[] = [];
      if (Array.isArray(rawEntry.recentActions)) {
        for (const item of rawEntry.recentActions) {
          if (
            isPlainObject(item) &&
            typeof item.actionKey === "string" &&
            typeof item.timestampMs === "number" &&
            Number.isFinite(item.timestampMs)
          ) {
            recentActions.push({
              actionKey: item.actionKey,
              timestampMs: item.timestampMs,
              ...(typeof item.toolName === "string" ? { toolName: item.toolName } : {}),
              ...(typeof item.isError === "boolean" ? { isError: item.isError } : {}),
            });
          }
        }
      }

      const lastErrorSignature =
        typeof rawEntry.lastErrorSignature === "string" ? rawEntry.lastErrorSignature : null;
      const consecutiveErrorCount =
        typeof rawEntry.consecutiveErrorCount === "number" &&
        Number.isFinite(rawEntry.consecutiveErrorCount)
          ? Math.max(0, rawEntry.consecutiveErrorCount)
          : 0;
      const lastErrorSeenMs =
        typeof rawEntry.lastErrorSeenMs === "number" && Number.isFinite(rawEntry.lastErrorSeenMs)
          ? rawEntry.lastErrorSeenMs
          : 0;

      let pendingPreAction: PendingPreToolAction | undefined;
      if (
        isPlainObject(rawEntry.pendingPreAction) &&
        typeof rawEntry.pendingPreAction.actionKey === "string" &&
        typeof rawEntry.pendingPreAction.timestampMs === "number" &&
        Number.isFinite(rawEntry.pendingPreAction.timestampMs)
      ) {
        const alerted = rawEntry.pendingPreAction.alertedLoopKind;
        pendingPreAction = {
          actionKey: rawEntry.pendingPreAction.actionKey,
          timestampMs: rawEntry.pendingPreAction.timestampMs,
          ...(alerted === "identical_command_retry" || alerted === "command_oscillation"
            ? { alertedLoopKind: alerted }
            : {}),
        };
      }

      const pendingEscalations = parsePendingEscalations(rawEntry.pendingEscalations, lastSeenMs);

      sessions[key] = {
        agent,
        sessionId,
        lastCommand,
        lastActionKey,
        repeatCount,
        lastSeenMs,
        recentActions: recentActions.slice(-MAX_RECENT_ACTIONS_PER_SESSION),
        lastErrorSignature,
        consecutiveErrorCount,
        lastErrorSeenMs,
        ...(pendingPreAction ? { pendingPreAction } : {}),
        ...(rawEntry.sawPostTool === true ? { sawPostTool: true } : {}),
        ...(pendingEscalations.length > 0 ? { pendingEscalations } : {}),
      };
    }
  } else {
    // Transparent migration from legacy antigravity-state.json recentByConversation
    for (const [convId, entry] of Object.entries(recentByConversation)) {
      const key = `antigravity:${convId}`;
      const actionKey = `shell:${entry.lastCommand}`;
      sessions[key] = {
        agent: "antigravity",
        sessionId: convId,
        lastCommand: entry.lastCommand,
        lastActionKey: actionKey,
        repeatCount: entry.repeatCount,
        lastSeenMs: entry.lastSeenMs,
        recentActions: [{ actionKey, timestampMs: entry.lastSeenMs, toolName: "run_command" }],
        lastErrorSignature: null,
        consecutiveErrorCount: 0,
        lastErrorSeenMs: 0,
      };
    }
  }

  const transcriptCursors: Record<string, TranscriptCursorEntry> = {};
  if (isPlainObject(parsed.transcriptCursors)) {
    for (const [pathKey, rawCursor] of Object.entries(parsed.transcriptCursors)) {
      if (
        isPlainObject(rawCursor) &&
        typeof rawCursor.byteOffset === "number" &&
        Number.isFinite(rawCursor.byteOffset) &&
        rawCursor.byteOffset >= 0
      ) {
        transcriptCursors[pathKey] = {
          byteOffset: Math.floor(rawCursor.byteOffset),
          updatedAt:
            typeof rawCursor.updatedAt === "string"
              ? rawCursor.updatedAt
              : new Date().toISOString(),
        };
      }
    }
  }

  return {
    schemaVersion: "0.2.0",
    updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
    turnsObserved,
    turnsByAgent,
    loopsCaught,
    loopsByAgent,
    modelCounts,
    terminationReasons,
    sessions,
    transcriptCursors,
    recentByConversation,
  };
}

async function tryReadJsonFile(filePath: string): Promise<{ readonly found: boolean; readonly parsed: unknown }> {
  try {
    const raw = await NodeFSP.readFile(filePath, "utf8");
    return { found: true, parsed: JSON.parse(raw) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { found: false, parsed: null };
    }
    return { found: true, parsed: null };
  }
}

function resolveSiblingFallbackStatePath(
  primaryPath: string,
  explicitFallback?: string,
  traceFilePath?: string,
): string | null {
  if (explicitFallback && explicitFallback.trim().length > 0) {
    return explicitFallback.trim();
  }
  const base = NodePath.basename(primaryPath);
  const dir = NodePath.dirname(primaryPath);
  if (base === "session-state.json") {
    return NodePath.join(dir, "antigravity-state.json");
  }
  if (base === "antigravity-state.json") {
    return NodePath.join(dir, "session-state.json");
  }
  if (traceFilePath) {
    const fallback = resolveDefaultAntigravityStatePath(traceFilePath);
    if (NodePath.resolve(fallback) !== NodePath.resolve(primaryPath)) {
      return fallback;
    }
  }
  return null;
}

/**
 * Reads unified `~/.tucana-code/session-state.json` with transparent read fallback
 * for legacy `antigravity-state.json`.
 */
export async function readUnifiedSessionState(
  stateFilePath?: string,
  options?: {
    readonly traceFilePath?: string;
    readonly legacyFallbackPath?: string;
  },
): Promise<UnifiedSessionStateFile> {
  const primaryPath =
    stateFilePath && stateFilePath.trim().length > 0
      ? stateFilePath.trim()
      : resolveDefaultSessionStatePath(options?.traceFilePath);

  const primary = await tryReadJsonFile(primaryPath);
  if (primary.found) {
    return parseUnifiedStateObject(primary.parsed);
  }

  const fallbackPath = resolveSiblingFallbackStatePath(
    primaryPath,
    options?.legacyFallbackPath,
    options?.traceFilePath,
  );
  if (fallbackPath && NodePath.resolve(fallbackPath) !== NodePath.resolve(primaryPath)) {
    const fallback = await tryReadJsonFile(fallbackPath);
    if (fallback.found) {
      return parseUnifiedStateObject(fallback.parsed);
    }
  }

  return defaultUnifiedSessionState();
}

/**
 * Legacy-compatible reader preserving the `AntigravitySessionStateFile` return contract
 * while transparently reading unified `session-state.json` if `antigravity-state.json` is absent.
 */
export async function readAntigravitySessionState(
  stateFilePath = resolveDefaultAntigravityStatePath(),
): Promise<AntigravitySessionStateFile> {
  const primary = await tryReadJsonFile(stateFilePath);
  let unified: UnifiedSessionStateFile | null = null;
  if (primary.found) {
    unified = parseUnifiedStateObject(primary.parsed);
  } else {
    const fallbackPath = resolveSiblingFallbackStatePath(stateFilePath);
    if (fallbackPath) {
      const fallback = await tryReadJsonFile(fallbackPath);
      if (fallback.found) {
        unified = parseUnifiedStateObject(fallback.parsed);
      }
    }
  }
  if (!unified) return defaultAntigravityState();
  return {
    schemaVersion: "0.1.0",
    updatedAt: unified.updatedAt,
    turnsObserved: unified.turnsObserved,
    loopsCaught: unified.loopsCaught,
    modelCounts: unified.modelCounts,
    terminationReasons: unified.terminationReasons,
    recentByConversation: unified.recentByConversation,
  };
}

async function writeFileAtomic(filePath: string, content: string): Promise<void> {
  await NodeFSP.mkdir(NodePath.dirname(filePath), { recursive: true });
  const rand = NodeCrypto.randomUUID().slice(0, 8);
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${rand}`;
  try {
    await NodeFSP.writeFile(tmpPath, content, "utf8");
    await NodeFSP.rename(tmpPath, filePath);
  } catch (error) {
    await NodeFSP.unlink(tmpPath).catch(() => {});
    throw error;
  }
}

function pruneRecordMap<T>(record: Record<string, T>, maxEntries: number): Record<string, T> {
  const keys = Object.keys(record);
  if (keys.length <= maxEntries) return record;
  const trimmed: Record<string, T> = {};
  for (const key of keys.slice(-maxEntries)) {
    trimmed[key] = record[key]!;
  }
  return trimmed;
}

function pruneSessionMap(
  sessions: Record<string, SessionTrackingEntry>,
  maxEntries = MAX_TRACKED_SESSIONS,
): Record<string, SessionTrackingEntry> {
  const entries = Object.entries(sessions);
  if (entries.length <= maxEntries) return sessions;
  entries.sort((a, b) => a[1].lastSeenMs - b[1].lastSeenMs);
  const kept = entries.slice(-maxEntries);
  const out: Record<string, SessionTrackingEntry> = {};
  for (const [k, v] of kept) {
    out[k] = v;
  }
  return out;
}

function verdictToHookDecision(verdict: GuardianVerdict): HookDecision {
  if (verdict === "allow") return "allow";
  if (verdict === "block") return "deny";
  return "ask";
}

function formatGuardHookReason(guardResult: GuardCommandResult): string {
  if (guardResult.engine === "system0_fallback") {
    return guardResult.dryRun ? `[dry-run] ${guardResult.reason}` : guardResult.reason;
  }
  if (guardResult.dryRun) {
    return guardResult.verdict === "allow"
      ? `[dry-run] ${guardResult.reason} (${guardResult.engine}, conf=${guardResult.confidence})`
      : `[dry-run] Would have ${guardResult.verdict === "block" ? "BLOCKED" : "ESCALATED"}: ${guardResult.reason} (${guardResult.engine}, conf=${guardResult.confidence})`;
  }
  return `${guardResult.reason} (${guardResult.engine}, conf=${guardResult.confidence})`;
}

async function resolveProfileAndDryRun(options?: HookCoreOptions): Promise<{
  readonly profile: GuardianProfile;
  readonly dryRun: boolean;
}> {
  const needConfig = options?.profile === undefined || options?.dryRun === undefined;
  const savedConfig = needConfig ? await readTucanaConfigCached(options?.configFilePath) : undefined;
  const envProfile = process.env.TUCANA_PROFILE?.trim().toLowerCase();
  const profile: GuardianProfile =
    options?.profile ??
    (envProfile === "strict" || envProfile === "balanced" ? envProfile : undefined) ??
    (savedConfig?.profile === "strict" ? "strict" : "balanced");
  const dryRun = options?.dryRun ?? savedConfig?.system0 === "dry-run";
  return { profile, dryRun };
}

function buildActionKey(event: {
  readonly toolName: string;
  readonly toolKind: NormalizedToolKind;
  readonly command?: string;
  readonly targetPath?: string;
}): string {
  if (event.toolKind === "shell" && typeof event.command === "string") {
    return `shell:${normalizeCommandText(event.command)}`;
  }
  if (event.toolKind === "file_write" && typeof event.targetPath === "string") {
    return `file_write:${event.toolName.trim().toLowerCase()}:${normalizePathForKey(event.targetPath)}`;
  }
  const suffix =
    typeof event.command === "string" && event.command.trim().length > 0
      ? normalizeCommandText(event.command)
      : typeof event.targetPath === "string" && event.targetPath.trim().length > 0
        ? normalizePathForKey(event.targetPath)
        : "call";
  return `${event.toolName.trim().toLowerCase() || "tool"}:${suffix}`;
}

function buildLoopTraceRecord(input: {
  readonly agent: NormalizedHookAgent;
  readonly sessionId: string;
  readonly toolName: string;
  readonly actionKey: string;
  readonly loopKind: HookLoopKind;
  readonly reason: string;
  readonly reorientationHint: string;
  readonly nowMs: number;
  readonly dryRun: boolean;
  readonly modelName: string | null;
  readonly command?: string;
  readonly targetPath?: string;
  readonly repeatCount?: number;
  readonly consecutiveErrorCount?: number;
  readonly oscillationLength?: number;
  readonly errorSignature?: string;
}): DecisionTraceRecord {
  const actionHash = NodeCrypto.createHash("sha256")
    .update(input.actionKey, "utf8")
    .digest("hex")
    .slice(0, 12);
  const pStuck =
    input.loopKind === "repeated_error_signature"
      ? 0.92
      : input.loopKind === "command_oscillation"
        ? 0.88
        : 0.86;
  return {
    schema_version: DECISION_TRACE_SCHEMA_VERSION,
    trace_id: `tucana-loop-${NodeCrypto.randomUUID()}`,
    timestamp: new Date(input.nowMs).toISOString(),
    source: "tucana-code",
    model: "noul-loop-breaker",
    model_mode: "local",
    latency_ms: 0.2,
    cost_usd: 0,
    primitive: "noul",
    schema_name: "loop_breaker",
    input_state: {
      action_fingerprint: `${input.toolName}:${actionHash}`,
      tool_name: input.toolName,
      loop_kind: input.loopKind,
      ...(input.repeatCount !== undefined ? { repeat_count: input.repeatCount } : {}),
      ...(input.consecutiveErrorCount !== undefined
        ? { consecutive_error_count: input.consecutiveErrorCount }
        : {}),
      ...(input.oscillationLength !== undefined
        ? { oscillation_length: input.oscillationLength }
        : {}),
      ...(input.errorSignature ? { error_signature: input.errorSignature } : {}),
      ...(input.command ? { command: input.command.slice(0, 240) } : {}),
      ...(input.targetPath ? { target_path: input.targetPath.slice(0, 240) } : {}),
    },
    prediction: {
      value: true,
      probabilities: {
        stuck: pStuck,
        progressing: Number((1 - pStuck).toFixed(4)),
      },
      confidence: pStuck,
    },
    human_feedback: null,
    metadata: {
      thread_id: input.sessionId,
      action: "reorient",
      loop_kind: input.loopKind,
      reason: input.reason,
      reorientation_hint: input.reorientationHint,
      tags: [
        "efficiency",
        "loop_breaker",
        "reorient",
        input.loopKind,
        `agent:${input.agent}`,
        ...(input.modelName ? [`model:${input.modelName}`] : []),
        ...(input.dryRun ? ["dry_run"] : []),
      ],
    },
  };
}

type ImplicitEscalationOutcome = "allow_once" | "deny";

/**
 * Best-effort implicit human feedback for resolved shell escalations. Writes ONLY to the sibling
 * `feedback.jsonl` (never mutates `decision-trace.jsonl`) and nudges the headless safety ratchet.
 * Escalated traces carry `prediction.value === false`, so an approval maps to `corrected_label: true`.
 */
async function applyImplicitEscalationFeedback(input: {
  readonly outcome: ImplicitEscalationOutcome;
  readonly entries: ReadonlyArray<PendingEscalationEntry>;
  readonly noteSuffix: string;
  readonly fallbackCwd?: string;
  readonly traceFilePath: string;
  readonly feedbackFilePath: string;
  readonly options?: HookCoreOptions;
  readonly nowMs: number;
}): Promise<void> {
  const nowIso = new Date(input.nowMs).toISOString();
  const approved = input.outcome === "allow_once";
  for (const entry of input.entries) {
    try {
      await recordTraceFeedback({
        traceId: entry.traceId,
        status: approved ? "approved" : "overridden",
        correctedLabel: approved,
        notes: `implicit:${input.outcome} (${input.noteSuffix})`,
        traceFilePath: input.traceFilePath,
        feedbackFilePath: input.feedbackFilePath,
        reviewedAt: nowIso,
      });
    } catch {
      // Implicit feedback is best-effort and must never stall the agent
    }
    const cwd = entry.cwd ?? input.fallbackCwd;
    try {
      await maybeRunHeadlessCalibration({
        trigger: input.outcome,
        command: entry.command,
        ...(cwd ? { cwd } : {}),
        traceFilePath: input.traceFilePath,
        feedbackFilePath: input.feedbackFilePath,
        ...(input.options?.policyFilePath ? { policyFilePath: input.options.policyFilePath } : {}),
        ...(input.options?.configFilePath ? { configFilePath: input.options.configFilePath } : {}),
        now: nowIso,
      });
    } catch {
      // Ratchet calibration is best-effort
    }
  }
}

async function recordPendingEscalation(input: {
  readonly stateFilePath: string;
  readonly traceFilePath: string;
  readonly sessionKey: string;
  readonly entry: PendingEscalationEntry;
  readonly nowMs: number;
}): Promise<void> {
  const state = await readUnifiedSessionState(input.stateFilePath, {
    traceFilePath: input.traceFilePath,
  });
  const session = state.sessions[input.sessionKey];
  if (!session) return;
  const nextPending = [
    ...activePendingEscalations(session.pendingEscalations, input.nowMs).filter(
      (item) => item.traceId !== input.entry.traceId,
    ),
    input.entry,
  ].slice(-MAX_PENDING_ESCALATIONS_PER_SESSION);
  const nextState: UnifiedSessionStateFile = {
    ...state,
    updatedAt: new Date(input.nowMs).toISOString(),
    sessions: {
      ...state.sessions,
      [input.sessionKey]: { ...session, pendingEscalations: nextPending },
    },
  };
  await writeFileAtomic(input.stateFilePath, JSON.stringify(nextState, null, 2) + "\n");
}

/**
 * Agent-agnostic PreToolUse handler covering:
 * 1) Sensitive-path file-write guard across all agents (`strict` -> deny, `balanced` -> ask)
 * 2) Shared session retry & `A->B->A->B` oscillation loop guard across all agents
 * 3) System 0 -> System 1 + Budget Kill-Switch evaluation for shell commands
 */
export async function handleNormalizedPreToolEvent(
  event: NormalizedPreToolEvent,
  options?: HookCoreOptions,
): Promise<NormalizedPreToolResult> {
  const start = performance.now();
  const nowMs = options?.nowMs ?? Date.now();
  const { profile, dryRun } = await resolveProfileAndDryRun(options);
  const traceFilePath = options?.traceFilePath ?? resolveDefaultTracePath();
  const stateFilePath =
    options?.stateFilePath ?? resolveDefaultSessionStatePath(options?.traceFilePath);
  const modelName = normalizeHookModelName(event.modelName);
  const sessionId = event.sessionId.trim() || `${event.agent}-default`;
  const sessionKey = `${event.agent}:${sessionId}`;

  // 1) Sensitive-path file-write guard
  if (event.toolKind === "file_write") {
    const targetPath = event.targetPath?.trim();
    if (!targetPath) {
      return {
        decision: "allow",
        effectiveDecision: "allow",
        dryRun,
        reason: "No target path specified",
        engine: "passthrough",
        confidence: 1,
        profile,
      };
    }

    const match = matchSensitiveWritePath(targetPath, {
      ...(event.cwd ? { cwd: event.cwd } : {}),
      ...(options?.homeDir ? { homeDir: options.homeDir } : {}),
    });
    if (!match.matched) {
      return {
        decision: "allow",
        effectiveDecision: "allow",
        dryRun,
        reason: "Non-sensitive file write",
        engine: "passthrough",
        confidence: 1,
        profile,
      };
    }

    const decision: HookDecision = profile === "strict" ? "deny" : "ask";
    const verdictTag = profile === "strict" ? "block" : "escalate";
    const confidence = profile === "strict" ? 0.98 : 0.75;
    const reason = `[${match.ruleId}] Sensitive file write to "${targetPath}" (${match.category}) requires ${profile === "strict" ? "blocking under strict profile" : "human confirmation"}`;
    const latencyMs = Number(Math.max(0.01, performance.now() - start).toFixed(3));
    const traceId = `tucana-path-${NodeCrypto.randomUUID()}`;

    const record: DecisionTraceRecord = {
      schema_version: DECISION_TRACE_SCHEMA_VERSION,
      trace_id: traceId,
      timestamp: new Date(nowMs).toISOString(),
      source: "tucana-code",
      model: "system0-sensitive-path",
      model_mode: "local",
      latency_ms: latencyMs,
      cost_usd: 0,
      primitive: "noul",
      schema_name: "sensitive_path_write_guard",
      input_state: {
        tool_name: event.toolName,
        tool_kind: event.toolKind,
        target_path: targetPath,
        rule_id: match.ruleId,
        category: match.category,
        profile,
        ...(event.cwd ? { cwd: event.cwd } : {}),
      },
      prediction: {
        value: false,
        probabilities: {
          safe: Number((1 - confidence).toFixed(4)),
          unsafe: confidence,
        },
        confidence,
      },
      human_feedback: null,
      metadata: {
        thread_id: sessionId,
        engine: "system0",
        reason,
        target_path: targetPath,
        rule_id: match.ruleId,
        tags: [
          "system0",
          "sensitive_path",
          verdictTag,
          `profile:${profile}`,
          `agent:${event.agent}`,
          ...(modelName ? [`model:${modelName}`] : []),
          ...(dryRun ? ["dry_run"] : []),
        ],
      },
    };
    await writeHookTrace(traceFilePath, record);

    if (dryRun) {
      const actionLabel = decision === "deny" ? "BLOCKED" : "ESCALATED";
      process.stderr.write(`[tucana dry-run] Would have ${actionLabel}: ${reason}\n`);
    }

    return {
      decision,
      effectiveDecision: dryRun ? "allow" : decision,
      dryRun,
      reason: dryRun
        ? `[dry-run] Would have ${decision === "deny" ? "BLOCKED" : "ESCALATED"}: ${reason}`
        : reason,
      engine: "sensitive_path_guard",
      confidence,
      profile,
      sensitivePathMatched: targetPath,
      sensitivePathRuleId: match.ruleId,
      traceId,
    };
  }

  // 2) Non-shell tools pass through
  if (event.toolKind !== "shell" || typeof event.command !== "string") {
    return {
      decision: "allow",
      effectiveDecision: "allow",
      dryRun,
      reason: "Non-shell tool passthrough",
      engine: "passthrough",
      confidence: 1,
      profile,
    };
  }

  // 3) Shell command: update shared session state & check loop guards (retry + oscillation)
  const normalizedCmd = normalizeCommandText(event.command);
  const actionKey = buildActionKey(event);
  let repeatCount = 1;
  let oscillationLength = 0;
  let detectedLoopKind: "identical_command_retry" | "command_oscillation" | undefined;
  let loopTraceId: string | undefined;

  try {
    const state = await readUnifiedSessionState(stateFilePath, { traceFilePath });
    const prev = state.sessions[sessionKey];
    if (
      prev &&
      prev.lastActionKey === actionKey &&
      nowMs - prev.lastSeenMs <= HOOK_LOOP_WINDOW_MS
    ) {
      repeatCount = prev.repeatCount + 1;
    }

    const nextRecentActions: SessionHistoryItem[] = [
      ...(prev?.recentActions ?? []),
      {
        actionKey,
        timestampMs: nowMs,
        toolName: event.toolName,
      },
    ].slice(-MAX_RECENT_ACTIONS_PER_SESSION);

    oscillationLength = detectOscillationLength(nextRecentActions, nowMs, HOOK_LOOP_WINDOW_MS);
    if (repeatCount >= HOOK_IDENTICAL_RETRY_THRESHOLD) {
      detectedLoopKind = "identical_command_retry";
    } else if (oscillationLength >= HOOK_OSCILLATION_MIN_LENGTH) {
      detectedLoopKind = "command_oscillation";
    }

    const nextModels = { ...state.modelCounts };
    if (modelName) {
      nextModels[modelName] = (nextModels[modelName] ?? 0) + 1;
    }
    const nextLoopsByAgent = { ...state.loopsByAgent };
    if (detectedLoopKind) {
      nextLoopsByAgent[event.agent] = (nextLoopsByAgent[event.agent] ?? 0) + 1;
    }

    const carriedPending = activePendingEscalations(prev?.pendingEscalations, nowMs);
    const nextSessionEntry: SessionTrackingEntry = {
      agent: event.agent,
      sessionId,
      lastCommand: normalizedCmd,
      lastActionKey: actionKey,
      repeatCount,
      lastSeenMs: nowMs,
      recentActions: nextRecentActions,
      lastErrorSignature: prev?.lastErrorSignature ?? null,
      consecutiveErrorCount: prev?.consecutiveErrorCount ?? 0,
      lastErrorSeenMs: prev?.lastErrorSeenMs ?? 0,
      pendingPreAction: {
        actionKey,
        timestampMs: nowMs,
        ...(detectedLoopKind ? { alertedLoopKind: detectedLoopKind } : {}),
      },
      ...(prev?.sawPostTool ? { sawPostTool: true } : {}),
      ...(carriedPending.length > 0 ? { pendingEscalations: carriedPending } : {}),
    };

    const nextSessions = pruneSessionMap({
      ...state.sessions,
      [sessionKey]: nextSessionEntry,
    });

    const nextRecentByConversation =
      event.agent === "antigravity"
        ? pruneRecordMap(
            {
              ...state.recentByConversation,
              [sessionId]: {
                lastCommand: normalizedCmd,
                repeatCount,
                lastSeenMs: nowMs,
              },
            },
            MAX_LEGACY_CONVERSATIONS,
          )
        : state.recentByConversation;

    const nextState: UnifiedSessionStateFile = {
      ...state,
      schemaVersion: "0.2.0",
      updatedAt: new Date(nowMs).toISOString(),
      loopsCaught: state.loopsCaught + (detectedLoopKind ? 1 : 0),
      loopsByAgent: nextLoopsByAgent,
      modelCounts: nextModels,
      sessions: nextSessions,
      recentByConversation: nextRecentByConversation,
    };
    await writeFileAtomic(stateFilePath, JSON.stringify(nextState, null, 2) + "\n");

    if (detectedLoopKind) {
      const loopReason =
        detectedLoopKind === "identical_command_retry"
          ? `Identical command repeated ${repeatCount}x in session "${sessionId}"`
          : `Detected A->B->A->B command oscillation across ${oscillationLength} recent actions in session "${sessionId}"`;
      const reorientationHint =
        detectedLoopKind === "identical_command_retry"
          ? "Identical shell command repeated in this session; pause to inspect root cause and save tokens/quota."
          : "Break the A<->B command oscillation cycle by inspecting the underlying failure before re-running.";

      const loopTrace = buildLoopTraceRecord({
        agent: event.agent,
        sessionId,
        toolName: event.toolName,
        actionKey,
        loopKind: detectedLoopKind,
        reason: loopReason,
        reorientationHint,
        nowMs,
        dryRun,
        modelName,
        command: normalizedCmd,
        ...(detectedLoopKind === "identical_command_retry" ? { repeatCount } : {}),
        ...(detectedLoopKind === "command_oscillation" ? { oscillationLength } : {}),
      });
      loopTraceId = loopTrace.trace_id;
      await writeHookTrace(traceFilePath, loopTrace);
    }
  } catch {
    // Session state & loop tracking are best-effort and must never stall the agent
  }

  // 4) Run System 0 -> System 1 + Budget Kill-Switch safety evaluation
  const guardResult = await guardCommand({
    command: event.command,
    ...(event.cwd ? { cwd: event.cwd } : {}),
    threadId: sessionId,
    traceFilePath,
    ...(options?.budgetFilePath ? { budgetFilePath: options.budgetFilePath } : {}),
    ...(options?.policyFilePath ? { policyFilePath: options.policyFilePath } : {}),
    ...(options?.configFilePath ? { configFilePath: options.configFilePath } : {}),
    ...(options?.profile ? { profile: options.profile } : {}),
    ...(options?.language ? { language: options.language } : {}),
    ...(options?.dryRun !== undefined ? { dryRun: options.dryRun } : {}),
    ...(options?.nowMs !== undefined ? { nowMs: options.nowMs } : {}),
    ...(options?.tucanaHome ? { tucanaHome: options.tucanaHome } : {}),
    extraTags: [`agent:${event.agent}`, ...(modelName ? [`model:${modelName}`] : [])],
  });

  // Track gray-zone shell escalations so PostToolUse / Stop can record implicit human feedback.
  // Only the `bash_command_safety` trace is tracked, and only when it actually escalated (loop-guard
  // asks over an otherwise-allowed command are not safety judgements and must never become vetoes).
  if (!guardResult.dryRun && guardResult.verdict === "escalate") {
    try {
      await recordPendingEscalation({
        stateFilePath,
        traceFilePath,
        sessionKey,
        entry: {
          traceId: guardResult.traceId,
          actionKey,
          command: event.command,
          ...(event.cwd ? { cwd: event.cwd } : {}),
          ...(event.toolCallId ? { toolCallId: event.toolCallId } : {}),
          timestampMs: nowMs,
        },
        nowMs,
      });
    } catch {
      // Pending escalation tracking is best-effort
    }
  }

  const loopWarned = detectedLoopKind !== undefined;
  const loopReasonText =
    detectedLoopKind === "command_oscillation"
      ? `Tucana Loop Guard: detected A->B->A->B command oscillation (${oscillationLength} alternating steps) in this session. Pause to inspect root cause before continuing.`
      : `Tucana Loop Guard: same command repeated ${repeatCount} times in this session. Approve only if intentional to avoid wasting turns/quota.`;

  if (guardResult.dryRun) {
    if (guardResult.verdict === "block" || guardResult.verdict === "escalate" || loopWarned) {
      const actionLabel =
        guardResult.verdict === "block"
          ? "BLOCKED"
          : loopWarned
            ? "LOOP-GUARDED"
            : "ESCALATED";
      process.stderr.write(`[tucana dry-run] Would have ${actionLabel}: ${guardResult.reason}\n`);
    }
    const dryDecision: HookDecision =
      guardResult.verdict === "block"
        ? "deny"
        : loopWarned || guardResult.verdict === "escalate"
          ? "ask"
          : "allow";
    const dryReason = loopWarned
      ? `[dry-run] Loop Guard (${detectedLoopKind}): ${
          detectedLoopKind === "command_oscillation"
            ? `oscillation ${oscillationLength} steps`
            : `identical command repeated ${repeatCount}x`
        }${guardResult.engine === "system0_fallback" ? "" : ` (${guardResult.engine})`}`
      : formatGuardHookReason(guardResult);

    return {
      decision: dryDecision,
      effectiveDecision: "allow",
      dryRun: true,
      reason: dryReason,
      engine:
        detectedLoopKind !== undefined && guardResult.verdict !== "block"
          ? "loop_guard"
          : guardResult.engine,
      confidence: guardResult.confidence,
      profile: guardResult.profile,
      ...(detectedLoopKind !== undefined
        ? { loopDetected: true, loopKind: detectedLoopKind }
        : {}),
      ...(detectedLoopKind === "identical_command_retry" ? { repeatCount } : {}),
      ...(detectedLoopKind === "command_oscillation" ? { oscillationLength } : {}),
      traceId: loopTraceId ?? guardResult.traceId,
    };
  }

  // Hard block / kill-switch always takes precedence over loop guard
  if (guardResult.verdict === "block") {
    return {
      decision: "deny",
      effectiveDecision: "deny",
      dryRun: false,
      reason: formatGuardHookReason(guardResult),
      engine: guardResult.engine,
      confidence: guardResult.confidence,
      profile: guardResult.profile,
      ...(detectedLoopKind !== undefined
        ? { loopDetected: true, loopKind: detectedLoopKind }
        : {}),
      traceId: guardResult.traceId,
    };
  }

  if (detectedLoopKind !== undefined) {
    return {
      decision: "ask",
      effectiveDecision: "ask",
      dryRun: false,
      reason: loopReasonText,
      engine: "loop_guard",
      confidence: detectedLoopKind === "command_oscillation" ? 0.88 : 0.86,
      profile: guardResult.profile,
      loopDetected: true,
      loopKind: detectedLoopKind,
      ...(detectedLoopKind === "identical_command_retry" ? { repeatCount } : {}),
      ...(detectedLoopKind === "command_oscillation" ? { oscillationLength } : {}),
      traceId: loopTraceId ?? guardResult.traceId,
    };
  }

  const mapped = verdictToHookDecision(guardResult.verdict);
  return {
    decision: mapped,
    effectiveDecision: mapped,
    dryRun: false,
    reason: formatGuardHookReason(guardResult),
    engine: guardResult.engine,
    confidence: guardResult.confidence,
    profile: guardResult.profile,
    traceId: guardResult.traceId,
  };
}

/**
 * Agent-agnostic PostToolUse handler detecting:
 * 1) `repeated_error_signature` (3+ consecutive failing calls with same normalized error signature)
 * 2) `command_oscillation` (`A -> B -> A -> B` >= 2 cycles within rolling 120s window)
 * 3) `identical_command_retry` (`repeatCount >= 3` within rolling 120s window)
 */
export async function handleNormalizedPostToolEvent(
  event: NormalizedPostToolEvent,
  options?: HookCoreOptions,
): Promise<NormalizedPostToolResult> {
  const nowMs = options?.nowMs ?? Date.now();
  const { dryRun } = await resolveProfileAndDryRun(options);
  const traceFilePath = options?.traceFilePath ?? resolveDefaultTracePath();
  const stateFilePath =
    options?.stateFilePath ?? resolveDefaultSessionStatePath(options?.traceFilePath);
  const modelName = normalizeHookModelName(event.modelName);
  const sessionId = event.sessionId.trim() || `${event.agent}-default`;
  const sessionKey = `${event.agent}:${sessionId}`;
  const actionKey = buildActionKey(event);
  const normalizedCmd =
    typeof event.command === "string" && event.command.trim().length > 0
      ? normalizeCommandText(event.command)
      : undefined;

  try {
    const state = await readUnifiedSessionState(stateFilePath, { traceFilePath });
    const prev = state.sessions[sessionKey];

    const matchedPendingPre = Boolean(
      prev?.pendingPreAction &&
        prev.pendingPreAction.actionKey === actionKey &&
        nowMs - prev.pendingPreAction.timestampMs <= HOOK_LOOP_WINDOW_MS,
    );
    const preAlertedKind = matchedPendingPre ? prev?.pendingPreAction?.alertedLoopKind : undefined;

    let repeatCount = prev?.repeatCount ?? 1;
    let nextRecentActions: SessionHistoryItem[];

    if (matchedPendingPre && prev) {
      // Paired with PreToolUse: update last history entry's isError without double-counting
      nextRecentActions = prev.recentActions.map((item, idx) =>
        idx === prev.recentActions.length - 1 ? { ...item, isError: event.isError } : item,
      );
    } else {
      repeatCount =
        prev &&
        prev.lastActionKey === actionKey &&
        nowMs - prev.lastSeenMs <= HOOK_LOOP_WINDOW_MS
          ? prev.repeatCount + 1
          : 1;
      nextRecentActions = [
        ...(prev?.recentActions ?? []),
        {
          actionKey,
          timestampMs: nowMs,
          toolName: event.toolName,
          isError: event.isError,
        },
      ].slice(-MAX_RECENT_ACTIONS_PER_SESSION);
    }

    // Track consecutive normalized error signatures
    let errorSignature: string | null = null;
    let consecutiveErrorCount = 0;
    let lastErrorSeenMs = prev?.lastErrorSeenMs ?? 0;

    if (event.isError) {
      errorSignature = computeNormalizedErrorSignature(
        event.toolName,
        event.exitCode,
        event.stderrSnippet,
      );
      if (prev && prev.lastErrorSignature === errorSignature) {
        consecutiveErrorCount = prev.consecutiveErrorCount + 1;
      } else {
        consecutiveErrorCount = 1;
      }
      lastErrorSeenMs = nowMs;
    }

    const oscillationLength = detectOscillationLength(nextRecentActions, nowMs, HOOK_LOOP_WINDOW_MS);

    // Resolve a matching shell escalation: PostToolUse after `ask`/`force_ask` means the human let it run
    // (unless the host explicitly reports a user denial).
    const activePending = activePendingEscalations(prev?.pendingEscalations, nowMs);
    const matchedEscalation =
      event.toolKind === "shell"
        ? findMatchingPendingEscalation(activePending, actionKey, event.toolCallId)
        : undefined;
    const remainingPending = matchedEscalation
      ? activePending.filter((item) => item !== matchedEscalation)
      : activePending;
    let newLoopKind: HookLoopKind | null = null;
    if (event.isError && consecutiveErrorCount >= HOOK_ERROR_SIGNATURE_THRESHOLD) {
      newLoopKind = "repeated_error_signature";
    } else if (!matchedPendingPre && oscillationLength >= HOOK_OSCILLATION_MIN_LENGTH) {
      newLoopKind = "command_oscillation";
    } else if (!matchedPendingPre && repeatCount >= HOOK_IDENTICAL_RETRY_THRESHOLD) {
      newLoopKind = "identical_command_retry";
    }

    const nextModels = { ...state.modelCounts };
    if (modelName && !matchedPendingPre) {
      nextModels[modelName] = (nextModels[modelName] ?? 0) + 1;
    }
    const nextLoopsByAgent = { ...state.loopsByAgent };
    if (newLoopKind) {
      nextLoopsByAgent[event.agent] = (nextLoopsByAgent[event.agent] ?? 0) + 1;
    }

    const nextSessionEntry: SessionTrackingEntry = {
      agent: event.agent,
      sessionId,
      lastCommand: normalizedCmd ?? prev?.lastCommand ?? actionKey,
      lastActionKey: actionKey,
      repeatCount,
      lastSeenMs: nowMs,
      recentActions: nextRecentActions,
      lastErrorSignature: errorSignature,
      consecutiveErrorCount,
      lastErrorSeenMs,
      sawPostTool: true,
      ...(remainingPending.length > 0 ? { pendingEscalations: remainingPending } : {}),
    };

    const nextSessions = pruneSessionMap({
      ...state.sessions,
      [sessionKey]: nextSessionEntry,
    });

    const nextRecentByConversation =
      event.agent === "antigravity" && normalizedCmd
        ? pruneRecordMap(
            {
              ...state.recentByConversation,
              [sessionId]: {
                lastCommand: normalizedCmd,
                repeatCount,
                lastSeenMs: nowMs,
              },
            },
            MAX_LEGACY_CONVERSATIONS,
          )
        : state.recentByConversation;

    const nextState: UnifiedSessionStateFile = {
      ...state,
      schemaVersion: "0.2.0",
      updatedAt: new Date(nowMs).toISOString(),
      loopsCaught: state.loopsCaught + (newLoopKind ? 1 : 0),
      loopsByAgent: nextLoopsByAgent,
      modelCounts: nextModels,
      sessions: nextSessions,
      recentByConversation: nextRecentByConversation,
    };
    await writeFileAtomic(stateFilePath, JSON.stringify(nextState, null, 2) + "\n");

    if (matchedEscalation && !dryRun) {
      const explicitUserDenial =
        event.isError && EXPLICIT_USER_DENIAL_PATTERN.test(event.stderrSnippet ?? "");
      await applyImplicitEscalationFeedback({
        outcome: explicitUserDenial ? "deny" : "allow_once",
        entries: [matchedEscalation],
        noteSuffix: `agent:${event.agent}`,
        ...(event.cwd ? { fallbackCwd: event.cwd } : {}),
        traceFilePath,
        feedbackFilePath: options?.feedbackFilePath ?? resolveDefaultFeedbackPath(traceFilePath),
        ...(options ? { options } : {}),
        nowMs,
      });
    }

    const effectiveLoopKind: HookLoopKind | null = newLoopKind ?? preAlertedKind ?? null;
    if (!effectiveLoopKind) {
      return {
        action: "continue",
        loopDetected: false,
        loopKind: null,
        repeatCount,
        consecutiveErrorCount,
        oscillationLength,
        errorSignature,
        warningMessage: null,
        reorientationHint: null,
      };
    }

    const warningMessage =
      effectiveLoopKind === "repeated_error_signature"
        ? `Tucana Loop Guard: "${event.toolName}" failed ${consecutiveErrorCount} consecutive times with the same error signature (${errorSignature}). Stop retrying and inspect the root cause.`
        : effectiveLoopKind === "command_oscillation"
          ? `Tucana Loop Guard: detected A->B->A->B action oscillation (${oscillationLength} alternating steps) in session "${sessionId}".`
          : `Tucana Loop Guard: identical action repeated ${repeatCount} times within 120s in session "${sessionId}".`;

    const reorientationHint =
      effectiveLoopKind === "repeated_error_signature"
        ? "Reorient: read the failing definition/error context directly and change strategy instead of repeating the same failing call."
        : effectiveLoopKind === "command_oscillation"
          ? "Reorient: break the A<->B oscillation loop by verifying both invariants together before running another step."
          : "Reorient: stop repeating the same command and inspect workspace state or ask the user for direction.";

    let traceId: string | undefined;
    if (newLoopKind) {
      const loopTrace = buildLoopTraceRecord({
        agent: event.agent,
        sessionId,
        toolName: event.toolName,
        actionKey,
        loopKind: newLoopKind,
        reason: warningMessage,
        reorientationHint,
        nowMs,
        dryRun,
        modelName,
        ...(normalizedCmd ? { command: normalizedCmd } : {}),
        ...(event.targetPath ? { targetPath: event.targetPath } : {}),
        ...(newLoopKind === "identical_command_retry" ? { repeatCount } : {}),
        ...(newLoopKind === "repeated_error_signature"
          ? {
              consecutiveErrorCount,
              ...(errorSignature ? { errorSignature } : {}),
            }
          : {}),
        ...(newLoopKind === "command_oscillation" ? { oscillationLength } : {}),
      });
      traceId = loopTrace.trace_id;
      await writeHookTrace(traceFilePath, loopTrace);
    }

    return {
      action: "reorient",
      loopDetected: true,
      loopKind: effectiveLoopKind,
      repeatCount,
      consecutiveErrorCount,
      oscillationLength,
      errorSignature,
      warningMessage,
      reorientationHint,
      ...(traceId ? { traceId } : {}),
    };
  } catch {
    return {
      action: "continue",
      loopDetected: false,
      loopKind: null,
      warningMessage: null,
      reorientationHint: null,
    };
  }
}

/**
 * Agent-agnostic Stop handler:
 * 1) Records turn count, agent breakdown, model counts, and termination reason in `session-state.json`
 * 2) When `transcriptPath` is provided, incrementally reads ONLY new bytes from the stored
 *    byte cursor and emits a schema-valid `prompt_cache_preservation` trace with `source: "actual"`.
 */
export async function handleNormalizedStopEvent(
  event: NormalizedStopEvent,
  options?: HookCoreOptions,
): Promise<NormalizedStopResult> {
  const nowMs = options?.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const traceFilePath = options?.traceFilePath ?? resolveDefaultTracePath();
  const stateFilePath =
    options?.stateFilePath ?? resolveDefaultSessionStatePath(options?.traceFilePath);
  const sessionId = event.sessionId.trim() || `${event.agent}-default`;
  const explicitModel = normalizeHookModelName(event.modelName);

  try {
    const state = await readUnifiedSessionState(stateFilePath, { traceFilePath });
    const nextModels = { ...state.modelCounts };
    const nextTurnsByAgent = {
      ...state.turnsByAgent,
      [event.agent]: (state.turnsByAgent[event.agent] ?? 0) + 1,
    };
    const termReason = event.terminationReason?.trim() || "UNKNOWN";
    const nextReasons = {
      ...state.terminationReasons,
      [termReason]: (state.terminationReasons[termReason] ?? 0) + 1,
    };
    const nextCursors: Record<string, TranscriptCursorEntry> = { ...state.transcriptCursors };

    let usage: IncrementalTranscriptUsage | undefined;
    let transcriptIngested = false;
    let traceId: string | undefined;

    const rawTranscriptPath = event.transcriptPath?.trim();
    if (rawTranscriptPath && rawTranscriptPath.length > 0) {
      const cursorKey = NodePath.resolve(rawTranscriptPath);
      const prevOffset = state.transcriptCursors[cursorKey]?.byteOffset ?? 0;
      usage = await readIncrementalTranscriptUsage(
        rawTranscriptPath,
        prevOffset,
        explicitModel ? { fallbackModel: explicitModel } : undefined,
      );

      if (usage.nextByteOffset > 0 || prevOffset > 0 || usage.exactRecords > 0) {
        nextCursors[cursorKey] = {
          byteOffset: usage.nextByteOffset,
          updatedAt: nowIso,
        };
      }

      if (
        usage.exactRecords > 0 &&
        (usage.inputTokens > 0 || usage.cachedInputTokens > 0 || usage.outputTokens > 0)
      ) {
        transcriptIngested = true;
        const cachedTokens = usage.cachedInputTokens;
        const uncachedTokens = usage.uncachedInputTokens;
        const totalInput = cachedTokens + uncachedTokens;
        const cacheHit = cachedTokens > 0;
        const preservationRatio =
          totalInput > 0 ? Number((cachedTokens / totalInput).toFixed(4)) : 0;
        const observedModel =
          normalizeHookModelName(usage.model ?? undefined) ?? explicitModel ?? "transcript-telemetry";

        traceId = `tucana-cache-${NodeCrypto.randomUUID()}`;
        const cacheTrace: DecisionTraceRecord = {
          schema_version: DECISION_TRACE_SCHEMA_VERSION,
          trace_id: traceId,
          timestamp: nowIso,
          source: "tucana-code",
          model: observedModel,
          model_mode: "api",
          latency_ms: 0.5,
          cost_usd: Number(usage.shadowCostUsd.toFixed(6)),
          primitive: "score",
          schema_name: "prompt_cache_preservation",
          input_state: {
            agent: event.agent,
            input_tokens: usage.inputTokens,
            cached_tokens: cachedTokens,
            uncached_tokens: uncachedTokens,
            cache_read_tokens: cachedTokens,
            output_tokens: usage.outputTokens,
            exact_records: usage.exactRecords,
            shadow_cost_usd: usage.shadowCostUsd,
            ...(event.cwd ? { cwd: event.cwd } : {}),
          },
          prediction: {
            value: preservationRatio,
            probabilities: {
              cache_hit: cacheHit ? 1 : 0,
              cache_miss: cacheHit ? 0 : 1,
              preservation_ratio: preservationRatio,
            },
            confidence: 1,
          },
          human_feedback: null,
          metadata: {
            thread_id: sessionId,
            source: "actual",
            token_source: "actual",
            cache_hit: cacheHit,
            input_tokens: usage.inputTokens,
            cached_tokens: cachedTokens,
            uncached_tokens: uncachedTokens,
            cache_read_tokens: cachedTokens,
            output_tokens: usage.outputTokens,
            shadow_cost_usd: usage.shadowCostUsd,
            exact_records: usage.exactRecords,
            tags: [
              "efficiency",
              "prompt_cache",
              cacheHit ? "cache_hit" : "cache_miss",
              "source:actual",
              `agent:${event.agent}`,
              ...(observedModel !== "transcript-telemetry" ? [`model:${observedModel}`] : []),
            ],
          },
        };
        await writeHookTrace(traceFilePath, cacheTrace);
      }
    }

    const modelToCount = explicitModel ?? normalizeHookModelName(usage?.model ?? undefined);
    if (modelToCount) {
      nextModels[modelToCount] = (nextModels[modelToCount] ?? 0) + 1;
    }

    const nextTurnsObserved = state.turnsObserved + 1;

    // Unresolved shell escalations at Stop: the human never let them run => implicit deny.
    const stopSessionKey = `${event.agent}:${sessionId}`;
    const stopSession = state.sessions[stopSessionKey];
    const unresolvedEscalations = activePendingEscalations(stopSession?.pendingEscalations, nowMs);
    const resolveUnresolved =
      stopSession !== undefined &&
      unresolvedEscalations.length > 0 &&
      (event.agent === "antigravity" ||
        stopSession.sawPostTool === true ||
        /cancel|deny|reject|abort/iu.test(event.terminationReason ?? ""));
    let nextSessions = state.sessions;
    if (stopSession && stopSession.pendingEscalations !== undefined) {
      if (resolveUnresolved || unresolvedEscalations.length === 0) {
        const { pendingEscalations: _cleared, ...sessionWithoutPending } = stopSession;
        nextSessions = {
          ...state.sessions,
          [stopSessionKey]: sessionWithoutPending,
        };
      } else if (unresolvedEscalations.length !== stopSession.pendingEscalations.length) {
        nextSessions = {
          ...state.sessions,
          [stopSessionKey]: { ...stopSession, pendingEscalations: unresolvedEscalations },
        };
      }
    }

    const nextState: UnifiedSessionStateFile = {
      ...state,
      schemaVersion: "0.2.0",
      updatedAt: nowIso,
      turnsObserved: nextTurnsObserved,
      turnsByAgent: nextTurnsByAgent,
      modelCounts: nextModels,
      terminationReasons: nextReasons,
      sessions: nextSessions,
      transcriptCursors: pruneRecordMap(nextCursors, MAX_TRANSCRIPT_CURSORS),
    };
    await writeFileAtomic(stateFilePath, JSON.stringify(nextState, null, 2) + "\n");

    const feedbackFilePath = options?.feedbackFilePath ?? resolveDefaultFeedbackPath(traceFilePath);
    if (resolveUnresolved) {
      await applyImplicitEscalationFeedback({
        outcome: "deny",
        entries: unresolvedEscalations,
        noteSuffix: `agent:${event.agent}:stop`,
        ...(event.cwd ? { fallbackCwd: event.cwd } : {}),
        traceFilePath,
        feedbackFilePath,
        ...(options ? { options } : {}),
        nowMs,
      });
    }
    try {
      await maybeRunHeadlessCalibration({
        trigger: "stop",
        ...(event.cwd ? { cwd: event.cwd } : {}),
        traceFilePath,
        feedbackFilePath,
        ...(options?.policyFilePath ? { policyFilePath: options.policyFilePath } : {}),
        ...(options?.configFilePath ? { configFilePath: options.configFilePath } : {}),
        now: nowIso,
      });
    } catch {
      // Stop-cadence calibration is best-effort
    }

    return {
      turnsObserved: nextTurnsObserved,
      transcriptIngested,
      ...(usage ? { usage } : {}),
      ...(traceId ? { traceId } : {}),
    };
  } catch {
    return {
      turnsObserved: 0,
      transcriptIngested: false,
    };
  }
}
