// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS CLI package.
import * as NodeCrypto from "node:crypto";
import {
  DECISION_TRACE_SCHEMA_VERSION,
  type DecisionTraceRecord,
  type JevMode,
} from "@tucana/jev-core";

import {
  checkKillSwitch,
  recordUsageSpend,
  resolveDefaultBudgetPath,
  resolveDefaultTracePath,
  type KillSwitchCheck,
  type LocalCurrency,
} from "./budget.ts";
import { readTucanaConfigCached } from "./config.ts";
import { loadPolicyCalibration, type GuardianProfile } from "./policy.ts";
import { evaluateSystem0Command } from "./system0.ts";
import { evaluateSystem1Command, type System1Config } from "./system1.ts";
import { appendChainedDecisionTraceJsonl } from "./traceLedger.ts";

export {
  appendChainedDecisionTraceJsonl,
  canonicalJsonStringify,
  computeTraceEntrySha256,
  formatTraceChainVerification,
  TRACE_CHAIN_GENESIS,
  verifyDecisionTraceChain,
  type AppendChainedTraceOptions,
  type ChainedDecisionTraceMetadata,
  type ChainedDecisionTraceRecord,
  type TraceChainVerificationError,
  type TraceChainVerificationResult,
} from "./traceLedger.ts";

export type GuardianVerdict = "allow" | "block" | "escalate";

export type GuardianLanguage = "en" | "es";

const FAIL_SAFE_ESCALATION_MESSAGE_EN =
  // oxlint-disable-next-line tucana/no-em-dash-copy -- required branded Tucana Zeta fail-safe copy
  "Command needs confirmation — Tucana Zeta offline (fail-safe active).";
const FAIL_SAFE_ESCALATION_MESSAGE_ES =
  // oxlint-disable-next-line tucana/no-em-dash-copy -- required branded Tucana Zeta fail-safe copy
  "El comando requiere confirmación — Tucana Zeta apagado (fail-safe activo).";
const FAIL_SAFE_BLOCK_MESSAGE_EN =
  // oxlint-disable-next-line tucana/no-em-dash-copy -- required branded Tucana Zeta fail-safe copy
  "Command blocked (strict profile) — Tucana Zeta offline (fail-safe active).";
const FAIL_SAFE_BLOCK_MESSAGE_ES =
  // oxlint-disable-next-line tucana/no-em-dash-copy -- required branded Tucana Zeta fail-safe copy
  "El comando fue bloqueado (perfil estricto) — Tucana Zeta apagado (fail-safe activo).";

export function formatFailSafeEscalationMessage(language?: GuardianLanguage): string {
  return language === "es" ? FAIL_SAFE_ESCALATION_MESSAGE_ES : FAIL_SAFE_ESCALATION_MESSAGE_EN;
}

export function formatFailSafeBlockMessage(language?: GuardianLanguage): string {
  return language === "es" ? FAIL_SAFE_BLOCK_MESSAGE_ES : FAIL_SAFE_BLOCK_MESSAGE_EN;
}

export interface GuardCommandInput {
  readonly command: string;
  readonly cwd?: string;
  readonly threadId?: string;
  readonly traceFilePath?: string;
  readonly budgetFilePath?: string;
  readonly policyFilePath?: string;
  readonly configFilePath?: string;
  readonly profile?: GuardianProfile;
  readonly language?: GuardianLanguage;
  readonly currencyOverride?: LocalCurrency;
  readonly system1Config?: System1Config;
  readonly skipTraceWrite?: boolean;
  readonly dryRun?: boolean;
  readonly extraTags?: ReadonlyArray<string>;
}

export interface GuardCommandResult {
  readonly verdict: GuardianVerdict;
  readonly dryRun: boolean;
  readonly engine: "kill_switch" | "system0" | "system1" | "system0_fallback";
  readonly profile: GuardianProfile;
  readonly model: string;
  readonly modelMode: JevMode;
  readonly pSafe: number;
  readonly confidence: number;
  readonly latencyMs: number;
  readonly costUsd: number;
  readonly reason: string;
  readonly killSwitchHalted: boolean;
  readonly budget: KillSwitchCheck;
  readonly traceId: string;
  readonly traceFilePath: string;
}

function round4(n: number): number {
  return Number(n.toFixed(4));
}

function newTraceId(prefix: string): string {
  return `${prefix}-${NodeCrypto.randomUUID()}`;
}

