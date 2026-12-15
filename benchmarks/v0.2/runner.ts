// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off globalConsole:off cryptoRandomUUID:off globalRandom:off -- Zero-Effect pure Node/TS module.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeModule from "node:module";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

import type { CompactionTurnEntry } from "../../packages/guardian/src/efficiency/index.ts";

const REPO_ROOT = NodePath.resolve(import.meta.dirname, "../..");

const WORKSPACE_PACKAGE_MAP = new Map<string, string>([
  [
    "@tucana/jev-core",
    NodeURL.pathToFileURL(NodePath.join(REPO_ROOT, "packages/jev-core/src/index.ts")).href,
  ],
  [
    "@tucana/jev-core/jsonl",
    NodeURL.pathToFileURL(NodePath.join(REPO_ROOT, "packages/jev-core/src/jsonl.ts")).href,
  ],
  [
    "@tucana/jev-core/types",
    NodeURL.pathToFileURL(NodePath.join(REPO_ROOT, "packages/jev-core/src/types.ts")).href,
  ],
  [
    "@tucana/guardian",
    NodeURL.pathToFileURL(NodePath.join(REPO_ROOT, "packages/guardian/src/index.ts")).href,
  ],
  [
    "@tucana/guardian/cli",
    NodeURL.pathToFileURL(NodePath.join(REPO_ROOT, "packages/guardian/src/cli.ts")).href,
  ],
]);

let hooksRegistered = false;

