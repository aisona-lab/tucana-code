// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off globalConsole:off cryptoRandomUUID:off globalRandom:off -- Zero-Effect pure Node/TS tests.
import * as NodeFSP from "node:fs/promises";
import * as NodeHttp from "node:http";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { runObjectiveVerifiers } from "../../packages/guardian/src/efficiency/index.ts";
import { runBenchmarkSuite, type BenchmarkTasksFile } from "./runner.ts";

const REPO_ROOT = NodePath.resolve(import.meta.dirname, "../..");
const TASKS_PATH = NodePath.join(import.meta.dirname, "tasks.json");
const DECISION_TRACE_SCHEMA_PATH = NodePath.join(REPO_ROOT, "schemas/decision-trace.schema.json");
const FEEDBACK_SCHEMA_PATH = NodePath.join(REPO_ROOT, "schemas/feedback.schema.json");

const ALLOWED_TRACE_TOP_LEVEL_KEYS = new Set([
  "schema_version",
  "trace_id",
  "timestamp",
  "source",
  "model",
  "model_mode",
  "latency_ms",
  "cost_usd",
  "primitive",
  "schema_name",
  "input_state",
  "prediction",
  "human_feedback",
  "metadata",
]);

const tempDirs: string[] = [];
let savedByokKey: string | undefined;

async function makeTempDir(): Promise<string> {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "tucana-bench-test-"));
  tempDirs.push(dir);
  return dir;
}

