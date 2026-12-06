// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off globalConsole:off cryptoRandomUUID:off globalRandom:off -- Zero-Effect pure Node/TS module.
import * as NodeCrypto from "node:crypto";
import {
  DECISION_TRACE_SCHEMA_VERSION,
  type DecisionTraceRecord,
} from "@tucana/jev-core";
import { appendDecisionTraceJsonl } from "@tucana/jev-core/jsonl";

import { resolveDefaultTracePath } from "../budget.ts";

export type TaskTier = "local" | "economy" | "frontier";
export type ExecutionTopology = "single_agent" | "orchestrator_worker";

export type TaskKind =
  | "classification"
  | "lint_fix"
  | "typo_fix"
  | "unit_test"
  | "bugfix"
  | "refactor"
  | "architecture"
  | "security"
  | "infra"
  | "terraform"
  | "unknown";

export interface TaskSubtaskSpec {
  readonly id?: string;
  readonly description?: string;
  readonly files?: ReadonlyArray<string>;
  readonly resources?: ReadonlyArray<string>;
  readonly independent?: boolean;
  readonly dependsOn?: ReadonlyArray<string>;
}

export interface TaskRouterInput {
  readonly prompt?: string;
  readonly taskDescription?: string;
  readonly taskKind?: TaskKind;
  readonly estimatedFilesTouched?: number;
  readonly files?: ReadonlyArray<string>;
  readonly estimatedDiffLines?: number;
  readonly contextTokensEstimate?: number;
  readonly requiresMultiStepReasoning?: boolean;
  readonly touchesSecurityOrInfra?: boolean;
  readonly previousAttemptFailed?: boolean;
  readonly previousTier?: TaskTier;
  readonly subtasks?: ReadonlyArray<TaskSubtaskSpec>;
  readonly localModel?: string;
  readonly economyModel?: string;
  readonly frontierModel?: string;
  readonly threadId?: string;
  readonly traceFilePath?: string;
  readonly skipTraceWrite?: boolean;
}

export interface TaskTierProbabilities {
  readonly local: number;
  readonly economy: number;
  readonly frontier: number;
}

export interface TaskRoutingResult {
  readonly tier: TaskTier;
  readonly recommendedModel: string;
  readonly executionTopology: ExecutionTopology;
  readonly escalated: boolean;
  readonly escalatedFrom: TaskTier | null;
  readonly topologyReason: string;
  readonly reason: string;
  readonly probabilities: TaskTierProbabilities;
  readonly confidence: number;
  readonly disjointSubtaskCount: number;
  readonly traceId?: string;
}

export const DEFAULT_TIER_MODELS: Readonly<Record<TaskTier, string>> = {
  local: "kev-qwen-0.8b",
  economy: "claude-haiku-5-5",
  frontier: "claude-sonnet-5-5",
};

const TIER_ORDER: Readonly<Record<TaskTier, number>> = {
  local: 0,
  economy: 1,
  frontier: 2,
};

const FRONTIER_KEYWORD_RE =
  /\b(?:terraform|tofu|iam|vpc|kms|security|auth(?:entication|orization)?|oauth|jwt|cryptograph(?:y|ic)|database\s+migration|schema\s+migration|race\s+condition|deadlock|concurrenc(?:y|ies)|distributed|cross-package|architecture|production\s+deploy|kubernetes|k8s|helm)\b/iu;

const LOCAL_SIMPLE_KEYWORD_RE =
  /\b(?:typo|spelling|lint|format|prettier|classify|classification|tag|label|docstring|comment|rename\s+local|json\s+format)\b/iu;

function round4(value: number): number {
  return Number(value.toFixed(4));
}

function normalizeScopeItem(kind: "file" | "res", raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/\\/gu, "/")
    .replace(/^\.\//u, "")
    .replace(/\/+/gu, "/")
    .replace(/\/$/u, "");
  return `${kind}:${cleaned}`;
}

function scopesOverlap(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.startsWith("file:") && b.startsWith("file:")) {
    const pathA = a.slice(5);
    const pathB = b.slice(5);
    if (pathA.length === 0 || pathB.length === 0) return true;
    return pathA.startsWith(`${pathB}/`) || pathB.startsWith(`${pathA}/`);
  }
  return false;
}

