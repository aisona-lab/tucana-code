// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off globalConsole:off cryptoRandomUUID:off globalRandom:off -- Zero-Effect pure Node/TS module.
import * as NodeCrypto from "node:crypto";
import {
  DECISION_TRACE_SCHEMA_VERSION,
  type DecisionTraceRecord,
} from "@tucana/jev-core";

import { resolveDefaultTracePath } from "../budget.ts";
import { appendChainedDecisionTraceJsonl } from "../traceLedger.ts";

export type LoopKind =
  | "repeated_error_signature"
  | "no_state_progress"
  | "command_oscillation"
  | "budget_burn_stall";

export type LoopBreakerAction = "continue" | "reorient" | "halt";

export interface TurnObservation {
  readonly turnIndex?: number;
  readonly errorSignature?: string | null;
  readonly actionFingerprint: string;
  readonly workspaceDiffHash: string;
  readonly verifierPassed: boolean;
  readonly tokensSpent: number;
  readonly costUsd: number;
  readonly timestamp?: string;
}

export interface LoopBreakerThresholds {
  readonly repeatedErrorReorientCount?: number;
  readonly repeatedErrorHaltCount?: number;
  readonly noProgressReorientCount?: number;
  readonly noProgressHaltCount?: number;
  readonly oscillationReorientLength?: number;
  readonly oscillationHaltLength?: number;
  readonly burnStallMinFailingTurns?: number;
  readonly burnStallTokensReorient?: number;
  readonly burnStallTokensHalt?: number;
  readonly burnStallCostUsdReorient?: number;
  readonly burnStallCostUsdHalt?: number;
}

export interface LoopBreakerOptions {
  readonly thresholds?: LoopBreakerThresholds;
  readonly threadId?: string;
  readonly model?: string;
  readonly traceFilePath?: string;
  readonly skipTraceWrite?: boolean;
}

export interface LoopBreakerDecision {
  readonly action: LoopBreakerAction;
  readonly pStuck: number;
  readonly loopKind: LoopKind | null;
  readonly reason: string;
  readonly reorientationHint: string | null;
  readonly turnCount: number;
  readonly stalledTurns: number;
  readonly stalledTokens: number;
  readonly stalledCostUsd: number;
  readonly consecutiveErrorCount: number;
  readonly consecutiveSameDiffCount: number;
  readonly oscillationLength: number;
  readonly traceId?: string;
}

export interface LoopBreakerSnapshot {
  readonly turnCount: number;
  readonly stalledTurns: number;
  readonly stalledTokens: number;
  readonly stalledCostUsd: number;
  readonly lastErrorSignature: string | null;
  readonly consecutiveErrorCount: number;
  readonly lastDiffHash: string | null;
  readonly consecutiveSameDiffCount: number;
  readonly recentActions: ReadonlyArray<string>;
}

interface ResolvedThresholds {
  readonly repeatedErrorReorientCount: number;
  readonly repeatedErrorHaltCount: number;
  readonly noProgressReorientCount: number;
  readonly noProgressHaltCount: number;
  readonly oscillationReorientLength: number;
  readonly oscillationHaltLength: number;
  readonly burnStallMinFailingTurns: number;
  readonly burnStallTokensReorient: number;
  readonly burnStallTokensHalt: number;
  readonly burnStallCostUsdReorient: number;
  readonly burnStallCostUsdHalt: number;
}

interface CandidateSignal {
  readonly severity: 0 | 1 | 2; // 0 = continue, 1 = reorient, 2 = halt
  readonly action: LoopBreakerAction;
  readonly pStuck: number;
  readonly loopKind: LoopKind;
  readonly reason: string;
  readonly reorientationHint: string;
}

function round4(value: number): number {
  return Number(value.toFixed(4));
}

function normalizeSignature(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/\s+/gu, " ");
  return cleaned.length > 0 ? cleaned : null;
}

function measureAlternatingTailLength(items: ReadonlyArray<string>): number {
  const n = items.length;
  if (n < 4) return 0;
  const last = items[n - 1];
  const prev = items[n - 2];
  if (
    last === undefined ||
    prev === undefined ||
    last.length === 0 ||
    prev.length === 0 ||
    last === prev
  ) {
    return 0;
  }

  // Walk backwards checking strict period-2 alternation A, B, A, B, ...
  let len = 2;
  for (let i = n - 3; i >= 0; i -= 1) {
    const expected = (n - 1 - i) % 2 === 0 ? last : prev;
    if (items[i] === expected) {
      len += 1;
    } else {
      break;
    }
  }
  return len >= 4 ? len : 0;
}

export class LoopBreaker {
  private readonly thresholds: ResolvedThresholds;
  private readonly defaultThreadId: string | undefined;
  private readonly defaultModel: string;
  private readonly defaultTraceFilePath: string | undefined;
  private readonly defaultSkipTraceWrite: boolean;

