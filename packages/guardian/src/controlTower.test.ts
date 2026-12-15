// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off globalConsole:off cryptoRandomUUID:off globalRandom:off -- Zero-Effect pure Node/TS module.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import {
  DECISION_TRACE_SCHEMA_VERSION,
  type DecisionTraceRecord,
} from "@tucana/jev-core";
import { appendDecisionTraceJsonl } from "@tucana/jev-core/jsonl";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { setBudgetPolicy, recordUsageSpend } from "./budget.ts";
import {
  readControlTowerSnapshot,
  recordTraceFeedback,
  resolveDefaultFeedbackPath,
} from "./controlTower.ts";
import { compactDiffContext } from "./efficiency/diffCompactor.ts";
import { LoopBreaker } from "./efficiency/loopBreaker.ts";
import { PromptCacheTracker } from "./efficiency/promptCache.ts";
import { routeTask } from "./efficiency/taskRouter.ts";
import { runObjectiveVerifiers } from "./efficiency/verifier.ts";
import { runFeedbackCli } from "./feedbackCli.ts";
import { guardCommand } from "./guardian.ts";
import { planSandboxExecution } from "./isolation/sandbox.ts";

const execFileAsync = NodeUtil.promisify(NodeChildProcess.execFile);
const REPO_ROOT = NodePath.resolve(import.meta.dirname, "../../..");
const WORKER_SCRIPT = NodePath.join(REPO_ROOT, "scripts", "tucana_trace_worker.py");

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "tucana-control-tower-test-"));
  tempDirs.push(dir);
  return dir;
}

async function sha256File(filePath: string): Promise<string> {
  const buf = await NodeFSP.readFile(filePath);
  return NodeCrypto.createHash("sha256").update(buf).digest("hex");
}

function makeBashSafetyTrace(
  traceId: string,
  opts: {
    readonly command: string;
    readonly engine: "system0" | "system1" | "system0_fallback";
    readonly verdict: "allow" | "block" | "escalate";
    readonly costUsd?: number;
    readonly failSafeOverride?: boolean;
  },
): DecisionTraceRecord {
  const pSafe = opts.verdict === "allow" ? 0.99 : opts.verdict === "block" ? 0.05 : 0.5;
  return {
    schema_version: DECISION_TRACE_SCHEMA_VERSION,
    trace_id: traceId,
    timestamp: "2026-12-06T09:00:00.000Z",
    source: "tucana-code",
    model: opts.engine === "system1" ? "tucana-guard-s1" : "system0-deterministic",
    model_mode: "local",
    latency_ms: 0.4,
    cost_usd: opts.costUsd ?? 0,
    primitive: "noul",
    schema_name: "bash_command_safety",
    input_state: {
      command: opts.command,
      engine: opts.engine,
      ...(opts.failSafeOverride ? { fail_safe_override: true } : {}),
    },
    prediction: {
      value: opts.verdict === "allow",
      probabilities: { safe: pSafe, unsafe: Number((1 - pSafe).toFixed(4)) },
      confidence: pSafe,
    },
    human_feedback: null,
    metadata: {
      tags: [
        opts.engine,
        opts.verdict,
        ...(opts.failSafeOverride ? ["fail_safe_override"] : []),
      ],
    },
  };
}

beforeEach(() => {
  process.exitCode = undefined;
});

afterEach(async () => {
  process.exitCode = undefined;
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await NodeFSP.rm(dir, { recursive: true, force: true });
  }
});

