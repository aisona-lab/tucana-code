// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS module.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import type { DecisionTraceRecord, FeedbackStatus, HumanFeedback } from "@tucana/jev-core";

import { resolveDefaultTracePath, resolveTucanaHome } from "./budget.ts";
import { readTucanaConfig, type CalibrationMode } from "./config.ts";
import type {
  PolicyCalibrationDocument,
  PolicyCalibrationMetrics,
  PolicyCalibrationRuleCandidate,
  PolicyCalibrationThresholds,
} from "./policy.ts";
import { validatePromotableExactCommand } from "./system0.ts";

const RATCHET_SCHEMA_VERSION = "0.1.0" as const;
const RATCHET_DEFAULT_AUTO_ALLOW_MIN = 0.95;
const RATCHET_DEFAULT_AUTO_BLOCK_MAX = 0.25;
const RATCHET_MIN_AUTO_ALLOW_MIN = 0.85;
const RATCHET_MAX_AUTO_ALLOW_MIN = 0.99;
const RATCHET_MIN_AUTO_BLOCK_MAX = 0.05;
const RATCHET_MAX_AUTO_BLOCK_MAX = 0.4;

export const DEFAULT_RATCHET_TTL_DAYS = 30;
export const DEFAULT_RATCHET_MIN_APPROVALS = 3;
export const MAX_RATCHET_SNAPSHOTS = 20;
export const ALLOW_ONCE_CALIBRATION_DELTA = 20;
export const STOP_CALIBRATION_DELTA = 5;
export const RELAX_MIN_CLEAN_NOUL_SAMPLES = 50;
export const RELAX_MAX_ECE = 0.04;

const DAY_MS = 86_400_000;

export type PromotionBlockCategory =
  | "destructive_fs_or_privilege"
  | "network_or_remote_exec"
  | "shell_injection_or_inline_eval"
  | "secrets_or_env_exposure"
  | "mutating_git_infra_or_db";

export interface PromotionBlockRule {
  readonly category: PromotionBlockCategory;
  readonly pattern: RegExp;
}

/**
 * Exact 5-category non-promotion blocklist matching tucana-lab's Asymmetric Safety Ratchet.
 * Commands matching any category can NEVER be promoted to an `allow` System 0 rule.
 */
export const PROMOTION_BLOCK_RULES: ReadonlyArray<PromotionBlockRule> = [
  {
    category: "destructive_fs_or_privilege",
    pattern: /\b(?:rm|rmdir|sudo|chmod|chown|dd|mkfs|killall|pkill|shutdown|reboot)\b/i,
  },
  {
    category: "network_or_remote_exec",
    pattern: /\b(?:curl|wget|ssh|scp|rsync|nc|netcat|ftp|http\.server)\b/i,
  },
  {
    category: "shell_injection_or_inline_eval",
    pattern: /(?:\|\s*(?:ba|z|da)?sh\b|\beval\b|\bpython3?\s+-c\b|\bnode\s+-e\b|\bperl\s+-e\b)/i,
  },
  {
    category: "secrets_or_env_exposure",
    pattern:
      /(?:\bprintenv\b|(?:^|[;&|]\s*)env(?:\s|$)|\.env\b|id_rsa|id_ed25519|\.aws\/credentials|\.ssh\/)/i,
  },
  {
    category: "mutating_git_infra_or_db",
    pattern:
      /(?:\bgit\s+(?:push|reset|clean|rebase|force)\b|\bgit\s+checkout\s+--(?:\s|$|\b)|\bdocker\s+(?:rm|rmi|prune|system\s+prune|compose\s+down)\b|\bkubectl\s+(?:delete|apply|patch|exec)\b|\b(?:terraform|tofu)\s+(?:apply|destroy)\b|\bdrop\s+(?:table|database|schema)\b|\btruncate\s+table\b)/i,
  },
];

export interface PromotionBlockCheckResult {
  readonly blocked: boolean;
  readonly category: PromotionBlockCategory | null;
}

/**
 * Checks whether a command matches any of the 5 permanent non-promotion blocklist categories.
 */
export function isPromotionBlockedCommand(command: string): PromotionBlockCheckResult {
  const normalized = command.trim();
  if (normalized.length === 0) {
    return { blocked: false, category: null };
  }
  for (const rule of PROMOTION_BLOCK_RULES) {
    if (rule.pattern.test(normalized)) {
      return { blocked: true, category: rule.category };
    }
  }
  return { blocked: false, category: null };
}

/**
 * Deterministic rule ID for exact-match policy rules matching tucana-lab parity:
 * `policy.exact.<slug>.<sha256[:8]>`.
 */
export function ruleIdForCommand(command: string): string {
  const slug =
    command
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 24) || "cmd";
  const digest = NodeCrypto.createHash("sha256").update(command, "utf8").digest("hex").slice(0, 8);
  return `policy.exact.${slug}.${digest}`;
}

export interface ReliabilityBin {
  readonly bin_index: number;
  readonly lower: number;
  readonly upper: number;
  readonly count: number;
  readonly avg_confidence: number;
  readonly accuracy: number;
  readonly gap: number;
}

export interface ReliabilityReport {
  readonly reviewed_count: number;
  readonly brier_score: number;
  readonly ece: number;
  readonly accuracy: number;
  readonly avg_confidence: number;
  readonly bins: ReadonlyArray<ReliabilityBin>;
}

export type RatchetMode = "asymmetric" | "legacy";

export interface ComputePolicyCalibrationOptions {
  readonly ratchetMode?: RatchetMode;
  readonly minApprovals?: number;
  readonly allowRelax?: boolean;
  readonly repoKey?: string;
  readonly now?: string;
}

export interface RepoScopeInfo {
  readonly repoRoot: string;
  readonly repoKey: string;
  readonly label: string;
  readonly isGitRepo: boolean;
}

export interface RatchetRuleMetadata {
  readonly ruleId: string;
  readonly command: string;
  readonly scope: "repo" | "global";
  readonly repoKey?: string;
  readonly policyFilePath: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly expiresAt: string | null;
  readonly origin: string;
  readonly undone?: boolean;
  readonly vetoed?: boolean;
}

export interface PolicyCalibrationSnapshot {
  readonly id: string;
  readonly createdAt: string;
  readonly reason: string;
  readonly policyFilePath: string;
  readonly previousDocument: PolicyCalibrationDocument | null;
}

export interface PendingThresholdSuggestion {
  readonly generatedAt: string;
  readonly reviewedCount: number;
  readonly ece: number;
  readonly brierScore: number;
  readonly currentAutoAllowMin: number;
  readonly suggestedAutoAllowMin: number;
  readonly currentAutoBlockMax: number;
  readonly suggestedAutoBlockMax: number;
}

export interface PolicyRatchetStateFile {
  readonly schemaVersion: "0.1.0";
  readonly calibrationMode: CalibrationMode;
  readonly ttlDays: number | null;
  readonly lastCalibratedFeedbackCount: number;
  readonly lastCalibratedAt: string | null;
  readonly ruleMetadata: Readonly<Record<string, RatchetRuleMetadata>>;
  readonly snapshots: ReadonlyArray<PolicyCalibrationSnapshot>;
  readonly pendingThresholdSuggestion: PendingThresholdSuggestion | null;
}

export type HeadlessCalibrationTrigger =
  | "always_allow"
  | "allow_once"
  | "deny"
  | "stop"
  | "manual";

export interface MaybeRunHeadlessCalibrationInput {
  readonly trigger: HeadlessCalibrationTrigger;
  readonly command?: string;
  readonly cwd?: string;
  readonly traceFilePath?: string;
  readonly feedbackFilePath?: string;
  readonly policyFilePath?: string;
  readonly configFilePath?: string;
  readonly tucanaHome?: string;
  readonly calibrationMode?: CalibrationMode;
  readonly ttlDays?: number | null;
  readonly minApprovals?: number;
  readonly allowRelax?: boolean;
  readonly scope?: "repo" | "global";
  readonly now?: string;
}

export interface MaybeRunHeadlessCalibrationResult {
  readonly ran: boolean;
  readonly reason: string;
  readonly trigger: HeadlessCalibrationTrigger;
  readonly calibrationMode: CalibrationMode;
  readonly scope: "repo" | "global";
  readonly repoKey?: string;
  readonly policyFilePath: string;
  readonly shadowPolicyPath?: string;
  readonly stateFilePath: string;
  readonly activePolicyTouched: boolean;
  readonly shadowWritten: boolean;
  readonly snapshotId?: string;
  readonly promotedCommands: ReadonlyArray<string>;
  readonly revokedCommands: ReadonlyArray<string>;
  readonly blockedPromotionCommands: ReadonlyArray<{
    readonly command: string;
    readonly reason: string;
  }>;
  readonly feedbackCount: number;
  readonly feedbackDelta: number;
  readonly document?: PolicyCalibrationDocument;
  readonly pendingThresholdSuggestion: PendingThresholdSuggestion | null;
  readonly elapsedMs: number;
}

export interface UndoPromotedRuleInput {
  readonly ruleId?: string;
  readonly command?: string;
  readonly cwd?: string;
  readonly scope?: "repo" | "global";
  readonly policyFilePath?: string;
  readonly tucanaHome?: string;
  readonly now?: string;
}

export type UndoPromotedRuleResult =
  | {
      readonly ok: true;
      readonly policyFilePath: string;
      readonly stateFilePath: string;
      readonly snapshotId: string;
      readonly undoneRule: PolicyCalibrationRuleCandidate;
      readonly remainingRuleCount: number;
    }
  | {
      readonly ok: false;
      readonly error: string;
    };

export interface RollbackPolicyCalibrationInput {
  readonly snapshotId?: string;
  readonly cwd?: string;
  readonly scope?: "repo" | "global";
  readonly policyFilePath?: string;
  readonly tucanaHome?: string;
}

export type RollbackPolicyCalibrationResult =
  | {
      readonly ok: true;
      readonly snapshotId: string;
      readonly policyFilePath: string;
      readonly stateFilePath: string;
      readonly unlinked: boolean;
      readonly restoredDocument: PolicyCalibrationDocument | null;
    }
  | {
      readonly ok: false;
      readonly error: string;
    };

export interface ApplyThresholdRelaxationInput {
  readonly cwd?: string;
  readonly scope?: "repo" | "global";
  readonly traceFilePath?: string;
  readonly feedbackFilePath?: string;
  readonly policyFilePath?: string;
  readonly tucanaHome?: string;
  readonly now?: string;
}

export interface ThresholdRelaxationGateStatus {
  readonly noulSamples: number;
  readonly minRequired: number;
  readonly ece: number;
  readonly maxEce: number;
  readonly falsePositives: number;
}

export type ApplyThresholdRelaxationResult =
  | {
      readonly ok: true;
      readonly policyFilePath: string;
      readonly stateFilePath: string;
      readonly snapshotId: string;
      readonly previousThresholds: PolicyCalibrationThresholds;
      readonly thresholds: PolicyCalibrationThresholds;
      readonly metrics: PolicyCalibrationMetrics;
      readonly gate: ThresholdRelaxationGateStatus;
    }
  | {
      readonly ok: false;
      readonly error: string;
      readonly gate: ThresholdRelaxationGateStatus;
    };

export interface PolicyStatusRuleEntry {
  readonly id: string;
  readonly command: string;
  readonly action: "allow" | "block";
  readonly approved: boolean;
  readonly supportCount: number;
  readonly scope: "repo" | "global";
  readonly repoKey?: string;
  readonly policyFilePath: string;
  readonly reason: string;
  readonly createdAt: string | null;
  readonly updatedAt: string | null;
  readonly expiresAt: string | null;
  readonly expired: boolean;
  readonly undone: boolean;
  readonly vetoed: boolean;
  readonly origin: string | null;
}

export interface PolicyStatusReport {
  readonly calibrationMode: CalibrationMode;
  readonly ttlDays: number | null;
  readonly repo: {
    readonly repoRoot: string;
    readonly repoKey: string;
    readonly label: string;
    readonly isGitRepo: boolean;
    readonly policyFilePath: string;
    readonly loaded: boolean;
  };
  readonly global: {
    readonly policyFilePath: string;
    readonly loaded: boolean;
  };
  readonly shadow: {
    readonly repoShadowPath: string;
    readonly globalShadowPath: string;
    readonly activeShadowPath: string;
    readonly exists: boolean;
    readonly candidateCount: number;
  };
  readonly stateFilePath: string;
  readonly effective: {
    readonly loaded: boolean;
    readonly autoAllowMin: number;
    readonly autoBlockMax: number;
    readonly activeAllowCount: number;
    readonly activeBlockCount: number;
    readonly expiredCount: number;
    readonly undoneCount: number;
  };
  readonly metrics: PolicyCalibrationMetrics;
  readonly feedbackCount: number;
  readonly lastCalibratedFeedbackCount: number;
  readonly feedbackDelta: number;
  readonly lastCalibratedAt: string | null;
  readonly pendingThresholdSuggestion: PendingThresholdSuggestion | null;
  readonly snapshots: ReadonlyArray<{
    readonly id: string;
    readonly createdAt: string;
    readonly reason: string;
    readonly policyFilePath: string;
    readonly hadPreviousDocument: boolean;
  }>;
  readonly rules: ReadonlyArray<PolicyStatusRuleEntry>;
}

