// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS CLI package.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

import { resolveTucanaHome } from "./budget.ts";
import {
  findRuleMetadataInState,
  isCommandVetoedInState,
  isPromotionBlockedCommand,
  readRatchetState,
  resolveRatchetStatePath,
  resolveRepoPolicyPath,
  resolveRepoScope,
} from "./ratchet.ts";
import { validatePromotableExactCommand } from "./system0.ts";

export const POLICY_CALIBRATION_SCHEMA_VERSION = "0.1.0" as const;

export const DEFAULT_AUTO_ALLOW_MIN = 0.95;
export const DEFAULT_AUTO_BLOCK_MAX = 0.25;
export const MIN_AUTO_ALLOW_MIN = 0.85;
export const MAX_AUTO_ALLOW_MIN = 0.99;
export const MIN_AUTO_BLOCK_MAX = 0.05;
export const MAX_AUTO_BLOCK_MAX = 0.40;

export type GuardianProfile = "balanced" | "strict";

export interface PolicyCalibrationMetrics {
  readonly reviewed_count: number;
  readonly ece: number;
  readonly brier_score: number;
  readonly accuracy: number;
}

export interface PolicyCalibrationThresholds {
  readonly auto_allow_min: number;
  readonly auto_block_max: number;
}

export interface PolicyCalibrationRuleCandidate {
  readonly id: string;
  readonly action: "allow" | "block";
  readonly match_type: "exact";
  readonly command: string;
  readonly approved: boolean;
  readonly support_count: number;
  readonly source_trace_ids: ReadonlyArray<string>;
  readonly reason: string;
}

export interface PolicyCalibrationDocument {
  readonly schema_version: typeof POLICY_CALIBRATION_SCHEMA_VERSION;
  readonly generated_at: string;
  readonly source_trace_file?: string;
  readonly metrics: PolicyCalibrationMetrics;
  readonly recommended_noul_thresholds: PolicyCalibrationThresholds;
  readonly system0_rule_candidates: ReadonlyArray<PolicyCalibrationRuleCandidate>;
}

export interface ApprovedSystem0Rule {
  readonly id: string;
  readonly action: "allow" | "block";
  readonly match_type: "exact";
  readonly command: string;
  readonly approved: true;
  readonly support_count: number;
  readonly source_trace_ids: ReadonlyArray<string>;
  readonly reason: string;
}

export interface LoadedPolicyCalibration {
  readonly loaded: boolean;
  readonly filePath: string;
  readonly autoAllowMin: number;
  readonly autoBlockMax: number;
  readonly approvedRules: ReadonlyArray<ApprovedSystem0Rule>;
}

export interface LoadEffectivePolicyCalibrationOptions {
  readonly cwd?: string;
  readonly policyFilePath?: string;
  readonly tucanaHome?: string;
  readonly nowMs?: number;
}

export interface EffectivePolicyCalibration extends LoadedPolicyCalibration {
  readonly globalFilePath: string;
  readonly repoFilePath: string | null;
  readonly repoKey: string | null;
  readonly expiredRuleIds: ReadonlyArray<string>;
  readonly undoneRuleIds: ReadonlyArray<string>;
}

export interface AppendApprovedSystem0RuleInput {
  readonly command: string;
  readonly action?: "allow" | "block";
  readonly traceId?: string;
  readonly reason?: string;
  readonly policyFilePath?: string;
  readonly sourceTraceFile?: string;
  readonly id?: string;
  readonly now?: string;
}

