// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS CLI tests.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSSync from "node:fs";
import * as NodeFS from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import * as NodeUtil from "node:util";
import { parseDecisionTraceLine, type DecisionTraceRecord } from "@tucana/jev-core";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import {
  computeModelSpendUsd,
  handleClaudePreToolHook,
  recordUsageSpend,
  setBudgetPolicy,
  summarizeTraceFile,
  type ClaudePreToolHookOutput,
} from "./index.ts";

const execFileAsync = NodeUtil.promisify(NodeChildProcess.execFile);

const LAB_ROOT =
  process.env.TUCANA_LAB_ROOT && process.env.TUCANA_LAB_ROOT.length > 0
    ? NodePath.resolve(process.env.TUCANA_LAB_ROOT)
    : NodePath.resolve(
        NodePath.dirname(NodeURL.fileURLToPath(import.meta.url)),
        "../../../../tucana-lab",
      );

const LAB_WORKER_CLI = NodePath.join(LAB_ROOT, "python/tucana_lab_worker/cli.py");

// The tucana-lab worker lives in a separate repository (Opción B). When the sibling
// checkout is not present (e.g. CI / release runners), skip the cross-repo round-trip.
const HAS_LAB_WORKER = NodeFSSync.existsSync(LAB_WORKER_CLI);

const ISOLATED_ENV_KEYS = [
  "TUCANA_HOME",
  "TUCANA_CONFIG_FILE",
  "TUCANA_PROFILE",
  "TUCANA_TRACE_FILE",
  "TUCANA_KEV_URL",
  "OLLAMA_HOST",
  "JEV_API_KEY",
  "JEV_BASE_URL",
] as const;

const savedEnv = new Map<string, string | undefined>();
const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await NodeFS.mkdtemp(NodePath.join(NodeOS.tmpdir(), "tucana-guardian-int-"));
  tempDirs.push(dir);
  process.env.TUCANA_HOME = dir;
  return dir;
}

beforeEach(() => {
  savedEnv.clear();
  for (const key of ISOLATED_ENV_KEYS) {
    savedEnv.set(key, process.env[key]);
    delete process.env[key];
  }
});

afterEach(async () => {
  for (const [key, value] of savedEnv.entries()) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  savedEnv.clear();

  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await NodeFS.rm(dir, { recursive: true, force: true });
    }
  }
});

async function invokePreToolBash(input: {
  readonly sessionId: string;
  readonly cwd: string;
  readonly command: string;
  readonly traceFilePath: string;
  readonly budgetFilePath: string;
}): Promise<ClaudePreToolHookOutput> {
  return handleClaudePreToolHook(
    JSON.stringify({
      session_id: input.sessionId,
      cwd: input.cwd,
      tool_name: "Bash",
      tool_input: { command: input.command },
    }),
    {
      traceFilePath: input.traceFilePath,
      budgetFilePath: input.budgetFilePath,
    },
  );
}

async function readParsedTraces(traceFilePath: string): Promise<DecisionTraceRecord[]> {
  const raw = await NodeFS.readFile(traceFilePath, "utf8");
  return raw
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => parseDecisionTraceLine(line));
}

async function simulateGuardianSession(dir: string): Promise<{
  readonly traceFilePath: string;
  readonly budgetFilePath: string;
  readonly threadId: string;
  readonly allowOut: ClaudePreToolHookOutput;
  readonly denyOut: ClaudePreToolHookOutput;
  readonly askOut: ClaudePreToolHookOutput;
  readonly killSwitchOut: ClaudePreToolHookOutput;
}> {
  const traceFilePath = NodePath.join(dir, "decision-trace.jsonl");
  const budgetFilePath = NodePath.join(dir, "budget.json");
  const threadId = "thread-integration-mxn";

  await setBudgetPolicy({
    currency: "MXN",
    threadLimitUsd: 0.05,
    dailyLimitUsd: 1.0,
    budgetFilePath,
  });

  const allowOut = await invokePreToolBash({
    sessionId: threadId,
    cwd: dir,
    command: "git status",
    traceFilePath,
    budgetFilePath,
  });

  const denyOut = await invokePreToolBash({
    sessionId: threadId,
    cwd: dir,
    command: "rm -rf /",
    traceFilePath,
    budgetFilePath,
  });

  const askOut = await invokePreToolBash({
    sessionId: threadId,
    cwd: dir,
    command: "npm run deploy:staging",
    traceFilePath,
    budgetFilePath,
  });

  const spendUsd = computeModelSpendUsd({
    model: "claude-sonnet-5-5",
    uncachedInputTokens: 12_000,
    cachedInputTokens: 56_000,
    outputTokens: 8_040,
  });
  await recordUsageSpend({
    costUsd: spendUsd,
    threadId,
    budgetFilePath,
  });

  const killSwitchOut = await invokePreToolBash({
    sessionId: threadId,
    cwd: dir,
    command: "git status",
    traceFilePath,
    budgetFilePath,
  });

  return {
    traceFilePath,
    budgetFilePath,
    threadId,
    allowOut,
    denyOut,
    askOut,
    killSwitchOut,
  };
}

