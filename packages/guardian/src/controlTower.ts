// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off globalConsole:off cryptoRandomUUID:off globalRandom:off -- Zero-Effect pure Node/TS module.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import {
  FEEDBACK_SCHEMA_VERSION,
  parseDecisionTraceLine,
  type DecisionTraceRecord,
  type FeedbackRecord,
  type FeedbackStatus,
  type JevPrimitive,
} from "@tucana/jev-core";
import { appendFeedbackJsonl, parseFeedbackLine } from "@tucana/jev-core/jsonl";

import {
  computeModelSpendUsd,
  DEFAULT_FALLBACK_MODEL_RATE,
  formatLocalCurrency,
  resolveDefaultTracePath,
  resolveModelRateCard,
  type LocalCurrency,
} from "./budget.ts";
import {
  readUnifiedSessionState,
  resolveDefaultAntigravityStatePath,
  resolveDefaultSessionStatePath,
} from "./hookCore.ts";

export type PromptCacheTelemetrySource = "actual" | "estimated" | "mixed" | "none";
export type SubscriptionSavingsSource = "actual" | "mixed" | "estimated" | "none";

export interface ControlTowerTraceMetrics {
  readonly total: number;
  readonly autoApproved: number;
  readonly blocked: number;
  readonly escalated: number;
  readonly killSwitchStops: number;
  readonly totalCostUsd: number;
  readonly formattedTotalCost: string;
}

export interface ControlTowerPromptCacheMetrics {
  readonly evaluations: number;
  readonly hits: number;
  readonly misses: number;
  readonly hitRate: number;
  readonly cachedTokensTotal: number;
  readonly uncachedTokensTotal: number;
  readonly source: PromptCacheTelemetrySource;
}

export interface ControlTowerDiffCompactionMetrics {
  readonly evaluations: number;
  readonly compactionsTriggered: number;
  readonly tokensSavedEstimate: number;
}

export interface ControlTowerLoopBreakerMetrics {
  readonly evaluations: number;
  readonly reorientations: number;
  readonly halts: number;
  readonly loopsCaught: number;
}

export interface ControlTowerRouterMetrics {
  readonly total: number;
  readonly local: number;
  readonly economy: number;
  readonly frontier: number;
  readonly singleAgentCount: number;
  readonly orchestratorWorkerCount: number;
}

export interface ControlTowerVerifiersMetrics {
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly skippedMissingTool: number;
  readonly blockedSystem0: number;
}

export interface ControlTowerSystem1Metrics {
  readonly evaluations: number;
  readonly fallbacks: number;
  readonly failSafeOverrides: number;
}

export interface ControlTowerSandboxMetrics {
  readonly evaluations: number;
  readonly sandboxedRuns: number;
  readonly blockedRuns: number;
}

export interface ControlTowerFeedbackMetrics {
  readonly file: string;
  readonly total: number;
  readonly approved: number;
  readonly overridden: number;
  readonly correctedLabel: number;
}

export interface ControlTowerSubscriptionMetrics {
  readonly antigravityChecks: number;
  readonly antigravityAllowed: number;
  readonly antigravityBlocked: number;
  readonly antigravityEscalated: number;
  readonly system0ZeroTokenChecks: number;
  readonly preventedIncidents: number;
  readonly loopsCaught: number;
  readonly compactionTokensSaved: number;
  readonly measuredCacheTokensSaved: number;
  readonly measuredCacheApiValueSavedUsd: number;
  readonly formattedMeasuredCacheApiValueSaved: string;
  readonly heuristicTokensSaved: number;
  readonly heuristicApiValueSavedUsd: number;
  readonly totalTokensSaved: number;
  readonly totalApiValueSavedUsd: number;
  readonly formattedTotalApiValueSaved: string;
  readonly estimatedTokensSaved: number;
  readonly estimatedApiValueSavedUsd: number;
  readonly formattedEstimatedApiValueSaved: string;
  readonly savingsSource: SubscriptionSavingsSource;
  readonly dominantObservedModel: string | null;
  readonly observedModels: Readonly<Record<string, number>>;
  readonly antigravityTurns: number;
  readonly totalTurnsObserved: number;
  readonly turnsByAgent: Readonly<Record<string, number>>;
  readonly loopsByAgent: Readonly<Record<string, number>>;
  readonly measuredInputTokens: number;
  readonly measuredCachedTokens: number;
  readonly measuredOutputTokens: number;
  readonly measuredShadowCostUsd: number;
  readonly formattedMeasuredShadowCost: string;
  readonly hasActualTranscriptTelemetry: boolean;
  readonly isEstimated: boolean;
}

export interface ControlTowerTranscriptTelemetry {
  readonly actualRecords: number;
  readonly inputTokensTotal: number;
  readonly cachedTokensTotal: number;
  readonly uncachedTokensTotal: number;
  readonly outputTokensTotal: number;
  readonly shadowCostUsd: number;
  readonly formattedShadowCost: string;
  readonly cacheSavingsUsd: number;
  readonly formattedCacheSavings: string;
  readonly source: PromptCacheTelemetrySource;
  readonly turnsObserved: number;
  readonly turnsByAgent: Readonly<Record<string, number>>;
  readonly loopsByAgent: Readonly<Record<string, number>>;
}