export interface AppendApprovedSystem0RuleResult {
  readonly ok: true;
  readonly created: boolean;
  readonly filePath: string;
  readonly rule: ApprovedSystem0Rule;
  readonly document: PolicyCalibrationDocument;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clampUnitInterval(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Number(Math.min(1, Math.max(0, value)).toFixed(6));
}

function sanitizeMetrics(raw: unknown): PolicyCalibrationMetrics {
  if (!isPlainObject(raw)) {
    return {
      reviewed_count: 0,
      ece: 0,
      brier_score: 0,
      accuracy: 1,
    };
  }
  const reviewedCount =
    typeof raw.reviewed_count === "number" &&
    Number.isInteger(raw.reviewed_count) &&
    raw.reviewed_count >= 0
      ? raw.reviewed_count
      : 0;
  return {
    reviewed_count: reviewedCount,
    ece: clampUnitInterval(raw.ece, 0),
    brier_score: clampUnitInterval(raw.brier_score, 0),
    accuracy: clampUnitInterval(raw.accuracy, 1),
  };
}

function sanitizeThresholds(raw: unknown): PolicyCalibrationThresholds {
  if (!isPlainObject(raw)) {
    return {
      auto_allow_min: DEFAULT_AUTO_ALLOW_MIN,
      auto_block_max: DEFAULT_AUTO_BLOCK_MAX,
    };
  }
  return {
    auto_allow_min: clampAutoAllowMin(raw.auto_allow_min),
    auto_block_max: clampAutoBlockMax(raw.auto_block_max),
  };
}

function sanitizeRuleCandidate(raw: unknown): PolicyCalibrationRuleCandidate | null {
  if (!isPlainObject(raw)) return null;
  if (raw.match_type !== "exact") return null;
  if (raw.action !== "allow" && raw.action !== "block") return null;
  if (typeof raw.approved !== "boolean") return null;
  if (typeof raw.id !== "string" || raw.id.trim().length === 0) return null;
  if (typeof raw.command !== "string" || raw.command.trim().length === 0) return null;

  const id = raw.id.trim();
  const command = raw.command.trim();
  const reason =
    typeof raw.reason === "string" && raw.reason.trim().length > 0
      ? raw.reason.trim()
      : `Calibrated policy rule (${id})`;
  const supportCount =
    typeof raw.support_count === "number" &&
    Number.isInteger(raw.support_count) &&
    raw.support_count >= 1
      ? raw.support_count
      : 1;
  const seenIds = new Set<string>();
  const sourceTraceIds: string[] = [];
  if (Array.isArray(raw.source_trace_ids)) {
    for (const item of raw.source_trace_ids) {
      if (typeof item === "string" && item.trim().length > 0 && !seenIds.has(item.trim())) {
        seenIds.add(item.trim());
        sourceTraceIds.push(item.trim());
      }
    }
  }

  return {
    id,
    action: raw.action,
    match_type: "exact",
    command,
    approved: raw.approved,
    support_count: supportCount,
    source_trace_ids: sourceTraceIds,
    reason,
  };
}

function buildExactRuleId(action: "allow" | "block", normalizedCommand: string): string {
  const slug =
    normalizedCommand
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, "_")
      .replace(/^_+|_+$/gu, "")
      .slice(0, 32) || "cmd";
  const digest = NodeCrypto.createHash("sha256")
    .update(normalizedCommand)
    .digest("hex")
    .slice(0, 8);
  return `policy.exact.${action}.${slug}_${digest}`;
}

/**
 * Resolves the active fail-safe profile ("balanced" by default, or "strict").
 */
export function resolveGuardianProfile(explicit?: GuardianProfile): GuardianProfile {
  if (explicit === "strict" || explicit === "balanced") return explicit;
  const envProfile = process.env.TUCANA_PROFILE?.trim().toLowerCase();
  return envProfile === "strict" ? "strict" : "balanced";
}

/**
 * Resolves the local policy calibration file path (overridable via TUCANA_POLICY_FILE).
 */
export function resolveDefaultPolicyPath(explicitHome?: string): string {
  const envPolicyPath = process.env.TUCANA_POLICY_FILE?.trim();
  if (envPolicyPath) return envPolicyPath;
  return NodePath.join(resolveTucanaHome(explicitHome), "policy-calibration.json");
}

/**
 * Clamps the System 1 auto-allow probability threshold into [0.85, 0.99].
 */
export function clampAutoAllowMin(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_AUTO_ALLOW_MIN;
  }
  return Number(Math.min(MAX_AUTO_ALLOW_MIN, Math.max(MIN_AUTO_ALLOW_MIN, value)).toFixed(4));
}

/**
 * Clamps the System 1 auto-block probability threshold into [0.05, 0.40].
 */
export function clampAutoBlockMax(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_AUTO_BLOCK_MAX;
  }
  return Number(Math.min(MAX_AUTO_BLOCK_MAX, Math.max(MIN_AUTO_BLOCK_MAX, value)).toFixed(4));
}

export function defaultLoadedPolicy(filePath = resolveDefaultPolicyPath()): LoadedPolicyCalibration {
  return {
    loaded: false,
    filePath,
    autoAllowMin: DEFAULT_AUTO_ALLOW_MIN,
    autoBlockMax: DEFAULT_AUTO_BLOCK_MAX,
    approvedRules: [],
  };
}

/**
 * Parses and validates a policy-calibration.json string.
 * Silently falls back to safe defaults if malformed or version-mismatched (never fails open).
 */