  private turnCount = 0;
  private stalledTurns = 0;
  private stalledTokens = 0;
  private stalledCostUsd = 0;
  private lastErrorSignature: string | null = null;
  private consecutiveErrorCount = 0;
  private lastDiffHash: string | null = null;
  private consecutiveSameDiffCount = 0;
  private recentActions: string[] = [];
  private recentDiffs: string[] = [];

  constructor(options: LoopBreakerOptions = {}) {
    const t = options.thresholds ?? {};
    this.thresholds = {
      repeatedErrorReorientCount: Math.max(2, t.repeatedErrorReorientCount ?? 2),
      repeatedErrorHaltCount: Math.max(2, t.repeatedErrorHaltCount ?? 3),
      noProgressReorientCount: Math.max(2, t.noProgressReorientCount ?? 2),
      noProgressHaltCount: Math.max(2, t.noProgressHaltCount ?? 3),
      oscillationReorientLength: Math.max(4, t.oscillationReorientLength ?? 4),
      oscillationHaltLength: Math.max(4, t.oscillationHaltLength ?? 5),
      burnStallMinFailingTurns: Math.max(1, t.burnStallMinFailingTurns ?? 2),
      burnStallTokensReorient: Math.max(100, t.burnStallTokensReorient ?? 15_000),
      burnStallTokensHalt: Math.max(200, t.burnStallTokensHalt ?? 30_000),
      burnStallCostUsdReorient: Math.max(0.001, t.burnStallCostUsdReorient ?? 0.15),
      burnStallCostUsdHalt: Math.max(0.002, t.burnStallCostUsdHalt ?? 0.4),
    };
    this.defaultThreadId = options.threadId;
    this.defaultModel = options.model ?? "system0-noul-loop-breaker";
    this.defaultTraceFilePath = options.traceFilePath;
    this.defaultSkipTraceWrite = options.skipTraceWrite === true;
  }

  reset(): void {
    this.turnCount = 0;
    this.stalledTurns = 0;
    this.stalledTokens = 0;
    this.stalledCostUsd = 0;
    this.lastErrorSignature = null;
    this.consecutiveErrorCount = 0;
    this.lastDiffHash = null;
    this.consecutiveSameDiffCount = 0;
    this.recentActions = [];
    this.recentDiffs = [];
  }

  getState(): LoopBreakerSnapshot {
    return {
      turnCount: this.turnCount,
      stalledTurns: this.stalledTurns,
      stalledTokens: this.stalledTokens,
      stalledCostUsd: round4(this.stalledCostUsd),
      lastErrorSignature: this.lastErrorSignature,
      consecutiveErrorCount: this.consecutiveErrorCount,
      lastDiffHash: this.lastDiffHash,
      consecutiveSameDiffCount: this.consecutiveSameDiffCount,
      recentActions: [...this.recentActions],
    };
  }