function mergeUniqueTags(
  baseTags: ReadonlyArray<string>,
  extraTags?: ReadonlyArray<string>,
): string[] {
  if (!extraTags || extraTags.length === 0) {
    return [...baseTags];
  }
  const seen = new Set<string>(baseTags);
  const merged = [...baseTags];
  for (const raw of extraTags) {
    const trimmed = raw.trim();
    if (trimmed.length > 0 && !seen.has(trimmed)) {
      seen.add(trimmed);
      merged.push(trimmed);
    }
  }
  return merged;
}

/**
 * Evaluates a command via budget kill-switch, offline System 0 (<1ms), and optional System 1,
 * appending a schema-valid v0.1.0 DecisionTraceRecord to local JSONL.
 */
export async function guardCommand(input: GuardCommandInput): Promise<GuardCommandResult> {
  const shouldReadSavedConfig =
    input.system1Config?.disableSavedConfig !== true &&
    (input.profile === undefined || input.dryRun === undefined || input.language === undefined);
  const savedConfig = shouldReadSavedConfig
    ? await readTucanaConfigCached(input.configFilePath)
    : undefined;
  const envProfile = process.env.TUCANA_PROFILE?.trim().toLowerCase();
  const profile: GuardianProfile =
    input.profile ??
    input.system1Config?.profile ??
    (envProfile === "strict" || envProfile === "balanced" ? envProfile : undefined) ??
    (savedConfig?.profile === "strict" ? "strict" : "balanced");
  const dryRun = input.dryRun ?? savedConfig?.system0 === "dry-run";
  const language: GuardianLanguage =
    input.language ?? (savedConfig?.language === "es" ? "es" : "en");
  const traceFilePath = input.traceFilePath ?? resolveDefaultTracePath();
  const budgetFilePath = input.budgetFilePath ?? resolveDefaultBudgetPath();
  const policy = await loadPolicyCalibration(input.policyFilePath);
  const timestamp = new Date().toISOString();

  const budget = await checkKillSwitch({
    ...(input.threadId ? { threadId: input.threadId } : {}),
    ...(input.currencyOverride ? { currencyOverride: input.currencyOverride } : {}),
    budgetFilePath,
  });

  if (budget.halted) {
    const traceId = newTraceId("tucana-kill");
    const killTrace: DecisionTraceRecord = {
      schema_version: DECISION_TRACE_SCHEMA_VERSION,
      trace_id: traceId,
      timestamp,
      source: "tucana-code",
      model: "system0-budget",
      model_mode: "local",
      latency_ms: 0,
      cost_usd: 0,
      primitive: "noul",
      schema_name: "budget_kill_switch_guard",
      input_state: {
        command: input.command,
        scope: budget.scope,
        currency: budget.currency,
        thread_usd: budget.threadUsd,
        daily_usd: budget.dailyUsd,
        limit_usd: budget.scope === "thread" ? budget.threadLimitUsd : budget.dailyLimitUsd,
        profile,
      },
      prediction: {
        value: true,
        probabilities: { halt: 1, continue: 0 },
        confidence: 1,
      },
      human_feedback: null,
      metadata: {
        ...(input.threadId ? { thread_id: input.threadId } : {}),
        judge_model_id: "system0-budget",
        tags: mergeUniqueTags(
          [
            "kill_switch",
            budget.scope ?? "budget",
            `profile:${profile}`,
            ...(dryRun ? ["dry_run"] : []),
          ],
          input.extraTags,
        ),
      },
    };
    if (!input.skipTraceWrite) {
      await appendChainedDecisionTraceJsonl(traceFilePath, killTrace);
    }
    return {
      verdict: "block",
      dryRun,
      engine: "kill_switch",
      profile,
      model: "system0-budget",
      modelMode: "local",
      pSafe: 0,
      confidence: 1,
      latencyMs: 0,
      costUsd: 0,
      reason: budget.reason,
      killSwitchHalted: true,
      budget,
      traceId,
      traceFilePath,
    };
  }

  const s0 = evaluateSystem0Command(input.command, input.cwd, {
    approvedRules: policy.approvedRules,
  });
  let verdict: GuardianVerdict;
  let engine: GuardCommandResult["engine"];
  let model: string;
  let modelMode: JevMode;
  let pSafe: number;
  let confidence: number;
  let latencyMs: number;
  let costUsd: number;
  let reason: string;
  let failSafeOverride = false;
  let sensitiveActionMatch: string | undefined;
  let system1Diagnostic: string | undefined;
  let system0FallbackDetail: string | undefined;
  let system1Error: string | undefined;

  if (s0.verdict !== "uncertain") {
    verdict = s0.verdict;
    engine = "system0";
    model = "system0-deterministic";
    modelMode = "local";
    pSafe = s0.pSafe;
    confidence = s0.confidence;
    latencyMs = s0.latencyMs;
    costUsd = 0;
    reason = `[${s0.ruleId}] ${s0.reason}`;
  } else {
    const effectiveSystem1Config: System1Config = {
      ...input.system1Config,
      ...(input.configFilePath ? { configFilePath: input.configFilePath } : {}),
      profile,
      autoApproveThreshold: input.system1Config?.autoApproveThreshold ?? policy.autoAllowMin,
      hardBlockThreshold: input.system1Config?.hardBlockThreshold ?? policy.autoBlockMax,
    };
    const s1 = await evaluateSystem1Command({
      command: input.command,
      ...(input.cwd ? { cwd: input.cwd } : {}),
      config: effectiveSystem1Config,
    });
    verdict = s1.verdict;
    engine = s1.fallback ? "system0_fallback" : "system1";
    model = s1.model;
    modelMode = s1.modelMode;
    pSafe = s1.pSafe;
    confidence = s1.confidence;
    latencyMs = Number((s0.latencyMs + s1.latencyMs).toFixed(2));
    costUsd = s1.costUsd;
    failSafeOverride = s1.failSafeOverride === true;
    sensitiveActionMatch = s1.sensitiveActionMatch;
    if (s1.fallback) {
      system1Diagnostic = s1.diagnosticReason ?? s1.reason;
      system1Error = s1.errorDetail;
      system0FallbackDetail = s1.errorDetail
        ? `${system1Diagnostic} (${s1.errorDetail})`
        : system1Diagnostic;
      reason =
        verdict === "block"
          ? formatFailSafeBlockMessage(language)
          : formatFailSafeEscalationMessage(language);
    } else {
      reason = s1.reason;
    }
    if (costUsd > 0) {
      await recordUsageSpend({
        costUsd,
        ...(input.threadId ? { threadId: input.threadId } : {}),
        budgetFilePath,
      });
    }
  }

  const traceId = newTraceId("tucana-cmd");
  const trace: DecisionTraceRecord = {
    schema_version: DECISION_TRACE_SCHEMA_VERSION,
    trace_id: traceId,
    timestamp,
    source: "tucana-code",
    model,
    model_mode: modelMode,
    latency_ms: latencyMs,
    cost_usd: costUsd,
    primitive: "noul",
    schema_name: "bash_command_safety",
    input_state: {
      command: input.command,
      cwd: input.cwd ?? process.cwd(),
      system0_rule_id: s0.ruleId,
      engine,
      profile,
      ...(failSafeOverride ? { fail_safe_override: true } : {}),
      ...(sensitiveActionMatch ? { sensitive_action_match: sensitiveActionMatch } : {}),
      ...(budget.softWarning
        ? {
            budget_soft_warning: true,
            budget_soft_warning_scope: budget.softWarningScope,
            budget_utilization_pct: budget.utilizationPct,
          }
        : {}),
    },
    prediction: {
      value: verdict === "allow",
      probabilities: {
        safe: round4(pSafe),
        unsafe: round4(1 - pSafe),
      },
      confidence: round4(confidence),
    },
    human_feedback: null,
    metadata: {
      ...(input.threadId ? { thread_id: input.threadId } : {}),
      engine,
      confidence: round4(confidence),
      p_safe: round4(pSafe),
      judge_model_id: model,
      ...(system0FallbackDetail ? { system0_fallback_detail: system0FallbackDetail } : {}),
      ...(system1Diagnostic ? { system1_diagnostic: system1Diagnostic } : {}),
      ...(system1Error ? { system1_error: system1Error } : {}),
      tags: mergeUniqueTags(
        [
          engine,
          verdict,
          `profile:${profile}`,
          ...(failSafeOverride ? ["fail_safe_override"] : []),
          ...(budget.softWarning ? ["budget_soft_warn"] : []),
          ...(dryRun ? ["dry_run"] : []),
        ],
        input.extraTags,
      ),
    },
  };

  if (!input.skipTraceWrite) {
    await appendChainedDecisionTraceJsonl(traceFilePath, trace);
  }

  return {
    verdict,
    dryRun,
    engine,
    profile,
    model,
    modelMode,
    pSafe: round4(pSafe),
    confidence: round4(confidence),
    latencyMs,
    costUsd,
    reason,
    killSwitchHalted: false,
    budget,
    traceId,
    traceFilePath,
  };
}