function evaluateTopology(subtasks: ReadonlyArray<TaskSubtaskSpec> | undefined): {
  readonly topology: ExecutionTopology;
  readonly reason: string;
  readonly disjointSubtaskCount: number;
} {
  if (!subtasks || subtasks.length < 2) {
    return {
      topology: "single_agent",
      reason: "Default single_agent topology (fewer than 2 subtasks provided)",
      disjointSubtaskCount: subtasks?.length ?? 0,
    };
  }

  for (let i = 0; i < subtasks.length; i += 1) {
    const st = subtasks[i]!;
    if (st.independent === false || (st.dependsOn !== undefined && st.dependsOn.length > 0)) {
      return {
        topology: "single_agent",
        reason: `Subtask ${st.id ?? String(i + 1)} has explicit dependency or is non-independent; keeping single_agent`,
        disjointSubtaskCount: 0,
      };
    }
  }

  const normalizedScopes: Array<ReadonlyArray<string>> = [];
  for (let i = 0; i < subtasks.length; i += 1) {
    const st = subtasks[i]!;
    const scopes = [
      ...(st.files ?? []).map((f) => normalizeScopeItem("file", f)).filter((s) => s.length > 5),
      ...(st.resources ?? [])
        .map((r) => normalizeScopeItem("res", r))
        .filter((s) => s.length > 4),
    ];
    if (scopes.length === 0) {
      return {
        topology: "single_agent",
        reason: `Subtask ${st.id ?? String(i + 1)} lacks explicit file/resource scope; cannot prove disjointness`,
        disjointSubtaskCount: 0,
      };
    }
    normalizedScopes.push(Array.from(new Set(scopes)));
  }

  for (let i = 0; i < normalizedScopes.length; i += 1) {
    for (let j = i + 1; j < normalizedScopes.length; j += 1) {
      const scopeA = normalizedScopes[i]!;
      const scopeB = normalizedScopes[j]!;
      for (const a of scopeA) {
        for (const b of scopeB) {
          if (scopesOverlap(a, b)) {
            return {
              topology: "single_agent",
              reason: `Subtasks ${i + 1} and ${j + 1} share overlapping scope (${a} vs ${b}); keeping single_agent`,
              disjointSubtaskCount: 0,
            };
          }
        }
      }
    }
  }

  return {
    topology: "orchestrator_worker",
    reason: `${subtasks.length} explicitly independent subtasks have strictly disjoint file/resource scopes`,
    disjointSubtaskCount: subtasks.length,
  };
}

function nextEscalatedTier(tier: TaskTier): TaskTier {
  if (tier === "local") return "economy";
  return "frontier";
}

function computeTierProbabilities(
  chosenTier: TaskTier,
  scores: { readonly local: number; readonly economy: number; readonly frontier: number },
): TaskTierProbabilities {
  // Ensure chosen tier strictly wins the probability distribution.
  const adjusted: Record<TaskTier, number> = {
    local: scores.local,
    economy: scores.economy,
    frontier: scores.frontier,
  };
  const maxOther = Math.max(
    chosenTier === "local" ? -Infinity : adjusted.local,
    chosenTier === "economy" ? -Infinity : adjusted.economy,
    chosenTier === "frontier" ? -Infinity : adjusted.frontier,
  );
  if (adjusted[chosenTier] <= maxOther) {
    adjusted[chosenTier] = maxOther + 1.4;
  }

  const maxLogit = Math.max(adjusted.local, adjusted.economy, adjusted.frontier);
  const expLocal = Math.exp(adjusted.local - maxLogit);
  const expEconomy = Math.exp(adjusted.economy - maxLogit);
  const expFrontier = Math.exp(adjusted.frontier - maxLogit);
  const total = expLocal + expEconomy + expFrontier;

  const pLocal = round4(expLocal / total);
  const pEconomy = round4(expEconomy / total);
  const pFrontier = round4(Math.max(0, 1 - pLocal - pEconomy));

  return {
    local: pLocal,
    economy: pEconomy,
    frontier: pFrontier,
  };
}

