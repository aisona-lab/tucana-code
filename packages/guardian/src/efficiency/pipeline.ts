// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off globalConsole:off cryptoRandomUUID:off globalRandom:off -- Zero-Effect pure Node/TS module.
import {
  checkKillSwitch,
  type KillSwitchCheck,
  type LocalCurrency,
} from "../budget.ts";
import type { ApprovedSystem0Rule } from "../policy.ts";
import { evaluateSystem0Command, type System0Decision } from "../system0.ts";
import {
  compactDiffContext,
  type CompactionTurnEntry,
  type DiffCompactionResult,
} from "./diffCompactor.ts";
import {
  LoopBreaker,
  type LoopBreakerDecision,
  type TurnObservation,
} from "./loopBreaker.ts";
import {
  PromptCacheTracker,
  type CanonicalPromptContextInput,
  type PromptCacheTurnInput,
  type PromptCacheTurnResult,
} from "./promptCache.ts";
import {
  routeTask,
  type TaskRouterInput,
  type TaskRoutingResult,
} from "./taskRouter.ts";
import {
  runObjectiveVerifiers,
  type ObjectiveVerifierSpec,
  type ObjectiveVerifierSuiteResult,
  type RunObjectiveVerifiersOptions,
} from "./verifier.ts";

export interface EfficiencyTurnCompactionConfig {
  readonly staticPrefix?: string;
  readonly semiStaticBlock?: string;
  readonly turns?: ReadonlyArray<CompactionTurnEntry | string>;
  readonly gitDiff?: string;
  readonly modifiedFiles?: ReadonlyArray<string>;
  readonly verifierErrors?: ReadonlyArray<string>;
  readonly maxContextTokens: number;
  readonly keepRecentTurns?: number;
  readonly maxDiffHunks?: number;
  readonly maxDiffLines?: number;
  readonly maxDiffChars?: number;
  readonly maxErrorCount?: number;
}

export interface EfficiencyTurnInput {
  readonly cwd?: string;
  readonly threadId?: string;
  readonly currencyOverride?: LocalCurrency;
  readonly budgetFilePath?: string;
  readonly traceFilePath?: string;
  readonly skipTraceWrite?: boolean;
  readonly approvedRules?: ReadonlyArray<ApprovedSystem0Rule>;
  readonly command?: string;
  readonly commands?: ReadonlyArray<string>;
  readonly task?: TaskRouterInput;
  readonly promptContext?: PromptCacheTurnInput | CanonicalPromptContextInput;
  readonly cacheTracker?: PromptCacheTracker;
  readonly compaction?: EfficiencyTurnCompactionConfig;
  readonly observation?: TurnObservation;
  readonly loopBreaker?: LoopBreaker;
  readonly verifiers?: ReadonlyArray<ObjectiveVerifierSpec>;
  readonly verifierOptions?: RunObjectiveVerifiersOptions;
}

export type EfficiencyHaltStage = "kill_switch" | "system0" | "loop_breaker";

export interface EfficiencyTurnResult {
  readonly halted: boolean;
  readonly haltStage: EfficiencyHaltStage | null;
  readonly action: "continue" | "reorient" | "halt";
  readonly reason: string;
  readonly budget: KillSwitchCheck;
  readonly system0Decisions: ReadonlyArray<System0Decision>;
  readonly routing: TaskRoutingResult | null;
  readonly promptCache: PromptCacheTurnResult | null;
  readonly diffCompaction: DiffCompactionResult | null;
  readonly loopBreaker: LoopBreakerDecision | null;
  readonly verifiers: ObjectiveVerifierSuiteResult | null;
  readonly latencyMs: number;
}

function isPromptCacheTurnInput(
  value: PromptCacheTurnInput | CanonicalPromptContextInput,
): value is PromptCacheTurnInput {
  const candidate = value as PromptCacheTurnInput;
  return (
    candidate.context !== undefined ||
    candidate.rawStaticPrefix !== undefined ||
    candidate.rawSemiStaticBlock !== undefined ||
    candidate.rawDynamicTail !== undefined ||
    candidate.actualUsage !== undefined
  );
}