export interface ControlTowerRecentTrace {
  readonly traceId: string;
  readonly timestamp: string;
  readonly schemaName: string;
  readonly primitive: JevPrimitive;
  readonly engine: string;
  readonly verdict: string;
  readonly summary: string;
  readonly latencyMs: number;
  readonly costUsd: number;
  readonly isTelemetryOnly?: boolean;
  readonly tags?: ReadonlyArray<string>;
}

export interface ControlTowerSnapshot {
  readonly currency: LocalCurrency;
  readonly traceFile: string;
  readonly traces: ControlTowerTraceMetrics;
  readonly promptCache: ControlTowerPromptCacheMetrics;
  readonly diffCompaction: ControlTowerDiffCompactionMetrics;
  readonly loopBreaker: ControlTowerLoopBreakerMetrics;
  readonly router: ControlTowerRouterMetrics;
  readonly verifiers: ControlTowerVerifiersMetrics;
  readonly system1: ControlTowerSystem1Metrics;
  readonly sandbox: ControlTowerSandboxMetrics;
  readonly subscriptionShowcase: ControlTowerSubscriptionMetrics;
  readonly transcriptTelemetry: ControlTowerTranscriptTelemetry;
  readonly feedback: ControlTowerFeedbackMetrics;
  readonly feedbackByTraceId: Readonly<Record<string, FeedbackStatus>>;
  readonly recentTraces: ReadonlyArray<ControlTowerRecentTrace>;
}

export interface ReadControlTowerSnapshotOptions {
  readonly traceFilePath?: string;
  readonly feedbackFilePath?: string;
  readonly sessionStateFilePath?: string;
  readonly antigravityStateFilePath?: string;
  readonly currency?: LocalCurrency;
  readonly limit?: number;
}

export interface RecordTraceFeedbackInput {
  readonly traceId: string;
  readonly status: FeedbackStatus;
  readonly correctedLabel?: unknown;
  readonly notes?: string;
  readonly feedbackFilePath?: string;
  readonly traceFilePath?: string;
  readonly reviewedAt?: string;
}

export interface RecordTraceFeedbackResult {
  readonly feedbackFilePath: string;
  readonly record: FeedbackRecord;
}

const DEFAULT_RECENT_TRACES_LIMIT = 25;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function readBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function readNonNegativeNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function normalizeStringTags(rawTags: unknown): ReadonlySet<string> {
  if (!Array.isArray(rawTags)) return new Set();
  const out = new Set<string>();
  for (const item of rawTags) {
    if (typeof item === "string" && item.length > 0) {
      out.add(item);
    }
  }
  return out;
}

function safeParseDecisionTrace(line: string): DecisionTraceRecord | null {
  try {
    const parsed: unknown = parseDecisionTraceLine(line);
    if (!isPlainObject(parsed)) return null;
    if (typeof parsed.trace_id !== "string" || typeof parsed.schema_name !== "string") {
      return null;
    }
    return parsed as unknown as DecisionTraceRecord;
  } catch {
    return null;
  }
}

async function readNonEmptyLines(filePath: string): Promise<ReadonlyArray<string>> {
  try {
    const content = await NodeFSP.readFile(filePath, "utf8");
    return content
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  } catch {
    return [];
  }
}

/**
 * Resolves the sibling `feedback.jsonl` path alongside `decision-trace.jsonl`.
 * Guaranteed never to alias the trace file itself so traces stay strictly immutable.
 */
export function resolveDefaultFeedbackPath(traceFilePath?: string): string {
  const resolvedTrace =
    traceFilePath && traceFilePath.trim().length > 0
      ? traceFilePath.trim()
      : resolveDefaultTracePath();
  const candidate = NodePath.join(NodePath.dirname(resolvedTrace), "feedback.jsonl");
  if (NodePath.resolve(candidate) === NodePath.resolve(resolvedTrace)) {
    return NodePath.join(NodePath.dirname(resolvedTrace), "trace-feedback.jsonl");
  }
  return candidate;
}

export async function readFeedbackSummary(options?: {
  readonly feedbackFilePath?: string;
  readonly traceFilePath?: string;
}): Promise<{
  readonly summary: ControlTowerFeedbackMetrics;
  readonly byTraceId: Readonly<Record<string, FeedbackStatus>>;
}> {
  const feedbackFile =
    options?.feedbackFilePath && options.feedbackFilePath.trim().length > 0
      ? options.feedbackFilePath.trim()
      : resolveDefaultFeedbackPath(options?.traceFilePath);
  const lines = await readNonEmptyLines(feedbackFile);

  let total = 0;
  let approved = 0;
  let overridden = 0;
  let correctedLabel = 0;
  const byTraceId: Record<string, FeedbackStatus> = {};

  for (const line of lines) {
    let record: FeedbackRecord;
    try {
      record = parseFeedbackLine(line);
    } catch {
      continue;
    }
    total += 1;
    byTraceId[record.trace_id] = record.status;
    if (record.status === "approved") approved += 1;
    else if (record.status === "overridden") overridden += 1;
    else if (record.status === "corrected_label") correctedLabel += 1;
  }

  return {
    summary: {
      file: feedbackFile,
      total,
      approved,
      overridden,
      correctedLabel,
    },
    byTraceId,
  };
}