export function routeTaskSync(input: TaskRouterInput): TaskRoutingResult {
  const promptText = [input.prompt ?? "", input.taskDescription ?? ""].join(" ").trim();
  const taskKind = input.taskKind ?? "unknown";
  const fileCount = Math.max(input.estimatedFilesTouched ?? 0, input.files?.length ?? 0);
  const diffLines = Math.max(0, input.estimatedDiffLines ?? 0);
  const contextTokens = Math.max(0, input.contextTokensEstimate ?? 0);

  const topologyEval = evaluateTopology(input.subtasks);
  const hasFrontierKind =
    taskKind === "architecture" ||
    taskKind === "security" ||
    taskKind === "infra" ||
    taskKind === "terraform";
  const hasFrontierKeywords = FRONTIER_KEYWORD_RE.test(promptText);
  const hasLocalKind =
    taskKind === "classification" || taskKind === "lint_fix" || taskKind === "typo_fix";
  const hasLocalKeywords = LOCAL_SIMPLE_KEYWORD_RE.test(promptText);

  // Bounded deterministic feature weights for Choice classification.
  let localScore = 0;
  let economyScore = 1.0;
  let frontierScore = 0;

  if (hasLocalKind) localScore += 2.6;
  if (hasLocalKeywords && fileCount <= 1 && diffLines <= 30) localScore += 1.6;
  if (fileCount <= 1 && diffLines > 0 && diffLines <= 20 && !hasFrontierKeywords) {
    localScore += 0.9;
  }

  if (taskKind === "unit_test" || taskKind === "bugfix") economyScore += 1.8;
  if (taskKind === "refactor" && fileCount <= 4 && diffLines <= 250) economyScore += 1.4;
  if (fileCount >= 2 && fileCount <= 4) economyScore += 1.1;
  if (diffLines > 25 && diffLines <= 250) economyScore += 1.0;

  if (input.touchesSecurityOrInfra === true) frontierScore += 3.2;
  if (hasFrontierKind) frontierScore += 3.0;
  if (hasFrontierKeywords) frontierScore += 2.5;
  if (input.requiresMultiStepReasoning === true) frontierScore += 2.2;
  if (topologyEval.topology === "orchestrator_worker") frontierScore += 2.4;
  if (fileCount >= 5) frontierScore += 2.3;
  if (diffLines > 250) frontierScore += 2.2;
  if (contextTokens >= 24_000) frontierScore += 1.8;

  let baseTier: TaskTier;
  if (
    input.touchesSecurityOrInfra === true ||
    hasFrontierKind ||
    hasFrontierKeywords ||
    input.requiresMultiStepReasoning === true ||
    topologyEval.topology === "orchestrator_worker" ||
    fileCount >= 5 ||
    diffLines > 250 ||
    contextTokens >= 24_000
  ) {
    baseTier = "frontier";
  } else if (
    hasLocalKind ||
    (hasLocalKeywords &&
      fileCount <= 1 &&
      diffLines <= 30 &&
      taskKind !== "bugfix" &&
      taskKind !== "refactor" &&
      taskKind !== "unit_test")
  ) {
    baseTier = "local";
  } else {
    baseTier = "economy";
  }

  let finalTier: TaskTier = baseTier;
  let escalated = false;
  let escalatedFrom: TaskTier | null = null;
  const reasons: string[] = [];

  if (baseTier === "frontier") {
    reasons.push(
      `Classified as frontier (kind=${taskKind}, files=${fileCount}, diffLines=${diffLines}, topology=${topologyEval.topology})`,
    );
  } else if (baseTier === "local") {
    reasons.push(`Classified as bounded local task (kind=${taskKind}, files=${fileCount})`);
  } else {
    reasons.push(
      `Classified as economy task (kind=${taskKind}, files=${fileCount}, diffLines=${diffLines})`,
    );
  }

  if (input.previousAttemptFailed === true) {
    const startingTier =
      input.previousTier && TIER_ORDER[input.previousTier] > TIER_ORDER[baseTier]
        ? input.previousTier
        : baseTier;
    escalated = true;
    escalatedFrom = startingTier;
    finalTier = nextEscalatedTier(startingTier);
    reasons.push(`Auto-escalated from ${startingTier} to ${finalTier} after previousAttemptFailed=true`);
  }

  const tierModels: Record<TaskTier, string> = {
    local: input.localModel ?? DEFAULT_TIER_MODELS.local,
    economy: input.economyModel ?? DEFAULT_TIER_MODELS.economy,
    frontier: input.frontierModel ?? DEFAULT_TIER_MODELS.frontier,
  };

  const probabilities = computeTierProbabilities(finalTier, {
    local: localScore,
    economy: economyScore,
    frontier: frontierScore,
  });

  return {
    tier: finalTier,
    recommendedModel: tierModels[finalTier],
    executionTopology: topologyEval.topology,
    escalated,
    escalatedFrom,
    topologyReason: topologyEval.reason,
    reason: reasons.join("; "),
    probabilities,
    confidence: probabilities[finalTier],
    disjointSubtaskCount: topologyEval.disjointSubtaskCount,
  };
}