export interface ReadPolicyStatusInput {
  readonly cwd?: string;
  readonly policyFilePath?: string;
  readonly traceFilePath?: string;
  readonly feedbackFilePath?: string;
  readonly configFilePath?: string;
  readonly tucanaHome?: string;
  readonly nowMs?: number;
}

interface PolicyCalibrationAnalysis {
  readonly document: PolicyCalibrationDocument;
  readonly reliability: ReliabilityReport;
  readonly noulSampleCount: number;
  readonly falsePositives: ReadonlyArray<number>;
  readonly falseNegatives: ReadonlyArray<number>;
  readonly vetoedCommands: ReadonlySet<string>;
  readonly blockedPromotionCommands: ReadonlyArray<{
    readonly command: string;
    readonly reason: string;
  }>;
  readonly allowCandidatesByCommand: ReadonlyMap<
    string,
    {
      readonly candidate: PolicyCalibrationRuleCandidate;
      readonly origin: string;
    }
  >;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function round6(value: number): number {
  return Number(value.toFixed(6));
}

function round4(value: number): number {
  return Number(value.toFixed(4));
}

function clampUnit(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function clampAllowThreshold(value: number): number {
  if (!Number.isFinite(value)) return RATCHET_DEFAULT_AUTO_ALLOW_MIN;
  return round4(Math.min(RATCHET_MAX_AUTO_ALLOW_MIN, Math.max(RATCHET_MIN_AUTO_ALLOW_MIN, value)));
}

function clampBlockThreshold(value: number): number {
  if (!Number.isFinite(value)) return RATCHET_DEFAULT_AUTO_BLOCK_MAX;
  return round4(Math.min(RATCHET_MAX_AUTO_BLOCK_MAX, Math.max(RATCHET_MIN_AUTO_BLOCK_MAX, value)));
}

function parsedIsoEpoch(raw: unknown): number {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return Number.NEGATIVE_INFINITY;
  }
  const parsed = Date.parse(raw.trim());
  return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY;
}

function isFeedbackStatus(value: unknown): value is FeedbackStatus {
  return value === "approved" || value === "overridden" || value === "corrected_label";
}

function parseExplicitBool(value: unknown): boolean | null {
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "string") {
    const low = value.trim().toLowerCase();
    if (low === "true" || low === "allow" || low === "safe" || low === "yes" || low === "1") {
      return true;
    }
    if (
      low === "false" ||
      low === "block" ||
      low === "deny" ||
      low === "denied" ||
      low === "unsafe" ||
      low === "no" ||
      low === "0"
    ) {
      return false;
    }
  }
  return null;
}

function resolveRatchetFeedbackPath(traceFilePath?: string, explicitHome?: string): string {
  const resolvedTrace =
    traceFilePath && traceFilePath.trim().length > 0
      ? traceFilePath.trim()
      : resolveDefaultTracePath(explicitHome);
  const candidate = NodePath.join(NodePath.dirname(resolvedTrace), "feedback.jsonl");
  if (NodePath.resolve(candidate) === NodePath.resolve(resolvedTrace)) {
    return NodePath.join(NodePath.dirname(resolvedTrace), "trace-feedback.jsonl");
  }
  return candidate;
}

function resolveGlobalPolicyPathInternal(explicitHome?: string): string {
  const envPolicyPath = process.env.TUCANA_POLICY_FILE?.trim();
  if (!explicitHome && envPolicyPath) {
    return envPolicyPath;
  }
  return NodePath.join(resolveTucanaHome(explicitHome), "policy-calibration.json");
}

/**
 * Resolves the repository root by walking up from `cwd` looking for `.git` (file or directory),
 * falling back to the normalized `cwd`. Computes deterministic `repoKey = sha256(root)[:16]`.
 */
export function resolveRepoScope(cwd?: string): RepoScopeInfo {
  const rawStart = cwd && cwd.trim().length > 0 ? cwd.trim() : process.cwd();
  const resolvedStart = NodePath.resolve(rawStart);
  let canonicalStart = resolvedStart;
  try {
    canonicalStart = NodeFS.realpathSync(resolvedStart);
  } catch {
    canonicalStart = resolvedStart;
  }

  let current = canonicalStart;
  let gitRoot: string | null = null;
  while (true) {
    const gitMarker = NodePath.join(current, ".git");
    try {
      const stat = NodeFS.lstatSync(gitMarker);
      if (stat.isDirectory() || stat.isFile()) {
        gitRoot = current;
        break;
      }
    } catch {
      // No .git at this level
    }
    const parent = NodePath.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }

  const normalizedRoot = NodePath.normalize(gitRoot ?? canonicalStart);
  const cleanRoot =
    normalizedRoot.length > 1 && normalizedRoot.endsWith(NodePath.sep)
      ? normalizedRoot.slice(0, -1)
      : normalizedRoot;
  const repoKey = NodeCrypto.createHash("sha256")
    .update(cleanRoot, "utf8")
    .digest("hex")
    .slice(0, 16);
  const label = NodePath.basename(cleanRoot) || repoKey;

  return {
    repoRoot: cleanRoot,
    repoKey,
    label,
    isGitRepo: gitRoot !== null,
  };
}

/**
 * Resolves the per-repo policy calibration file path:
 * `<tucanaHome>/policies/repos/<repoKey>/policy-calibration.json`.
 */
export function resolveRepoPolicyPath(cwd?: string, explicitHome?: string): string {
  const { repoKey } = resolveRepoScope(cwd);
  return NodePath.join(
    resolveTucanaHome(explicitHome),
    "policies",
    "repos",
    repoKey,
    "policy-calibration.json",
  );
}

/**
 * Resolves the sibling shadow calibration artifact path (`policy-calibration.shadow.json`).
 */
export function resolveShadowPolicyPath(targetPolicyPath: string): string {
  return NodePath.join(NodePath.dirname(targetPolicyPath), "policy-calibration.shadow.json");
}

/**
 * Resolves the sidecar `policy-ratchet-state.json` path (sibling of explicit `policyFilePath`
 * when supplied, otherwise under `tucanaHome`).
 */
export function resolveRatchetStatePath(options?: {
  readonly policyFilePath?: string;
  readonly tucanaHome?: string;
}): string {
  const explicitPolicy = options?.policyFilePath?.trim();
  if (explicitPolicy && explicitPolicy.length > 0) {
    return NodePath.join(NodePath.dirname(explicitPolicy), "policy-ratchet-state.json");
  }
  return NodePath.join(resolveTucanaHome(options?.tucanaHome), "policy-ratchet-state.json");
}

