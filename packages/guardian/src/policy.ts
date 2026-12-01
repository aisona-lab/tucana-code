// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS CLI package.
import * as NodeFS from "node:fs/promises";
import * as NodePath from "node:path";

import { resolveTucanaHome } from "./budget.ts";

export const POLICY_CALIBRATION_SCHEMA_VERSION = "0.1.0" as const;

export const DEFAULT_AUTO_ALLOW_MIN = 0.95;
export const DEFAULT_AUTO_BLOCK_MAX = 0.25;
export const MIN_AUTO_ALLOW_MIN = 0.85;
export const MAX_AUTO_ALLOW_MIN = 0.99;
export const MIN_AUTO_BLOCK_MAX = 0.05;
export const MAX_AUTO_BLOCK_MAX = 0.40;

export type GuardianProfile = "balanced" | "strict";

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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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
    const raw = await NodeFS.readFile(resolvedPath, "utf8");
    return parsePolicyCalibrationJson(raw, resolvedPath);
  } catch {
    return defaultLoadedPolicy(resolvedPath);
  }
}