export function parsePolicyCalibrationJson(
  raw: string,
  filePath = resolveDefaultPolicyPath(),
): LoadedPolicyCalibration {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return defaultLoadedPolicy(filePath);
  }

  if (!isPlainObject(parsed)) {
    return defaultLoadedPolicy(filePath);
  }
  if (parsed.schema_version !== POLICY_CALIBRATION_SCHEMA_VERSION) {
    return defaultLoadedPolicy(filePath);
  }
  if (!isPlainObject(parsed.recommended_noul_thresholds)) {
    return defaultLoadedPolicy(filePath);
  }
  if (!Array.isArray(parsed.system0_rule_candidates)) {
    return defaultLoadedPolicy(filePath);
  }

  const autoAllowMin = clampAutoAllowMin(parsed.recommended_noul_thresholds.auto_allow_min);
  const autoBlockMax = clampAutoBlockMax(parsed.recommended_noul_thresholds.auto_block_max);

  // Deduplicate by trimmed command so "block" always wins over "allow" on conflicts.
  const byCommand = new Map<string, ApprovedSystem0Rule>();
  for (const candidate of parsed.system0_rule_candidates) {
    if (!isPlainObject(candidate)) continue;
    if (candidate.approved !== true) continue;
    if (candidate.match_type !== "exact") continue;
    if (candidate.action !== "allow" && candidate.action !== "block") continue;
    if (typeof candidate.id !== "string" || candidate.id.trim().length === 0) continue;
    if (typeof candidate.command !== "string" || candidate.command.trim().length === 0) continue;

    const command = candidate.command.trim();
    const id = candidate.id.trim();
    const reason =
      typeof candidate.reason === "string" && candidate.reason.trim().length > 0
        ? candidate.reason.trim()
        : `Calibrated policy rule (${id})`;
    const supportCount =
      typeof candidate.support_count === "number" &&
      Number.isInteger(candidate.support_count) &&
      candidate.support_count >= 1
        ? candidate.support_count
        : 1;
    const sourceTraceIds = Array.isArray(candidate.source_trace_ids)
      ? candidate.source_trace_ids.filter((item): item is string => typeof item === "string")
      : [];

    const rule: ApprovedSystem0Rule = {
      id,
      action: candidate.action,
      match_type: "exact",
      command,
      approved: true,
      support_count: supportCount,
      source_trace_ids: sourceTraceIds,
      reason,
    };

    const existing = byCommand.get(command);
    if (!existing || (existing.action === "allow" && rule.action === "block")) {
      byCommand.set(command, rule);
    }
  }

  return {
    loaded: true,
    filePath,
    autoAllowMin,
    autoBlockMax,
    approvedRules: Array.from(byCommand.values()),
  };
}

/**
 * Loads policy calibration overrides from disk, silently falling back to defaults if
 * the file is missing, unreadable, or invalid.
 */
export async function loadPolicyCalibration(
  policyFilePath?: string,
): Promise<LoadedPolicyCalibration> {
  const explicit = policyFilePath?.trim();
  const resolvedPath = explicit && explicit.length > 0 ? explicit : resolveDefaultPolicyPath();
  try {
    const raw = await NodeFSP.readFile(resolvedPath, "utf8");
    return parsePolicyCalibrationJson(raw, resolvedPath);
  } catch {
    return defaultLoadedPolicy(resolvedPath);
  }
}

/**
 * Loads effective policy calibration (explicit file, or merged global + per-repo policy),
 * filtering expired allow rules and undone/vetoed entries via `policy-ratchet-state.json`.
 * Block always wins over allow, and stricter thresholds win across layers.
 */