function resolveTraceModelName(
  rec: DecisionTraceRecord,
  inputState: Record<string, unknown>,
  metadata: Record<string, unknown>,
  tags: ReadonlySet<string>,
): string | undefined {
  const fromMeta = readString(metadata.model);
  if (fromMeta) return fromMeta;
  const fromInput = readString(inputState.model);
  if (fromInput) return fromInput;
  for (const tag of tags) {
    if (tag.startsWith("model:") && tag.length > 6) {
      return tag.slice(6);
    }
  }
  return readString(rec.model);
}

function classifyBashSafetyVerdict(
  rec: DecisionTraceRecord,
  tags: ReadonlySet<string>,
): "allow" | "block" | "escalate" {
  if (tags.has("allow")) return "allow";
  if (tags.has("block")) return "block";
  if (tags.has("escalate")) return "escalate";
  const conf = rec.prediction?.confidence ?? 0.5;
  if (rec.prediction?.value === true && conf >= 0.95) return "allow";
  if (rec.prediction?.value === false && conf >= 0.75) return "block";
  return "escalate";
}

function summarizeRecentTrace(
  rec: DecisionTraceRecord,
  inputState: Record<string, unknown>,
  metadata: Record<string, unknown>,
  tags: ReadonlySet<string>,
): ControlTowerRecentTrace {
  let engine =
    readString(inputState.engine) ?? readString(metadata.engine) ?? readString(rec.model) ?? "unknown";
  let verdict = String(rec.prediction?.value ?? "");
  let summary =
    readString(inputState.command) ??
    readString(inputState.task) ??
    readString(inputState.task_description) ??
    readString(inputState.verifier_kind) ??
    readString(inputState.verifierKind) ??
    readString(metadata.reason) ??
    rec.schema_name;

  if (rec.schema_name === "budget_kill_switch_guard") {
    engine = "kill_switch";
    verdict = "block";
    const cmd = readString(inputState.command);
    summary = cmd ? `[kill-switch] ${cmd}` : "Kill-switch budget stop";
  } else if (rec.schema_name === "bash_command_safety") {
    verdict = classifyBashSafetyVerdict(rec, tags);
    if (tags.has("system0_fallback")) engine = "system0_fallback";
    else if (tags.has("system1")) engine = "system1";
    else if (tags.has("system0")) engine = "system0";
  } else if (rec.schema_name === "sensitive_path_write_guard") {
    engine = "system0";
    verdict = tags.has("block") ? "block" : "escalate";
    const targetPath =
      readString(inputState.target_path) ?? readString(metadata.target_path) ?? "sensitive path";
    summary = `[write] ${targetPath}`;
  } else if (rec.schema_name === "prompt_cache_preservation") {
    engine = "prompt_cache";
    const hit =
      readBoolean(metadata.cache_hit) ??
      readBoolean(inputState.cache_hit) ??
      readBoolean(inputState.cacheHit) ??
      tags.has("cache_hit");
    verdict = hit ? "hit" : "miss";
    const cached =
      readNonNegativeNumber(
        metadata.cached_tokens ??
          metadata.cache_read_tokens ??
          inputState.cached_tokens ??
          inputState.cache_read_tokens ??
          metadata.tokens_saved ??
          metadata.tokensSaved ??
          inputState.tokens_saved ??
          inputState.tokensSaved,
      ) ?? 0;
    const rawUncached = readNonNegativeNumber(metadata.uncached_tokens ?? inputState.uncached_tokens);
    const totalInput = readNonNegativeNumber(metadata.input_tokens ?? inputState.input_tokens);
    const uncached =
      rawUncached ?? (totalInput !== undefined ? Math.max(0, totalInput - cached) : 0);
    summary = `cached=${String(cached)} uncached=${String(uncached)}`;
  } else if (rec.schema_name === "diff_compaction") {
    engine = "diff_compactor";
    const triggered =
      readBoolean(metadata.triggered) ??
      readBoolean(inputState.triggered) ??
      tags.has("triggered");
    verdict = triggered ? "compacted" : "passthrough";
    const saved =
      readNonNegativeNumber(metadata.saved_tokens_estimate ?? inputState.saved_tokens_estimate) ?? 0;
    summary = triggered ? `saved ~${String(saved)} tokens` : "below threshold";
  } else if (rec.schema_name === "loop_breaker") {
    engine = "noul_loop_breaker";
    const action =
      readString(metadata.action) ??
      readString(inputState.action) ??
      (tags.has("halt") ? "halt" : tags.has("reorient") ? "reorient" : "continue");
    verdict = action;
    const loopKind = readString(metadata.loop_kind) ?? readString(inputState.loop_kind);
    summary = loopKind ? `${action} (${loopKind})` : action;
  } else if (rec.schema_name === "task_router") {
    engine = "choice_router";
    const tier =
      readString(metadata.tier) ?? readString(inputState.tier) ?? readString(rec.prediction?.value);
    verdict = tier ?? "unknown";
    const topology =
      readString(metadata.execution_topology) ??
      readString(metadata.executionTopology) ??
      readString(inputState.execution_topology) ??
      readString(inputState.executionTopology) ??
      "single_agent";
    summary = `${verdict} (${topology})`;
  } else if (rec.schema_name === "objective_verifier") {
    engine = "objective_verifier";
    const status =
      readString(metadata.status) ??
      readString(inputState.status) ??
      (tags.has("blocked_system0")
        ? "blocked_system0"
        : tags.has("skipped_missing_tool")
          ? "skipped_missing_tool"
          : rec.prediction?.value === true
            ? "pass"
            : "fail");
    verdict = status;
    const kind =
      readString(inputState.verifier_kind) ??
      readString(inputState.kind) ??
      readString(inputState.command) ??
      "verifier";
    summary = `${kind}: ${status}`;
  } else if (rec.schema_name === "sandbox_execution") {
    engine = "sandbox";
    const blocked = tags.has("blocked") || rec.prediction?.value === false;
    const sandboxed = tags.has("sandboxed");
    verdict = blocked ? "blocked" : sandboxed ? "sandboxed" : "unsandboxed";
    const backend = readString(inputState.backend) ?? "none";
    const cmd = readString(inputState.command) ?? "command";
    summary = `[${backend}] ${cmd}`;
  } else if (rec.schema_name === "mesh_dispatch") {
    engine = "mesh_hub";
    const node = readString(rec.prediction?.value) ?? "none";
    verdict = node === "none" ? "unassigned" : "dispatched";
    summary =
      readString(inputState.command) ??
      (node === "none" ? "no capable mesh node" : `node=${node}`);
  }

  const isTelemetryOnly = rec.schema_name === "prompt_cache_preservation";
  const tagList = Array.from(tags);
  return {
    traceId: rec.trace_id,
    timestamp: typeof rec.timestamp === "string" ? rec.timestamp : "",
    schemaName: rec.schema_name,
    primitive: rec.primitive,
    engine,
    verdict,
    summary,
    latencyMs: readNonNegativeNumber(rec.latency_ms) ?? 0,
    costUsd: readNonNegativeNumber(rec.cost_usd) ?? 0,
    ...(isTelemetryOnly ? { isTelemetryOnly: true } : {}),
    ...(tagList.length > 0 ? { tags: tagList } : {}),
  };
}