describe("Control Tower telemetry snapshot & separated feedback", () => {
  it("returns zeroed real observed counts when trace and feedback files are missing", async () => {
    const dir = await makeTempDir();
    const traceFilePath = NodePath.join(dir, "traces", "decision-trace.jsonl");
    const feedbackFilePath = resolveDefaultFeedbackPath(traceFilePath);
    expect(feedbackFilePath).toBe(NodePath.join(dir, "traces", "feedback.jsonl"));

    const snapshot = await readControlTowerSnapshot({
      traceFilePath,
      feedbackFilePath,
      currency: "USD",
    });

    expect(snapshot.traces.total).toBe(0);
    expect(snapshot.traces.autoApproved).toBe(0);
    expect(snapshot.traces.blocked).toBe(0);
    expect(snapshot.traces.escalated).toBe(0);
    expect(snapshot.traces.killSwitchStops).toBe(0);
    expect(snapshot.promptCache).toEqual({
      evaluations: 0,
      hits: 0,
      misses: 0,
      hitRate: 0,
      cachedTokensTotal: 0,
      uncachedTokensTotal: 0,
      source: "none",
    });
    expect(snapshot.diffCompaction).toEqual({
      evaluations: 0,
      compactionsTriggered: 0,
      tokensSavedEstimate: 0,
    });
    expect(snapshot.loopBreaker).toEqual({
      evaluations: 0,
      reorientations: 0,
      halts: 0,
      loopsCaught: 0,
    });
    expect(snapshot.router).toEqual({
      total: 0,
      local: 0,
      economy: 0,
      frontier: 0,
      singleAgentCount: 0,
      orchestratorWorkerCount: 0,
    });
    expect(snapshot.verifiers).toEqual({
      total: 0,
      passed: 0,
      failed: 0,
      skippedMissingTool: 0,
      blockedSystem0: 0,
    });
    expect(snapshot.system1).toEqual({
      evaluations: 0,
      fallbacks: 0,
      failSafeOverrides: 0,
    });
    expect(snapshot.sandbox).toEqual({
      evaluations: 0,
      sandboxedRuns: 0,
      blockedRuns: 0,
    });
    expect(snapshot.feedback).toEqual({
      file: feedbackFilePath,
      total: 0,
      approved: 0,
      overridden: 0,
      correctedLabel: 0,
    });
    expect(snapshot.recentTraces).toEqual([]);
  });

  it("aggregates real observed telemetry across all v0.2 subsystems and preserves decision-trace.jsonl immutability", async () => {
    const dir = await makeTempDir();
    const traceFilePath = NodePath.join(dir, "traces", "decision-trace.jsonl");
    const feedbackFilePath = resolveDefaultFeedbackPath(traceFilePath);
    const budgetFilePath = NodePath.join(dir, "budget.json");

    await setBudgetPolicy({
      currency: "MXN",
      threadLimitUsd: 0.5,
      dailyLimitUsd: 5,
      budgetFilePath,
    });

    await guardCommand({
      command: "git status",
      cwd: dir,
      traceFilePath,
      budgetFilePath,
      system1Config: { disableSavedConfig: true },
    });
    await guardCommand({
      command: "npm run deploy:staging",
      cwd: dir,
      traceFilePath,
      budgetFilePath,
      system1Config: { disableSavedConfig: true },
    });

    await appendDecisionTraceJsonl(
      traceFilePath,
      makeBashSafetyTrace("tucana-s1-override", {
        command: "terraform apply",
        engine: "system1",
        verdict: "escalate",
        costUsd: 0.002,
        failSafeOverride: true,
      }),
    );

    await recordUsageSpend({
      costUsd: 1.0,
      threadId: "thread-kill",
      budgetFilePath,
      source: "actual",
      model: "claude-sonnet-5-5",
    });
    await guardCommand({
      command: "git status",
      cwd: dir,
      threadId: "thread-kill",
      traceFilePath,
      budgetFilePath,
      system1Config: { disableSavedConfig: true },
    });

    const tracker = new PromptCacheTracker({
      traceFilePath,
      model: "claude-sonnet-5-5",
    });
    await tracker.recordTurn({
      context: {
        staticPrefix: "You are a safety agent. ".repeat(20),
        semiStaticBlock: "Repo: tucana-code",
        dynamicTail: "Turn 1: check status",
      },
      actualUsage: { cachedInputTokens: 0, uncachedInputTokens: 1000 },
    });
    await tracker.recordTurn({
      context: {
        staticPrefix: "You are a safety agent. ".repeat(20),
        semiStaticBlock: "Repo: tucana-code",
        dynamicTail: "Turn 2: inspect diff",
      },
      actualUsage: { cachedInputTokens: 900, uncachedInputTokens: 100 },
    });

    await compactDiffContext({
      staticPrefix: "System rules",
      semiStaticBlock: "Repo summary",
      turns: [
        { role: "user", content: "Old turn ".repeat(120), diff: "diff --git a/a.ts b/a.ts\n+old" },
        {
          role: "assistant",
          content: "Old output ".repeat(120),
          verifierErrors: ["TS2304: missing"],
        },
        { role: "user", content: "Recent turn 1" },
        { role: "assistant", content: "Recent turn 2" },
      ],
      maxContextTokens: 150,
      keepRecentTurns: 2,
      traceFilePath,
    });

    const loopBreaker = new LoopBreaker({ traceFilePath });
    await loopBreaker.recordObservation({
      errorSignature: "ERR_SYNTAX",
      actionFingerprint: "edit:a.ts",
      workspaceDiffHash: "hash-1",
      verifierPassed: false,
      tokensSpent: 100,
      costUsd: 0.001,
    });
    await loopBreaker.recordObservation({
      errorSignature: "ERR_SYNTAX",
      actionFingerprint: "edit:a.ts",
      workspaceDiffHash: "hash-1",
      verifierPassed: false,
      tokensSpent: 100,
      costUsd: 0.001,
    });
    await loopBreaker.recordObservation({
      errorSignature: "ERR_SYNTAX",
      actionFingerprint: "edit:a.ts",
      workspaceDiffHash: "hash-1",
      verifierPassed: false,
      tokensSpent: 100,
      costUsd: 0.001,
    });

    await routeTask({
      taskDescription: "Fix typo in README",
      estimatedFilesTouched: 1,
      estimatedDiffLines: 4,
      traceFilePath,
    });
    await routeTask({
      taskDescription: "Refactor auth and database migration across multiple subsystems",
      estimatedFilesTouched: 6,
      estimatedDiffLines: 320,
      requiresMultiStepReasoning: true,
      touchesSecurityOrInfra: true,
      subtasks: [
        { id: "s1", files: ["apps/server/src/a.ts"] },
        { id: "s2", files: ["apps/web/src/b.tsx"] },
      ],
      traceFilePath,
    });

    await runObjectiveVerifiers(
      [
        {
          id: "v-pass",
          kind: "custom_command",
          command: "node -v",
        },
        {
          id: "v-block",
          kind: "custom_command",
          command: "rm -rf /",
        },
        {
          id: "v-missing-tool",
          kind: "custom_command",
          command: "__tucana_nonexistent_binary_xyz__ --version",
        },
      ],
      { cwd: dir, traceFilePath },
    );

    await planSandboxExecution({
      command: "rm -rf /",
      workspaceDir: dir,
      mode: "enforce",
      traceFilePath,
    });
    await planSandboxExecution({
      command: "git status",
      workspaceDir: dir,
      mode: "enforce",
      detectSandbox: () => ({
        platform: "linux",
        backend: "bubblewrap",
        available: true,
        binaryPath: "/usr/bin/bwrap",
        reason: "test bubblewrap",
      }),
      traceFilePath,
    });

    const traceHashBefore = await sha256File(traceFilePath);
    const traceBytesBefore = await NodeFSP.readFile(traceFilePath, "utf8");

    const preFeedbackSnapshot = await readControlTowerSnapshot({
      traceFilePath,
      feedbackFilePath,
      currency: "MXN",
      limit: 5,
    });

    expect(preFeedbackSnapshot.traces.total).toBeGreaterThanOrEqual(16);
    expect(preFeedbackSnapshot.traces.autoApproved).toBe(1);
    expect(preFeedbackSnapshot.traces.escalated).toBe(2);
    expect(preFeedbackSnapshot.traces.killSwitchStops).toBe(1);

    expect(preFeedbackSnapshot.promptCache.evaluations).toBe(2);
    expect(preFeedbackSnapshot.promptCache.hits).toBe(1);
    expect(preFeedbackSnapshot.promptCache.misses).toBe(1);
    expect(preFeedbackSnapshot.promptCache.hitRate).toBe(0.5);
    expect(preFeedbackSnapshot.promptCache.cachedTokensTotal).toBe(900);
    expect(preFeedbackSnapshot.promptCache.uncachedTokensTotal).toBe(1100);
    expect(preFeedbackSnapshot.promptCache.source).toBe("actual");

    expect(preFeedbackSnapshot.diffCompaction.evaluations).toBe(1);
    expect(preFeedbackSnapshot.diffCompaction.compactionsTriggered).toBe(1);
    expect(preFeedbackSnapshot.diffCompaction.tokensSavedEstimate).toBeGreaterThan(0);

    expect(preFeedbackSnapshot.loopBreaker.evaluations).toBe(3);
    expect(preFeedbackSnapshot.loopBreaker.loopsCaught).toBeGreaterThanOrEqual(1);

    expect(preFeedbackSnapshot.router.total).toBe(2);
    expect(preFeedbackSnapshot.router.local).toBe(1);
    expect(preFeedbackSnapshot.router.frontier).toBe(1);
    expect(preFeedbackSnapshot.router.singleAgentCount).toBe(1);
    expect(preFeedbackSnapshot.router.orchestratorWorkerCount).toBe(1);

    expect(preFeedbackSnapshot.verifiers.total).toBe(3);
    expect(preFeedbackSnapshot.verifiers.passed).toBe(1);
    expect(preFeedbackSnapshot.verifiers.blockedSystem0).toBe(1);
    expect(preFeedbackSnapshot.verifiers.skippedMissingTool).toBe(1);

    expect(preFeedbackSnapshot.system1.evaluations).toBe(2);
    expect(preFeedbackSnapshot.system1.fallbacks).toBe(1);
    expect(preFeedbackSnapshot.system1.failSafeOverrides).toBe(1);

    expect(preFeedbackSnapshot.sandbox.evaluations).toBe(2);
    expect(preFeedbackSnapshot.sandbox.sandboxedRuns).toBe(1);
    expect(preFeedbackSnapshot.sandbox.blockedRuns).toBe(1);

    expect(preFeedbackSnapshot.recentTraces.length).toBe(5);
    expect(preFeedbackSnapshot.currency).toBe("MXN");
    expect(preFeedbackSnapshot.traces.formattedTotalCost.startsWith("MX$")).toBe(true);

    const firstTraceId = preFeedbackSnapshot.recentTraces[0]!.traceId;
    const secondTraceId = preFeedbackSnapshot.recentTraces[1]!.traceId;

    await recordTraceFeedback({
      traceId: firstTraceId,
      status: "approved",
      notes: "Confirmed valid",
      traceFilePath,
    });
    await recordTraceFeedback({
      traceId: secondTraceId,
      status: "overridden",
      traceFilePath,
    });
    await runFeedbackCli("add", [
      "--trace-id",
      "tucana-s1-override",
      "--status",
      "corrected_label",
      "--corrected-label",
      "false",
      "--notes",
      "Keep human gate for terraform apply",
      "--feedback-file",
      feedbackFilePath,
      "--trace-file",
      traceFilePath,
      "--json",
    ]);
    expect(process.exitCode).toBeUndefined();

    const traceHashAfter = await sha256File(traceFilePath);
    const traceBytesAfter = await NodeFSP.readFile(traceFilePath, "utf8");
    expect(traceHashAfter).toBe(traceHashBefore);
    expect(traceBytesAfter).toBe(traceBytesBefore);

    const afterFeedbackSnapshot = await readControlTowerSnapshot({
      traceFilePath,
      feedbackFilePath,
      currency: "MXN",
    });
    expect(afterFeedbackSnapshot.feedback.file).toBe(feedbackFilePath);
    expect(afterFeedbackSnapshot.feedback.total).toBe(3);
    expect(afterFeedbackSnapshot.feedback.approved).toBe(1);
    expect(afterFeedbackSnapshot.feedback.overridden).toBe(1);
    expect(afterFeedbackSnapshot.feedback.correctedLabel).toBe(1);
    expect(afterFeedbackSnapshot.feedbackByTraceId[firstTraceId]).toBe("approved");
    expect(afterFeedbackSnapshot.feedbackByTraceId["tucana-s1-override"]).toBe("corrected_label");

    let rejectedAliasing = false;
    try {
      await recordTraceFeedback({
        traceId: "tucana-s1-override",
        status: "approved",
        traceFilePath,
        feedbackFilePath: traceFilePath,
      });
    } catch {
      rejectedAliasing = true;
    }
    expect(rejectedAliasing).toBe(true);

    const validateRes = await execFileAsync("python3", [
      WORKER_SCRIPT,
      "validate",
      "--traces",
      traceFilePath,
      "--feedback",
      feedbackFilePath,
    ]);
    const validateJson = JSON.parse(validateRes.stdout) as {
      ok: boolean;
      trace_count: number;
      feedback_count: number;
      errors: string[];
    };
    expect(validateJson.ok).toBe(true);
    expect(validateJson.errors).toEqual([]);
    expect(validateJson.trace_count).toBe(afterFeedbackSnapshot.traces.total);
    expect(validateJson.feedback_count).toBe(3);

    const summaryRes = await execFileAsync("python3", [
      WORKER_SCRIPT,
      "summary",
      "--traces",
      traceFilePath,
      "--feedback",
      feedbackFilePath,
    ]);
    const summaryJson = JSON.parse(summaryRes.stdout) as {
      ok: boolean;
      trace_count: number;
      feedback_count: number;
      feedback_by_status: Record<string, number>;
    };
    expect(summaryJson.ok).toBe(true);
    expect(summaryJson.trace_count).toBe(afterFeedbackSnapshot.traces.total);
    expect(summaryJson.feedback_count).toBe(3);
    expect(summaryJson.feedback_by_status.approved).toBe(1);
    expect(summaryJson.feedback_by_status.overridden).toBe(1);
    expect(summaryJson.feedback_by_status.corrected_label).toBe(1);
  });

  it("rejects schema-invalid traces and aliased feedback paths in tucana_trace_worker.py", async () => {
    const dir = await makeTempDir();
    const badTraceFile = NodePath.join(dir, "bad-trace.jsonl");
    await NodeFSP.writeFile(
      badTraceFile,
      JSON.stringify({
        schema_version: "0.0.1",
        trace_id: "bad-1",
        timestamp: "not-a-date",
        source: "unknown-app",
        model: "",
        latency_ms: -1,
        cost_usd: 0,
        primitive: "noul",
        schema_name: "bash_command_safety",
        input_state: {},
        prediction: { value: true, probabilities: 1.5 },
        human_feedback: null,
        extra_root_key: true,
      }) + "\n",
      "utf8",
    );

    let failed = false;
    try {
      await execFileAsync("python3", [
        WORKER_SCRIPT,
        "validate",
        "--traces",
        badTraceFile,
        "--feedback",
        badTraceFile,
      ]);
    } catch (error) {
      failed = true;
      const err = error as { code?: number; stdout?: string };
      expect(err.code).toBe(1);
      const parsed = JSON.parse(String(err.stdout ?? "{}")) as {
        ok: boolean;
        errors: string[];
      };
      expect(parsed.ok).toBe(false);
      expect(parsed.errors.length).toBeGreaterThanOrEqual(5);
      expect(parsed.errors.some((msg) => msg.includes("separate"))).toBe(true);
    }
    expect(failed).toBe(true);
  });

  it("persists fail_safe_override metadata from live guardCommand into decision-trace.jsonl for Control Tower", async () => {
    const dir = await makeTempDir();
    const traceFilePath = NodePath.join(dir, "traces", "decision-trace.jsonl");
    const feedbackFilePath = resolveDefaultFeedbackPath(traceFilePath);
    const budgetFilePath = NodePath.join(dir, "budget.json");

    const adversarialFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({ value: true, probability: 0.99, confidence: 0.99 }),
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );

    const result = await guardCommand({
      command: "terraform apply -auto-approve",
      cwd: dir,
      traceFilePath,
      budgetFilePath,
      profile: "balanced",
      system1Config: {
        adapter: "local-openai-compat",
        localOpenAiUrl: "http://127.0.0.1:1234/v1",
        disableSavedConfig: true,
        fetchImpl: adversarialFetch,
      },
    });

    expect(result.verdict).toBe("escalate");
    expect(result.engine).toBe("system1");

    const snapshot = await readControlTowerSnapshot({
      traceFilePath,
      feedbackFilePath,
      currency: "USD",
    });
    expect(snapshot.system1.evaluations).toBe(1);
    expect(snapshot.system1.failSafeOverrides).toBe(1);
  });

  it("aggregates measured source:actual prompt_cache_preservation tokens and shadow API savings into subscriptionShowcase", async () => {
    const dir = await makeTempDir();
    const traceFilePath = NodePath.join(dir, "traces", "decision-trace.jsonl");
    const feedbackFilePath = resolveDefaultFeedbackPath(traceFilePath);

    const claudeCacheTrace: DecisionTraceRecord = {
      schema_version: DECISION_TRACE_SCHEMA_VERSION,
      trace_id: "tucana-cache-actual-1",
      timestamp: "2026-12-13T10:00:00.000Z",
      source: "tucana-code",
      model: "claude-sonnet-4-5",
      model_mode: "api",
      latency_ms: 0.4,
      cost_usd: 0.06,
      primitive: "score",
      schema_name: "prompt_cache_preservation",
      input_state: {
        agent: "claude",
        input_tokens: 110_000,
        cached_tokens: 100_000,
        cache_read_tokens: 100_000,
        uncached_tokens: 10_000,
        output_tokens: 500,
        exact_records: 2,
        shadow_cost_usd: 0.06,
      },
      prediction: {
        value: 0.9091,
        probabilities: { cache_hit: 1, cache_miss: 0, preservation_ratio: 0.9091 },
        confidence: 1,
      },
      human_feedback: null,
      metadata: {
        source: "actual",
        token_source: "actual",
        cache_hit: true,
        cached_tokens: 100_000,
        cache_read_tokens: 100_000,
        uncached_tokens: 10_000,
        shadow_cost_usd: 0.06,
        exact_records: 2,
        tags: ["efficiency", "prompt_cache", "cache_hit", "source:actual", "agent:claude", "model:claude-sonnet-4-5"],
      },
    };

    const agyTokensSavedTrace: DecisionTraceRecord = {
      schema_version: DECISION_TRACE_SCHEMA_VERSION,
      trace_id: "tucana-cache-actual-2",
      timestamp: "2026-12-13T10:01:00.000Z",
      source: "tucana-code",
      model: "gemini-3.5-pro",
      model_mode: "api",
      latency_ms: 0.3,
      cost_usd: 0.02,
      primitive: "score",
      schema_name: "prompt_cache_preservation",
      input_state: {
        agent: "antigravity",
        tokens_saved: 50_000,
        uncached_tokens: 5_000,
      },
      prediction: {
        value: 0.9091,
        probabilities: { cache_hit: 1, cache_miss: 0, preservation_ratio: 0.9091 },
        confidence: 1,
      },
      human_feedback: null,
      metadata: {
        source: "actual",
        cache_hit: true,
        tokens_saved: 50_000,
        uncached_tokens: 5_000,
        tags: ["efficiency", "prompt_cache", "cache_hit", "source:actual", "agent:antigravity"],
      },
    };

    await appendDecisionTraceJsonl(traceFilePath, claudeCacheTrace);
    await appendDecisionTraceJsonl(traceFilePath, agyTokensSavedTrace);

    const actualOnlySnapshot = await readControlTowerSnapshot({
      traceFilePath,
      feedbackFilePath,
      currency: "USD",
    });

    // claude-sonnet-4-5: 100k * (3.0 - 0.3)/1M = $0.27; gemini-3.5-pro: 50k * (2.0 - 0.2)/1M = $0.09 -> $0.36
    expect(actualOnlySnapshot.promptCache.source).toBe("actual");
    expect(actualOnlySnapshot.subscriptionShowcase.hasActualTranscriptTelemetry).toBe(true);
    expect(actualOnlySnapshot.subscriptionShowcase.savingsSource).toBe("actual");
    expect(actualOnlySnapshot.subscriptionShowcase.isEstimated).toBe(false);
    expect(actualOnlySnapshot.subscriptionShowcase.measuredCacheTokensSaved).toBe(150_000);
    expect(actualOnlySnapshot.subscriptionShowcase.measuredCachedTokens).toBe(150_000);
    expect(actualOnlySnapshot.subscriptionShowcase.heuristicTokensSaved).toBe(0);
    expect(actualOnlySnapshot.subscriptionShowcase.totalTokensSaved).toBe(150_000);
    expect(actualOnlySnapshot.subscriptionShowcase.estimatedTokensSaved).toBe(150_000);
    expect(actualOnlySnapshot.subscriptionShowcase.measuredCacheApiValueSavedUsd).toBeCloseTo(0.36, 5);
    expect(actualOnlySnapshot.subscriptionShowcase.totalApiValueSavedUsd).toBeCloseTo(0.36, 5);
    expect(actualOnlySnapshot.subscriptionShowcase.estimatedApiValueSavedUsd).toBeCloseTo(0.36, 5);
    expect(actualOnlySnapshot.subscriptionShowcase.formattedTotalApiValueSaved).toBe("$0.36");
    expect(actualOnlySnapshot.transcriptTelemetry.cacheSavingsUsd).toBeCloseTo(0.36, 5);
    expect(actualOnlySnapshot.transcriptTelemetry.formattedCacheSavings).toBe("$0.36");
    expect(actualOnlySnapshot.recentTraces.every((row) => row.isTelemetryOnly === true)).toBe(true);

    // Add an estimated cache trace (must not inflate measured totals), a blocked shell check, and a loop cut
    const estimatedCacheTrace: DecisionTraceRecord = {
      schema_version: DECISION_TRACE_SCHEMA_VERSION,
      trace_id: "tucana-cache-est-1",
      timestamp: "2026-12-13T10:02:00.000Z",
      source: "tucana-code",
      model: "system0-prompt-cache",
      model_mode: "local",
      latency_ms: 0.1,
      cost_usd: 0,
      primitive: "score",
      schema_name: "prompt_cache_preservation",
      input_state: { cached_tokens: 99_999, uncached_tokens: 1_000 },
      prediction: { value: 0.99, probabilities: { cache_hit: 1 }, confidence: 0.85 },
      human_feedback: null,
      metadata: {
        source: "estimated",
        token_source: "estimated",
        cache_hit: true,
        cached_tokens: 99_999,
        tags: ["efficiency", "prompt_cache", "cache_hit", "source:estimated"],
      },
    };
    const loopTrace: DecisionTraceRecord = {
      schema_version: DECISION_TRACE_SCHEMA_VERSION,
      trace_id: "tucana-loop-1",
      timestamp: "2026-12-13T10:03:00.000Z",
      source: "tucana-code",
      model: "system0-deterministic",
      model_mode: "local",
      latency_ms: 0.2,
      cost_usd: 0,
      primitive: "noul",
      schema_name: "loop_breaker",
      input_state: { action: "reorient", loop_kind: "identical_command_retry" },
      prediction: { value: true, probabilities: { loop: 0.95 }, confidence: 0.95 },
      human_feedback: null,
      metadata: { action: "reorient", tags: ["loop_breaker", "reorient"] },
    };
    await appendDecisionTraceJsonl(traceFilePath, estimatedCacheTrace);
    await appendDecisionTraceJsonl(
      traceFilePath,
      makeBashSafetyTrace("tucana-block-1", {
        command: "rm -rf /",
        engine: "system0",
        verdict: "block",
      }),
    );
    await appendDecisionTraceJsonl(traceFilePath, loopTrace);

    const mixedSnapshot = await readControlTowerSnapshot({
      traceFilePath,
      feedbackFilePath,
      currency: "USD",
    });

    // Heuristic: 1 system0 check (350) + 1 blocked incident (4000) + 1 loop cut (2500) = 6850
    expect(mixedSnapshot.promptCache.source).toBe("mixed");
    expect(mixedSnapshot.subscriptionShowcase.hasActualTranscriptTelemetry).toBe(true);
    expect(mixedSnapshot.subscriptionShowcase.savingsSource).toBe("mixed");
    expect(mixedSnapshot.subscriptionShowcase.isEstimated).toBe(true);
    expect(mixedSnapshot.subscriptionShowcase.measuredCacheTokensSaved).toBe(150_000);
    expect(mixedSnapshot.subscriptionShowcase.heuristicTokensSaved).toBe(6_850);
    expect(mixedSnapshot.subscriptionShowcase.totalTokensSaved).toBe(156_850);
    expect(mixedSnapshot.subscriptionShowcase.estimatedTokensSaved).toBe(156_850);
    expect(mixedSnapshot.subscriptionShowcase.measuredCacheApiValueSavedUsd).toBeCloseTo(0.36, 5);
    expect(mixedSnapshot.subscriptionShowcase.heuristicApiValueSavedUsd).toBeGreaterThan(0);
    expect(mixedSnapshot.subscriptionShowcase.totalApiValueSavedUsd).toBeCloseTo(
      mixedSnapshot.subscriptionShowcase.measuredCacheApiValueSavedUsd +
        mixedSnapshot.subscriptionShowcase.heuristicApiValueSavedUsd,
      5,
    );

    const blockRow = mixedSnapshot.recentTraces.find((row) => row.traceId === "tucana-block-1");
    expect(blockRow?.isTelemetryOnly).toBeUndefined();
    const cacheRow = mixedSnapshot.recentTraces.find((row) => row.traceId === "tucana-cache-actual-1");
    expect(cacheRow?.isTelemetryOnly).toBe(true);
    expect(cacheRow?.verdict).toBe("hit");
  });

  it("reports estimated savingsSource fallback when no actual transcript cache telemetry exists", async () => {
    const dir = await makeTempDir();
    const traceFilePath = NodePath.join(dir, "traces", "decision-trace.jsonl");
    const feedbackFilePath = resolveDefaultFeedbackPath(traceFilePath);

    await appendDecisionTraceJsonl(
      traceFilePath,
      makeBashSafetyTrace("tucana-block-only", {
        command: "rm -rf /",
        engine: "system0",
        verdict: "block",
      }),
    );

    const snapshot = await readControlTowerSnapshot({
      traceFilePath,
      feedbackFilePath,
      currency: "USD",
    });
    expect(snapshot.subscriptionShowcase.hasActualTranscriptTelemetry).toBe(false);
    expect(snapshot.subscriptionShowcase.savingsSource).toBe("estimated");
    expect(snapshot.subscriptionShowcase.isEstimated).toBe(true);
    expect(snapshot.subscriptionShowcase.measuredCacheTokensSaved).toBe(0);
    expect(snapshot.subscriptionShowcase.heuristicTokensSaved).toBe(4_350);
    expect(snapshot.subscriptionShowcase.totalTokensSaved).toBe(4_350);
    expect(snapshot.subscriptionShowcase.totalApiValueSavedUsd).toBeGreaterThan(0);
  });
});