export async function loadEffectivePolicyCalibration(
  options?: LoadEffectivePolicyCalibrationOptions,
): Promise<EffectivePolicyCalibration> {
  const nowMs = options?.nowMs ?? Date.now();
  const explicit = options?.policyFilePath?.trim();
  const explicitPath = explicit && explicit.length > 0 ? explicit : undefined;

  const stateFilePath = resolveRatchetStatePath({
    ...(explicitPath ? { policyFilePath: explicitPath } : {}),
    ...(options?.tucanaHome ? { tucanaHome: options.tucanaHome } : {}),
  });
  const state = await readRatchetState(stateFilePath);

  const expiredRuleIds: string[] = [];
  const undoneRuleIds: string[] = [];

  const filterPolicyRules = (
    policy: LoadedPolicyCalibration,
    activeRepoKey?: string,
  ): ApprovedSystem0Rule[] => {
    const kept: ApprovedSystem0Rule[] = [];
    for (const rule of policy.approvedRules) {
      const meta = findRuleMetadataInState(state, rule.id, policy.filePath, activeRepoKey);
      if (meta?.undone === true) {
        undoneRuleIds.push(rule.id);
        continue;
      }
      if (rule.action === "allow") {
        if (meta?.vetoed === true || isCommandVetoedInState(state, rule.command, activeRepoKey)) {
          continue;
        }
        if (meta?.expiresAt) {
          const expiresEpoch = Date.parse(meta.expiresAt);
          if (Number.isFinite(expiresEpoch) && expiresEpoch <= nowMs) {
            expiredRuleIds.push(rule.id);
            continue;
          }
        }
      }
      kept.push(rule);
    }
    return kept;
  };

  if (explicitPath) {
    const explicitPolicy = await loadPolicyCalibration(explicitPath);
    const filteredRules = filterPolicyRules(explicitPolicy);
    return {
      loaded: explicitPolicy.loaded,
      filePath: explicitPolicy.filePath,
      globalFilePath: explicitPolicy.filePath,
      repoFilePath: null,
      repoKey: null,
      autoAllowMin: explicitPolicy.autoAllowMin,
      autoBlockMax: explicitPolicy.autoBlockMax,
      approvedRules: filteredRules,
      expiredRuleIds,
      undoneRuleIds,
    };
  }

  const globalPath = options?.tucanaHome
    ? NodePath.join(resolveTucanaHome(options.tucanaHome), "policy-calibration.json")
    : resolveDefaultPolicyPath();
  const repoScope = resolveRepoScope(options?.cwd);
  const repoPath = resolveRepoPolicyPath(options?.cwd, options?.tucanaHome);

  const [globalPolicy, repoPolicy] = await Promise.all([
    loadPolicyCalibration(globalPath),
    loadPolicyCalibration(repoPath),
  ]);

  const byCommand = new Map<string, ApprovedSystem0Rule>();
  for (const rule of filterPolicyRules(globalPolicy, repoScope.repoKey)) {
    byCommand.set(rule.command, rule);
  }
  for (const rule of filterPolicyRules(repoPolicy, repoScope.repoKey)) {
    const existing = byCommand.get(rule.command);
    if (!existing) {
      byCommand.set(rule.command, rule);
      continue;
    }
    // Block always wins over allow across global & repo layers.
    if (existing.action === "block" && rule.action === "allow") {
      continue;
    }
    byCommand.set(rule.command, rule);
  }

  const loaded = globalPolicy.loaded || repoPolicy.loaded;
  let autoAllowMin = DEFAULT_AUTO_ALLOW_MIN;
  let autoBlockMax = DEFAULT_AUTO_BLOCK_MAX;
  if (globalPolicy.loaded && repoPolicy.loaded) {
    autoAllowMin = Math.max(globalPolicy.autoAllowMin, repoPolicy.autoAllowMin);
    autoBlockMax = Math.min(globalPolicy.autoBlockMax, repoPolicy.autoBlockMax);
  } else if (repoPolicy.loaded) {
    autoAllowMin = repoPolicy.autoAllowMin;
    autoBlockMax = repoPolicy.autoBlockMax;
  } else if (globalPolicy.loaded) {
    autoAllowMin = globalPolicy.autoAllowMin;
    autoBlockMax = globalPolicy.autoBlockMax;
  }

  return {
    loaded,
    filePath: repoPolicy.loaded ? repoPolicy.filePath : globalPolicy.filePath,
    globalFilePath: globalPolicy.filePath,
    repoFilePath: repoPolicy.filePath,
    repoKey: repoScope.repoKey,
    autoAllowMin,
    autoBlockMax,
    approvedRules: Array.from(byCommand.values()),
    expiredRuleIds,
    undoneRuleIds,
  };
}

/**
 * Promotes an exact command to schema-valid `policy-calibration.json` (`0.1.0`,
 * `additionalProperties: false`). Refuses `HARD_BLOCK_RULES` and commands with
 * unquoted redirections, subshells, newlines, pipes, semicolons, backticks, `$()`, or chaining.
 */