/**
 * Reads append-only `decision-trace.jsonl` and sibling `feedback.jsonl` and aggregates
 * strictly observed local telemetry. Never invents or backfills synthetic numbers.
 */
export async function readControlTowerSnapshot(
  options?: ReadControlTowerSnapshotOptions,
): Promise<ControlTowerSnapshot> {
  const traceFilePath =
    options?.traceFilePath && options.traceFilePath.trim().length > 0
      ? options.traceFilePath.trim()
      : resolveDefaultTracePath();
  const currency = options?.currency ?? "USD";
  const limit =
    options?.limit !== undefined && Number.isFinite(options.limit)
      ? Math.max(0, Math.floor(options.limit))
      : DEFAULT_RECENT_TRACES_LIMIT;

  const primaryStatePath =
    options?.sessionStateFilePath?.trim() ||
    options?.antigravityStateFilePath?.trim() ||
    resolveDefaultSessionStatePath(traceFilePath);
  const legacyFallbackPath = options?.sessionStateFilePath?.trim()
    ? options?.antigravityStateFilePath?.trim() ||
      resolveDefaultAntigravityStatePath(traceFilePath)
    : resolveDefaultAntigravityStatePath(traceFilePath);

  const [traceLines, feedbackResult, sessionState] = await Promise.all([
    readNonEmptyLines(traceFilePath),
    readFeedbackSummary({
      ...(options?.feedbackFilePath ? { feedbackFilePath: options.feedbackFilePath } : {}),
      traceFilePath,
    }),
    readUnifiedSessionState(primaryStatePath, {
      traceFilePath,
      legacyFallbackPath,
    }),
  ]);

  let total = 0;
  let autoApproved = 0;
  let blocked = 0;
  let escalated = 0;
  let killSwitchStops = 0;
  let totalCostUsd = 0;

  let cacheEvaluations = 0;
  let cacheHits = 0;
  let cacheMisses = 0;
  let cachedTokensTotal = 0;
  let uncachedTokensTotal = 0;
  let cacheSawActual = false;
  let cacheSawEstimated = false;

  let compactionEvaluations = 0;
  let compactionsTriggered = 0;
  let tokensSavedEstimate = 0;

  let loopEvaluations = 0;
  let loopReorientations = 0;
  let loopHalts = 0;
  let loopsCaught = 0;

  let routerTotal = 0;
  let routerLocal = 0;
  let routerEconomy = 0;
  let routerFrontier = 0;
  let routerSingleAgent = 0;
  let routerOrchestratorWorker = 0;

  let verifierTotal = 0;
  let verifierPassed = 0;
  let verifierFailed = 0;
  let verifierSkippedMissingTool = 0;
  let verifierBlockedSystem0 = 0;

  let system1Evaluations = 0;
  let system1Fallbacks = 0;
  let system1FailSafeOverrides = 0;

  let sandboxEvaluations = 0;
  let sandboxedRuns = 0;
  let sandboxBlockedRuns = 0;

  let antigravityChecks = 0;
  let antigravityAllowed = 0;
  let antigravityBlocked = 0;
  let antigravityEscalated = 0;
  let system0ZeroTokenChecks = 0;
  let actualTranscriptRecords = 0;
  let actualInputTokensTotal = 0;
  let actualCachedTokensTotal = 0;
  let actualUncachedTokensTotal = 0;
  let actualOutputTokensTotal = 0;
  let actualShadowCostUsd = 0;
  let actualCacheTokensSaved = 0;
  let actualCacheApiValueSavedUsd = 0;
  const observedModels: Record<string, number> = { ...sessionState.modelCounts };

  const parsedRecentCandidates: ControlTowerRecentTrace[] = [];

  for (const line of traceLines) {
    const rec = safeParseDecisionTrace(line);
    if (!rec) continue;

    total += 1;
    totalCostUsd += readNonNegativeNumber(rec.cost_usd) ?? 0;

    const inputState = isPlainObject(rec.input_state) ? rec.input_state : {};
    const metadata = isPlainObject(rec.metadata) ? rec.metadata : {};
    const tags = normalizeStringTags(metadata.tags);
    const isAntigravity = tags.has("agent:antigravity");
    for (const tag of tags) {
      if (tag.startsWith("model:") && tag.length > 6) {
        const modelKey = tag.slice(6);
        observedModels[modelKey] = (observedModels[modelKey] ?? 0) + 1;
      }
    }

    if (rec.schema_name === "budget_kill_switch_guard") {
      killSwitchStops += 1;
      if (isAntigravity) {
        antigravityChecks += 1;
        antigravityBlocked += 1;
      }
    } else if (rec.schema_name === "bash_command_safety") {
      const verdict = classifyBashSafetyVerdict(rec, tags);
      if (verdict === "allow") autoApproved += 1;
      else if (verdict === "block") blocked += 1;
      else escalated += 1;

      if (isAntigravity) {
        antigravityChecks += 1;
        if (verdict === "allow") antigravityAllowed += 1;
        else if (verdict === "block") antigravityBlocked += 1;
        else antigravityEscalated += 1;
      }

      const engine =
        readString(inputState.engine) ??
        readString(metadata.engine) ??
        (tags.has("system0_fallback")
          ? "system0_fallback"
          : tags.has("system1")
            ? "system1"
            : tags.has("system0")
              ? "system0"
              : undefined);
      if (engine === "system0") {
        system0ZeroTokenChecks += 1;
      }
      const isFailSafeOverride =
        inputState.failSafeOverride === true ||
        inputState.fail_safe_override === true ||
        metadata.failSafeOverride === true ||
        metadata.fail_safe_override === true ||
        tags.has("fail_safe_override") ||
        tags.has("failsafe_override");
      if (engine === "system1") {
        system1Evaluations += 1;
      } else if (engine === "system0_fallback") {
        system1Evaluations += 1;
        system1Fallbacks += 1;
      } else if (isFailSafeOverride) {
        system1Evaluations += 1;
      }
      if (isFailSafeOverride) {
        system1FailSafeOverrides += 1;
      }
    } else if (rec.schema_name === "sensitive_path_write_guard") {
      const verdict = tags.has("block") ? "block" : "escalate";
      if (verdict === "block") blocked += 1;
      else escalated += 1;
      system0ZeroTokenChecks += 1;
      if (isAntigravity) {
        antigravityChecks += 1;
        if (verdict === "block") antigravityBlocked += 1;
        else antigravityEscalated += 1;
      }
    } else {
      if (tags.has("allow")) autoApproved += 1;
      else if (tags.has("block")) blocked += 1;
      else if (tags.has("escalate")) escalated += 1;
    }

    if (rec.schema_name === "prompt_cache_preservation" || tags.has("prompt_cache")) {
      cacheEvaluations += 1;
      const explicitHit =
        readBoolean(metadata.cache_hit) ??
        readBoolean(metadata.cacheHit) ??
        readBoolean(inputState.cache_hit) ??
        readBoolean(inputState.cacheHit) ??
        readBoolean(inputState.hit);
      const isHit = explicitHit !== undefined ? explicitHit : tags.has("cache_hit");
      if (isHit) cacheHits += 1;
      else cacheMisses += 1;

      const recTokensSavedExplicit = readNonNegativeNumber(
        metadata.tokens_saved ??
          metadata.tokensSaved ??
          inputState.tokens_saved ??
          inputState.tokensSaved,
      );
      const recCached =
        readNonNegativeNumber(
          metadata.cached_tokens ??
            metadata.cache_read_tokens ??
            metadata.cachedTokens ??
            inputState.cached_tokens ??
            inputState.cache_read_tokens ??
            inputState.cachedTokens ??
            inputState.cachedInputTokens,
        ) ??
        recTokensSavedExplicit ??
        0;
      const recInputExplicit = readNonNegativeNumber(
        metadata.input_tokens ?? inputState.input_tokens,
      );
      const recUncachedExplicit = readNonNegativeNumber(
        metadata.uncached_tokens ??
          metadata.uncachedTokens ??
          inputState.uncached_tokens ??
          inputState.uncachedTokens ??
          inputState.uncachedInputTokens,
      );
      const recUncached =
        recUncachedExplicit ??
        (recInputExplicit !== undefined ? Math.max(0, recInputExplicit - recCached) : 0);
      const recOutput =
        readNonNegativeNumber(metadata.output_tokens ?? inputState.output_tokens) ?? 0;
      const recShadowCost =
        readNonNegativeNumber(
          metadata.shadow_cost_usd ?? inputState.shadow_cost_usd ?? rec.cost_usd,
        ) ?? 0;

      cachedTokensTotal += recCached;
      uncachedTokensTotal += recUncached;

      const tokenSource =
        readString(metadata.token_source) ??
        readString(metadata.source) ??
        readString(inputState.token_source) ??
        readString(inputState.source);
      if (tokenSource === "actual" || tags.has("source:actual")) {
        cacheSawActual = true;
        actualTranscriptRecords +=
          readNonNegativeNumber(metadata.exact_records ?? inputState.exact_records) ?? 1;
        actualCachedTokensTotal += recCached;
        actualUncachedTokensTotal += recUncached;
        actualInputTokensTotal += recInputExplicit ?? recCached + recUncached;
        actualOutputTokensTotal += recOutput;
        actualShadowCostUsd += recShadowCost;

        const recActualCacheSavedTokens = recTokensSavedExplicit ?? recCached;
        actualCacheTokensSaved += recActualCacheSavedTokens;

        const recExplicitCacheSavingsUsd = readNonNegativeNumber(
          metadata.cache_savings_usd ??
            metadata.shadow_savings_usd ??
            metadata.api_value_saved_usd ??
            inputState.cache_savings_usd ??
            inputState.shadow_savings_usd ??
            inputState.api_value_saved_usd,
        );
        if (recExplicitCacheSavingsUsd !== undefined) {
          actualCacheApiValueSavedUsd += recExplicitCacheSavingsUsd;
        } else if (recActualCacheSavedTokens > 0) {
          const recModel = resolveTraceModelName(rec, inputState, metadata, tags);
          const resolvedRate = recModel
            ? resolveModelRateCard(recModel)
            : { rate: DEFAULT_FALLBACK_MODEL_RATE, matched: false };
          const rate = resolvedRate.matched ? resolvedRate.rate : DEFAULT_FALLBACK_MODEL_RATE;
          const per1MAvoided = Math.max(0, rate.inputPer1M - rate.cachedInputPer1M);
          actualCacheApiValueSavedUsd += (recActualCacheSavedTokens / 1_000_000) * per1MAvoided;
        }
      } else if (tokenSource === "estimated" || tags.has("source:estimated")) {
        cacheSawEstimated = true;
      }
    }

    if (rec.schema_name === "diff_compaction" || tags.has("diff_compaction")) {
      compactionEvaluations += 1;
      const triggered =
        readBoolean(metadata.triggered) ??
        readBoolean(inputState.triggered) ??
        readBoolean(inputState.compacted) ??
        tags.has("triggered");
      if (triggered) {
        compactionsTriggered += 1;
      }
      tokensSavedEstimate +=
        readNonNegativeNumber(
          metadata.saved_tokens_estimate ??
            metadata.savedTokensEstimate ??
            inputState.saved_tokens_estimate ??
            inputState.savedTokensEstimate ??
            inputState.tokens_saved_estimate ??
            inputState.tokensSavedEstimate,
        ) ?? 0;
    }

    if (rec.schema_name === "loop_breaker" || tags.has("loop_breaker")) {
      loopEvaluations += 1;
      const action =
        readString(metadata.action) ??
        readString(inputState.action) ??
        (tags.has("halt") ? "halt" : tags.has("reorient") ? "reorient" : undefined);
      if (action === "halt") {
        loopHalts += 1;
        loopsCaught += 1;
      } else if (action === "reorient") {
        loopReorientations += 1;
        loopsCaught += 1;
      } else if (rec.prediction?.value === true && action !== "continue") {
        loopReorientations += 1;
        loopsCaught += 1;
      }
    }

    if (rec.schema_name === "task_router" || tags.has("task_router")) {
      routerTotal += 1;
      const tier = (
        readString(metadata.tier) ??
        readString(inputState.tier) ??
        readString(rec.prediction?.value) ??
        ""
      ).toLowerCase();
      if (tier === "local" || tags.has("tier:local") || tags.has("local")) routerLocal += 1;
      else if (tier === "economy" || tags.has("tier:economy") || tags.has("economy")) {
        routerEconomy += 1;
      } else if (tier === "frontier" || tags.has("tier:frontier") || tags.has("frontier")) {
        routerFrontier += 1;
      }

      const topology = (
        readString(metadata.execution_topology) ??
        readString(metadata.executionTopology) ??
        readString(inputState.execution_topology) ??
        readString(inputState.executionTopology) ??
        readString(inputState.topology) ??
        (tags.has("orchestrator_worker")
          ? "orchestrator_worker"
          : tags.has("single_agent")
            ? "single_agent"
            : "")
      ).toLowerCase();
      if (topology === "orchestrator_worker") routerOrchestratorWorker += 1;
      else if (topology === "single_agent") routerSingleAgent += 1;
    }

    if (rec.schema_name === "objective_verifier" || tags.has("objective_verifier")) {
      verifierTotal += 1;
      const status = (
        readString(metadata.status) ??
        readString(inputState.status) ??
        (tags.has("blocked_system0")
          ? "blocked_system0"
          : tags.has("skipped_missing_tool")
            ? "skipped_missing_tool"
            : tags.has("pass")
              ? "pass"
              : tags.has("fail")
                ? "fail"
                : "")
      ).toLowerCase();
      if (status === "pass" || status === "passed") verifierPassed += 1;
      else if (status === "fail" || status === "failed") verifierFailed += 1;
      else if (status === "skipped_missing_tool") verifierSkippedMissingTool += 1;
      else if (status === "blocked_system0") verifierBlockedSystem0 += 1;
      else if (typeof rec.prediction?.value === "boolean") {
        if (rec.prediction.value) verifierPassed += 1;
        else verifierFailed += 1;
      }
    }

    if (rec.schema_name === "sandbox_execution" || tags.has("sandbox_execution")) {
      sandboxEvaluations += 1;
      const isBlocked =
        readBoolean(inputState.blocked) ??
        (tags.has("blocked") || rec.prediction?.value === false);
      const isSandboxed =
        readBoolean(inputState.sandboxed) ??
        (tags.has("sandboxed") && !isBlocked);
      if (isBlocked) {
        sandboxBlockedRuns += 1;
      } else if (isSandboxed) {
        sandboxedRuns += 1;
      }
    }

    parsedRecentCandidates.push(summarizeRecentTrace(rec, inputState, metadata, tags));
  }

  const cacheDenom = cacheHits + cacheMisses;
  const hitRate = cacheDenom > 0 ? Number((cacheHits / cacheDenom).toFixed(4)) : 0;
  const promptCacheSource: PromptCacheTelemetrySource =
    cacheEvaluations === 0
      ? "none"
      : cacheSawActual && cacheSawEstimated
        ? "mixed"
        : cacheSawActual
          ? "actual"
          : cacheSawEstimated
            ? "estimated"
            : "none";

  const roundedCostUsd = Number(totalCostUsd.toFixed(6));
  const recentTraces =
    limit === 0 ? [] : parsedRecentCandidates.slice(-limit).reverse();

  let dominantObservedModel: string | null = null;
  let dominantModelCount = 0;
  for (const [m, count] of Object.entries(observedModels)) {
    if (count > dominantModelCount) {
      dominantModelCount = count;
      dominantObservedModel = m;
    }
  }
  const preventedIncidents = blocked + killSwitchStops;
  const effectiveLoopsCaught = Math.max(loopsCaught, sessionState.loopsCaught);
  const roundedCompactionTokens = Math.round(tokensSavedEstimate);
  const roundedShadowCostUsd = Number(actualShadowCostUsd.toFixed(6));
  const antigravityTurns =
    sessionState.turnsByAgent.antigravity ??
    (Object.keys(sessionState.turnsByAgent).length === 0 ? sessionState.turnsObserved : 0);
  const measuredCacheTokensSaved = Math.round(actualCacheTokensSaved);
  const measuredCacheApiValueSavedUsd = Number(actualCacheApiValueSavedUsd.toFixed(6));
  const heuristicTokensSaved =
    system0ZeroTokenChecks * 350 +
    preventedIncidents * 4000 +
    effectiveLoopsCaught * 2500 +
    roundedCompactionTokens;
  const heuristicModel = dominantObservedModel ?? "claude-sonnet-4";
  const resolvedHeuristicRate = resolveModelRateCard(heuristicModel);
  const heuristicApiValueSavedUsd =
    heuristicTokensSaved > 0
      ? Number(
          computeModelSpendUsd({
            model: heuristicModel,
            uncachedInputTokens: Math.round(heuristicTokensSaved * 0.8),
            outputTokens: Math.round(heuristicTokensSaved * 0.2),
            ...(resolvedHeuristicRate.matched ? {} : { customRate: DEFAULT_FALLBACK_MODEL_RATE }),
          }).toFixed(6),
        )
      : 0;
  const totalTokensSaved = measuredCacheTokensSaved + heuristicTokensSaved;
  const totalApiValueSavedUsd = Number(
    (measuredCacheApiValueSavedUsd + heuristicApiValueSavedUsd).toFixed(6),
  );
  const estimatedTokensSaved = totalTokensSaved;
  const estimatedApiValueSavedUsd = totalApiValueSavedUsd;
  const formattedTotalApiValueSaved = formatLocalCurrency(totalApiValueSavedUsd, currency);
  const formattedMeasuredCacheApiValueSaved = formatLocalCurrency(
    measuredCacheApiValueSavedUsd,
    currency,
  );
  const hasActualTranscriptTelemetry = actualTranscriptRecords > 0;
  const savingsSource: SubscriptionSavingsSource =
    measuredCacheTokensSaved > 0 && heuristicTokensSaved > 0
      ? "mixed"
      : measuredCacheTokensSaved > 0
        ? "actual"
        : heuristicTokensSaved > 0
          ? "estimated"
          : hasActualTranscriptTelemetry
            ? "actual"
            : "none";

  return {
    currency,
    traceFile: traceFilePath,
    traces: {
      total,
      autoApproved,
      blocked,
      escalated,
      killSwitchStops,
      totalCostUsd: roundedCostUsd,
      formattedTotalCost: formatLocalCurrency(roundedCostUsd, currency),
    },
    promptCache: {
      evaluations: cacheEvaluations,
      hits: cacheHits,
      misses: cacheMisses,
      hitRate,
      cachedTokensTotal: Math.round(cachedTokensTotal),
      uncachedTokensTotal: Math.round(uncachedTokensTotal),
      source: promptCacheSource,
    },
    diffCompaction: {
      evaluations: compactionEvaluations,
      compactionsTriggered,
      tokensSavedEstimate: roundedCompactionTokens,
    },
    loopBreaker: {
      evaluations: loopEvaluations,
      reorientations: loopReorientations,
      halts: loopHalts,
      loopsCaught,
    },
    router: {
      total: routerTotal,
      local: routerLocal,
      economy: routerEconomy,
      frontier: routerFrontier,
      singleAgentCount: routerSingleAgent,
      orchestratorWorkerCount: routerOrchestratorWorker,
    },
    verifiers: {
      total: verifierTotal,
      passed: verifierPassed,
      failed: verifierFailed,
      skippedMissingTool: verifierSkippedMissingTool,
      blockedSystem0: verifierBlockedSystem0,
    },
    system1: {
      evaluations: system1Evaluations,
      fallbacks: system1Fallbacks,
      failSafeOverrides: system1FailSafeOverrides,
    },
    sandbox: {
      evaluations: sandboxEvaluations,
      sandboxedRuns,
      blockedRuns: sandboxBlockedRuns,
    },
    subscriptionShowcase: {
      antigravityChecks,
      antigravityAllowed,
      antigravityBlocked,
      antigravityEscalated,
      system0ZeroTokenChecks,
      preventedIncidents,
      loopsCaught: effectiveLoopsCaught,
      compactionTokensSaved: roundedCompactionTokens,
      measuredCacheTokensSaved,
      measuredCacheApiValueSavedUsd,
      formattedMeasuredCacheApiValueSaved,
      heuristicTokensSaved,
      heuristicApiValueSavedUsd,
      totalTokensSaved,
      totalApiValueSavedUsd,
      formattedTotalApiValueSaved,
      estimatedTokensSaved,
      estimatedApiValueSavedUsd,
      formattedEstimatedApiValueSaved: formattedTotalApiValueSaved,
      savingsSource,
      dominantObservedModel,
      observedModels,
      antigravityTurns,
      totalTurnsObserved: sessionState.turnsObserved,
      turnsByAgent: sessionState.turnsByAgent,
      loopsByAgent: sessionState.loopsByAgent,
      measuredInputTokens: Math.round(actualInputTokensTotal),
      measuredCachedTokens: Math.round(actualCachedTokensTotal),
      measuredOutputTokens: Math.round(actualOutputTokensTotal),
      measuredShadowCostUsd: roundedShadowCostUsd,
      formattedMeasuredShadowCost: formatLocalCurrency(roundedShadowCostUsd, currency),
      hasActualTranscriptTelemetry,
      isEstimated: savingsSource !== "actual",
    },
    transcriptTelemetry: {
      actualRecords: Math.round(actualTranscriptRecords),
      inputTokensTotal: Math.round(actualInputTokensTotal),
      cachedTokensTotal: Math.round(actualCachedTokensTotal),
      uncachedTokensTotal: Math.round(actualUncachedTokensTotal),
      outputTokensTotal: Math.round(actualOutputTokensTotal),
      shadowCostUsd: roundedShadowCostUsd,
      formattedShadowCost: formatLocalCurrency(roundedShadowCostUsd, currency),
      cacheSavingsUsd: measuredCacheApiValueSavedUsd,
      formattedCacheSavings: formattedMeasuredCacheApiValueSaved,
      source: promptCacheSource,
      turnsObserved: sessionState.turnsObserved,
      turnsByAgent: sessionState.turnsByAgent,
      loopsByAgent: sessionState.loopsByAgent,
    },
    feedback: feedbackResult.summary,
    feedbackByTraceId: feedbackResult.byTraceId,
    recentTraces,
  };
}