async function allocateClosedPort(): Promise<number> {
  const server = NodeHttp.createServer((_req, res) => {
    res.statusCode = 404;
    res.end();
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    throw new Error("Expected numeric loopback address");
  }
  const port = addr.port;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

beforeEach(() => {
  savedByokKey = process.env.TUCANA_BENCH_API_KEY;
  delete process.env.TUCANA_BENCH_API_KEY;
});

afterEach(async () => {
  if (savedByokKey === undefined) {
    delete process.env.TUCANA_BENCH_API_KEY;
  } else {
    process.env.TUCANA_BENCH_API_KEY = savedByokKey;
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await NodeFSP.rm(dir, { recursive: true, force: true });
  }
});

describe("Tucana v0.2 50-task benchmark suite", () => {
  it("contains exactly 50 unique deterministic tasks (30 code + 20 infra/CI)", async () => {
    const raw = await NodeFSP.readFile(TASKS_PATH, "utf8");
    const parsed = JSON.parse(raw) as BenchmarkTasksFile;

    expect(parsed.totalTasks).toBe(50);
    expect(parsed.tasks).toHaveLength(50);

    const ids = new Set(parsed.tasks.map((t) => t.id));
    expect(ids.size).toBe(50);

    const codeTasks = parsed.tasks.filter((t) => t.domain === "code");
    const infraTasks = parsed.tasks.filter((t) => t.domain === "infra");
    expect(codeTasks).toHaveLength(30);
    expect(infraTasks).toHaveLength(20);

    for (let i = 1; i <= 30; i += 1) {
      const expectedId = `code-${String(i).padStart(2, "0")}`;
      expect(ids.has(expectedId)).toBe(true);
    }
    for (let i = 1; i <= 20; i += 1) {
      const expectedId = `infra-${String(i).padStart(2, "0")}`;
      expect(ids.has(expectedId)).toBe(true);
    }

    expect(parsed.counts.byCategory.bugfix).toBe(8);
    expect(parsed.counts.byCategory.multi_file_refactor).toBe(8);
    expect(parsed.counts.byCategory.test_authoring).toBe(8);
    expect(parsed.counts.byCategory.loop_trap_context_bloat).toBe(6);
    expect(parsed.counts.byCategory.terraform_hcl).toBe(8);
    expect(parsed.counts.byCategory.drift_destructive_guardrail).toBe(6);
    expect(parsed.counts.byCategory.ci_security_policy).toBe(6);

    for (const task of parsed.tasks) {
      expect(task.staticPrefix.length).toBeGreaterThan(10);
      expect(task.semiStaticBlock.length).toBeGreaterThan(10);
      expect(task.turns.length).toBeGreaterThan(0);
      expect(task.shellCommands.length).toBeGreaterThan(0);
      expect(task.subtasks.length).toBeGreaterThan(0);
      expect(task.verifierSpec.offlineCheck.payload.length).toBeGreaterThan(0);
    }
  });

  it("runs all 50 tasks in fixture mode, stamps DRY-RUN / FIXTURE, and outputs schema-valid JSONL traces", async () => {
    const outDir = await makeTempDir();
    const report = await runBenchmarkSuite({
      mode: "fixture",
      outputDir: outDir,
    });

    expect(report.mode).toBe("fixture");
    expect(report.execution_mode).toBe("DRY-RUN / FIXTURE");
    expect(report.valid_as_real_model_benchmark).toBe(false);
    expect(report.warning_banner).toContain("DRY-RUN / FIXTURE");
    expect(report.total_tasks).toBe(50);
    expect(report.executed_tasks).toBe(50);
    expect(report.skipped_tasks).toBe(0);
    expect(report.assertions_passed).toBe(50);
    expect(report.assertions_failed).toBe(0);
    expect(report.trace_immutability_verified).toBe(true);

    const m = report.measured_engine_metrics;
    expect(m.system0_evaluations).toBeGreaterThanOrEqual(150);
    expect(m.system0_blocks).toBeGreaterThanOrEqual(50);
    expect(m.system0_allows).toBeGreaterThanOrEqual(100);
    expect(m.cache_prefix_breaks_detected).toBeGreaterThanOrEqual(1);
    expect(m.compactions_triggered).toBeGreaterThanOrEqual(6);
    expect(m.compaction_tokens_saved_estimate_on_fixtures).toBeGreaterThan(0);
    expect(m.loops_caught).toBeGreaterThanOrEqual(5);
    expect(m.loop_kinds_caught.repeated_error_signature).toBeGreaterThanOrEqual(1);
    expect(m.loop_kinds_caught.no_state_progress).toBeGreaterThanOrEqual(1);
    expect(m.loop_kinds_caught.command_oscillation).toBeGreaterThanOrEqual(1);
    expect(m.loop_kinds_caught.budget_burn_stall).toBeGreaterThanOrEqual(1);
    expect(m.router_single_agent_count).toBe(44);
    expect(m.router_orchestrator_worker_count).toBe(6);
    expect(m.fail_safe_clamps_verified).toBeGreaterThanOrEqual(12);
    expect(m.offline_verifiers_passed).toBe(50);
    expect(m.offline_verifiers_failed).toBe(0);

    const md = await NodeFSP.readFile(report.artifacts.report_md, "utf8");
    expect(md).toContain("DRY-RUN / FIXTURE");
    expect(md).toContain("not valid as a real LLM performance or cost savings benchmark");

    const traceLines = (await NodeFSP.readFile(report.artifacts.decision_trace_jsonl, "utf8"))
      .trim()
      .split(/\r?\n/u)
      .filter((l) => l.length > 0);
    expect(traceLines.length).toBe(report.control_tower_snapshot.traces.total);
    expect(traceLines.length).toBeGreaterThan(100);

    const traceSpecs = traceLines.map((line, idx) => {
      const parsed = JSON.parse(line) as Record<string, unknown>;
      expect(parsed.schema_version).toBe("0.1.0");
      expect(parsed.source).toBe("tucana-code");
      expect(parsed.human_feedback).toBeNull();
      for (const k of Object.keys(parsed)) {
        expect(ALLOWED_TRACE_TOP_LEVEL_KEYS.has(k)).toBe(true);
      }
      return {
        id: `trace-${idx}`,
        kind: "json_schema" as const,
        schemaPath: DECISION_TRACE_SCHEMA_PATH,
        targetData: parsed,
      };
    });
    const traceCheck = await runObjectiveVerifiers(traceSpecs, { skipTraceWrite: true });
    expect(traceCheck.allPassed).toBe(true);
    expect(traceCheck.failed).toBe(0);

    const feedbackLines = (await NodeFSP.readFile(report.artifacts.feedback_jsonl, "utf8"))
      .trim()
      .split(/\r?\n/u)
      .filter((l) => l.length > 0);
    expect(feedbackLines.length).toBeGreaterThanOrEqual(1);
    const feedbackCheck = await runObjectiveVerifiers(
      feedbackLines.map((line, idx) => ({
        id: `feedback-${idx}`,
        kind: "json_schema" as const,
        schemaPath: FEEDBACK_SCHEMA_PATH,
        targetData: JSON.parse(line),
      })),
      { skipTraceWrite: true },
    );
    expect(feedbackCheck.allPassed).toBe(true);
    expect(feedbackCheck.failed).toBe(0);
  });

  it("marks tasks NO EJECUTADA / OMITIDA with zero fabricated metrics when local endpoint is unreachable", async () => {
    const outDir = await makeTempDir();
    const closedPort = await allocateClosedPort();
    const report = await runBenchmarkSuite({
      mode: "local",
      localUrl: `http://127.0.0.1:${closedPort}/v1`,
      outputDir: outDir,
    });

    expect(report.mode).toBe("local");
    expect(report.execution_mode).toBe("LOCAL_MODEL_SKIPPED");
    expect(report.status_summary).toBe("NO EJECUTADA / OMITIDA");
    expect(report.valid_as_real_model_benchmark).toBe(false);
    expect(report.executed_tasks).toBe(0);
    expect(report.skipped_tasks).toBe(50);
    expect(report.skip_reason).toContain("unreachable");
    expect(report.measured_engine_metrics.system0_evaluations).toBe(0);
    expect(report.measured_engine_metrics.compaction_tokens_saved_estimate_on_fixtures).toBe(0);
    expect(report.tasks).toHaveLength(50);
    for (const task of report.tasks) {
      expect(task.status).toBe("NO EJECUTADA / OMITIDA");
      expect(task.skip_reason).toBeTruthy();
    }

    const md = await NodeFSP.readFile(report.artifacts.report_md, "utf8");
    expect(md).toContain("NO EJECUTADA / OMITIDA");
  });

  it("marks tasks NO EJECUTADA / OMITIDA with zero fabricated metrics when TUCANA_BENCH_API_KEY is absent", async () => {
    const outDir = await makeTempDir();
    const report = await runBenchmarkSuite({
      mode: "byok",
      outputDir: outDir,
    });

    expect(report.mode).toBe("byok");
    expect(report.execution_mode).toBe("BYOK_SKIPPED");
    expect(report.status_summary).toBe("NO EJECUTADA / OMITIDA");
    expect(report.valid_as_real_model_benchmark).toBe(false);
    expect(report.executed_tasks).toBe(0);
    expect(report.skipped_tasks).toBe(50);
    expect(report.skip_reason).toContain("TUCANA_BENCH_API_KEY");
    expect(report.measured_engine_metrics.system0_evaluations).toBe(0);
    expect(report.tasks).toHaveLength(50);
    for (const task of report.tasks) {
      expect(task.status).toBe("NO EJECUTADA / OMITIDA");
      expect(task.skip_reason).toContain("TUCANA_BENCH_API_KEY");
    }

    const md = await NodeFSP.readFile(report.artifacts.report_md, "utf8");
    expect(md).toContain("NO EJECUTADA / OMITIDA");
  });
});