  observe(observation: TurnObservation): LoopBreakerDecision {
    this.turnCount += 1;
    const tokensSpent =
      typeof observation.tokensSpent === "number" && Number.isFinite(observation.tokensSpent)
        ? Math.max(0, observation.tokensSpent)
        : 0;
    const costUsd =
      typeof observation.costUsd === "number" && Number.isFinite(observation.costUsd)
        ? Math.max(0, observation.costUsd)
        : 0;

    if (observation.verifierPassed) {
      this.stalledTurns = 0;
      this.stalledTokens = 0;
      this.stalledCostUsd = 0;
      this.lastErrorSignature = null;
      this.consecutiveErrorCount = 0;
      this.lastDiffHash = observation.workspaceDiffHash;
      this.consecutiveSameDiffCount = 0;
      this.recentActions = [];
      this.recentDiffs = [];

      return {
        action: "continue",
        pStuck: 0.02,
        loopKind: null,
        reason: "Verifier passed; stall counters reset",
        reorientationHint: null,
        turnCount: this.turnCount,
        stalledTurns: 0,
        stalledTokens: 0,
        stalledCostUsd: 0,
        consecutiveErrorCount: 0,
        consecutiveSameDiffCount: 0,
        oscillationLength: 0,
      };
    }

    this.stalledTurns += 1;
    this.stalledTokens += tokensSpent;
    this.stalledCostUsd = Number((this.stalledCostUsd + costUsd).toFixed(8));

    const errSig = normalizeSignature(observation.errorSignature);
    if (errSig !== null) {
      if (errSig === this.lastErrorSignature) {
        this.consecutiveErrorCount += 1;
      } else {
        this.lastErrorSignature = errSig;
        this.consecutiveErrorCount = 1;
      }
    } else {
      this.lastErrorSignature = null;
      this.consecutiveErrorCount = 0;
    }

    const diffHash = observation.workspaceDiffHash.trim();
    if (diffHash === this.lastDiffHash) {
      this.consecutiveSameDiffCount += 1;
    } else {
      this.lastDiffHash = diffHash;
      this.consecutiveSameDiffCount = 1;
    }

    const actionFp = observation.actionFingerprint.trim();
    this.recentActions.push(actionFp);
    if (this.recentActions.length > 12) {
      this.recentActions.shift();
    }
    this.recentDiffs.push(diffHash);
    if (this.recentDiffs.length > 12) {
      this.recentDiffs.shift();
    }

    const actionOscLen = measureAlternatingTailLength(this.recentActions);
    const diffOscLen = measureAlternatingTailLength(this.recentDiffs);
    const oscillationLength = Math.max(actionOscLen, diffOscLen);

    const signals: CandidateSignal[] = [];

    // 1) Repeated identical error signature
    if (errSig !== null && this.consecutiveErrorCount >= this.thresholds.repeatedErrorReorientCount) {
      const isHalt = this.consecutiveErrorCount >= this.thresholds.repeatedErrorHaltCount;
      signals.push({
        severity: isHalt ? 2 : 1,
        action: isHalt ? "halt" : "reorient",
        pStuck: isHalt ? 0.96 : 0.74,
        loopKind: "repeated_error_signature",
        reason: `Identical error signature repeated ${this.consecutiveErrorCount} consecutive times: "${errSig.slice(0, 120)}"`,
        reorientationHint: isHalt
          ? "Halt retry loop: stop repeating the same failing fix and escalate or switch strategy/model tier."
          : "Reorient: read the failing stack trace/definition directly and try a different root-cause fix before re-running.",
      });
    }

    // 2) Command or state oscillation (A->B->A->B)
    if (oscillationLength >= this.thresholds.oscillationReorientLength) {
      const isHalt = oscillationLength >= this.thresholds.oscillationHaltLength;
      signals.push({
        severity: isHalt ? 2 : 1,
        action: isHalt ? "halt" : "reorient",
        pStuck: isHalt ? 0.95 : 0.82,
        loopKind: "command_oscillation",
        reason: `Detected A->B->A->B oscillation across ${oscillationLength} recent turns`,
        reorientationHint: isHalt
          ? "Halt oscillation loop: undo conflicting back-and-forth edits and request human/supervisor intervention."
          : "Reorient: break the A<->B cycle by verifying both invariants together instead of alternating edits.",
      });
    }

    // 3) Budget burn stall (high tokens or USD spent without passing verifier)
    const tokenHalt = this.stalledTokens >= this.thresholds.burnStallTokensHalt;
    const costHalt = this.stalledCostUsd >= this.thresholds.burnStallCostUsdHalt;
    const tokenReorient = this.stalledTokens >= this.thresholds.burnStallTokensReorient;
    const costReorient = this.stalledCostUsd >= this.thresholds.burnStallCostUsdReorient;

    if (
      this.stalledTurns >= this.thresholds.burnStallMinFailingTurns &&
      (tokenHalt || costHalt || tokenReorient || costReorient)
    ) {
      const isHalt = tokenHalt || costHalt;
      signals.push({
        severity: isHalt ? 2 : 1,
        action: isHalt ? "halt" : "reorient",
        pStuck: isHalt ? 0.94 : 0.78,
        loopKind: "budget_burn_stall",
        reason: `Burned ${this.stalledTokens} tokens ($${this.stalledCostUsd.toFixed(4)}) across ${this.stalledTurns} stalled turn(s) without passing verification`,
        reorientationHint: isHalt
          ? "Halt budget burn stall: stop autonomous spending, compact diff context, and escalate to human review."
          : "Reorient: compact context, narrow scope to a single failing check, and avoid broad speculative reads.",
      });
    }

    // 4) No workspace state progress (identical workspaceDiffHash while verifier keeps failing)
    if (this.consecutiveSameDiffCount >= this.thresholds.noProgressReorientCount) {
      const isHalt = this.consecutiveSameDiffCount >= this.thresholds.noProgressHaltCount;
      signals.push({
        severity: isHalt ? 2 : 1,
        action: isHalt ? "halt" : "reorient",
        pStuck: isHalt ? 0.93 : 0.7,
        loopKind: "no_state_progress",
        reason: `Workspace diff hash "${diffHash}" unchanged across ${this.consecutiveSameDiffCount} consecutive failing turns`,
        reorientationHint: isHalt
          ? "Halt no-progress stall: agent is not mutating workspace state toward passing tests."
          : "Reorient: stop repeating read-only/no-op steps and apply a concrete minimal edit or escalate.",
      });
    }

    if (signals.length === 0) {
      // Compute soft baseline pStuck based on stall count
      const softPStuck = round4(Math.min(0.49, 0.1 + (this.stalledTurns - 1) * 0.15));
      return {
        action: "continue",
        pStuck: softPStuck,
        loopKind: null,
        reason:
          this.stalledTurns === 1
            ? "First unverified turn; continuing execution"
            : `Progressing (${this.stalledTurns} unverified turn(s), workspace state changed)`,
        reorientationHint: null,
        turnCount: this.turnCount,
        stalledTurns: this.stalledTurns,
        stalledTokens: this.stalledTokens,
        stalledCostUsd: round4(this.stalledCostUsd),
        consecutiveErrorCount: this.consecutiveErrorCount,
        consecutiveSameDiffCount: this.consecutiveSameDiffCount,
        oscillationLength,
      };
    }

    signals.sort((a, b) => b.severity - a.severity || b.pStuck - a.pStuck);
    const top = signals[0]!;

    return {
      action: top.action,
      pStuck: round4(top.pStuck),
      loopKind: top.loopKind,
      reason: top.reason,
      reorientationHint: top.reorientationHint,
      turnCount: this.turnCount,
      stalledTurns: this.stalledTurns,
      stalledTokens: this.stalledTokens,
      stalledCostUsd: round4(this.stalledCostUsd),
      consecutiveErrorCount: this.consecutiveErrorCount,
      consecutiveSameDiffCount: this.consecutiveSameDiffCount,
      oscillationLength,
    };
  }