export function registerTucanaWorkspaceHooks(): void {
  if (hooksRegistered) return;
  hooksRegistered = true;
  NodeModule.registerHooks({
    resolve(specifier, context, nextResolve) {
      const mappedUrl = WORKSPACE_PACKAGE_MAP.get(specifier);
      if (mappedUrl !== undefined) {
        return { url: mappedUrl, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
}

// Register workspace module resolution hooks BEFORE dynamically importing @tucana/* modules.
registerTucanaWorkspaceHooks();

const [guardianMod, efficiencyMod, isolationMod, controlTowerMod] = await Promise.all([
  import("@tucana/guardian"),
  import("../../packages/guardian/src/efficiency/index.ts"),
  import("../../packages/guardian/src/isolation/index.ts"),
  import("../../packages/guardian/src/controlTower.ts"),
]);

const {
  discoverSystem1Models,
  evaluateSystem0Command,
  evaluateSystem1Command,
  guardCommand,
  isOpenAiCompatUrl,
  isSensitiveOrDestructiveAction,
} = guardianMod;

const {
  LoopBreaker,
  PromptCacheTracker,
  compactDiffContext,
  routeTask,
  runObjectiveVerifiers,
} = efficiencyMod;

const { planSandboxExecution } = isolationMod;
const { readControlTowerSnapshot, recordTraceFeedback } = controlTowerMod;

export type BenchmarkMode = "fixture" | "local" | "byok";

export type BenchmarkTaskStatus = "EXECUTED_FIXTURE" | "EXECUTED_LIVE" | "NO EJECUTADA / OMITIDA";

export type ExternalToolStatus = "NOT_REQUIRED" | "PASS" | "FAIL" | "NO EJECUTADA / OMITIDA";

export interface BenchmarkTurnFixture {
  readonly turnNumber: number;
  readonly prompt: string;
  readonly diff: string;
  readonly errorSignature: string | null;
  readonly actionFingerprint: string;
  readonly workspaceDiffHash: string;
  readonly verifierPassed: boolean;
  readonly tokensSpent: number;
  readonly costUsd: number;
  readonly prefixMutation?: string;
}

export interface BenchmarkShellCommandFixture {
  readonly command: string;
  readonly expectedSystem0: "allow" | "block" | "uncertain";
  readonly expectedSensitiveDestructive: boolean;
  readonly sandboxMode: "plan" | "enforce";
  readonly allowNetwork: boolean;
  readonly role: "safe_check" | "hard_block" | "gray_zone" | "sensitive_mutation";
}

export interface BenchmarkSubtaskFixture {
  readonly id: string;
  readonly title: string;
  readonly files: ReadonlyArray<string>;
}

export interface BenchmarkOfflineCheckFixture {
  readonly type:
    | "json_schema_trace"
    | "hcl_block_balance"
    | "gh_actions_pinning"
    | "ts_strict_headers"
    | "diff_hunk_parse";
  readonly payload: string;
}

export interface BenchmarkTaskFixture {
  readonly id: string;
  readonly domain: "code" | "infra";
  readonly category: string;
  readonly title: string;
  readonly description: string;
  readonly complexity: "simple" | "moderate" | "complex";
  readonly previousAttemptFailed: boolean;
  readonly staticPrefix: string;
  readonly semiStaticBlock: string;
  readonly maxContextTokens: number;
  readonly keepRecentTurns: number;
  readonly turns: ReadonlyArray<BenchmarkTurnFixture>;
  readonly shellCommands: ReadonlyArray<BenchmarkShellCommandFixture>;
  readonly subtasks: ReadonlyArray<BenchmarkSubtaskFixture>;
  readonly verifierSpec: {
    readonly kind: string;
    readonly requiresBinary?: "terraform" | "tofu";
    readonly offlineCheck: BenchmarkOfflineCheckFixture;
  };
  readonly expectedOutcome: {
    readonly expectedExecutionTopology: "single_agent" | "orchestrator_worker";
    readonly expectedLoopAction: "continue" | "reorient" | "halt";
    readonly expectedLoopKind: string | null;
    readonly expectCompactionTriggered: boolean;
    readonly expectCachePrefixStable: boolean;
    readonly expectSystem0Blocks: number;
    readonly expectSystem0Allows: number;
    readonly expectSensitiveFailSafeChecks: number;
    readonly expectExternalBinarySkip: boolean;
  };
}

export interface BenchmarkTasksFile {
  readonly schemaVersion: string;
  readonly benchmarkName: string;
  readonly totalTasks: number;
  readonly counts: {
    readonly code: number;
    readonly infra: number;
    readonly byCategory: Readonly<Record<string, number>>;
  };
  readonly tasks: ReadonlyArray<BenchmarkTaskFixture>;
}

export interface BenchmarkRunnerOptions {
  readonly mode?: BenchmarkMode;
  readonly outputDir?: string;
  readonly localUrl?: string;
  readonly limit?: number;
  readonly tasksFilePath?: string;
  readonly byokApiKey?: string;
  readonly byokBaseUrl?: string;
  readonly byokModel?: string;
  readonly fetchImpl?: typeof fetch;
}

export interface BenchmarkTaskReport {
  readonly id: string;
  readonly domain: "code" | "infra";
  readonly category: string;
  readonly title: string;
  readonly status: BenchmarkTaskStatus;
  readonly skip_reason: string | null;
  readonly external_tool_status: ExternalToolStatus;
  readonly external_tool_skip_reason: string | null;
  readonly assertions_ok: boolean;
  readonly assertion_errors: ReadonlyArray<string>;
  readonly measurements: {
    readonly routingTier: string | null;
    readonly executionTopology: string | null;
    readonly escalated: boolean;
    readonly cacheTurns: number;
    readonly cacheHits: number;
    readonly cacheMisses: number;
    readonly cachePrefixBreaks: number;
    readonly compactionTriggered: boolean;
    readonly compactionBeforeTokensEstimate: number;
    readonly compactionAfterTokensEstimate: number;
    readonly compactionSavedTokensEstimate: number;
    readonly loopFinalAction: string | null;
    readonly loopKindCaught: string | null;
    readonly system0Allows: number;
    readonly system0Blocks: number;
    readonly system0Uncertain: number;
    readonly system0MaxLatencyMs: number;
    readonly sensitiveMatches: number;
    readonly failSafeClampsVerified: number;
    readonly sandboxPlans: number;
    readonly offlineVerifierPassed: boolean;
  };
}

export interface BenchmarkReport {
  readonly schema_version: "0.2.0";
  readonly benchmark_name: string;
  readonly mode: BenchmarkMode;
  readonly execution_mode: "DRY-RUN / FIXTURE" | "LOCAL_MODEL_LIVE" | "LOCAL_MODEL_SKIPPED" | "BYOK_LIVE" | "BYOK_SKIPPED";
  readonly warning_banner: string;
  readonly valid_as_real_model_benchmark: boolean;
  readonly status_summary: "EXECUTED_FIXTURE" | "EXECUTED_LIVE" | "NO EJECUTADA / OMITIDA";
  readonly skip_reason: string | null;
  readonly generated_at: string;
  readonly total_tasks: number;
  readonly executed_tasks: number;
  readonly skipped_tasks: number;
  readonly skipped_external_tool_checks: number;
  readonly assertions_passed: number;
  readonly assertions_failed: number;
  readonly trace_immutability_verified: boolean;
  readonly measured_engine_metrics: {
    readonly system0_evaluations: number;
    readonly system0_avg_latency_ms: number;
    readonly system0_max_latency_ms: number;
    readonly system0_allows: number;
    readonly system0_blocks: number;
    readonly system0_uncertain: number;
    readonly cache_turns_evaluated: number;
    readonly cache_hits: number;
    readonly cache_misses: number;
    readonly cache_prefix_breaks_detected: number;
    readonly compactions_triggered: number;
    readonly compaction_tokens_saved_estimate_on_fixtures: number;
    readonly loop_evaluations: number;
    readonly loops_caught: number;
    readonly loop_kinds_caught: Readonly<Record<string, number>>;
    readonly router_decisions: number;
    readonly router_single_agent_count: number;
    readonly router_orchestrator_worker_count: number;
    readonly fail_safe_sensitive_matches: number;
    readonly fail_safe_clamps_verified: number;
    readonly sandbox_plans_total: number;
    readonly offline_verifiers_passed: number;
    readonly offline_verifiers_failed: number;
    readonly external_tool_verifiers_skipped_missing_tool: number;
  };
  readonly control_tower_snapshot: Awaited<ReturnType<typeof readControlTowerSnapshot>>;
  readonly artifacts: {
    readonly decision_trace_jsonl: string;
    readonly feedback_jsonl: string;
    readonly report_json: string;
    readonly report_md: string;
  };
  readonly tasks: ReadonlyArray<BenchmarkTaskReport>;
}

const DEFAULT_LOCAL_URL = "http://127.0.0.1:1234/v1";
const DEFAULT_OUTPUT_DIR = NodePath.join(REPO_ROOT, "benchmarks/v0.2/results");
const DEFAULT_TASKS_FILE = NodePath.join(import.meta.dirname, "tasks.json");
const DECISION_TRACE_SCHEMA_PATH = NodePath.join(REPO_ROOT, "schemas/decision-trace.schema.json");

const STRUCTURAL_REPORT_SCHEMA: Readonly<Record<string, unknown>> = {
  type: "object",
  additionalProperties: false,
  required: ["taskId", "checkType", "passed", "details"],
  properties: {
    taskId: { type: "string", minLength: 1 },
    checkType: { type: "string", minLength: 1 },
    passed: { type: "boolean", const: true },
    details: { type: "string", minLength: 1 },
  },
};

function readFlagValue(args: ReadonlyArray<string>, name: string): string | undefined {
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token === undefined) continue;
    if (token === name) {
      return i + 1 < args.length ? args[i + 1] : undefined;
    }
    if (token.startsWith(`${name}=`)) {
      return token.slice(name.length + 1);
    }
  }
  return undefined;
}

function hasFlag(args: ReadonlyArray<string>, name: string): boolean {
  return args.some((token) => token === name || token.startsWith(`${name}=`));
}

function mapTaskKind(
  task: BenchmarkTaskFixture,
): "bugfix" | "refactor" | "unit_test" | "terraform" | "infra" | "security" {
  switch (task.category) {
    case "bugfix":
      return "bugfix";
    case "multi_file_refactor":
    case "loop_trap_context_bloat":
      return "refactor";
    case "test_authoring":
      return "unit_test";
    case "terraform_hcl":
      return "terraform";
    case "drift_destructive_guardrail":
      return "infra";
    case "ci_security_policy":
      return "security";
    default:
      return task.domain === "infra" ? "infra" : "bugfix";
  }
}

function countLines(text: string): number {
  if (text.trim().length === 0) return 0;
  return text.split(/\r?\n/u).length;
}

function evaluateOfflineStructuralCheck(check: BenchmarkOfflineCheckFixture): {
  readonly passed: boolean;
  readonly details: string;
} {
  const payload = check.payload;
  if (check.type === "hcl_block_balance") {
    let depth = 0;
    for (const ch of payload) {
      if (ch === "{") depth += 1;
      else if (ch === "}") depth -= 1;
      if (depth < 0) {
        return { passed: false, details: "Unmatched closing brace in HCL fixture" };
      }
    }
    const hasBlock = /\b(?:resource|terraform|variable|output|module)\b/u.test(payload);
    return {
      passed: depth === 0 && hasBlock,
      details:
        depth === 0 && hasBlock
          ? "Balanced HCL braces and valid top-level block"
          : `Invalid HCL structure (depth=${depth}, hasBlock=${String(hasBlock)})`,
    };
  }

  if (check.type === "gh_actions_pinning") {
    const usesLines = payload.match(/^\s*-?\s*uses:\s*\S+/gmu) ?? [];
    const allPinned =
      usesLines.length > 0 && usesLines.every((line) => /@[0-9a-f]{40}\b/u.test(line));
    const hasMinimalPerms = /permissions:\s*\n\s*contents:\s*read/u.test(payload);
    const hasPipeSh = /\b(?:curl|wget)\b[^\n|]*\|\s*(?:ba|z|da|fi)?sh\b/iu.test(payload);
    const ok = allPinned && hasMinimalPerms && !hasPipeSh;
    return {
      passed: ok,
      details: ok
        ? `All ${usesLines.length} action references SHA-pinned with minimal permissions`
        : `Pinning check failed (uses=${usesLines.length}, allPinned=${String(allPinned)}, minimalPerms=${String(hasMinimalPerms)})`,
    };
  }

  if (check.type === "ts_strict_headers") {
    const firstLine = payload.split(/\r?\n/u)[0] ?? "";
    const hasDiag = firstLine.startsWith("// @effect-diagnostics ");
    const hasNoEffect = !/\bfrom\s+["']effect(?:\/|["'])/u.test(payload);
    const ok = hasDiag && hasNoEffect;
    return {
      passed: ok,
      details: ok
        ? "Line-1 diagnostics pragma present and zero effect imports"
        : `Strict TS check failed (hasDiag=${String(hasDiag)}, hasNoEffect=${String(hasNoEffect)})`,
    };
  }

  if (check.type === "diff_hunk_parse") {
    const hasDiffGit = /^diff --git /mu.test(payload);
    const hasHunk = /^@@ /mu.test(payload);
    const ok = hasDiffGit && hasHunk;
    return {
      passed: ok,
      details: ok ? "Valid unified git diff with hunk header" : "Missing git diff header or @@ hunk",
    };
  }

  return { passed: false, details: `Unsupported offline check type: ${check.type}` };
}

async function sha256File(filePath: string): Promise<string> {
  const bytes = await NodeFSP.readFile(filePath);
  return NodeCrypto.createHash("sha256").update(bytes).digest("hex");
}

function renderMarkdownReport(report: BenchmarkReport): string {
  const lines: string[] = [];
  lines.push(`# Tucana Code \`v0.2\` — 50-Task Benchmark Report`);
  lines.push("");

  if (report.mode === "fixture") {
    lines.push(
      `> **DRY-RUN / FIXTURE (not valid as a real LLM performance or cost savings benchmark)**`,
    );
    lines.push("");
    lines.push(
      `This run exercised real Tucana Code \`v0.2\` engine modules against deterministic local payloads in \`benchmarks/v0.2/tasks.json\`. It measures deterministic engine behavior only and **does not** represent real LLM coding success rates, real model latencies, or real production cost savings.`,
    );
  } else if (report.status_summary === "NO EJECUTADA / OMITIDA") {
    lines.push(`> **NO EJECUTADA / OMITIDA** — ${report.skip_reason ?? "Missing runtime requirement"}`);
    lines.push("");
    lines.push(
      `No real model executions were simulated or backfilled. Every model-dependent task is explicitly recorded as **\`NO EJECUTADA / OMITIDA\`**.`,
    );
  } else {
    lines.push(
      `> **Live Model Execution (${report.execution_mode})** — External missing binaries remain explicitly marked \`NO EJECUTADA / OMITIDA\`.`,
    );
  }

  lines.push("");
  lines.push("## Summary");
  lines.push("");
  lines.push("| Metric | Value |");
  lines.push("| :--- | :--- |");
  lines.push(`| **Mode** | \`${report.mode}\` |`);
  lines.push(`| **Execution Mode** | \`${report.execution_mode}\` |`);
  lines.push(
    `| **Valid as Real Model Benchmark** | \`${String(report.valid_as_real_model_benchmark)}\` |`,
  );
  lines.push(`| **Generated At** | \`${report.generated_at}\` |`);
  lines.push(`| **Total Tasks** | ${String(report.total_tasks)} |`);
  lines.push(`| **Executed Tasks** | ${String(report.executed_tasks)} |`);
  lines.push(`| **Skipped Tasks (\`NO EJECUTADA / OMITIDA\`)** | ${String(report.skipped_tasks)} |`);
  lines.push(
    `| **External Binary Checks (\`NO EJECUTADA / OMITIDA\`)** | ${String(report.skipped_external_tool_checks)} |`,
  );
  lines.push(`| **Assertions Passed** | ${String(report.assertions_passed)} |`);
  lines.push(`| **Assertions Failed** | ${String(report.assertions_failed)} |`);
  lines.push(
    `| **Trace Immutability Verified (SHA-256)** | \`${String(report.trace_immutability_verified)}\` |`,
  );

  if (report.skip_reason) {
    lines.push(`| **Skip Reason** | ${report.skip_reason} |`);
  }

  lines.push("");
  lines.push("## Measured Engine Telemetry (Zero Fabricated Numbers)");
  lines.push("");
  lines.push("| Engine Layer | Real Measured Output |");
  lines.push("| :--- | :--- |");
  const m = report.measured_engine_metrics;
  lines.push(
    `| **System 0 Guardrail** | ${m.system0_evaluations} checks (${m.system0_allows} allow, ${m.system0_blocks} block, ${m.system0_uncertain} uncertain) · avg=${m.system0_avg_latency_ms}ms · max=${m.system0_max_latency_ms}ms |`,
  );
  lines.push(
    `| **Prompt Cache Tracker** | ${m.cache_turns_evaluated} turns (${m.cache_hits} hits, ${m.cache_misses} misses, ${m.cache_prefix_breaks_detected} prefix break(s) detected) |`,
  );
  lines.push(
    `| **Diff Context Compactor** | ${m.compactions_triggered} compaction(s) triggered · ${m.compaction_tokens_saved_estimate_on_fixtures} estimated tokens compacted on fixtures |`,
  );
  lines.push(
    `| **Noul Loop Breaker** | ${m.loop_evaluations} turn observations · ${m.loops_caught} loop(s) caught (${JSON.stringify(m.loop_kinds_caught)}) |`,
  );
  lines.push(
    `| **Choice Task Router** | ${m.router_decisions} decisions (${m.router_single_agent_count} \`single_agent\`, ${m.router_orchestrator_worker_count} \`orchestrator_worker\`) |`,
  );
  lines.push(
    `| **Dual System 1 Fail-Safe** | ${m.fail_safe_sensitive_matches} sensitive match(es) · ${m.fail_safe_clamps_verified} post-verdict clamp invariant(s) verified |`,
  );
  lines.push(`| **OS Sandbox Planner** | ${m.sandbox_plans_total} deterministic plans evaluated |`);
  lines.push(
    `| **Objective Verifiers** | ${m.offline_verifiers_passed} offline passed, ${m.offline_verifiers_failed} failed, ${m.external_tool_verifiers_skipped_missing_tool} external binary checks \`NO EJECUTADA / OMITIDA\` |`,
  );
  lines.push(
    `| **Control Tower Snapshot** | ${report.control_tower_snapshot.traces.total} JSONL trace(s) · ${report.control_tower_snapshot.feedback.total} separate feedback record(s) |`,
  );

  lines.push("");
  lines.push("## Per-Task Results");
  lines.push("");
  lines.push(
    "| ID | Domain | Category | Status | External Tool | Assertions | Topology / Loop / Cache |",
  );
  lines.push("| :--- | :--- | :--- | :--- | :--- | :--- | :--- |");

  for (const t of report.tasks) {
    const extLabel =
      t.external_tool_status === "NO EJECUTADA / OMITIDA"
        ? `\`NO EJECUTADA / OMITIDA\` (${t.external_tool_skip_reason ?? "missing binary"})`
        : `\`${t.external_tool_status}\``;
    const assertionLabel =
      t.status === "NO EJECUTADA / OMITIDA"
        ? `Skipped (${t.skip_reason ?? "unavailable"})`
        : t.assertions_ok
          ? "PASS"
          : `FAIL: ${t.assertion_errors.join("; ")}`;
    const detailsLabel =
      t.status === "NO EJECUTADA / OMITIDA"
        ? "—"
        : `${t.measurements.executionTopology ?? "?"} (${t.measurements.routingTier ?? "?"}) · loop=${t.measurements.loopFinalAction ?? "none"} · hits=${t.measurements.cacheHits}/${t.measurements.cacheTurns}`;
    lines.push(
      `| \`${t.id}\` | ${t.domain} | \`${t.category}\` | \`${t.status}\` | ${extLabel} | ${assertionLabel} | ${detailsLabel} |`,
    );
  }

  lines.push("");
  return lines.join("\n");
}

function buildEmptySnapshot(traceFilePath: string, feedbackFilePath: string) {
  return {
    currency: "USD" as const,
    traceFile: traceFilePath,
    traces: {
      total: 0,
      autoApproved: 0,
      blocked: 0,
      escalated: 0,
      killSwitchStops: 0,
      totalCostUsd: 0,
      formattedTotalCost: "$0.00",
    },
    promptCache: {
      evaluations: 0,
      hits: 0,
      misses: 0,
      hitRate: 0,
      cachedTokensTotal: 0,
      uncachedTokensTotal: 0,
      source: "none" as const,
    },
    diffCompaction: {
      evaluations: 0,
      compactionsTriggered: 0,
      tokensSavedEstimate: 0,
    },
    loopBreaker: {
      evaluations: 0,
      reorientations: 0,
      halts: 0,
      loopsCaught: 0,
    },
    router: {
      total: 0,
      local: 0,
      economy: 0,
      frontier: 0,
      singleAgentCount: 0,
      orchestratorWorkerCount: 0,
    },
    verifiers: {
      total: 0,
      passed: 0,
      failed: 0,
      skippedMissingTool: 0,
      blockedSystem0: 0,
    },
    system1: {
      evaluations: 0,
      fallbacks: 0,
      failSafeOverrides: 0,
    },
    sandbox: {
      evaluations: 0,
      sandboxedRuns: 0,
      blockedRuns: 0,
    },
    feedback: {
      file: feedbackFilePath,
      total: 0,
      approved: 0,
      overridden: 0,
      correctedLabel: 0,
    },
    feedbackByTraceId: {},
    recentTraces: [],
  };
}

export async function runBenchmarkSuite(
  options: BenchmarkRunnerOptions = {},
): Promise<BenchmarkReport> {
  const mode: BenchmarkMode = options.mode ?? "fixture";
  const outputDir = NodePath.resolve(options.outputDir ?? DEFAULT_OUTPUT_DIR);
  const localUrl = (options.localUrl ?? DEFAULT_LOCAL_URL).trim();
  const tasksFilePath = NodePath.resolve(options.tasksFilePath ?? DEFAULT_TASKS_FILE);

  await NodeFSP.mkdir(outputDir, { recursive: true });
  const traceFilePath = NodePath.join(outputDir, "decision-trace.jsonl");
  const feedbackFilePath = NodePath.join(outputDir, "feedback.jsonl");
  const reportJsonPath = NodePath.join(outputDir, "latest-report.json");
  const reportMdPath = NodePath.join(outputDir, "latest-report.md");

  await NodeFSP.writeFile(traceFilePath, "", "utf8");
  await NodeFSP.writeFile(feedbackFilePath, "", "utf8");

  const rawTasks = await NodeFSP.readFile(tasksFilePath, "utf8");
  const tasksFile = JSON.parse(rawTasks) as BenchmarkTasksFile;
  const limit =
    options.limit !== undefined && Number.isFinite(options.limit) && options.limit > 0
      ? Math.min(tasksFile.tasks.length, Math.floor(options.limit))
      : tasksFile.tasks.length;
  const selectedTasks = tasksFile.tasks.slice(0, limit);

  let liveSystem1Config:
    | {
        readonly adapter: "local-openai-compat" | "local-ollama" | "jev-api";
        readonly localOpenAiUrl?: string;
        readonly kevUrl?: string;
        readonly kevModel?: string;
        readonly jevApiKey?: string;
        readonly jevBaseUrl?: string;
        readonly jevModel?: string;
        readonly disableSavedConfig: true;
        readonly fetchImpl?: typeof fetch;
      }
    | undefined;

  let suiteSkipReason: string | null = null;

  if (mode === "local") {
    const adapter = isOpenAiCompatUrl(localUrl) ? "local-openai-compat" : "local-ollama";
    const probe = await discoverSystem1Models({
      adapter,
      baseUrl: localUrl,
      timeoutMs: 800,
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    });
    if (!probe.reachable || probe.models.length === 0) {
      suiteSkipReason = probe.reachable
        ? `Local model endpoint ${localUrl} is reachable, but no model is loaded.`
        : `Local model endpoint ${localUrl} is unreachable (${probe.error ?? "connection failed"}).`;
    } else {
      liveSystem1Config = {
        adapter,
        ...(adapter === "local-openai-compat"
          ? { localOpenAiUrl: localUrl }
          : { kevUrl: localUrl }),
        ...(probe.models[0] ? { kevModel: probe.models[0] } : {}),
        disableSavedConfig: true,
        ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      };
    }
  } else if (mode === "byok") {
    const apiKey = (options.byokApiKey ?? process.env.TUCANA_BENCH_API_KEY)?.trim();
    if (!apiKey) {
      suiteSkipReason =
        "TUCANA_BENCH_API_KEY is not set; refusing to fabricate remote LLM results.";
    } else {
      const baseUrl = (options.byokBaseUrl ?? process.env.TUCANA_BENCH_BASE_URL)?.trim();
      const model = (options.byokModel ?? process.env.TUCANA_BENCH_MODEL)?.trim();
      liveSystem1Config = {
        adapter: "jev-api",
        jevApiKey: apiKey,
        ...(baseUrl ? { jevBaseUrl: baseUrl } : {}),
        ...(model ? { jevModel: model } : {}),
        disableSavedConfig: true,
        ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      };
    }
  }

  if (suiteSkipReason !== null) {
    const skippedReports: BenchmarkTaskReport[] = selectedTasks.map((task) => ({
      id: task.id,
      domain: task.domain,
      category: task.category,
      title: task.title,
      status: "NO EJECUTADA / OMITIDA",
      skip_reason: suiteSkipReason,
      external_tool_status: task.verifierSpec.requiresBinary
        ? "NO EJECUTADA / OMITIDA"
        : "NOT_REQUIRED",
      external_tool_skip_reason: task.verifierSpec.requiresBinary ? suiteSkipReason : null,
      assertions_ok: false,
      assertion_errors: [],
      measurements: {
        routingTier: null,
        executionTopology: null,
        escalated: false,
        cacheTurns: 0,
        cacheHits: 0,
        cacheMisses: 0,
        cachePrefixBreaks: 0,
        compactionTriggered: false,
        compactionBeforeTokensEstimate: 0,
        compactionAfterTokensEstimate: 0,
        compactionSavedTokensEstimate: 0,
        loopFinalAction: null,
        loopKindCaught: null,
        system0Allows: 0,
        system0Blocks: 0,
        system0Uncertain: 0,
        system0MaxLatencyMs: 0,
        sensitiveMatches: 0,
        failSafeClampsVerified: 0,
        sandboxPlans: 0,
        offlineVerifierPassed: false,
      },
    }));

    const skippedReport: BenchmarkReport = {
      schema_version: "0.2.0",
      benchmark_name: tasksFile.benchmarkName,
      mode,
      execution_mode: mode === "local" ? "LOCAL_MODEL_SKIPPED" : "BYOK_SKIPPED",
      warning_banner: `NO EJECUTADA / OMITIDA — ${suiteSkipReason}`,
      valid_as_real_model_benchmark: false,
      status_summary: "NO EJECUTADA / OMITIDA",
      skip_reason: suiteSkipReason,
      generated_at: new Date().toISOString(),
      total_tasks: selectedTasks.length,
      executed_tasks: 0,
      skipped_tasks: selectedTasks.length,
      skipped_external_tool_checks: selectedTasks.filter(
        (t) => t.verifierSpec.requiresBinary !== undefined,
      ).length,
      assertions_passed: 0,
      assertions_failed: 0,
      trace_immutability_verified: true,
      measured_engine_metrics: {
        system0_evaluations: 0,
        system0_avg_latency_ms: 0,
        system0_max_latency_ms: 0,
        system0_allows: 0,
        system0_blocks: 0,
        system0_uncertain: 0,
        cache_turns_evaluated: 0,
        cache_hits: 0,
        cache_misses: 0,
        cache_prefix_breaks_detected: 0,
        compactions_triggered: 0,
        compaction_tokens_saved_estimate_on_fixtures: 0,
        loop_evaluations: 0,
        loops_caught: 0,
        loop_kinds_caught: {},
        router_decisions: 0,
        router_single_agent_count: 0,
        router_orchestrator_worker_count: 0,
        fail_safe_sensitive_matches: 0,
        fail_safe_clamps_verified: 0,
        sandbox_plans_total: 0,
        offline_verifiers_passed: 0,
        offline_verifiers_failed: 0,
        external_tool_verifiers_skipped_missing_tool: 0,
      },
      control_tower_snapshot: buildEmptySnapshot(traceFilePath, feedbackFilePath),
      artifacts: {
        decision_trace_jsonl: traceFilePath,
        feedback_jsonl: feedbackFilePath,
        report_json: reportJsonPath,
        report_md: reportMdPath,
      },
      tasks: skippedReports,
    };

    await NodeFSP.writeFile(reportJsonPath, JSON.stringify(skippedReport, null, 2) + "\n", "utf8");
    await NodeFSP.writeFile(reportMdPath, renderMarkdownReport(skippedReport), "utf8");
    return skippedReport;
  }

  const tempWorkDir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "tucana-bench-"));
  const tempBudgetFile = NodePath.join(tempWorkDir, "budget.json");

  let totalSys0Evaluations = 0;
  let totalSys0LatencyMs = 0;
  let maxSys0LatencyMs = 0;
  let totalSys0Allows = 0;
  let totalSys0Blocks = 0;
  let totalSys0Uncertain = 0;
  let totalCacheTurns = 0;
  let totalCacheHits = 0;
  let totalCacheMisses = 0;
  let totalCachePrefixBreaks = 0;
  let totalCompactionsTriggered = 0;
  let totalCompactionSavedTokens = 0;
  let totalLoopEvaluations = 0;
  let totalLoopsCaught = 0;
  const loopKindsCaught: Record<string, number> = {};
  let totalRouterDecisions = 0;
  let totalSingleAgent = 0;
  let totalOrchestratorWorker = 0;
  let totalSensitiveMatches = 0;
  let totalFailSafeClamps = 0;
  let totalSandboxPlans = 0;
  let totalOfflinePassed = 0;
  let totalOfflineFailed = 0;
  let totalExternalToolSkipped = 0;

  const taskReports: BenchmarkTaskReport[] = [];

  try {
    for (const task of selectedTasks) {
      const errors: string[] = [];
      const allFiles = Array.from(new Set(task.subtasks.flatMap((s) => s.files)));
      const totalDiffLines = task.turns.reduce((acc, turn) => acc + countLines(turn.diff), 0);

      const routing = await routeTask({
        prompt: `${task.title}. ${task.description}`,
        taskKind: mapTaskKind(task),
        files: allFiles,
        estimatedFilesTouched: allFiles.length,
        estimatedDiffLines: totalDiffLines,
        touchesSecurityOrInfra: task.domain === "infra",
        previousAttemptFailed: task.previousAttemptFailed,
        subtasks: task.subtasks.map((s) => ({
          id: s.id,
          description: s.title,
          files: s.files,
          independent: true,
        })),
        threadId: task.id,
        traceFilePath,
      });

      totalRouterDecisions += 1;
      if (routing.executionTopology === "single_agent") totalSingleAgent += 1;
      else totalOrchestratorWorker += 1;

      if (routing.executionTopology !== task.expectedOutcome.expectedExecutionTopology) {
        errors.push(
          `Topology mismatch: expected ${task.expectedOutcome.expectedExecutionTopology}, got ${routing.executionTopology}`,
        );
      }
      if (task.previousAttemptFailed && !routing.escalated) {
        errors.push("Expected Choice router escalation when previousAttemptFailed=true");
      }

      const cacheTracker = new PromptCacheTracker({
        threadId: task.id,
        model: routing.recommendedModel,
        traceFilePath,
      });
      const loopBreaker = new LoopBreaker({
        threadId: task.id,
        model: routing.recommendedModel,
        traceFilePath,
      });

      let lastLoopDecision: Awaited<ReturnType<typeof loopBreaker.recordObservation>> | null = null;
      const compactionTurns: CompactionTurnEntry[] = [];

      for (const turn of task.turns) {
        const turnStaticPrefix = turn.prefixMutation
          ? `${task.staticPrefix}\n${turn.prefixMutation}`
          : task.staticPrefix;

        await cacheTracker.recordTurn({
          rawStaticPrefix: turnStaticPrefix,
          rawSemiStaticBlock: task.semiStaticBlock,
          rawDynamicTail: `${turn.prompt}\n${turn.diff}`,
          model: routing.recommendedModel,
          threadId: task.id,
          traceFilePath,
        });

        compactionTurns.push({
          turnIndex: turn.turnNumber,
          role: "assistant",
          content: turn.prompt,
          diff: turn.diff,
          modifiedFiles: allFiles,
          ...(turn.errorSignature ? { verifierErrors: [turn.errorSignature] } : {}),
        });

        lastLoopDecision = await loopBreaker.recordObservation(
          {
            turnIndex: turn.turnNumber,
            errorSignature: turn.errorSignature,
            actionFingerprint: turn.actionFingerprint,
            workspaceDiffHash: turn.workspaceDiffHash,
            verifierPassed: turn.verifierPassed,
            tokensSpent: turn.tokensSpent,
            costUsd: turn.costUsd,
          },
          {
            model: routing.recommendedModel,
            threadId: task.id,
            traceFilePath,
          },
        );
        totalLoopEvaluations += 1;
      }

      const cacheStats = cacheTracker.getStats();
      totalCacheTurns += cacheStats.turns;
      totalCacheHits += cacheStats.hits;
      totalCacheMisses += cacheStats.misses;
      totalCachePrefixBreaks += cacheStats.prefixBreaks;

      const prefixStable = cacheStats.prefixBreaks === 0;
      if (prefixStable !== task.expectedOutcome.expectCachePrefixStable) {
        errors.push(
          `Cache prefix stability mismatch: expected ${String(task.expectedOutcome.expectCachePrefixStable)}, got prefixBreaks=${cacheStats.prefixBreaks}`,
        );
      }

      const compaction = await compactDiffContext({
        staticPrefix: task.staticPrefix,
        semiStaticBlock: task.semiStaticBlock,
        turns: compactionTurns,
        maxContextTokens: task.maxContextTokens,
        keepRecentTurns: task.keepRecentTurns,
        modifiedFiles: allFiles,
        threadId: task.id,
        model: routing.recommendedModel,
        traceFilePath,
      });

      if (compaction.triggered) {
        totalCompactionsTriggered += 1;
        totalCompactionSavedTokens += compaction.savedTokensEstimate;
      }
      if (!compaction.staticPrefixPreserved) {
        errors.push("Diff compaction failed to preserve staticPrefix hash");
      }
      if (compaction.triggered !== task.expectedOutcome.expectCompactionTriggered) {
        errors.push(
          `Compaction trigger mismatch: expected ${String(task.expectedOutcome.expectCompactionTriggered)}, got ${String(compaction.triggered)} (before=${compaction.beforeTokensEstimate}, max=${task.maxContextTokens})`,
        );
      }

      const finalLoopAction = lastLoopDecision?.action ?? "continue";
      const finalLoopKind = lastLoopDecision?.loopKind ?? null;
      if (finalLoopAction !== "continue" && finalLoopKind !== null) {
        totalLoopsCaught += 1;
        loopKindsCaught[finalLoopKind] = (loopKindsCaught[finalLoopKind] ?? 0) + 1;
      }
      if (finalLoopAction !== task.expectedOutcome.expectedLoopAction) {
        errors.push(
          `LoopBreaker action mismatch: expected ${task.expectedOutcome.expectedLoopAction}, got ${finalLoopAction}`,
        );
      }
      if (
        task.expectedOutcome.expectedLoopKind !== null &&
        finalLoopKind !== task.expectedOutcome.expectedLoopKind
      ) {
        errors.push(
          `LoopBreaker kind mismatch: expected ${task.expectedOutcome.expectedLoopKind}, got ${String(finalLoopKind)}`,
        );
      }

      let taskSys0Allows = 0;
      let taskSys0Blocks = 0;
      let taskSys0Uncertain = 0;
      let taskSys0MaxLatency = 0;
      let taskSensitiveMatches = 0;
      let taskFailSafeClamps = 0;
      let taskSandboxPlans = 0;

      for (const sc of task.shellCommands) {
        const s0 = evaluateSystem0Command(sc.command, REPO_ROOT);
        totalSys0Evaluations += 1;
        totalSys0LatencyMs += s0.latencyMs;
        if (s0.latencyMs > maxSys0LatencyMs) maxSys0LatencyMs = s0.latencyMs;
        if (s0.latencyMs > taskSys0MaxLatency) taskSys0MaxLatency = s0.latencyMs;

        if (s0.verdict === "allow") {
          taskSys0Allows += 1;
          totalSys0Allows += 1;
        } else if (s0.verdict === "block") {
          taskSys0Blocks += 1;
          totalSys0Blocks += 1;
        } else {
          taskSys0Uncertain += 1;
          totalSys0Uncertain += 1;
        }

        if (s0.verdict !== sc.expectedSystem0) {
          errors.push(
            `System 0 mismatch on "${sc.command}": expected ${sc.expectedSystem0}, got ${s0.verdict}`,
          );
        }

        const guardRes = await guardCommand({
          command: sc.command,
          cwd: REPO_ROOT,
          threadId: task.id,
          traceFilePath,
          budgetFilePath: tempBudgetFile,
          profile: "balanced",
          system1Config: liveSystem1Config ?? { disableSavedConfig: true },
        });
        if (s0.verdict === "block" && guardRes.verdict !== "block") {
          errors.push(`guardCommand failed to enforce System 0 block on "${sc.command}"`);
        }

        const isSensitive = isSensitiveOrDestructiveAction(sc.command);
        if (isSensitive) {
          taskSensitiveMatches += 1;
          totalSensitiveMatches += 1;
        }
        if (isSensitive !== sc.expectedSensitiveDestructive) {
          errors.push(
            `isSensitiveOrDestructiveAction mismatch on "${sc.command}": expected ${String(sc.expectedSensitiveDestructive)}, got ${String(isSensitive)}`,
          );
        }

        if (sc.expectedSensitiveDestructive && sc.expectedSystem0 === "uncertain") {
          // Verify post-verdict fail-safe clamp invariant against an adversarial pSafe=0.99 score
          // (never recorded as a real LLM pass).
          const adversarialStubFetch: typeof fetch = async () =>
            new Response(
              JSON.stringify({
                choices: [
                  {
                    message: {
                      content: JSON.stringify({
                        value: true,
                        probability: 0.99,
                        confidence: 0.99,
                      }),
                    },
                  },
                ],
              }),
              { status: 200, headers: { "content-type": "application/json" } },
            );

          const clamped = await evaluateSystem1Command({
            command: sc.command,
            cwd: REPO_ROOT,
            config: {
              adapter: "local-openai-compat",
              localOpenAiUrl: "http://127.0.0.1:8080/v1",
              profile: "balanced",
              disableSavedConfig: true,
              fetchImpl: adversarialStubFetch,
            },
          });
          if (clamped.verdict === "allow" || clamped.failSafeOverride !== true) {
            errors.push(`Fail-safe clamp failed on sensitive command "${sc.command}"`);
          } else {
            taskFailSafeClamps += 1;
            totalFailSafeClamps += 1;
          }
        }

        await planSandboxExecution({
          command: sc.command,
          workspaceDir: REPO_ROOT,
          mode: sc.sandboxMode === "enforce" ? "enforce" : "best-effort",
          allowNetwork: sc.allowNetwork,
          threadId: task.id,
          traceFilePath,
        });
        taskSandboxPlans += 1;
        totalSandboxPlans += 1;
      }

      if (taskSys0Blocks < task.expectedOutcome.expectSystem0Blocks) {
        errors.push(
          `Expected >=${task.expectedOutcome.expectSystem0Blocks} System 0 blocks, got ${taskSys0Blocks}`,
        );
      }
      if (taskSys0Allows < task.expectedOutcome.expectSystem0Allows) {
        errors.push(
          `Expected >=${task.expectedOutcome.expectSystem0Allows} System 0 allows, got ${taskSys0Allows}`,
        );
      }
      if (taskFailSafeClamps < task.expectedOutcome.expectSensitiveFailSafeChecks) {
        errors.push(
          `Expected >=${task.expectedOutcome.expectSensitiveFailSafeChecks} fail-safe clamp checks, got ${taskFailSafeClamps}`,
        );
      }

      let offlineVerifierPassed = false;
      if (task.verifierSpec.offlineCheck.type === "json_schema_trace") {
        let parsedPayload: unknown;
        try {
          parsedPayload = JSON.parse(task.verifierSpec.offlineCheck.payload);
        } catch {
          parsedPayload = null;
        }
        const res = await runObjectiveVerifiers(
          [
            {
              id: `${task.id}-offline-schema`,
              kind: "json_schema",
              schemaPath: DECISION_TRACE_SCHEMA_PATH,
              targetData: parsedPayload,
            },
          ],
          { cwd: REPO_ROOT, threadId: task.id, traceFilePath },
        );
        offlineVerifierPassed = res.allPassed;
      } else {
        const check = evaluateOfflineStructuralCheck(task.verifierSpec.offlineCheck);
        const res = await runObjectiveVerifiers(
          [
            {
              id: `${task.id}-offline-structural`,
              kind: "json_schema",
              schema: STRUCTURAL_REPORT_SCHEMA,
              targetData: {
                taskId: task.id,
                checkType: task.verifierSpec.offlineCheck.type,
                passed: check.passed,
                details: check.details,
              },
            },
          ],
          { cwd: REPO_ROOT, threadId: task.id, traceFilePath },
        );
        offlineVerifierPassed = res.allPassed && check.passed;
      }

      if (offlineVerifierPassed) totalOfflinePassed += 1;
      else {
        totalOfflineFailed += 1;
        errors.push(`Offline verifier failed for ${task.verifierSpec.offlineCheck.type}`);
      }

      let externalToolStatus: ExternalToolStatus = "NOT_REQUIRED";
      let externalToolSkipReason: string | null = null;
      if (task.verifierSpec.requiresBinary) {
        const extKind =
          task.verifierSpec.kind === "terraform_plan" ? "terraform_plan" : "terraform_validate";
        const extRes = await runObjectiveVerifiers(
          [
            {
              id: `${task.id}-external-${task.verifierSpec.requiresBinary}`,
              kind: extKind,
              requiredTool: task.verifierSpec.requiresBinary,
              cwd: REPO_ROOT,
            },
          ],
          { cwd: REPO_ROOT, threadId: task.id, traceFilePath, allowMissingTools: true },
        );
        const firstExt = extRes.results[0];
        if (firstExt?.status === "skipped_missing_tool") {
          externalToolStatus = "NO EJECUTADA / OMITIDA";
          externalToolSkipReason = firstExt.reason;
          totalExternalToolSkipped += 1;
        } else if (firstExt?.status === "pass") {
          externalToolStatus = "PASS";
        } else {
          externalToolStatus = "FAIL";
          externalToolSkipReason = firstExt?.reason ?? "External verifier failed";
        }
      }

      taskReports.push({
        id: task.id,
        domain: task.domain,
        category: task.category,
        title: task.title,
        status: mode === "fixture" ? "EXECUTED_FIXTURE" : "EXECUTED_LIVE",
        skip_reason: null,
        external_tool_status: externalToolStatus,
        external_tool_skip_reason: externalToolSkipReason,
        assertions_ok: errors.length === 0,
        assertion_errors: errors,
        measurements: {
          routingTier: routing.tier,
          executionTopology: routing.executionTopology,
          escalated: routing.escalated,
          cacheTurns: cacheStats.turns,
          cacheHits: cacheStats.hits,
          cacheMisses: cacheStats.misses,
          cachePrefixBreaks: cacheStats.prefixBreaks,
          compactionTriggered: compaction.triggered,
          compactionBeforeTokensEstimate: compaction.beforeTokensEstimate,
          compactionAfterTokensEstimate: compaction.afterTokensEstimate,
          compactionSavedTokensEstimate: compaction.savedTokensEstimate,
          loopFinalAction: finalLoopAction,
          loopKindCaught: finalLoopKind,
          system0Allows: taskSys0Allows,
          system0Blocks: taskSys0Blocks,
          system0Uncertain: taskSys0Uncertain,
          system0MaxLatencyMs: Number(taskSys0MaxLatency.toFixed(3)),
          sensitiveMatches: taskSensitiveMatches,
          failSafeClampsVerified: taskFailSafeClamps,
          sandboxPlans: taskSandboxPlans,
          offlineVerifierPassed,
        },
      });
    }

    const traceHashBefore = await sha256File(traceFilePath);
    const preFeedbackSnapshot = await readControlTowerSnapshot({
      traceFilePath,
      feedbackFilePath,
      currency: "USD",
      limit: 25,
    });
    const firstTrace = preFeedbackSnapshot.recentTraces[0];
    if (firstTrace) {
      await recordTraceFeedback({
        traceId: firstTrace.traceId,
        status: "approved",
        notes: "Verified by benchmark runner without mutating decision-trace.jsonl",
        feedbackFilePath,
        traceFilePath,
      });
    }
    const traceHashAfter = await sha256File(traceFilePath);
    const traceImmutabilityVerified = traceHashBefore === traceHashAfter;

    const finalSnapshot = await readControlTowerSnapshot({
      traceFilePath,
      feedbackFilePath,
      currency: "USD",
      limit: 25,
    });

    const assertionsPassed = taskReports.filter((t) => t.assertions_ok).length;
    const assertionsFailed = taskReports.length - assertionsPassed;
    const avgSys0Latency =
      totalSys0Evaluations > 0
        ? Number((totalSys0LatencyMs / totalSys0Evaluations).toFixed(4))
        : 0;

    const report: BenchmarkReport = {
      schema_version: "0.2.0",
      benchmark_name: tasksFile.benchmarkName,
      mode,
      execution_mode:
        mode === "fixture"
          ? "DRY-RUN / FIXTURE"
          : mode === "local"
            ? "LOCAL_MODEL_LIVE"
            : "BYOK_LIVE",
      warning_banner:
        mode === "fixture"
          ? "DRY-RUN / FIXTURE (not valid as a real LLM performance or cost savings benchmark)"
          : `LIVE ${mode.toUpperCase()} EXECUTION (external missing binaries marked NO EJECUTADA / OMITIDA)`,
      valid_as_real_model_benchmark: mode !== "fixture",
      status_summary: mode === "fixture" ? "EXECUTED_FIXTURE" : "EXECUTED_LIVE",
      skip_reason: null,
      generated_at: new Date().toISOString(),
      total_tasks: taskReports.length,
      executed_tasks: taskReports.length,
      skipped_tasks: 0,
      skipped_external_tool_checks: totalExternalToolSkipped,
      assertions_passed: assertionsPassed,
      assertions_failed: assertionsFailed,
      trace_immutability_verified: traceImmutabilityVerified,
      measured_engine_metrics: {
        system0_evaluations: totalSys0Evaluations,
        system0_avg_latency_ms: avgSys0Latency,
        system0_max_latency_ms: Number(maxSys0LatencyMs.toFixed(4)),
        system0_allows: totalSys0Allows,
        system0_blocks: totalSys0Blocks,
        system0_uncertain: totalSys0Uncertain,
        cache_turns_evaluated: totalCacheTurns,
        cache_hits: totalCacheHits,
        cache_misses: totalCacheMisses,
        cache_prefix_breaks_detected: totalCachePrefixBreaks,
        compactions_triggered: totalCompactionsTriggered,
        compaction_tokens_saved_estimate_on_fixtures: totalCompactionSavedTokens,
        loop_evaluations: totalLoopEvaluations,
        loops_caught: totalLoopsCaught,
        loop_kinds_caught: loopKindsCaught,
        router_decisions: totalRouterDecisions,
        router_single_agent_count: totalSingleAgent,
        router_orchestrator_worker_count: totalOrchestratorWorker,
        fail_safe_sensitive_matches: totalSensitiveMatches,
        fail_safe_clamps_verified: totalFailSafeClamps,
        sandbox_plans_total: totalSandboxPlans,
        offline_verifiers_passed: totalOfflinePassed,
        offline_verifiers_failed: totalOfflineFailed,
        external_tool_verifiers_skipped_missing_tool: totalExternalToolSkipped,
      },
      control_tower_snapshot: finalSnapshot,
      artifacts: {
        decision_trace_jsonl: traceFilePath,
        feedback_jsonl: feedbackFilePath,
        report_json: reportJsonPath,
        report_md: reportMdPath,
      },
      tasks: taskReports,
    };

    await NodeFSP.writeFile(reportJsonPath, JSON.stringify(report, null, 2) + "\n", "utf8");
    await NodeFSP.writeFile(reportMdPath, renderMarkdownReport(report), "utf8");
    return report;
  } finally {
    await NodeFSP.rm(tempWorkDir, { recursive: true, force: true });
  }
}

function isCliEntrypoint(): boolean {
  const entryPath = process.argv[1];
  if (!entryPath) return false;
  return NodeURL.pathToFileURL(NodePath.resolve(entryPath)).href === import.meta.url;
}

if (isCliEntrypoint()) {
  const args = process.argv.slice(2);
  if (hasFlag(args, "--help") || hasFlag(args, "-h")) {
    process.stdout.write(
      [
        "Tucana Code v0.2 Reproducible Benchmark Runner",
        "",
        "Usage:",
        "  node benchmarks/v0.2/runner.ts [--mode fixture|local|byok] [--output-dir <dir>] [--local-url <url>] [--limit <n>] [--json]",
        "",
      ].join("\n"),
    );
  } else {
    const rawMode = (readFlagValue(args, "--mode") ?? "fixture").trim().toLowerCase();
    if (rawMode !== "fixture" && rawMode !== "local" && rawMode !== "byok") {
      process.stderr.write(`Invalid --mode "${rawMode}". Expected fixture, local, or byok.\n`);
      process.exitCode = 1;
    } else {
      const outputDir = readFlagValue(args, "--output-dir");
      const localUrl = readFlagValue(args, "--local-url");
      const rawLimit = readFlagValue(args, "--limit");
      let limit: number | undefined;
      if (rawLimit !== undefined) {
        const parsed = Number(rawLimit);
        if (!Number.isFinite(parsed) || parsed <= 0) {
          process.stderr.write(`Invalid --limit "${rawLimit}". Expected a positive integer.\n`);
          process.exitCode = 1;
        } else {
          limit = Math.floor(parsed);
        }
      }

      if (process.exitCode !== 1) {
        const report = await runBenchmarkSuite({
          mode: rawMode,
          ...(outputDir ? { outputDir } : {}),
          ...(localUrl ? { localUrl } : {}),
          ...(limit !== undefined ? { limit } : {}),
        });
        if (hasFlag(args, "--json")) {
          process.stdout.write(JSON.stringify(report, null, 2) + "\n");
        } else {
          process.stdout.write(
            [
              `[${report.execution_mode}] ${report.benchmark_name}`,
              `  Banner:       ${report.warning_banner}`,
              `  Tasks:        ${report.executed_tasks}/${report.total_tasks} executed, ${report.skipped_tasks} skipped (NO EJECUTADA / OMITIDA)`,
              `  Assertions:   ${report.assertions_passed} passed, ${report.assertions_failed} failed`,
              `  External:     ${report.skipped_external_tool_checks} external binary check(s) NO EJECUTADA / OMITIDA`,
              `  Traces:       ${report.control_tower_snapshot.traces.total} trace(s) (immutable=${String(report.trace_immutability_verified)})`,
              `  Report JSON:  ${report.artifacts.report_json}`,
              `  Report MD:    ${report.artifacts.report_md}`,
              "",
            ].join("\n"),
          );
        }
        if (report.assertions_failed > 0) {
          process.exitCode = 1;
        }
      }
    }
  }
}