/**
 * Deterministic 7-layer efficiency pipeline:
 * checkKillSwitch -> System 0 -> routeTask -> PromptCacheTracker -> compactDiffContext -> LoopBreaker -> verifiers.
 */
export async function runEfficiencyTurn(
  input: EfficiencyTurnInput,
): Promise<EfficiencyTurnResult> {
  const start = performance.now();
  const threadId = input.threadId;
  const traceFilePath = input.traceFilePath;
  const skipTraceWrite = input.skipTraceWrite;

  // Layer 1: Budget Kill-Switch
  const budget = await checkKillSwitch({
    ...(threadId ? { threadId } : {}),
    ...(input.currencyOverride ? { currencyOverride: input.currencyOverride } : {}),
    ...(input.budgetFilePath ? { budgetFilePath: input.budgetFilePath } : {}),
  });

  if (budget.halted) {
    return {
      halted: true,
      haltStage: "kill_switch",
      action: "halt",
      reason: budget.reason,
      budget,
      system0Decisions: [],
      routing: null,
      promptCache: null,
      diffCompaction: null,
      loopBreaker: null,
      verifiers: null,
      latencyMs: Number((performance.now() - start).toFixed(3)),
    };
  }

  // Layer 2: Deterministic System 0 Command Guardrail
  const commands: string[] = [
    ...(input.commands ?? []),
    ...(input.command ? [input.command] : []),
  ];
  const system0Decisions: System0Decision[] = [];
  for (const cmd of commands) {
    const decision = evaluateSystem0Command(
      cmd,
      input.cwd,
      input.approvedRules ? { approvedRules: input.approvedRules } : undefined,
    );
    system0Decisions.push(decision);
    if (decision.verdict === "block") {
      return {
        halted: true,
        haltStage: "system0",
        action: "halt",
        reason: `System 0 blocked command [${decision.ruleId}]: ${decision.reason}`,
        budget,
        system0Decisions,
        routing: null,
        promptCache: null,
        diffCompaction: null,
        loopBreaker: null,
        verifiers: null,
        latencyMs: Number((performance.now() - start).toFixed(3)),
      };
    }
  }

  // Layer 3: Deterministic Choice Task Router
  const routing = await routeTask({
    ...(input.task ?? {}),
    ...(threadId && !input.task?.threadId ? { threadId } : {}),
    ...(traceFilePath !== undefined && input.task?.traceFilePath === undefined
      ? { traceFilePath }
      : {}),
    ...(skipTraceWrite !== undefined && input.task?.skipTraceWrite === undefined
      ? { skipTraceWrite }
      : {}),
  });

  // Layer 4: Prompt Cache Preservation Tracker
  let promptCache: PromptCacheTurnResult | null = null;
  if (input.promptContext !== undefined) {
    const tracker =
      input.cacheTracker ??
      new PromptCacheTracker({
        ...(threadId ? { threadId } : {}),
        model: routing.recommendedModel,
        ...(traceFilePath !== undefined ? { traceFilePath } : {}),
        ...(skipTraceWrite !== undefined ? { skipTraceWrite } : {}),
      });
    const turnInput: PromptCacheTurnInput = isPromptCacheTurnInput(input.promptContext)
      ? {
          ...input.promptContext,
          model: input.promptContext.model ?? routing.recommendedModel,
          ...(threadId && !input.promptContext.threadId ? { threadId } : {}),
          ...(traceFilePath !== undefined && input.promptContext.traceFilePath === undefined
            ? { traceFilePath }
            : {}),
          ...(skipTraceWrite !== undefined && input.promptContext.skipTraceWrite === undefined
            ? { skipTraceWrite }
            : {}),
        }
      : {
          context: input.promptContext,
          model: routing.recommendedModel,
          ...(threadId ? { threadId } : {}),
          ...(traceFilePath !== undefined ? { traceFilePath } : {}),
          ...(skipTraceWrite !== undefined ? { skipTraceWrite } : {}),
        };
    promptCache = await tracker.recordTurn(turnInput);
  }

  // Layer 5: Diff-Based Context Compaction
  let diffCompaction: DiffCompactionResult | null = null;
  if (input.compaction !== undefined) {
    const resolvedStaticPrefix =
      input.compaction.staticPrefix ?? promptCache?.context.staticPrefix;
    const resolvedSemiStatic =
      input.compaction.semiStaticBlock ?? promptCache?.context.semiStaticBlock;
    diffCompaction = await compactDiffContext({
      ...input.compaction,
      ...(resolvedStaticPrefix !== undefined ? { staticPrefix: resolvedStaticPrefix } : {}),
      ...(resolvedSemiStatic !== undefined ? { semiStaticBlock: resolvedSemiStatic } : {}),
      model: routing.recommendedModel,
      ...(threadId ? { threadId } : {}),
      ...(traceFilePath !== undefined ? { traceFilePath } : {}),
      ...(skipTraceWrite !== undefined ? { skipTraceWrite } : {}),
    });
  }

  // Layer 6: Noul Loop Breaker
  let loopBreakerDecision: LoopBreakerDecision | null = null;
  if (input.observation !== undefined) {
    const breaker =
      input.loopBreaker ??
      new LoopBreaker({
        ...(threadId ? { threadId } : {}),
        model: routing.recommendedModel,
        ...(traceFilePath !== undefined ? { traceFilePath } : {}),
        ...(skipTraceWrite !== undefined ? { skipTraceWrite } : {}),
      });
    loopBreakerDecision = await breaker.recordObservation(input.observation, {
      model: routing.recommendedModel,
      ...(threadId ? { threadId } : {}),
      ...(traceFilePath !== undefined ? { traceFilePath } : {}),
      ...(skipTraceWrite !== undefined ? { skipTraceWrite } : {}),
    });

    if (loopBreakerDecision.action === "halt") {
      return {
        halted: true,
        haltStage: "loop_breaker",
        action: "halt",
        reason: loopBreakerDecision.reason,
        budget,
        system0Decisions,
        routing,
        promptCache,
        diffCompaction,
        loopBreaker: loopBreakerDecision,
        verifiers: null,
        latencyMs: Number((performance.now() - start).toFixed(3)),
      };
    }
  }

  // Layer 7: Objective Verifiers
  let verifiers: ObjectiveVerifierSuiteResult | null = null;
  if (input.verifiers && input.verifiers.length > 0) {
    const fallbackCwd = input.cwd;
    const fallbackApprovedRules = input.approvedRules;
    verifiers = await runObjectiveVerifiers(input.verifiers, {
      ...input.verifierOptions,
      ...(fallbackCwd && !input.verifierOptions?.cwd ? { cwd: fallbackCwd } : {}),
      ...(threadId && !input.verifierOptions?.threadId ? { threadId } : {}),
      ...(fallbackApprovedRules && !input.verifierOptions?.approvedRules
        ? { approvedRules: fallbackApprovedRules }
        : {}),
      ...(traceFilePath !== undefined && input.verifierOptions?.traceFilePath === undefined
        ? { traceFilePath }
        : {}),
      ...(skipTraceWrite !== undefined && input.verifierOptions?.skipTraceWrite === undefined
        ? { skipTraceWrite }
        : {}),
    });
  }

  const action: "continue" | "reorient" | "halt" =
    loopBreakerDecision?.action === "reorient" ? "reorient" : "continue";
  const reason =
    loopBreakerDecision?.action === "reorient"
      ? loopBreakerDecision.reason
      : verifiers && !verifiers.allPassed
        ? `Pipeline completed with ${verifiers.passed}/${verifiers.total} verifier(s) passing`
        : budget.softWarning
          ? `Efficiency pipeline turn completed (${budget.reason})`
          : "Efficiency pipeline turn completed";

  return {
    halted: false,
    haltStage: null,
    action,
    reason,
    budget,
    system0Decisions,
    routing,
    promptCache,
    diffCompaction,
    loopBreaker: loopBreakerDecision,
    verifiers,
    latencyMs: Number((performance.now() - start).toFixed(3)),
  };
}