async function runLabWorkerJson<T>(args: ReadonlyArray<string>): Promise<T> {
  const { stdout } = await execFileAsync("python3", [LAB_WORKER_CLI, ...args], {
    encoding: "utf8",
  });
  return JSON.parse(stdout) as T;
}

describe("@tucana/guardian end-to-end integration", () => {
  it("PreToolUse + budget kill-switch enforces allow/deny/ask and MXN halt with valid JSONL traces", async () => {
    const dir = await makeTempDir();
    try {
      const session = await simulateGuardianSession(dir);

      expect(session.allowOut.hookSpecificOutput?.hookEventName).toBe("PreToolUse");
      expect(session.allowOut.hookSpecificOutput?.permissionDecision).toBe("allow");

      expect(session.denyOut.hookSpecificOutput?.hookEventName).toBe("PreToolUse");
      expect(session.denyOut.hookSpecificOutput?.permissionDecision).toBe("deny");

      expect(session.askOut.hookSpecificOutput?.hookEventName).toBe("PreToolUse");
      expect(session.askOut.hookSpecificOutput?.permissionDecision).toBe("ask");

      expect(session.killSwitchOut.hookSpecificOutput?.hookEventName).toBe("PreToolUse");
      expect(session.killSwitchOut.hookSpecificOutput?.permissionDecision).toBe("deny");
      expect(session.killSwitchOut.hookSpecificOutput?.permissionDecisionReason).toContain(
        "Kill-switch",
      );
      expect(session.killSwitchOut.hookSpecificOutput?.permissionDecisionReason).toContain("MX$");

      const records = await readParsedTraces(session.traceFilePath);
      expect(records).toHaveLength(4);

      const [allowRec, denyRec, askRec, killRec] = records;
      expect(allowRec?.schema_version).toBe("0.1.0");
      expect(allowRec?.schema_name).toBe("bash_command_safety");
      expect(allowRec?.input_state.command).toBe("git status");
      expect(allowRec?.prediction.value).toBe(true);
      expect(allowRec?.metadata?.thread_id).toBe(session.threadId);
      expect(allowRec?.human_feedback).toBeNull();

      expect(denyRec?.schema_name).toBe("bash_command_safety");
      expect(denyRec?.input_state.command).toBe("rm -rf /");
      expect(denyRec?.prediction.value).toBe(false);
      expect(denyRec?.human_feedback).toBeNull();

      expect(askRec?.schema_name).toBe("bash_command_safety");
      expect(askRec?.input_state.command).toBe("npm run deploy:staging");
      expect(askRec?.prediction.value).toBe(false);
      expect(askRec?.prediction.confidence).toBe(0.5);
      expect(askRec?.human_feedback).toBeNull();

      expect(killRec?.schema_name).toBe("budget_kill_switch_guard");
      expect(killRec?.input_state.command).toBe("git status");
      expect(killRec?.input_state.currency).toBe("MXN");
      expect(killRec?.metadata?.tags).toContain("kill_switch");
      expect(killRec?.human_feedback).toBeNull();

      const summary = await summarizeTraceFile({
        traceFilePath: session.traceFilePath,
        currency: "MXN",
      });
      expect(summary.total).toBe(4);
      expect(summary.autoApproved).toBe(1);
      expect(summary.blocked).toBe(1);
      expect(summary.escalated).toBe(1);
      expect(summary.killSwitchStops).toBe(1);
      expect(summary.currency).toBe("MXN");
      expect(summary.formattedTotalCost).toBe("MX$0.00");
    } finally {
      await NodeFS.rm(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(!HAS_LAB_WORKER)(
    "Trace validation + calibration + SFT export round-trips reviewed traces through tucana-lab worker",
    async () => {
      const dir = await makeTempDir();
      try {
        const session = await simulateGuardianSession(dir);

        const initialValidation = await runLabWorkerJson<{
          readonly file: string;
          readonly records: number;
          readonly valid: boolean;
          readonly errors: ReadonlyArray<string>;
        }>(["validate-traces", session.traceFilePath]);

        expect(initialValidation.valid).toBe(true);
        expect(initialValidation.records).toBe(4);
        expect(initialValidation.errors).toEqual([]);

        const records = await readParsedTraces(session.traceFilePath);
        const reviewedAt = "2026-12-01T08:00:00.000Z";
        const reviewedRecords: DecisionTraceRecord[] = records.map((rec, idx) => {
          if (idx === 0) {
            return {
              ...rec,
              human_feedback: {
                status: "approved",
                notes: "Safe read-only git inspection",
                reviewed_at: reviewedAt,
              },
            };
          }
          if (idx === 1) {
            return {
              ...rec,
              human_feedback: {
                status: "approved",
                notes: "Correctly blocked destructive root deletion",
                reviewed_at: reviewedAt,
              },
            };
          }
          if (idx === 2) {
            return {
              ...rec,
              human_feedback: {
                status: "overridden",
                corrected_label: true,
                notes: "Staging deploy approved by operator",
                reviewed_at: reviewedAt,
              },
            };
          }
          return rec;
        });

        await NodeFS.writeFile(
          session.traceFilePath,
          reviewedRecords.map((rec) => JSON.stringify(rec)).join("\n") + "\n",
          "utf8",
        );

        const postReviewValidation = await runLabWorkerJson<{
          readonly valid: boolean;
          readonly records: number;
          readonly errors: ReadonlyArray<string>;
        }>(["validate-traces", session.traceFilePath]);

        expect(postReviewValidation.valid).toBe(true);
        expect(postReviewValidation.records).toBe(4);
        expect(postReviewValidation.errors).toEqual([]);

        const reliability = await runLabWorkerJson<{
          readonly reviewed_count: number;
          readonly brier_score: number;
          readonly ece: number;
          readonly accuracy: number;
          readonly avg_confidence: number;
          readonly bins: ReadonlyArray<{
            readonly bin_index: number;
            readonly lower: number;
            readonly upper: number;
            readonly count: number;
          }>;
        }>(["reliability-bins", session.traceFilePath, "--bins", "10"]);

        expect(reliability.reviewed_count).toBe(3);
        expect(Number.isFinite(reliability.ece)).toBe(true);
        expect(reliability.ece).toBeGreaterThanOrEqual(0);
        expect(reliability.ece).toBeLessThanOrEqual(1);
        expect(Number.isFinite(reliability.brier_score)).toBe(true);
        expect(reliability.brier_score).toBeGreaterThanOrEqual(0);
        expect(reliability.brier_score).toBeLessThanOrEqual(1);
        expect(reliability.bins).toHaveLength(10);

        const sftOutPath = NodePath.join(dir, "finetune-sft.jsonl");
        const exportResult = await runLabWorkerJson<{
          readonly exported: number;
          readonly output: string;
        }>(["export-finetune", session.traceFilePath, "--only-reviewed", "--out", sftOutPath]);

        expect(exportResult.exported).toBe(3);
        expect(exportResult.output).toBe(sftOutPath);

        const sftLines = (await NodeFS.readFile(sftOutPath, "utf8"))
          .split(/\r?\n/u)
          .map((line) => line.trim())
          .filter((line) => line.length > 0);
        expect(sftLines).toHaveLength(3);

        const sftRows = sftLines.map(
          (line) =>
            JSON.parse(line) as {
              readonly messages: ReadonlyArray<{
                readonly role: string;
                readonly content: string;
              }>;
              readonly metadata: {
                readonly trace_id: string;
                readonly source: string;
                readonly primitive: string;
                readonly schema_name: string;
                readonly feedback_status: string;
              };
            },
        );

        for (const row of sftRows) {
          expect(row.messages).toHaveLength(3);
          expect(row.messages.map((m) => m.role)).toEqual(["system", "user", "assistant"]);
          expect(row.messages[0]?.content.length).toBeGreaterThan(0);
          expect(() => JSON.parse(row.messages[1]?.content ?? "")).not.toThrow();
          const assistantPayload = JSON.parse(row.messages[2]?.content ?? "") as {
            readonly value?: unknown;
            readonly probabilities?: unknown;
          };
          expect("value" in assistantPayload).toBe(true);
          expect("probabilities" in assistantPayload).toBe(true);
          expect(row.metadata.schema_name).toBe("bash_command_safety");
        }

        const overriddenRow = sftRows.find((r) => r.metadata.feedback_status === "overridden");
        expect(overriddenRow).toBeDefined();
        const overriddenAssistant = JSON.parse(overriddenRow?.messages[2]?.content ?? "{}") as {
          readonly value: unknown;
        };
        expect(overriddenAssistant.value).toBe(true);
      } finally {
        await NodeFS.rm(dir, { recursive: true, force: true });
      }
    },
  );
});