export async function appendApprovedSystem0Rule(
  input: AppendApprovedSystem0RuleInput,
): Promise<AppendApprovedSystem0RuleResult> {
  const action = input.action ?? "allow";
  if (action !== "allow" && action !== "block") {
    throw new Error(`Invalid rule action "${String(action)}". Expected "allow" or "block".`);
  }

  const validation = validatePromotableExactCommand(input.command);
  if (!validation.ok) {
    throw new Error(validation.reason);
  }

  if (action === "allow") {
    const blockCheck = isPromotionBlockedCommand(validation.normalized);
    if (blockCheck.blocked) {
      throw new Error(
        `Refused to promote command blocked by safety ratchet (${blockCheck.category}): ${validation.normalized}`,
      );
    }
  }

  const explicitPath = input.policyFilePath?.trim();
  const filePath = explicitPath && explicitPath.length > 0 ? explicitPath : resolveDefaultPolicyPath();
  const traceId = input.traceId?.trim() || undefined;
  const explicitReason = input.reason?.trim() || undefined;
  const explicitSourceTraceFile = input.sourceTraceFile?.trim() || undefined;

  let metrics: PolicyCalibrationMetrics = {
    reviewed_count: 0,
    ece: 0,
    brier_score: 0,
    accuracy: 1,
  };
  let thresholds: PolicyCalibrationThresholds = {
    auto_allow_min: DEFAULT_AUTO_ALLOW_MIN,
    auto_block_max: DEFAULT_AUTO_BLOCK_MAX,
  };
  let sourceTraceFile: string | undefined = explicitSourceTraceFile;
  const candidates: PolicyCalibrationRuleCandidate[] = [];

  try {
    const raw = await NodeFSP.readFile(filePath, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (
      isPlainObject(parsed) &&
      parsed.schema_version === POLICY_CALIBRATION_SCHEMA_VERSION
    ) {
      metrics = sanitizeMetrics(parsed.metrics);
      thresholds = sanitizeThresholds(parsed.recommended_noul_thresholds);
      if (
        typeof parsed.source_trace_file === "string" &&
        parsed.source_trace_file.trim().length > 0
      ) {
        sourceTraceFile = parsed.source_trace_file.trim();
      }
      if (Array.isArray(parsed.system0_rule_candidates)) {
        for (const item of parsed.system0_rule_candidates) {
          const sanitized = sanitizeRuleCandidate(item);
          if (sanitized) {
            candidates.push(sanitized);
          }
        }
      }
    }
  } catch {
    // Missing or unreadable file: initialize clean schema defaults above.
  }

  const existingIdx = candidates.findIndex(
    (candidate) => candidate.command === validation.normalized && candidate.match_type === "exact",
  );

  let rule: ApprovedSystem0Rule;
  let created: boolean;

  if (existingIdx !== -1) {
    const existing = candidates[existingIdx]!;
    const mergedTraceIds = [...existing.source_trace_ids];
    let addedTrace = false;
    if (traceId && !mergedTraceIds.includes(traceId)) {
      mergedTraceIds.push(traceId);
      addedTrace = true;
    }
    const nextSupport =
      addedTrace || !traceId || !existing.approved
        ? existing.support_count + 1
        : existing.support_count;
    rule = {
      id: input.id?.trim() || existing.id,
      action,
      match_type: "exact",
      command: validation.normalized,
      approved: true,
      support_count: Math.max(1, nextSupport),
      source_trace_ids: mergedTraceIds,
      reason: explicitReason ?? existing.reason,
    };
    candidates[existingIdx] = rule;
    created = false;
  } else {
    rule = {
      id: input.id?.trim() || buildExactRuleId(action, validation.normalized),
      action,
      match_type: "exact",
      command: validation.normalized,
      approved: true,
      support_count: 1,
      source_trace_ids: traceId ? [traceId] : [],
      reason: explicitReason ?? "Human-approved exact System 0 rule",
    };
    candidates.push(rule);
    created = true;
  }

  const document: PolicyCalibrationDocument = {
    schema_version: POLICY_CALIBRATION_SCHEMA_VERSION,
    generated_at: input.now ?? new Date().toISOString(),
    ...(sourceTraceFile ? { source_trace_file: sourceTraceFile } : {}),
    metrics,
    recommended_noul_thresholds: thresholds,
    system0_rule_candidates: candidates,
  };

  await NodeFSP.mkdir(NodePath.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp-${String(process.pid)}-${NodeCrypto.randomBytes(6).toString("hex")}`;
  await NodeFSP.writeFile(tmpPath, JSON.stringify(document, null, 2) + "\n", "utf8");
  await NodeFSP.rename(tmpPath, filePath);

  return {
    ok: true,
    created,
    filePath,
    rule,
    document,
  };
}