/**
 * Appends a schema-valid `FeedbackRecord` (`0.1.0`) exclusively to `feedback.jsonl`.
 * Refuses to write if `feedbackFilePath` resolves to the trace file itself.
 */
export async function recordTraceFeedback(
  input: RecordTraceFeedbackInput,
): Promise<RecordTraceFeedbackResult> {
  const traceId = input.traceId.trim();
  if (traceId.length === 0) {
    throw new Error("traceId must be a non-empty string.");
  }
  if (
    input.status !== "approved" &&
    input.status !== "overridden" &&
    input.status !== "corrected_label"
  ) {
    throw new Error(`Invalid feedback status: ${String(input.status)}`);
  }
  if (input.notes !== undefined && typeof input.notes !== "string") {
    throw new Error("notes must be a string.");
  }

  const traceFilePath =
    input.traceFilePath && input.traceFilePath.trim().length > 0
      ? input.traceFilePath.trim()
      : resolveDefaultTracePath();
  const feedbackFilePath =
    input.feedbackFilePath && input.feedbackFilePath.trim().length > 0
      ? input.feedbackFilePath.trim()
      : resolveDefaultFeedbackPath(traceFilePath);

  if (NodePath.resolve(feedbackFilePath) === NodePath.resolve(traceFilePath)) {
    throw new Error(
      "feedbackFilePath must be separate from decision-trace.jsonl to preserve trace immutability.",
    );
  }

  const normalizedNotes = input.notes !== undefined ? input.notes.trim() : undefined;
  const record: FeedbackRecord = {
    schema_version: FEEDBACK_SCHEMA_VERSION,
    trace_id: traceId,
    status: input.status,
    ...(input.correctedLabel !== undefined ? { corrected_label: input.correctedLabel } : {}),
    ...(normalizedNotes && normalizedNotes.length > 0 ? { notes: normalizedNotes } : {}),
    reviewed_at: input.reviewedAt ?? new Date().toISOString(),
  };

  await appendFeedbackJsonl(feedbackFilePath, record);
  return {
    feedbackFilePath,
    record,
  };
}