export function buildTaskRouterTrace(
  result: TaskRoutingResult,
  input: TaskRouterInput,
  latencyMs = 0,
): DecisionTraceRecord {
  return {
    schema_version: DECISION_TRACE_SCHEMA_VERSION,
    trace_id: `tucana-route-${NodeCrypto.randomUUID()}`,
    timestamp: new Date().toISOString(),
    source: "tucana-code",
    model: "system0-choice-router",
    model_mode: "local",
    latency_ms: latencyMs,
    cost_usd: 0,
    primitive: "choice",
    schema_name: "task_router",
    input_state: {
      task_kind: input.taskKind ?? "unknown",
      estimated_files_touched: Math.max(input.estimatedFilesTouched ?? 0, input.files?.length ?? 0),
      estimated_diff_lines: input.estimatedDiffLines ?? 0,
      context_tokens_estimate: input.contextTokensEstimate ?? 0,
      requires_multi_step_reasoning: input.requiresMultiStepReasoning === true,
      touches_security_or_infra: input.touchesSecurityOrInfra === true,
      previous_attempt_failed: input.previousAttemptFailed === true,
      ...(input.previousTier ? { previous_tier: input.previousTier } : {}),
      subtask_count: input.subtasks?.length ?? 0,
    },
    prediction: {
      value: result.tier,
      probabilities: {
        local: result.probabilities.local,
        economy: result.probabilities.economy,
        frontier: result.probabilities.frontier,
      },
      confidence: result.confidence,
    },
    human_feedback: null,
    metadata: {
      ...(input.threadId ? { thread_id: input.threadId } : {}),
      tier: result.tier,
      recommended_model: result.recommendedModel,
      execution_topology: result.executionTopology,
      escalated: result.escalated,
      ...(result.escalatedFrom ? { escalated_from: result.escalatedFrom } : {}),
      tags: [
        "efficiency",
        "task_router",
        result.tier,
        result.executionTopology,
        ...(result.escalated ? ["escalated"] : []),
      ],
    },
  };
}

/**
 * Deterministic bounded `Choice` classifier assigning model tier (`local | economy | frontier`)
 * and execution topology (`single_agent` strictly by default; `orchestrator_worker` only when
 * >=2 explicitly independent subtasks have disjoint file/resource scopes).
 */
export async function routeTask(input: TaskRouterInput): Promise<TaskRoutingResult> {
  const start = performance.now();
  const result = routeTaskSync(input);

  if (!input.skipTraceWrite && input.traceFilePath !== undefined) {
    const resolvedPath =
      input.traceFilePath.trim().length > 0 ? input.traceFilePath : resolveDefaultTracePath();
    const trace = buildTaskRouterTrace(
      result,
      input,
      Number((performance.now() - start).toFixed(3)),
    );
    await appendDecisionTraceJsonl(resolvedPath, trace);
    return { ...result, traceId: trace.trace_id };
  }

  return result;
}