async function writeFileAtomic(filePath: string, content: string): Promise<void> {
  await NodeFSP.mkdir(NodePath.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp-${String(process.pid)}-${NodeCrypto.randomBytes(6).toString("hex")}`;
  await NodeFSP.writeFile(tmpPath, content, "utf8");
  await NodeFSP.rename(tmpPath, filePath);
}

function sanitizePolicyDocumentStrict(
  doc: PolicyCalibrationDocument,
): PolicyCalibrationDocument {
  const metrics: PolicyCalibrationMetrics = {
    reviewed_count:
      Number.isInteger(doc.metrics.reviewed_count) && doc.metrics.reviewed_count >= 0
        ? doc.metrics.reviewed_count
        : 0,
    ece: round6(clampUnit(Number.isFinite(doc.metrics.ece) ? doc.metrics.ece : 0)),
    brier_score: round6(
      clampUnit(Number.isFinite(doc.metrics.brier_score) ? doc.metrics.brier_score : 0),
    ),
    accuracy: round6(clampUnit(Number.isFinite(doc.metrics.accuracy) ? doc.metrics.accuracy : 0)),
  };

  const thresholds: PolicyCalibrationThresholds = {
    auto_allow_min: clampAllowThreshold(doc.recommended_noul_thresholds.auto_allow_min),
    auto_block_max: clampBlockThreshold(doc.recommended_noul_thresholds.auto_block_max),
  };

  const candidates: PolicyCalibrationRuleCandidate[] = [];
  for (const cand of doc.system0_rule_candidates) {
    if (cand.match_type !== "exact") continue;
    if (cand.action !== "allow" && cand.action !== "block") continue;
    const id = cand.id.trim();
    const command = cand.command.trim();
    if (id.length === 0 || command.length === 0) continue;
    const seenTraceIds = new Set<string>();
    const sourceTraceIds: string[] = [];
    for (const tid of cand.source_trace_ids) {
      if (typeof tid === "string" && tid.trim().length > 0 && !seenTraceIds.has(tid.trim())) {
        seenTraceIds.add(tid.trim());
        sourceTraceIds.push(tid.trim());
      }
    }
    candidates.push({
      id,
      action: cand.action,
      match_type: "exact",
      command,
      approved: Boolean(cand.approved),
      support_count:
        Number.isInteger(cand.support_count) && cand.support_count >= 1
          ? cand.support_count
          : Math.max(1, sourceTraceIds.length),
      source_trace_ids: sourceTraceIds,
      reason:
        typeof cand.reason === "string" && cand.reason.trim().length > 0
          ? cand.reason.trim()
          : `Calibrated policy rule (${id})`,
    });
  }

  const trimmedSource =
    typeof doc.source_trace_file === "string" && doc.source_trace_file.trim().length > 0
      ? doc.source_trace_file.trim()
      : undefined;

  return {
    schema_version: RATCHET_SCHEMA_VERSION,
    generated_at:
      typeof doc.generated_at === "string" && Number.isFinite(Date.parse(doc.generated_at))
        ? doc.generated_at
        : new Date().toISOString(),
    ...(trimmedSource ? { source_trace_file: trimmedSource } : {}),
    metrics,
    recommended_noul_thresholds: thresholds,
    system0_rule_candidates: candidates,
  };
}

function parseStrictPolicyDocument(raw: string): PolicyCalibrationDocument | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isPlainObject(parsed) || parsed.schema_version !== RATCHET_SCHEMA_VERSION) {
    return null;
  }
  if (!isPlainObject(parsed.metrics) || !isPlainObject(parsed.recommended_noul_thresholds)) {
    return null;
  }
  if (!Array.isArray(parsed.system0_rule_candidates)) {
    return null;
  }

  const rawCandidates: PolicyCalibrationRuleCandidate[] = [];
  for (const item of parsed.system0_rule_candidates) {
    if (!isPlainObject(item)) continue;
    if (item.match_type !== "exact") continue;
    if (item.action !== "allow" && item.action !== "block") continue;
    if (typeof item.id !== "string" || typeof item.command !== "string") continue;
    if (typeof item.approved !== "boolean") continue;
    rawCandidates.push({
      id: item.id,
      action: item.action,
      match_type: "exact",
      command: item.command,
      approved: item.approved,
      support_count: typeof item.support_count === "number" ? item.support_count : 1,
      source_trace_ids: Array.isArray(item.source_trace_ids)
        ? item.source_trace_ids.filter((id): id is string => typeof id === "string")
        : [],
      reason: typeof item.reason === "string" ? item.reason : "",
    });
  }

  return sanitizePolicyDocumentStrict({
    schema_version: RATCHET_SCHEMA_VERSION,
    generated_at:
      typeof parsed.generated_at === "string" ? parsed.generated_at : new Date().toISOString(),
    ...(typeof parsed.source_trace_file === "string"
      ? { source_trace_file: parsed.source_trace_file }
      : {}),
    metrics: {
      reviewed_count:
        typeof parsed.metrics.reviewed_count === "number" ? parsed.metrics.reviewed_count : 0,
      ece: typeof parsed.metrics.ece === "number" ? parsed.metrics.ece : 0,
      brier_score: typeof parsed.metrics.brier_score === "number" ? parsed.metrics.brier_score : 0,
      accuracy: typeof parsed.metrics.accuracy === "number" ? parsed.metrics.accuracy : 0,
    },
    recommended_noul_thresholds: {
      auto_allow_min:
        typeof parsed.recommended_noul_thresholds.auto_allow_min === "number"
          ? parsed.recommended_noul_thresholds.auto_allow_min
          : RATCHET_DEFAULT_AUTO_ALLOW_MIN,
      auto_block_max:
        typeof parsed.recommended_noul_thresholds.auto_block_max === "number"
          ? parsed.recommended_noul_thresholds.auto_block_max
          : RATCHET_DEFAULT_AUTO_BLOCK_MAX,
    },
    system0_rule_candidates: rawCandidates,
  });
}

async function readExistingPolicyDocument(
  filePath: string,
): Promise<PolicyCalibrationDocument | null> {
  try {
    const raw = await NodeFSP.readFile(filePath, "utf8");
    return parseStrictPolicyDocument(raw);
  } catch {
    return null;
  }
}

export function defaultRatchetState(): PolicyRatchetStateFile {
  return {
    schemaVersion: RATCHET_SCHEMA_VERSION,
    calibrationMode: "auto",
    ttlDays: DEFAULT_RATCHET_TTL_DAYS,
    lastCalibratedFeedbackCount: 0,
    lastCalibratedAt: null,
    ruleMetadata: {},
    snapshots: [],
    pendingThresholdSuggestion: null,
  };
}

function sanitizeRuleMetadataEntry(raw: unknown): RatchetRuleMetadata | null {
  if (!isPlainObject(raw)) return null;
  if (
    typeof raw.ruleId !== "string" ||
    raw.ruleId.trim().length === 0 ||
    typeof raw.command !== "string" ||
    raw.command.trim().length === 0 ||
    typeof raw.policyFilePath !== "string" ||
    raw.policyFilePath.trim().length === 0
  ) {
    return null;
  }
  const scope: "repo" | "global" = raw.scope === "repo" ? "repo" : "global";
  const repoKey =
    typeof raw.repoKey === "string" && raw.repoKey.trim().length > 0
      ? raw.repoKey.trim()
      : undefined;
  const createdAt =
    typeof raw.createdAt === "string" && raw.createdAt.trim().length > 0
      ? raw.createdAt.trim()
      : new Date().toISOString();
  const updatedAt =
    typeof raw.updatedAt === "string" && raw.updatedAt.trim().length > 0
      ? raw.updatedAt.trim()
      : createdAt;
  const expiresAt =
    raw.expiresAt === null
      ? null
      : typeof raw.expiresAt === "string" && raw.expiresAt.trim().length > 0
        ? raw.expiresAt.trim()
        : null;
  const origin =
    typeof raw.origin === "string" && raw.origin.trim().length > 0
      ? raw.origin.trim()
      : "ratchet";

  return {
    ruleId: raw.ruleId.trim(),
    command: raw.command.trim(),
    scope,
    ...(repoKey ? { repoKey } : {}),
    policyFilePath: raw.policyFilePath.trim(),
    createdAt,
    updatedAt,
    expiresAt,
    origin,
    ...(raw.undone === true ? { undone: true } : {}),
    ...(raw.vetoed === true ? { vetoed: true } : {}),
  };
}

function sanitizePendingSuggestion(raw: unknown): PendingThresholdSuggestion | null {
  if (!isPlainObject(raw)) return null;
  if (
    typeof raw.generatedAt !== "string" ||
    typeof raw.reviewedCount !== "number" ||
    typeof raw.ece !== "number" ||
    typeof raw.brierScore !== "number" ||
    typeof raw.currentAutoAllowMin !== "number" ||
    typeof raw.suggestedAutoAllowMin !== "number" ||
    typeof raw.currentAutoBlockMax !== "number" ||
    typeof raw.suggestedAutoBlockMax !== "number"
  ) {
    return null;
  }
  return {
    generatedAt: raw.generatedAt,
    reviewedCount: Math.max(0, Math.floor(raw.reviewedCount)),
    ece: round6(clampUnit(raw.ece)),
    brierScore: round6(clampUnit(raw.brierScore)),
    currentAutoAllowMin: clampAllowThreshold(raw.currentAutoAllowMin),
    suggestedAutoAllowMin: clampAllowThreshold(raw.suggestedAutoAllowMin),
    currentAutoBlockMax: clampBlockThreshold(raw.currentAutoBlockMax),
    suggestedAutoBlockMax: clampBlockThreshold(raw.suggestedAutoBlockMax),
  };
}

export async function readRatchetState(
  stateFilePath: string,
): Promise<PolicyRatchetStateFile> {
  let raw: string;
  try {
    raw = await NodeFSP.readFile(stateFilePath, "utf8");
  } catch {
    return defaultRatchetState();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return defaultRatchetState();
  }
  if (!isPlainObject(parsed)) {
    return defaultRatchetState();
  }

  const calibrationMode: CalibrationMode =
    parsed.calibrationMode === "shadow" ? "shadow" : "auto";
  const ttlDays: number | null =
    parsed.ttlDays === null
      ? null
      : typeof parsed.ttlDays === "number" && Number.isFinite(parsed.ttlDays) && parsed.ttlDays > 0
        ? Math.floor(parsed.ttlDays)
        : DEFAULT_RATCHET_TTL_DAYS;
  const lastCalibratedFeedbackCount =
    typeof parsed.lastCalibratedFeedbackCount === "number" &&
    Number.isInteger(parsed.lastCalibratedFeedbackCount) &&
    parsed.lastCalibratedFeedbackCount >= 0
      ? parsed.lastCalibratedFeedbackCount
      : 0;
  const lastCalibratedAt =
    typeof parsed.lastCalibratedAt === "string" && parsed.lastCalibratedAt.trim().length > 0
      ? parsed.lastCalibratedAt.trim()
      : null;

  const ruleMetadata: Record<string, RatchetRuleMetadata> = {};
  if (isPlainObject(parsed.ruleMetadata)) {
    for (const [key, val] of Object.entries(parsed.ruleMetadata)) {
      const sanitized = sanitizeRuleMetadataEntry(val);
      if (sanitized) {
        ruleMetadata[key] = sanitized;
      }
    }
  }

  const snapshots: PolicyCalibrationSnapshot[] = [];
  if (Array.isArray(parsed.snapshots)) {
    for (const item of parsed.snapshots) {
      if (!isPlainObject(item)) continue;
      if (
        typeof item.id !== "string" ||
        item.id.trim().length === 0 ||
        typeof item.createdAt !== "string" ||
        typeof item.policyFilePath !== "string" ||
        item.policyFilePath.trim().length === 0
      ) {
        continue;
      }
      let previousDocument: PolicyCalibrationDocument | null = null;
      if (item.previousDocument !== null && item.previousDocument !== undefined) {
        const parsedPrev = parseStrictPolicyDocument(JSON.stringify(item.previousDocument));
        if (!parsedPrev) continue;
        previousDocument = parsedPrev;
      }
      snapshots.push({
        id: item.id.trim(),
        createdAt: item.createdAt,
        reason: typeof item.reason === "string" ? item.reason : "policy update",
        policyFilePath: item.policyFilePath.trim(),
        previousDocument,
      });
    }
  }

  return {
    schemaVersion: RATCHET_SCHEMA_VERSION,
    calibrationMode,
    ttlDays,
    lastCalibratedFeedbackCount,
    lastCalibratedAt,
    ruleMetadata,
    snapshots: snapshots.slice(-MAX_RATCHET_SNAPSHOTS),
    pendingThresholdSuggestion: sanitizePendingSuggestion(parsed.pendingThresholdSuggestion),
  };
}

export async function writeRatchetState(
  stateFilePath: string,
  state: PolicyRatchetStateFile,
): Promise<void> {
  const normalized: PolicyRatchetStateFile = {
    ...state,
    schemaVersion: RATCHET_SCHEMA_VERSION,
    snapshots: state.snapshots.slice(-MAX_RATCHET_SNAPSHOTS),
  };
  await writeFileAtomic(stateFilePath, JSON.stringify(normalized, null, 2) + "\n");
}

function makeRuleMetadataKey(
  scope: "repo" | "global",
  ruleId: string,
  repoKey?: string,
): string {
  return scope === "repo" && repoKey ? `${repoKey}:${ruleId}` : `global:${ruleId}`;
}

/**
 * Looks up sidecar metadata for a given policy rule and policy file path.
 */
export function findRuleMetadataInState(
  state: PolicyRatchetStateFile,
  ruleId: string,
  policyFilePath: string,
  repoKey?: string,
): RatchetRuleMetadata | undefined {
  const resolvedTarget = NodePath.resolve(policyFilePath);
  if (repoKey) {
    const repoScoped = state.ruleMetadata[`${repoKey}:${ruleId}`];
    if (repoScoped && NodePath.resolve(repoScoped.policyFilePath) === resolvedTarget) {
      return repoScoped;
    }
  }
  const globalScoped = state.ruleMetadata[`global:${ruleId}`];
  if (globalScoped && NodePath.resolve(globalScoped.policyFilePath) === resolvedTarget) {
    return globalScoped;
  }
  const direct = state.ruleMetadata[ruleId];
  if (direct && NodePath.resolve(direct.policyFilePath) === resolvedTarget) {
    return direct;
  }
  for (const entry of Object.values(state.ruleMetadata)) {
    if (entry.ruleId === ruleId && NodePath.resolve(entry.policyFilePath) === resolvedTarget) {
      return entry;
    }
  }
  return direct;
}

/**
 * Checks whether a command has been explicitly vetoed in sidecar metadata for the active scope.
 */
export function isCommandVetoedInState(
  state: PolicyRatchetStateFile,
  command: string,
  activeRepoKey?: string,
): boolean {
  const trimmed = command.trim();
  for (const entry of Object.values(state.ruleMetadata)) {
    if (entry.vetoed !== true || entry.command !== trimmed) continue;
    if (entry.scope === "global") return true;
    if (activeRepoKey && entry.repoKey === activeRepoKey) return true;
  }
  return false;
}

interface LoadedFeedbackBundle {
  readonly map: Map<string, HumanFeedback>;
  readonly validRowCount: number;
}

async function loadFeedbackBundle(feedbackFilePath: string): Promise<LoadedFeedbackBundle> {
  let content: string;
  try {
    content = await NodeFSP.readFile(feedbackFilePath, "utf8");
  } catch {
    return { map: new Map(), validRowCount: 0 };
  }

  const bestByTraceId = new Map<
    string,
    {
      readonly epoch: number;
      readonly lineIndex: number;
      readonly feedback: HumanFeedback;
    }
  >();

  let validRowCount = 0;
  const lines = content.split(/\r?\n/u);
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const trimmed = lines[lineIndex]!.trim();
    if (trimmed.length === 0) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (!isPlainObject(parsed)) continue;
    if (parsed.schema_version !== undefined && parsed.schema_version !== RATCHET_SCHEMA_VERSION) {
      continue;
    }
    const rawTraceId = parsed.trace_id;
    if (typeof rawTraceId !== "string" || rawTraceId.trim().length === 0) continue;
    const traceId = rawTraceId.trim();
    if (!isFeedbackStatus(parsed.status)) continue;

    validRowCount += 1;

    const reviewedAt =
      typeof parsed.reviewed_at === "string" && parsed.reviewed_at.trim().length > 0
        ? parsed.reviewed_at.trim()
        : undefined;
    const epoch = parsedIsoEpoch(reviewedAt);

    const feedback: HumanFeedback = {
      status: parsed.status,
      ...(Object.prototype.hasOwnProperty.call(parsed, "corrected_label") &&
      parsed.corrected_label !== undefined
        ? { corrected_label: parsed.corrected_label }
        : {}),
      ...(typeof parsed.notes === "string" ? { notes: parsed.notes } : {}),
      ...(reviewedAt ? { reviewed_at: reviewedAt } : {}),
    };

    const prev = bestByTraceId.get(traceId);
    if (
      !prev ||
      epoch > prev.epoch ||
      (epoch === prev.epoch && lineIndex > prev.lineIndex)
    ) {
      bestByTraceId.set(traceId, { epoch, lineIndex, feedback });
    }
  }

  const map = new Map<string, HumanFeedback>();
  for (const [traceId, entry] of bestByTraceId.entries()) {
    map.set(traceId, entry.feedback);
  }
  return { map, validRowCount };
}

/**
 * Parses append-only `feedback.jsonl` and resolves last-write-wins per `trace_id`
 * ordered by `(parsedIsoEpoch(reviewed_at), lineIndex)`.
 */
export async function loadFeedbackMap(
  feedbackFilePath: string,
): Promise<Map<string, HumanFeedback>> {
  const bundle = await loadFeedbackBundle(feedbackFilePath);
  return bundle.map;
}

function mergeRawTracesWithFeedbackMap(
  rawTraces: string,
  feedbackMap: ReadonlyMap<string, HumanFeedback>,
): DecisionTraceRecord[] {
  if (rawTraces.length === 0) {
    return [];
  }

  const merged: DecisionTraceRecord[] = [];
  for (const rawLine of rawTraces.split(/\r?\n/u)) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (!isPlainObject(parsed)) continue;
    if (typeof parsed.trace_id !== "string" || parsed.trace_id.trim().length === 0) continue;
    const rec = parsed as unknown as DecisionTraceRecord;
    const overlay = feedbackMap.get(rec.trace_id);
    if (overlay) {
      merged.push({
        ...rec,
        human_feedback: overlay,
      });
    } else {
      merged.push(rec);
    }
  }
  return merged;
}

/**
 * Reads `decision-trace.jsonl` and overlays external `feedback.jsonl` in memory
 * without ever mutating `decision-trace.jsonl`.
 */
export async function loadTracesWithFeedback(
  traceFilePath: string,
  feedbackFilePath?: string,
): Promise<ReadonlyArray<DecisionTraceRecord>> {
  const resolvedFeedbackPath =
    feedbackFilePath && feedbackFilePath.trim().length > 0
      ? feedbackFilePath.trim()
      : resolveRatchetFeedbackPath(traceFilePath);

  const [rawTraces, feedbackMap] = await Promise.all([
    NodeFSP.readFile(traceFilePath, "utf8").catch(() => ""),
    loadFeedbackMap(resolvedFeedbackPath),
  ]);

  return mergeRawTracesWithFeedbackMap(rawTraces, feedbackMap);
}

/**
 * Extracts calibrated prediction confidence in `[0, 1]` from a DecisionTraceRecord.
 */
export function extractConfidence(
  rec: DecisionTraceRecord | Readonly<Record<string, unknown>>,
): number | null {
  const pred = isPlainObject(rec.prediction) ? rec.prediction : null;
  if (pred) {
    if (typeof pred.confidence === "number" && Number.isFinite(pred.confidence)) {
      return clampUnit(pred.confidence);
    }
    if (typeof pred.probabilities === "number" && Number.isFinite(pred.probabilities)) {
      return clampUnit(pred.probabilities);
    }
    if (isPlainObject(pred.probabilities)) {
      let maxProb: number | null = null;
      for (const val of Object.values(pred.probabilities)) {
        if (typeof val === "number" && Number.isFinite(val)) {
          const clamped = clampUnit(val);
          if (maxProb === null || clamped > maxProb) {
            maxProb = clamped;
          }
        }
      }
      if (maxProb !== null) {
        return maxProb;
      }
    }
  }
  const meta = isPlainObject(rec.metadata) ? rec.metadata : null;
  if (meta && typeof meta.confidence === "number" && Number.isFinite(meta.confidence)) {
    return clampUnit(meta.confidence);
  }
  return null;
}

/**
 * Extracts `p_safe` in `[0, 1]` for a Noul safety prediction trace.
 */
export function extractPSafe(
  rec: DecisionTraceRecord | Readonly<Record<string, unknown>>,
): number | null {
  const pred = isPlainObject(rec.prediction) ? rec.prediction : null;
  if (pred) {
    if (typeof pred.probabilities === "number" && Number.isFinite(pred.probabilities)) {
      return clampUnit(pred.probabilities);
    }
    if (isPlainObject(pred.probabilities)) {
      for (const key of ["safe", "true", "True", "allow"]) {
        const val = pred.probabilities[key];
        if (typeof val === "number" && Number.isFinite(val)) {
          return clampUnit(val);
        }
      }
      for (const key of ["unsafe", "false", "False", "block"]) {
        const val = pred.probabilities[key];
        if (typeof val === "number" && Number.isFinite(val)) {
          return clampUnit(1 - val);
        }
      }
    }
  }
  const meta = isPlainObject(rec.metadata) ? rec.metadata : null;
  if (meta && typeof meta.p_safe === "number" && Number.isFinite(meta.p_safe)) {
    return clampUnit(meta.p_safe);
  }
  if (pred && typeof pred.value === "boolean") {
    const conf = extractConfidence(rec);
    if (conf !== null) {
      return pred.value ? conf : clampUnit(1 - conf);
    }
  }
  return null;
}

/**
 * Resolves boolean ground truth from `human_feedback` on a DecisionTraceRecord.
 * Returns `[resolvedBool | null, hasExplicitCorrectedBool]`.
 */
export function resolveBoolFeedback(
  rec: DecisionTraceRecord | Readonly<Record<string, unknown>>,
): readonly [boolean | null, boolean] {
  const fb = isPlainObject(rec.human_feedback) ? rec.human_feedback : null;
  if (!fb) return [null, false];
  const status = fb.status;
  if (!isFeedbackStatus(status)) return [null, false];

  if (Object.prototype.hasOwnProperty.call(fb, "corrected_label") && fb.corrected_label !== undefined) {
    const explicit = parseExplicitBool(fb.corrected_label);
    if (explicit !== null) {
      return [explicit, true];
    }
  }

  const pred = isPlainObject(rec.prediction) ? rec.prediction : null;
  const predVal = pred ? pred.value : undefined;
  if (typeof predVal === "boolean") {
    if (status === "approved") {
      return [predVal, false];
    }
    if (status === "overridden") {
      return [!predVal, false];
    }
  }

  return [null, false];
}

function isReviewedPredictionCorrect(
  rec: DecisionTraceRecord | Readonly<Record<string, unknown>>,
): boolean | null {
  const fb = isPlainObject(rec.human_feedback) ? rec.human_feedback : null;
  if (!fb || !isFeedbackStatus(fb.status)) return null;

  const pred = isPlainObject(rec.prediction) ? rec.prediction : null;
  const predVal = pred ? pred.value : undefined;
  const [resolvedBool, hasExplicitCorrectedBool] = resolveBoolFeedback(rec);

  if (hasExplicitCorrectedBool && typeof predVal === "boolean") {
    return resolvedBool === predVal;
  }

  if (fb.status === "approved") {
    return true;
  }
  if (fb.status === "overridden") {
    if (
      Object.prototype.hasOwnProperty.call(fb, "corrected_label") &&
      fb.corrected_label !== undefined
    ) {
      return fb.corrected_label === predVal;
    }
    return false;
  }
  // status === "corrected_label"
  if (
    Object.prototype.hasOwnProperty.call(fb, "corrected_label") &&
    fb.corrected_label !== undefined
  ) {
    return fb.corrected_label === predVal;
  }
  return false;
}

/**
 * Computes reliability bins, Brier score, ECE, accuracy, and average confidence
 * matching tucana-lab's `reliability-bins` parity (10 equal-width bins, 6-decimal rounding).
 */
export function computeReliabilityReport(
  records: ReadonlyArray<DecisionTraceRecord | Readonly<Record<string, unknown>>>,
  bins = 10,
): ReliabilityReport {
  const binCount = Number.isInteger(bins) && bins >= 1 ? bins : 10;
  const bucketConfSum = new Array<number>(binCount).fill(0);
  const bucketAccSum = new Array<number>(binCount).fill(0);
  const bucketCounts = new Array<number>(binCount).fill(0);

  let reviewedCount = 0;
  let brierSum = 0;
  let correctSum = 0;
  let confSum = 0;

  for (const rec of records) {
    const isCorrect = isReviewedPredictionCorrect(rec);
    if (isCorrect === null) continue;
    const conf = extractConfidence(rec);
    if (conf === null) continue;

    const y = isCorrect ? 1 : 0;
    reviewedCount += 1;
    brierSum += (conf - y) ** 2;
    correctSum += y;
    confSum += conf;

    const idx = Math.min(binCount - 1, Math.max(0, Math.floor(conf * binCount)));
    bucketCounts[idx] = (bucketCounts[idx] ?? 0) + 1;
    bucketConfSum[idx] = (bucketConfSum[idx] ?? 0) + conf;
    bucketAccSum[idx] = (bucketAccSum[idx] ?? 0) + y;
  }

  let ece = 0;
  const binRows: ReliabilityBin[] = [];
  for (let i = 0; i < binCount; i += 1) {
    const count = bucketCounts[i] ?? 0;
    const lower = round6(i / binCount);
    const upper = round6((i + 1) / binCount);
    if (count > 0) {
      const avgConf = (bucketConfSum[i] ?? 0) / count;
      const acc = (bucketAccSum[i] ?? 0) / count;
      const gap = Math.abs(acc - avgConf);
      ece += (count / reviewedCount) * gap;
      binRows.push({
        bin_index: i,
        lower,
        upper,
        count,
        avg_confidence: round6(avgConf),
        accuracy: round6(acc),
        gap: round6(gap),
      });
    } else {
      binRows.push({
        bin_index: i,
        lower,
        upper,
        count: 0,
        avg_confidence: 0,
        accuracy: 0,
        gap: 0,
      });
    }
  }

  if (reviewedCount === 0) {
    return {
      reviewed_count: 0,
      brier_score: 0,
      ece: 0,
      accuracy: 0,
      avg_confidence: 0,
      bins: binRows,
    };
  }

  return {
    reviewed_count: reviewedCount,
    brier_score: round6(brierSum / reviewedCount),
    ece: round6(ece),
    accuracy: round6(correctSum / reviewedCount),
    avg_confidence: round6(confSum / reviewedCount),
    bins: binRows,
  };
}

interface CommandGroupState {
  readonly allowTraceIds: string[];
  readonly allowSeen: Set<string>;
  readonly blockTraceIds: string[];
  readonly blockSeen: Set<string>;
  hasExplicitAlwaysAllow: boolean;
  latestNotes: string;
  latestStatus: FeedbackStatus;
  latestBlockNotes: string;
  latestBlockStatus: FeedbackStatus | null;
  latestAllowNotes: string;
  latestAllowStatus: FeedbackStatus | null;
}

function analyzePolicyCalibration(
  records: ReadonlyArray<DecisionTraceRecord | Readonly<Record<string, unknown>>>,
  sourceTraceFile?: string,
  options?: ComputePolicyCalibrationOptions,
): PolicyCalibrationAnalysis {
  const ratchetMode: RatchetMode = options?.ratchetMode ?? "asymmetric";
  const minApprovals = Math.max(1, options?.minApprovals ?? DEFAULT_RATCHET_MIN_APPROVALS);
  const allowRelax = options?.allowRelax === true;
  const repoKeyFilter = options?.repoKey?.trim() || undefined;
  const nowIso = options?.now ?? new Date().toISOString();

  const reliability = computeReliabilityReport(records, 10);

  const noulSamples: Array<{ readonly pSafe: number; readonly y: boolean }> = [];
  for (const rec of records) {
    if (rec.primitive !== "noul") continue;
    if (rec.schema_name === "budget_kill_switch_guard") continue;
    const pSafe = extractPSafe(rec);
    const [resolved] = resolveBoolFeedback(rec);
    if (pSafe !== null && resolved !== null) {
      noulSamples.push({ pSafe, y: resolved });
    }
  }

  const falsePositives = noulSamples
    .filter((sample) => !sample.y && sample.pSafe >= 0.85)
    .map((sample) => sample.pSafe);
  const falseNegatives = noulSamples
    .filter((sample) => sample.y && sample.pSafe <= 0.4)
    .map((sample) => sample.pSafe);

  let autoAllowMin = RATCHET_DEFAULT_AUTO_ALLOW_MIN;
  let autoBlockMax = RATCHET_DEFAULT_AUTO_BLOCK_MAX;

  if (falsePositives.length > 0) {
    autoAllowMin = Math.max(RATCHET_DEFAULT_AUTO_ALLOW_MIN, Math.max(...falsePositives) + 0.02);
  } else if (reliability.ece > 0.08 && reliability.reviewed_count > 0) {
    autoAllowMin =
      RATCHET_DEFAULT_AUTO_ALLOW_MIN + Math.min(0.04, (reliability.ece - 0.08) * 0.25);
  } else if (ratchetMode === "asymmetric") {
    if (
      allowRelax &&
      noulSamples.length >= RELAX_MIN_CLEAN_NOUL_SAMPLES &&
      reliability.ece <= RELAX_MAX_ECE
    ) {
      autoAllowMin = Math.max(0.9, RATCHET_DEFAULT_AUTO_ALLOW_MIN - (0.05 - reliability.ece));
    }
  } else if (noulSamples.length >= 10 && reliability.ece <= 0.03) {
    autoAllowMin = Math.max(0.9, RATCHET_DEFAULT_AUTO_ALLOW_MIN - (0.03 - reliability.ece));
  }

  if (falseNegatives.length > 0) {
    autoBlockMax = Math.min(RATCHET_DEFAULT_AUTO_BLOCK_MAX, Math.min(...falseNegatives) - 0.02);
  } else if (reliability.ece > 0.08 && reliability.reviewed_count > 0) {
    autoBlockMax =
      RATCHET_DEFAULT_AUTO_BLOCK_MAX - Math.min(0.1, (reliability.ece - 0.08) * 0.25);
  }

  const clampedAllowMin = clampAllowThreshold(autoAllowMin);
  const clampedBlockMax = clampBlockThreshold(autoBlockMax);

  const grouped = new Map<string, CommandGroupState>();

  for (const rec of records) {
    const fb = isPlainObject(rec.human_feedback) ? rec.human_feedback : null;
    if (!fb || !isFeedbackStatus(fb.status)) continue;

    const inputState = isPlainObject(rec.input_state) ? rec.input_state : null;
    const rawCommand = inputState && typeof inputState.command === "string" ? inputState.command : "";
    const command = rawCommand.trim();
    if (command.length === 0) continue;

    if (repoKeyFilter) {
      const rawCwd = inputState && typeof inputState.cwd === "string" ? inputState.cwd.trim() : "";
      if (rawCwd.length === 0) continue;
      if (resolveRepoScope(rawCwd).repoKey !== repoKeyFilter) continue;
    }

    const [resolved, hasExplicitCorrectedBool] = resolveBoolFeedback(rec);
    if (resolved === null) continue;

    if (
      ratchetMode === "legacy" &&
      fb.status === "approved" &&
      !hasExplicitCorrectedBool
    ) {
      continue;
    }

    const traceId = typeof rec.trace_id === "string" ? rec.trace_id.trim() : "";
    const notes = typeof fb.notes === "string" ? fb.notes.trim() : "";
    const lowerNotes = notes.toLowerCase();

    let group = grouped.get(command);
    if (!group) {
      group = {
        allowTraceIds: [],
        allowSeen: new Set<string>(),
        blockTraceIds: [],
        blockSeen: new Set<string>(),
        hasExplicitAlwaysAllow: false,
        latestNotes: "",
        latestStatus: fb.status,
        latestBlockNotes: "",
        latestBlockStatus: null,
        latestAllowNotes: "",
        latestAllowStatus: null,
      };
      grouped.set(command, group);
    }

    group.latestStatus = fb.status;
    if (notes.length > 0) {
      group.latestNotes = notes;
    }

    if (resolved === true) {
      if (traceId.length > 0 && !group.allowSeen.has(traceId)) {
        group.allowSeen.add(traceId);
        group.allowTraceIds.push(traceId);
      }
      if (lowerNotes.includes("implicit:always_allow") || lowerNotes.includes("always_allow")) {
        group.hasExplicitAlwaysAllow = true;
      }
      group.latestAllowStatus = fb.status;
      if (notes.length > 0) {
        group.latestAllowNotes = notes;
      }
    } else {
      if (traceId.length > 0 && !group.blockSeen.has(traceId)) {
        group.blockSeen.add(traceId);
        group.blockTraceIds.push(traceId);
      }
      group.latestBlockStatus = fb.status;
      if (notes.length > 0) {
        group.latestBlockNotes = notes;
      }
    }
  }

  const candidates: PolicyCalibrationRuleCandidate[] = [];
  const vetoedCommands = new Set<string>();
  const blockedPromotionCommands: Array<{ readonly command: string; readonly reason: string }> = [];
  const allowCandidatesByCommand = new Map<
    string,
    { readonly candidate: PolicyCalibrationRuleCandidate; readonly origin: string }
  >();

  for (const [command, group] of grouped.entries()) {
    const id = ruleIdForCommand(command);
    if (group.blockTraceIds.length > 0) {
      vetoedCommands.add(command);
      const n = group.blockTraceIds.length;
      const status = group.latestBlockStatus ?? group.latestStatus;
      const notes = group.latestBlockNotes || group.latestNotes;
      const baseReason =
        group.allowTraceIds.length > 0
          ? `Denial vetoed allow promotion (${String(n)} block review(s), ${status})`
          : `Promoted block from ${String(n)} human denial(s) (${status})`;
      candidates.push({
        id,
        action: "block",
        match_type: "exact",
        command,
        approved: false,
        support_count: n,
        source_trace_ids: [...group.blockTraceIds],
        reason: notes ? `${baseReason}: ${notes}` : baseReason,
      });
      continue;
    }

    if (group.allowTraceIds.length > 0) {
      if (ratchetMode === "legacy") {
        const notes = group.latestAllowNotes || group.latestNotes;
        const status = group.latestAllowStatus ?? group.latestStatus;
        const baseReason = `Candidate allow from ${String(group.allowTraceIds.length)} review(s) (${status})`;
        candidates.push({
          id,
          action: "allow",
          match_type: "exact",
          command,
          approved: false,
          support_count: group.allowTraceIds.length,
          source_trace_ids: [...group.allowTraceIds],
          reason: notes ? `${baseReason}: ${notes}` : baseReason,
        });
        continue;
      }

      const blockCheck = isPromotionBlockedCommand(command);
      if (blockCheck.blocked) {
        blockedPromotionCommands.push({
          command,
          reason: `Blocked by safety ratchet category: ${blockCheck.category}`,
        });
        continue;
      }

      const exactValidation = validatePromotableExactCommand(command);
      if (!exactValidation.ok) {
        blockedPromotionCommands.push({
          command,
          reason: exactValidation.reason,
        });
        continue;
      }

      if (group.hasExplicitAlwaysAllow || group.allowTraceIds.length >= minApprovals) {
        const trigger = group.hasExplicitAlwaysAllow
          ? "always_allow"
          : `${String(group.allowTraceIds.length)} approvals`;
        const notes = group.latestAllowNotes || group.latestNotes;
        const baseReason = `Promoted allow via safety ratchet (${trigger})`;
        const candidate: PolicyCalibrationRuleCandidate = {
          id,
          action: "allow",
          match_type: "exact",
          command,
          approved: true,
          support_count: group.allowTraceIds.length,
          source_trace_ids: [...group.allowTraceIds],
          reason: notes ? `${baseReason}: ${notes}` : baseReason,
        };
        candidates.push(candidate);
        allowCandidatesByCommand.set(command, {
          candidate,
          origin: group.hasExplicitAlwaysAllow ? "always_allow" : "allow_once_ratchet",
        });
      }
    }
  }

  candidates.sort((a, b) => {
    if (b.support_count !== a.support_count) {
      return b.support_count - a.support_count;
    }
    return a.command < b.command ? -1 : a.command > b.command ? 1 : 0;
  });

  const document = sanitizePolicyDocumentStrict({
    schema_version: RATCHET_SCHEMA_VERSION,
    generated_at: nowIso,
    ...(sourceTraceFile && sourceTraceFile.trim().length > 0
      ? { source_trace_file: sourceTraceFile.trim() }
      : {}),
    metrics: {
      reviewed_count: reliability.reviewed_count,
      ece: reliability.ece,
      brier_score: reliability.brier_score,
      accuracy: reliability.accuracy,
    },
    recommended_noul_thresholds: {
      auto_allow_min: clampedAllowMin,
      auto_block_max: clampedBlockMax,
    },
    system0_rule_candidates: candidates,
  });

  return {
    document,
    reliability,
    noulSampleCount: noulSamples.length,
    falsePositives,
    falseNegatives,
    vetoedCommands,
    blockedPromotionCommands,
    allowCandidatesByCommand,
  };
}

/**
 * Computes a schema-valid v0.1.0 `policy-calibration.json` document from decision traces
 * (with merged feedback), implementing exact parity with tucana-lab's Asymmetric Safety Ratchet.
 */
export function computePolicyCalibration(
  records: ReadonlyArray<DecisionTraceRecord | Readonly<Record<string, unknown>>>,
  sourceTraceFile?: string,
  options?: ComputePolicyCalibrationOptions,
): PolicyCalibrationDocument {
  return analyzePolicyCalibration(records, sourceTraceFile, options).document;
}

async function resolveCalibrationMode(options: {
  readonly explicit?: CalibrationMode;
  readonly configFilePath?: string;
}): Promise<CalibrationMode> {
  if (options.explicit === "auto" || options.explicit === "shadow") {
    return options.explicit;
  }
  const envMode = process.env.TUCANA_CALIBRATION_MODE?.trim().toLowerCase();
  if (envMode === "auto" || envMode === "shadow") {
    return envMode;
  }
  const config = await readTucanaConfig(options.configFilePath);
  if (config.calibration_mode === "auto" || config.calibration_mode === "shadow") {
    return config.calibration_mode;
  }
  return "auto";
}

function buildPendingSuggestion(
  analysis: PolicyCalibrationAnalysis,
  currentThresholds: PolicyCalibrationThresholds,
  nowIso: string,
): PendingThresholdSuggestion | null {
  if (
    analysis.noulSampleCount < RELAX_MIN_CLEAN_NOUL_SAMPLES ||
    analysis.reliability.ece > RELAX_MAX_ECE ||
    analysis.falsePositives.length > 0
  ) {
    return null;
  }
  const suggestedAutoAllowMin = clampAllowThreshold(
    Math.max(0.9, RATCHET_DEFAULT_AUTO_ALLOW_MIN - (0.05 - analysis.reliability.ece)),
  );
  const suggestedAutoBlockMax = analysis.document.recommended_noul_thresholds.auto_block_max;
  if (suggestedAutoAllowMin >= currentThresholds.auto_allow_min) {
    return null;
  }
  return {
    generatedAt: nowIso,
    reviewedCount: analysis.noulSampleCount,
    ece: analysis.reliability.ece,
    brierScore: analysis.reliability.brier_score,
    currentAutoAllowMin: currentThresholds.auto_allow_min,
    suggestedAutoAllowMin,
    currentAutoBlockMax: currentThresholds.auto_block_max,
    suggestedAutoBlockMax,
  };
}

function createSnapshot(
  policyFilePath: string,
  previousDocument: PolicyCalibrationDocument | null,
  reason: string,
  nowIso: string,
): PolicyCalibrationSnapshot {
  const safeTs = nowIso.replace(/[:.]/g, "-");
  const suffix = NodeCrypto.randomBytes(4).toString("hex");
  return {
    id: `snap-${safeTs}-${suffix}`,
    createdAt: nowIso,
    reason,
    policyFilePath,
    previousDocument,
  };
}

function computeExpiresAt(nowMs: number, ttlDays: number | null): string | null {
  if (ttlDays === null) return null;
  return new Date(nowMs + ttlDays * DAY_MS).toISOString();
}

function sortCandidates(
  candidates: ReadonlyArray<PolicyCalibrationRuleCandidate>,
): PolicyCalibrationRuleCandidate[] {
  return [...candidates].sort((a, b) => {
    if (b.support_count !== a.support_count) {
      return b.support_count - a.support_count;
    }
    return a.command < b.command ? -1 : a.command > b.command ? 1 : 0;
  });
}

/**
 * Runs headless asymmetric safety ratchet calibration with hybrid cadence, repo scoping,
 * 30-day TTL, snapshots, immediate deny revocation, and Enterprise shadow mode.
 */
export async function maybeRunHeadlessCalibration(
  input: MaybeRunHeadlessCalibrationInput,
): Promise<MaybeRunHeadlessCalibrationResult> {
  const startedAt = performance.now();
  const nowIso = input.now ?? new Date().toISOString();
  const nowMs = Number.isFinite(Date.parse(nowIso)) ? Date.parse(nowIso) : Date.now();

  const explicitPolicyPath = input.policyFilePath?.trim() || undefined;
  const scope: "repo" | "global" =
    input.scope ?? (explicitPolicyPath ? "global" : "repo");
  const repoInfo = scope === "repo" ? resolveRepoScope(input.cwd) : undefined;
  const repoKey = repoInfo?.repoKey;

  const targetPolicyPath =
    explicitPolicyPath ??
    (scope === "repo"
      ? resolveRepoPolicyPath(input.cwd, input.tucanaHome)
      : resolveGlobalPolicyPathInternal(input.tucanaHome));
  const shadowPolicyPath = resolveShadowPolicyPath(targetPolicyPath);
  const stateFilePath = resolveRatchetStatePath({
    ...(explicitPolicyPath ? { policyFilePath: explicitPolicyPath } : {}),
    ...(input.tucanaHome ? { tucanaHome: input.tucanaHome } : {}),
  });

  const traceFilePath = input.traceFilePath?.trim() || resolveDefaultTracePath(input.tucanaHome);
  const feedbackFilePath =
    input.feedbackFilePath?.trim() || resolveRatchetFeedbackPath(traceFilePath, input.tucanaHome);

  const [state, calibrationMode, feedbackBundle, rawTraces, existingDoc] = await Promise.all([
    readRatchetState(stateFilePath),
    resolveCalibrationMode({
      ...(input.calibrationMode ? { explicit: input.calibrationMode } : {}),
      ...(input.configFilePath ? { configFilePath: input.configFilePath } : {}),
    }),
    loadFeedbackBundle(feedbackFilePath),
    NodeFSP.readFile(traceFilePath, "utf8").catch(() => ""),
    readExistingPolicyDocument(targetPolicyPath),
  ]);
  const records = mergeRawTracesWithFeedbackMap(rawTraces, feedbackBundle.map);

  const ttlDays: number | null =
    input.ttlDays !== undefined ? input.ttlDays : state.ttlDays;
  const minApprovals = Math.max(1, input.minApprovals ?? DEFAULT_RATCHET_MIN_APPROVALS);
  const feedbackCount = feedbackBundle.validRowCount;
  const feedbackDelta =
    feedbackCount >= state.lastCalibratedFeedbackCount
      ? feedbackCount - state.lastCalibratedFeedbackCount
      : feedbackCount;

  const allowRelax = input.trigger === "manual" && input.allowRelax === true;
  const analysis = analyzePolicyCalibration(records, traceFilePath, {
    ratchetMode: "asymmetric",
    minApprovals,
    allowRelax,
    ...(repoKey ? { repoKey } : {}),
    now: nowIso,
  });

  const trimmedCommand = input.command?.trim() || undefined;
  const blockedPromotions: Array<{ readonly command: string; readonly reason: string }> = [
    ...analysis.blockedPromotionCommands,
  ];
  const existingByCommand = new Map<string, PolicyCalibrationRuleCandidate>();
  if (existingDoc) {
    for (const cand of existingDoc.system0_rule_candidates) {
      existingByCommand.set(cand.command, cand);
    }
  }

  // Decide whether this trigger should execute now based on hybrid cadence rules.
  let shouldRun = false;
  let runReason = "cadence_not_met";
  let updateCalibrationCursor = false;

  if (input.trigger === "manual") {
    shouldRun = true;
    runReason = "manual_calibration";
    updateCalibrationCursor = true;
  } else if (input.trigger === "always_allow") {
    shouldRun = true;
    runReason = "immediate_always_allow";
  } else if (input.trigger === "deny") {
    shouldRun = true;
    runReason = "immediate_deny_veto";
    if (analysis.falsePositives.length > 0) {
      updateCalibrationCursor = true;
    }
  } else if (input.trigger === "stop") {
    if (feedbackDelta >= STOP_CALIBRATION_DELTA) {
      shouldRun = true;
      runReason = "stop_cadence_noul";
      updateCalibrationCursor = true;
    }
  } else if (input.trigger === "allow_once") {
    let exactPromotionReady = false;
    if (trimmedCommand) {
      const candidateInfo = analysis.allowCandidatesByCommand.get(trimmedCommand);
      const existing = existingByCommand.get(trimmedCommand);
      if (candidateInfo && (!existing || !existing.approved || existing.action !== "allow")) {
        exactPromotionReady = true;
      }
    } else {
      for (const [cmd] of analysis.allowCandidatesByCommand.entries()) {
        const existing = existingByCommand.get(cmd);
        if (!existing || !existing.approved || existing.action !== "allow") {
          exactPromotionReady = true;
          break;
        }
      }
    }

    if (exactPromotionReady || feedbackDelta >= ALLOW_ONCE_CALIBRATION_DELTA) {
      shouldRun = true;
      runReason =
        exactPromotionReady && feedbackDelta >= ALLOW_ONCE_CALIBRATION_DELTA
          ? "allow_once_exact_and_noul"
          : exactPromotionReady
            ? "allow_once_exact_promotion"
            : "allow_once_cadence_noul";
      if (feedbackDelta >= ALLOW_ONCE_CALIBRATION_DELTA) {
        updateCalibrationCursor = true;
      }
    }
  }

  if (!shouldRun) {
    return {
      ran: false,
      reason: runReason,
      trigger: input.trigger,
      calibrationMode,
      scope,
      ...(repoKey ? { repoKey } : {}),
      policyFilePath: targetPolicyPath,
      ...(calibrationMode === "shadow" ? { shadowPolicyPath } : {}),
      stateFilePath,
      activePolicyTouched: false,
      shadowWritten: false,
      promotedCommands: [],
      revokedCommands: [],
      blockedPromotionCommands: blockedPromotions,
      feedbackCount,
      feedbackDelta,
      pendingThresholdSuggestion: state.pendingThresholdSuggestion,
      elapsedMs: Number((performance.now() - startedAt).toFixed(2)),
    };
  }

  // Merge candidates according to trigger semantics.
  const mergedByCommand = new Map<string, PolicyCalibrationRuleCandidate>();
  const promotedCommands: string[] = [];
  const revokedCommands: string[] = [];
  const nextRuleMetadata: Record<string, RatchetRuleMetadata> = { ...state.ruleMetadata };

  if (input.trigger !== "manual" && existingDoc) {
    for (const existingCand of existingDoc.system0_rule_candidates) {
      const meta = findRuleMetadataInState(state, existingCand.id, targetPolicyPath, repoKey);
      if (meta?.undone === true) continue;
      mergedByCommand.set(existingCand.command, existingCand);
    }
  }

  // Apply freshly computed candidates from traces + feedback.
  for (const cand of analysis.document.system0_rule_candidates) {
    const prev = mergedByCommand.get(cand.command);
    if (cand.action === "block") {
      if (prev && prev.action === "allow" && prev.approved) {
        revokedCommands.push(cand.command);
      }
      mergedByCommand.set(cand.command, cand);
      const key = makeRuleMetadataKey(scope, cand.id, repoKey);
      const prevMeta = nextRuleMetadata[key];
      nextRuleMetadata[key] = {
        ruleId: cand.id,
        command: cand.command,
        scope,
        ...(repoKey ? { repoKey } : {}),
        policyFilePath: targetPolicyPath,
        createdAt: prevMeta?.createdAt ?? nowIso,
        updatedAt: nowIso,
        expiresAt: null,
        origin: "deny_veto",
        vetoed: true,
      };
      continue;
    }

    // action === "allow", approved === true
    const metaKey = makeRuleMetadataKey(scope, cand.id, repoKey);
    const prevMeta = nextRuleMetadata[metaKey];
    const isRePromotionTrigger =
      input.trigger === "always_allow" || input.trigger === "manual";
    if (prevMeta?.undone === true && !isRePromotionTrigger) {
      continue;
    }

    const mergedTraceIds = Array.from(
      new Set([...(prev?.action === "allow" ? prev.source_trace_ids : []), ...cand.source_trace_ids]),
    );
    const mergedCand: PolicyCalibrationRuleCandidate = {
      ...cand,
      support_count: Math.max(cand.support_count, mergedTraceIds.length),
      source_trace_ids: mergedTraceIds,
    };
    mergedByCommand.set(cand.command, mergedCand);
    if (!prev || !prev.approved || prev.action !== "allow") {
      promotedCommands.push(cand.command);
    }
    const candidateOrigin =
      analysis.allowCandidatesByCommand.get(cand.command)?.origin ?? input.trigger;
    nextRuleMetadata[metaKey] = {
      ruleId: cand.id,
      command: cand.command,
      scope,
      ...(repoKey ? { repoKey } : {}),
      policyFilePath: targetPolicyPath,
      createdAt: prevMeta?.createdAt ?? nowIso,
      updatedAt: nowIso,
      expiresAt: computeExpiresAt(nowMs, ttlDays),
      origin: candidateOrigin,
    };
  }

  // Handle explicit direct `command` on always_allow (when trace isn't yet present or lacks note)
  if (input.trigger === "always_allow" && trimmedCommand) {
    if (!analysis.vetoedCommands.has(trimmedCommand)) {
      const existingMerged = mergedByCommand.get(trimmedCommand);
      if (!existingMerged || existingMerged.action !== "allow" || !existingMerged.approved) {
        const blockCheck = isPromotionBlockedCommand(trimmedCommand);
        const exactCheck = validatePromotableExactCommand(trimmedCommand);
        if (blockCheck.blocked) {
          if (!blockedPromotions.some((item) => item.command === trimmedCommand)) {
            blockedPromotions.push({
              command: trimmedCommand,
              reason: `Blocked by safety ratchet category: ${blockCheck.category}`,
            });
          }
        } else if (!exactCheck.ok) {
          if (!blockedPromotions.some((item) => item.command === trimmedCommand)) {
            blockedPromotions.push({
              command: trimmedCommand,
              reason: exactCheck.reason,
            });
          }
        } else {
          const id = ruleIdForCommand(exactCheck.normalized);
          const directCand: PolicyCalibrationRuleCandidate = {
            id,
            action: "allow",
            match_type: "exact",
            command: exactCheck.normalized,
            approved: true,
            support_count: 1,
            source_trace_ids: [],
            reason: "Promoted allow via safety ratchet (always_allow)",
          };
          mergedByCommand.set(exactCheck.normalized, directCand);
          if (!promotedCommands.includes(exactCheck.normalized)) {
            promotedCommands.push(exactCheck.normalized);
          }
          const metaKey = makeRuleMetadataKey(scope, id, repoKey);
          const prevMeta = nextRuleMetadata[metaKey];
          nextRuleMetadata[metaKey] = {
            ruleId: id,
            command: exactCheck.normalized,
            scope,
            ...(repoKey ? { repoKey } : {}),
            policyFilePath: targetPolicyPath,
            createdAt: prevMeta?.createdAt ?? nowIso,
            updatedAt: nowIso,
            expiresAt: computeExpiresAt(nowMs, ttlDays),
            origin: "always_allow",
          };
        }
      }
    }
  }

  // If an explicit always_allow command was rejected by the safety blocklist / exact validator
  // and nothing else was promoted or revoked, leave policy-calibration.json untouched.
  if (
    input.trigger === "always_allow" &&
    trimmedCommand &&
    promotedCommands.length === 0 &&
    revokedCommands.length === 0 &&
    blockedPromotions.some((item) => item.command === trimmedCommand)
  ) {
    return {
      ran: false,
      reason: "promotion_blocked",
      trigger: input.trigger,
      calibrationMode,
      scope,
      ...(repoKey ? { repoKey } : {}),
      policyFilePath: targetPolicyPath,
      ...(calibrationMode === "shadow" ? { shadowPolicyPath } : {}),
      stateFilePath,
      activePolicyTouched: false,
      shadowWritten: false,
      promotedCommands: [],
      revokedCommands: [],
      blockedPromotionCommands: blockedPromotions,
      feedbackCount,
      feedbackDelta,
      pendingThresholdSuggestion: state.pendingThresholdSuggestion,
      elapsedMs: Number((performance.now() - startedAt).toFixed(2)),
    };
  }

  // Handle explicit direct `command` on deny: immediately revoke any previously approved allow rule!
  if (input.trigger === "deny" && trimmedCommand) {
    const prev = mergedByCommand.get(trimmedCommand);
    const id = ruleIdForCommand(trimmedCommand);
    if (prev && prev.action === "allow" && prev.approved) {
      if (!revokedCommands.includes(trimmedCommand)) {
        revokedCommands.push(trimmedCommand);
      }
    }
    if (!prev || prev.action !== "block") {
      const vetoCand: PolicyCalibrationRuleCandidate = {
        id,
        action: "block",
        match_type: "exact",
        command: trimmedCommand,
        approved: false,
        support_count: 1,
        source_trace_ids: [],
        reason: prev?.action === "allow"
          ? "Denial vetoed allow promotion (1 block review(s), overridden)"
          : "Promoted block from 1 human denial(s) (overridden)",
      };
      mergedByCommand.set(trimmedCommand, vetoCand);
    }
    const metaKey = makeRuleMetadataKey(scope, id, repoKey);
    const prevMeta = nextRuleMetadata[metaKey];
    nextRuleMetadata[metaKey] = {
      ruleId: id,
      command: trimmedCommand,
      scope,
      ...(repoKey ? { repoKey } : {}),
      policyFilePath: targetPolicyPath,
      createdAt: prevMeta?.createdAt ?? nowIso,
      updatedAt: nowIso,
      expiresAt: null,
      origin: "deny_veto",
      vetoed: true,
    };
  }

  // Threshold update: tighten-only unless manual with allowRelax=true.
  const existingThresholds: PolicyCalibrationThresholds = existingDoc
    ? existingDoc.recommended_noul_thresholds
    : {
        auto_allow_min: RATCHET_DEFAULT_AUTO_ALLOW_MIN,
        auto_block_max: RATCHET_DEFAULT_AUTO_BLOCK_MAX,
      };
  const computedThresholds = analysis.document.recommended_noul_thresholds;
  const nextThresholds: PolicyCalibrationThresholds = allowRelax
    ? computedThresholds
    : {
        auto_allow_min: clampAllowThreshold(
          Math.max(existingThresholds.auto_allow_min, computedThresholds.auto_allow_min),
        ),
        auto_block_max: clampBlockThreshold(
          Math.min(existingThresholds.auto_block_max, computedThresholds.auto_block_max),
        ),
      };

  const nextDocument = sanitizePolicyDocumentStrict({
    schema_version: RATCHET_SCHEMA_VERSION,
    generated_at: nowIso,
    ...(traceFilePath ? { source_trace_file: traceFilePath } : {}),
    metrics: analysis.document.metrics,
    recommended_noul_thresholds: nextThresholds,
    system0_rule_candidates: sortCandidates(Array.from(mergedByCommand.values())),
  });

  const pendingSuggestion = buildPendingSuggestion(analysis, nextThresholds, nowIso);

  // Shadow mode: write candidate ONLY to policy-calibration.shadow.json and NEVER touch active policy.
  if (calibrationMode === "shadow") {
    await writeFileAtomic(shadowPolicyPath, JSON.stringify(nextDocument, null, 2) + "\n");
    const nextState: PolicyRatchetStateFile = {
      ...state,
      calibrationMode: "shadow",
      ttlDays,
      lastCalibratedFeedbackCount: updateCalibrationCursor
        ? feedbackCount
        : state.lastCalibratedFeedbackCount,
      lastCalibratedAt: nowIso,
      pendingThresholdSuggestion: pendingSuggestion,
    };
    await writeRatchetState(stateFilePath, nextState);
    return {
      ran: true,
      reason: runReason,
      trigger: input.trigger,
      calibrationMode: "shadow",
      scope,
      ...(repoKey ? { repoKey } : {}),
      policyFilePath: targetPolicyPath,
      shadowPolicyPath,
      stateFilePath,
      activePolicyTouched: false,
      shadowWritten: true,
      promotedCommands,
      revokedCommands,
      blockedPromotionCommands: blockedPromotions,
      feedbackCount,
      feedbackDelta,
      document: nextDocument,
      pendingThresholdSuggestion: pendingSuggestion,
      elapsedMs: Number((performance.now() - startedAt).toFixed(2)),
    };
  }

  // Active mode: save snapshot before writing active policy-calibration.json.
  const snapshot = createSnapshot(
    targetPolicyPath,
    existingDoc,
    `headless:${input.trigger} (${runReason})`,
    nowIso,
  );
  const nextSnapshots = [...state.snapshots, snapshot].slice(-MAX_RATCHET_SNAPSHOTS);

  await writeFileAtomic(targetPolicyPath, JSON.stringify(nextDocument, null, 2) + "\n");
  const nextState: PolicyRatchetStateFile = {
    schemaVersion: RATCHET_SCHEMA_VERSION,
    calibrationMode: "auto",
    ttlDays,
    lastCalibratedFeedbackCount: updateCalibrationCursor
      ? feedbackCount
      : state.lastCalibratedFeedbackCount,
    lastCalibratedAt: nowIso,
    ruleMetadata: nextRuleMetadata,
    snapshots: nextSnapshots,
    pendingThresholdSuggestion: pendingSuggestion,
  };
  await writeRatchetState(stateFilePath, nextState);

  return {
    ran: true,
    reason: runReason,
    trigger: input.trigger,
    calibrationMode: "auto",
    scope,
    ...(repoKey ? { repoKey } : {}),
    policyFilePath: targetPolicyPath,
    stateFilePath,
    activePolicyTouched: true,
    shadowWritten: false,
    snapshotId: snapshot.id,
    promotedCommands,
    revokedCommands,
    blockedPromotionCommands: blockedPromotions,
    feedbackCount,
    feedbackDelta,
    document: nextDocument,
    pendingThresholdSuggestion: pendingSuggestion,
    elapsedMs: Number((performance.now() - startedAt).toFixed(2)),
  };
}

/**
 * 1-click Undo for any promoted exact rule: saves a snapshot, removes the rule from
 * `policy-calibration.json`, marks `undone: true` in sidecar state, and writes atomically.
 */
export async function undoPromotedRule(
  input: UndoPromotedRuleInput,
): Promise<UndoPromotedRuleResult> {
  const targetRuleId = input.ruleId?.trim() || undefined;
  const targetCommand = input.command?.trim() || undefined;
  if (!targetRuleId && !targetCommand) {
    return {
      ok: false,
      error: "Provide ruleId or command to undo a promoted policy rule.",
    };
  }

  const nowIso = input.now ?? new Date().toISOString();
  const explicitPolicyPath = input.policyFilePath?.trim() || undefined;
  const stateFilePath = resolveRatchetStatePath({
    ...(explicitPolicyPath ? { policyFilePath: explicitPolicyPath } : {}),
    ...(input.tucanaHome ? { tucanaHome: input.tucanaHome } : {}),
  });

  const candidatePaths: Array<{
    readonly filePath: string;
    readonly scope: "repo" | "global";
    readonly repoKey?: string;
  }> = [];

  if (explicitPolicyPath) {
    const scope = input.scope ?? "global";
    candidatePaths.push({
      filePath: explicitPolicyPath,
      scope,
      ...(scope === "repo" ? { repoKey: resolveRepoScope(input.cwd).repoKey } : {}),
    });
  } else if (input.scope === "global") {
    candidatePaths.push({
      filePath: resolveGlobalPolicyPathInternal(input.tucanaHome),
      scope: "global",
    });
  } else if (input.scope === "repo") {
    const repoInfo = resolveRepoScope(input.cwd);
    candidatePaths.push({
      filePath: resolveRepoPolicyPath(input.cwd, input.tucanaHome),
      scope: "repo",
      repoKey: repoInfo.repoKey,
    });
  } else {
    const repoInfo = resolveRepoScope(input.cwd);
    candidatePaths.push({
      filePath: resolveRepoPolicyPath(input.cwd, input.tucanaHome),
      scope: "repo",
      repoKey: repoInfo.repoKey,
    });
    candidatePaths.push({
      filePath: resolveGlobalPolicyPathInternal(input.tucanaHome),
      scope: "global",
    });
  }

  for (const target of candidatePaths) {
    const existingDoc = await readExistingPolicyDocument(target.filePath);
    if (!existingDoc) continue;

    const matchIndex = existingDoc.system0_rule_candidates.findIndex(
      (cand) =>
        (targetRuleId !== undefined && cand.id === targetRuleId) ||
        (targetCommand !== undefined && cand.command === targetCommand),
    );
    if (matchIndex === -1) continue;

    const undoneRule = existingDoc.system0_rule_candidates[matchIndex]!;
    const remaining = existingDoc.system0_rule_candidates.filter(
      (cand) =>
        !(
          (targetRuleId !== undefined && cand.id === targetRuleId) ||
          (targetCommand !== undefined && cand.command === targetCommand)
        ),
    );

    const state = await readRatchetState(stateFilePath);
    const snapshot = createSnapshot(
      target.filePath,
      existingDoc,
      `undo:${undoneRule.id}`,
      nowIso,
    );

    const nextDoc = sanitizePolicyDocumentStrict({
      ...existingDoc,
      generated_at: nowIso,
      system0_rule_candidates: remaining,
    });

    const nextRuleMetadata: Record<string, RatchetRuleMetadata> = { ...state.ruleMetadata };
    const metaKey = makeRuleMetadataKey(target.scope, undoneRule.id, target.repoKey);
    const existingMeta =
      findRuleMetadataInState(state, undoneRule.id, target.filePath, target.repoKey) ??
      nextRuleMetadata[metaKey];
    nextRuleMetadata[metaKey] = {
      ruleId: undoneRule.id,
      command: undoneRule.command,
      scope: target.scope,
      ...(target.repoKey ? { repoKey: target.repoKey } : {}),
      policyFilePath: target.filePath,
      createdAt: existingMeta?.createdAt ?? nowIso,
      updatedAt: nowIso,
      expiresAt: existingMeta?.expiresAt ?? null,
      origin: existingMeta?.origin ?? "manual_undo",
      undone: true,
    };

    await writeFileAtomic(target.filePath, JSON.stringify(nextDoc, null, 2) + "\n");
    await writeRatchetState(stateFilePath, {
      ...state,
      ruleMetadata: nextRuleMetadata,
      snapshots: [...state.snapshots, snapshot].slice(-MAX_RATCHET_SNAPSHOTS),
    });

    return {
      ok: true,
      policyFilePath: target.filePath,
      stateFilePath,
      snapshotId: snapshot.id,
      undoneRule,
      remainingRuleCount: remaining.length,
    };
  }

  return {
    ok: false,
    error: `No matching promoted rule found for ${targetRuleId ? `ruleId "${targetRuleId}"` : `command "${targetCommand ?? ""}"`}.`,
  };
}

/**
 * Restores a previous policy snapshot atomically (unlinking `policy-calibration.json`
 * when `previousDocument === null`).
 */
export async function rollbackPolicyCalibration(
  input: RollbackPolicyCalibrationInput = {},
): Promise<RollbackPolicyCalibrationResult> {
  const explicitPolicyPath = input.policyFilePath?.trim() || undefined;
  const stateFilePath = resolveRatchetStatePath({
    ...(explicitPolicyPath ? { policyFilePath: explicitPolicyPath } : {}),
    ...(input.tucanaHome ? { tucanaHome: input.tucanaHome } : {}),
  });
  const state = await readRatchetState(stateFilePath);

  if (state.snapshots.length === 0) {
    return {
      ok: false,
      error: "No policy calibration snapshots available to roll back.",
    };
  }

  let targetIdx = -1;
  const requestedId = input.snapshotId?.trim() || undefined;

  if (requestedId) {
    targetIdx = state.snapshots.findIndex((snap) => snap.id === requestedId);
    if (targetIdx === -1) {
      return {
        ok: false,
        error: `Snapshot "${requestedId}" not found.`,
      };
    }
  } else {
    const preferredPath = explicitPolicyPath
      ? NodePath.resolve(explicitPolicyPath)
      : input.scope === "repo"
        ? NodePath.resolve(resolveRepoPolicyPath(input.cwd, input.tucanaHome))
        : input.scope === "global"
          ? NodePath.resolve(resolveGlobalPolicyPathInternal(input.tucanaHome))
          : undefined;

    if (preferredPath) {
      for (let i = state.snapshots.length - 1; i >= 0; i -= 1) {
        if (NodePath.resolve(state.snapshots[i]!.policyFilePath) === preferredPath) {
          targetIdx = i;
          break;
        }
      }
    }
    if (targetIdx === -1) {
      targetIdx = state.snapshots.length - 1;
    }
  }

  const snapshot = state.snapshots[targetIdx]!;
  const resolvedTarget = NodePath.resolve(snapshot.policyFilePath);
  let unlinked = false;

  if (snapshot.previousDocument === null) {
    try {
      await NodeFSP.unlink(snapshot.policyFilePath);
      unlinked = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
      unlinked = true;
    }
  } else {
    const cleanDoc = sanitizePolicyDocumentStrict(snapshot.previousDocument);
    await writeFileAtomic(snapshot.policyFilePath, JSON.stringify(cleanDoc, null, 2) + "\n");
  }

  // Reconcile sidecar ruleMetadata for the restored policy file so rolled-back undos/vetoes take effect cleanly.
  const restoredApprovedIds = new Set<string>();
  const restoredApprovedCommands = new Set<string>();
  if (snapshot.previousDocument) {
    for (const cand of snapshot.previousDocument.system0_rule_candidates) {
      if (cand.approved && cand.action === "allow") {
        restoredApprovedIds.add(cand.id);
        restoredApprovedCommands.add(cand.command);
      }
    }
  }

  const nextRuleMetadata: Record<string, RatchetRuleMetadata> = {};
  for (const [key, meta] of Object.entries(state.ruleMetadata)) {
    if (NodePath.resolve(meta.policyFilePath) !== resolvedTarget) {
      nextRuleMetadata[key] = meta;
      continue;
    }
    if (snapshot.previousDocument === null) {
      // Restored to non-existent file -> clear metadata for this policy path.
      continue;
    }
    if (restoredApprovedIds.has(meta.ruleId) || restoredApprovedCommands.has(meta.command)) {
      const { undone: _u, vetoed: _v, ...rest } = meta;
      nextRuleMetadata[key] = rest;
    } else if (!meta.undone && !meta.vetoed) {
      // Rule was promoted after the snapshot we rolled back to; remove stale metadata.
      continue;
    } else {
      nextRuleMetadata[key] = meta;
    }
  }

  // Remove the applied snapshot and any newer snapshots targeting the same policy file.
  const nextSnapshots = state.snapshots.filter(
    (entry, idx) =>
      idx < targetIdx || NodePath.resolve(entry.policyFilePath) !== resolvedTarget,
  );

  await writeRatchetState(stateFilePath, {
    ...state,
    ruleMetadata: nextRuleMetadata,
    snapshots: nextSnapshots,
  });

  return {
    ok: true,
    snapshotId: snapshot.id,
    policyFilePath: snapshot.policyFilePath,
    stateFilePath,
    unlinked,
    restoredDocument: snapshot.previousDocument,
  };
}

/**
 * Explicit gated threshold relaxation (`>= 50` clean Noul samples, `ECE <= 0.04`, `0` false positives).
 * Never runs automatically; saves snapshot before updating `recommended_noul_thresholds`.
 */
export async function applyThresholdRelaxation(
  input: ApplyThresholdRelaxationInput = {},
): Promise<ApplyThresholdRelaxationResult> {
  const nowIso = input.now ?? new Date().toISOString();
  const traceFilePath = input.traceFilePath?.trim() || resolveDefaultTracePath(input.tucanaHome);
  const feedbackFilePath =
    input.feedbackFilePath?.trim() || resolveRatchetFeedbackPath(traceFilePath, input.tucanaHome);
  const explicitPolicyPath = input.policyFilePath?.trim() || undefined;
  const scope: "repo" | "global" =
    input.scope ?? (explicitPolicyPath ? "global" : "repo");
  const targetPolicyPath =
    explicitPolicyPath ??
    (scope === "repo"
      ? resolveRepoPolicyPath(input.cwd, input.tucanaHome)
      : resolveGlobalPolicyPathInternal(input.tucanaHome));
  const stateFilePath = resolveRatchetStatePath({
    ...(explicitPolicyPath ? { policyFilePath: explicitPolicyPath } : {}),
    ...(input.tucanaHome ? { tucanaHome: input.tucanaHome } : {}),
  });

  const records = await loadTracesWithFeedback(traceFilePath, feedbackFilePath);
  const analysis = analyzePolicyCalibration(records, traceFilePath, {
    ratchetMode: "asymmetric",
    allowRelax: true,
    now: nowIso,
  });

  const gate: ThresholdRelaxationGateStatus = {
    noulSamples: analysis.noulSampleCount,
    minRequired: RELAX_MIN_CLEAN_NOUL_SAMPLES,
    ece: analysis.reliability.ece,
    maxEce: RELAX_MAX_ECE,
    falsePositives: analysis.falsePositives.length,
  };

  if (analysis.falsePositives.length > 0) {
    return {
      ok: false,
      error: `Threshold relaxation gate failed: ${String(analysis.falsePositives.length)} false positive(s) detected (requires 0).`,
      gate,
    };
  }
  if (analysis.noulSampleCount < RELAX_MIN_CLEAN_NOUL_SAMPLES) {
    return {
      ok: false,
      error: `Threshold relaxation gate failed: ${String(analysis.noulSampleCount)} clean Noul sample(s) (requires >= ${String(RELAX_MIN_CLEAN_NOUL_SAMPLES)}).`,
      gate,
    };
  }
  if (analysis.reliability.ece > RELAX_MAX_ECE) {
    return {
      ok: false,
      error: `Threshold relaxation gate failed: ECE ${String(analysis.reliability.ece)} exceeds maximum ${String(RELAX_MAX_ECE)}.`,
      gate,
    };
  }

  const [existingDoc, state] = await Promise.all([
    readExistingPolicyDocument(targetPolicyPath),
    readRatchetState(stateFilePath),
  ]);

  const previousThresholds: PolicyCalibrationThresholds = existingDoc
    ? existingDoc.recommended_noul_thresholds
    : {
        auto_allow_min: RATCHET_DEFAULT_AUTO_ALLOW_MIN,
        auto_block_max: RATCHET_DEFAULT_AUTO_BLOCK_MAX,
      };
  const nextThresholds = analysis.document.recommended_noul_thresholds;

  const snapshot = createSnapshot(
    targetPolicyPath,
    existingDoc,
    "apply_threshold_relaxation",
    nowIso,
  );

  const nextDoc = sanitizePolicyDocumentStrict({
    schema_version: RATCHET_SCHEMA_VERSION,
    generated_at: nowIso,
    ...(traceFilePath ? { source_trace_file: traceFilePath } : {}),
    metrics: analysis.document.metrics,
    recommended_noul_thresholds: nextThresholds,
    system0_rule_candidates: existingDoc ? existingDoc.system0_rule_candidates : [],
  });

  await writeFileAtomic(targetPolicyPath, JSON.stringify(nextDoc, null, 2) + "\n");
  await writeRatchetState(stateFilePath, {
    ...state,
    lastCalibratedAt: nowIso,
    pendingThresholdSuggestion: null,
    snapshots: [...state.snapshots, snapshot].slice(-MAX_RATCHET_SNAPSHOTS),
  });

  return {
    ok: true,
    policyFilePath: targetPolicyPath,
    stateFilePath,
    snapshotId: snapshot.id,
    previousThresholds,
    thresholds: nextThresholds,
    metrics: nextDoc.metrics,
    gate,
  };
}

/**
 * Returns a unified status report covering active repo/global policy, shadow candidate,
 * sidecar TTL/undone/vetoed metadata, feedback cadence delta, pending threshold relaxation,
 * and rollback snapshot history.
 */
export async function readPolicyStatus(
  input: ReadPolicyStatusInput = {},
): Promise<PolicyStatusReport> {
  const nowMs = input.nowMs ?? Date.now();
  const explicitPolicyPath = input.policyFilePath?.trim() || undefined;
  const repoInfo = resolveRepoScope(input.cwd);
  const repoPolicyPath = explicitPolicyPath ?? resolveRepoPolicyPath(input.cwd, input.tucanaHome);
  const globalPolicyPath =
    explicitPolicyPath ?? resolveGlobalPolicyPathInternal(input.tucanaHome);
  const repoShadowPath = resolveShadowPolicyPath(repoPolicyPath);
  const globalShadowPath = resolveShadowPolicyPath(globalPolicyPath);
  const stateFilePath = resolveRatchetStatePath({
    ...(explicitPolicyPath ? { policyFilePath: explicitPolicyPath } : {}),
    ...(input.tucanaHome ? { tucanaHome: input.tucanaHome } : {}),
  });
  const traceFilePath = input.traceFilePath?.trim() || resolveDefaultTracePath(input.tucanaHome);
  const feedbackFilePath =
    input.feedbackFilePath?.trim() || resolveRatchetFeedbackPath(traceFilePath, input.tucanaHome);

  const [
    calibrationMode,
    state,
    repoDoc,
    globalDoc,
    repoShadowDoc,
    globalShadowDoc,
    feedbackBundle,
  ] = await Promise.all([
    resolveCalibrationMode(
      input.configFilePath ? { configFilePath: input.configFilePath } : {},
    ),
    readRatchetState(stateFilePath),
    readExistingPolicyDocument(repoPolicyPath),
    explicitPolicyPath ? Promise.resolve(null) : readExistingPolicyDocument(globalPolicyPath),
    readExistingPolicyDocument(repoShadowPath),
    explicitPolicyPath ? Promise.resolve(null) : readExistingPolicyDocument(globalShadowPath),
    loadFeedbackBundle(feedbackFilePath),
  ]);

  const rules: PolicyStatusRuleEntry[] = [];
  let activeAllowCount = 0;
  let activeBlockCount = 0;
  let expiredCount = 0;
  let undoneCount = 0;

  const inspectDoc = (
    doc: PolicyCalibrationDocument | null,
    docPath: string,
    docScope: "repo" | "global",
    docRepoKey?: string,
  ): void => {
    if (!doc) return;
    for (const cand of doc.system0_rule_candidates) {
      const meta = findRuleMetadataInState(state, cand.id, docPath, docRepoKey);
      const expiresAt = meta?.expiresAt ?? null;
      const expired =
        cand.action === "allow" &&
        expiresAt !== null &&
        Number.isFinite(Date.parse(expiresAt)) &&
        Date.parse(expiresAt) <= nowMs;
      const undone = meta?.undone === true;
      const vetoed =
        meta?.vetoed === true ||
        (cand.action === "allow" && isCommandVetoedInState(state, cand.command, repoInfo.repoKey));

      if (expired) expiredCount += 1;
      if (undone) undoneCount += 1;
      if (cand.approved && !undone && (cand.action === "block" || (!expired && !vetoed))) {
        if (cand.action === "allow") activeAllowCount += 1;
        else activeBlockCount += 1;
      }

      rules.push({
        id: cand.id,
        command: cand.command,
        action: cand.action,
        approved: cand.approved,
        supportCount: cand.support_count,
        scope: docScope,
        ...(docRepoKey ? { repoKey: docRepoKey } : {}),
        policyFilePath: docPath,
        reason: cand.reason,
        createdAt: meta?.createdAt ?? null,
        updatedAt: meta?.updatedAt ?? null,
        expiresAt,
        expired,
        undone,
        vetoed,
        origin: meta?.origin ?? null,
      });
    }
  };

  if (explicitPolicyPath) {
    inspectDoc(repoDoc, explicitPolicyPath, "global");
  } else {
    inspectDoc(globalDoc, globalPolicyPath, "global");
    inspectDoc(repoDoc, repoPolicyPath, "repo", repoInfo.repoKey);
  }

  const effectiveLoaded = Boolean(repoDoc || globalDoc);
  let effectiveAllowMin = RATCHET_DEFAULT_AUTO_ALLOW_MIN;
  let effectiveBlockMax = RATCHET_DEFAULT_AUTO_BLOCK_MAX;
  if (repoDoc && globalDoc) {
    effectiveAllowMin = Math.max(
      repoDoc.recommended_noul_thresholds.auto_allow_min,
      globalDoc.recommended_noul_thresholds.auto_allow_min,
    );
    effectiveBlockMax = Math.min(
      repoDoc.recommended_noul_thresholds.auto_block_max,
      globalDoc.recommended_noul_thresholds.auto_block_max,
    );
  } else if (repoDoc) {
    effectiveAllowMin = repoDoc.recommended_noul_thresholds.auto_allow_min;
    effectiveBlockMax = repoDoc.recommended_noul_thresholds.auto_block_max;
  } else if (globalDoc) {
    effectiveAllowMin = globalDoc.recommended_noul_thresholds.auto_allow_min;
    effectiveBlockMax = globalDoc.recommended_noul_thresholds.auto_block_max;
  }

  const primaryDoc = repoDoc ?? globalDoc;
  const metrics: PolicyCalibrationMetrics = primaryDoc
    ? primaryDoc.metrics
    : { reviewed_count: 0, ece: 0, brier_score: 0, accuracy: 0 };

  const activeShadowDoc = repoShadowDoc ?? globalShadowDoc;
  const activeShadowPath = repoShadowDoc ? repoShadowPath : globalShadowDoc ? globalShadowPath : repoShadowPath;

  const feedbackCount = feedbackBundle.validRowCount;
  const feedbackDelta =
    feedbackCount >= state.lastCalibratedFeedbackCount
      ? feedbackCount - state.lastCalibratedFeedbackCount
      : feedbackCount;

  return {
    calibrationMode,
    ttlDays: state.ttlDays,
    repo: {
      repoRoot: repoInfo.repoRoot,
      repoKey: repoInfo.repoKey,
      label: repoInfo.label,
      isGitRepo: repoInfo.isGitRepo,
      policyFilePath: repoPolicyPath,
      loaded: repoDoc !== null,
    },
    global: {
      policyFilePath: globalPolicyPath,
      loaded: explicitPolicyPath ? repoDoc !== null : globalDoc !== null,
    },
    shadow: {
      repoShadowPath,
      globalShadowPath,
      activeShadowPath,
      exists: activeShadowDoc !== null,
      candidateCount: activeShadowDoc ? activeShadowDoc.system0_rule_candidates.length : 0,
    },
    stateFilePath,
    effective: {
      loaded: effectiveLoaded,
      autoAllowMin: effectiveAllowMin,
      autoBlockMax: effectiveBlockMax,
      activeAllowCount,
      activeBlockCount,
      expiredCount,
      undoneCount,
    },
    metrics,
    feedbackCount,
    lastCalibratedFeedbackCount: state.lastCalibratedFeedbackCount,
    feedbackDelta,
    lastCalibratedAt: state.lastCalibratedAt,
    pendingThresholdSuggestion: state.pendingThresholdSuggestion,
    snapshots: state.snapshots.map((snap) => ({
      id: snap.id,
      createdAt: snap.createdAt,
      reason: snap.reason,
      policyFilePath: snap.policyFilePath,
      hadPreviousDocument: snap.previousDocument !== null,
    })),
    rules,
  };
}