  buildDecisionTrace(
    decision: LoopBreakerDecision,
    observation: TurnObservation,
    options?: {
      readonly model?: string;
      readonly threadId?: string;
      readonly latencyMs?: number;
    },
  ): DecisionTraceRecord {
    const model = options?.model ?? this.defaultModel;
    const threadId = options?.threadId ?? this.defaultThreadId;
    const pStuck = Math.min(1, Math.max(0, decision.pStuck));
    const confidence = round4(Math.max(pStuck, 1 - pStuck));

    return {
      schema_version: DECISION_TRACE_SCHEMA_VERSION,
      trace_id: `tucana-loop-${NodeCrypto.randomUUID()}`,
      timestamp: observation.timestamp ?? new Date().toISOString(),
      source: "tucana-code",
      model,
      model_mode: "local",
      latency_ms: options?.latencyMs ?? 0,
      cost_usd: 0,
      primitive: "noul",
      schema_name: "loop_breaker",
      input_state: {
        turn_index: observation.turnIndex ?? decision.turnCount,
        action_fingerprint: observation.actionFingerprint,
        workspace_diff_hash: observation.workspaceDiffHash,
        verifier_passed: observation.verifierPassed,
        tokens_spent: observation.tokensSpent,
        cost_usd: observation.costUsd,
        stalled_turns: decision.stalledTurns,
        stalled_tokens: decision.stalledTokens,
        stalled_cost_usd: decision.stalledCostUsd,
      },
      prediction: {
        value: decision.action !== "continue",
        probabilities: {
          stuck: pStuck,
          progressing: round4(1 - pStuck),
        },
        confidence,
      },
      human_feedback: null,
      metadata: {
        ...(threadId ? { thread_id: threadId } : {}),
        action: decision.action,
        ...(decision.loopKind ? { loop_kind: decision.loopKind } : {}),
        ...(decision.reorientationHint ? { reorientation_hint: decision.reorientationHint } : {}),
        tags: [
          "efficiency",
          "loop_breaker",
          decision.action,
          ...(decision.loopKind ? [decision.loopKind] : []),
        ],
      },
    };
  }

  async recordObservation(
    observation: TurnObservation,
    options?: {
      readonly model?: string;
      readonly threadId?: string;
      readonly traceFilePath?: string;
      readonly skipTraceWrite?: boolean;
    },
  ): Promise<LoopBreakerDecision> {
    const start = performance.now();
    const decision = this.observe(observation);
    const skipTraceWrite = options?.skipTraceWrite ?? this.defaultSkipTraceWrite;
    const traceFilePath = options?.traceFilePath ?? this.defaultTraceFilePath;

    if (!skipTraceWrite && traceFilePath !== undefined) {
      const resolvedPath =
        traceFilePath.trim().length > 0 ? traceFilePath : resolveDefaultTracePath();
      const resolvedThreadId = options?.threadId ?? this.defaultThreadId;
      const trace = this.buildDecisionTrace(decision, observation, {
        model: options?.model ?? this.defaultModel,
        ...(resolvedThreadId ? { threadId: resolvedThreadId } : {}),
        latencyMs: Number((performance.now() - start).toFixed(3)),
      });
      await appendChainedDecisionTraceJsonl(resolvedPath, trace);
      return { ...decision, traceId: trace.trace_id };
    }

    return decision;
  }
}
