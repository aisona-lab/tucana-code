// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS CLI tests.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { DECISION_TRACE_SCHEMA_VERSION, type DecisionTraceRecord } from "@tucana/jev-core";
import { appendDecisionTraceJsonl } from "@tucana/jev-core/jsonl";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { recordUsageSpend, setBudgetPolicy } from "./budget.ts";
import { runTraceCli } from "./budgetCli.ts";
import { guardCommand } from "./guardian.ts";
import {
  appendChainedDecisionTraceJsonl,
  canonicalJsonStringify,
  computeTraceEntrySha256,
  TRACE_CHAIN_GENESIS,
  verifyDecisionTraceChain,
  type TraceChainVerificationResult,
} from "./traceLedger.ts";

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

async function makeTempDir(): Promise<string> {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "tucana-ledger-test-"));
  tempDirs.push(dir);
  return dir;
}

function makeSampleTrace(
  index: number,
  overrides?: Partial<DecisionTraceRecord>,
): DecisionTraceRecord {
  return {
    schema_version: DECISION_TRACE_SCHEMA_VERSION,
    trace_id: `trace-${index}`,
    timestamp: `2026-12-12T10:00:${String(index % 60).padStart(2, "0")}.000Z`,
    source: "tucana-code",
    model: "system0-deterministic",
    model_mode: "local",
    latency_ms: 0.4,
    cost_usd: 0,
    primitive: "noul",
    schema_name: "bash_command_safety",
    input_state: {
      command: `git status --short #${index}`,
      cwd: "/tmp/tucana-repo",
      engine: "system0",
      profile: "balanced",
    },
    prediction: {
      value: true,
      probabilities: { safe: 0.99, unsafe: 0.01 },
      confidence: 0.99,
    },
    human_feedback: null,
    metadata: {
      thread_id: `thread-${index}`,
      judge_model_id: "system0-deterministic",
      tags: ["system0", "allow", "profile:balanced"],
    },
    ...overrides,
  };
}

async function captureCli(fn: () => Promise<void>): Promise<{
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number | string | undefined;
}> {
  let stdout = "";
  let stderr = "";
  const outSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    return true;
  });
  const errSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    return true;
  });

  process.exitCode = undefined;
  try {
    await fn();
    return { stdout, stderr, exitCode: process.exitCode };
  } finally {
    outSpy.mockRestore();
    errSpy.mockRestore();
  }
}

afterEach(async () => {
  process.exitCode = undefined;
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await NodeFSP.rm(dir, { recursive: true, force: true });
  }
});

describe("traceLedger canonicalization and hash-chain verification", () => {
  it("produces deterministic canonical JSON and hashes independent of object key order", () => {
    const a = {
      z: 1,
      a: { y: true, x: [3, { b: "two", a: "one" }] },
      m: undefined,
    };
    const b = {
      a: { x: [3, { a: "one", b: "two" }], y: true },
      z: 1,
    };
    expect(canonicalJsonStringify(a)).toBe(canonicalJsonStringify(b));

    const recA = makeSampleTrace(1);
    const recB = {
      metadata: {
        tags: ["system0", "allow", "profile:balanced"],
        judge_model_id: "system0-deterministic",
        thread_id: "thread-1",
      },
      human_feedback: null,
      prediction: {
        confidence: 0.99,
        probabilities: { unsafe: 0.01, safe: 0.99 },
        value: true,
      },
      input_state: {
        profile: "balanced",
        engine: "system0",
        cwd: "/tmp/tucana-repo",
        command: "git status --short #1",
      },
      schema_name: "bash_command_safety",
      primitive: "noul",
      cost_usd: 0,
      latency_ms: 0.4,
      model_mode: "local",
      model: "system0-deterministic",
      source: "tucana-code",
      timestamp: "2026-12-12T10:00:01.000Z",
      trace_id: "trace-1",
      schema_version: DECISION_TRACE_SCHEMA_VERSION,
    };
    expect(
      computeTraceEntrySha256(recA as unknown as Record<string, unknown>, TRACE_CHAIN_GENESIS),
    ).toBe(computeTraceEntrySha256(recB, TRACE_CHAIN_GENESIS));
  });

  it("handles missing and empty trace files cleanly", async () => {
    const dir = await makeTempDir();
    const missingPath = NodePath.join(dir, "missing.jsonl");
    const emptyPath = NodePath.join(dir, "empty.jsonl");
    await NodeFSP.writeFile(emptyPath, "", "utf8");

    const missingRes = await verifyDecisionTraceChain(missingPath);
    expect(missingRes).toEqual({
      file: missingPath,
      exists: false,
      valid: true,
      totalLines: 0,
      legacyLines: 0,
      chainedLines: 0,
      chainStartLine: null,
      headSha256: null,
      tailSha256: null,
    });

    const emptyRes = await verifyDecisionTraceChain(emptyPath);
    expect(emptyRes).toEqual({
      file: emptyPath,
      exists: true,
      valid: true,
      totalLines: 0,
      legacyLines: 0,
      chainedLines: 0,
      chainStartLine: null,
      headSha256: null,
      tailSha256: null,
    });
  });

  it("chains genesis + multiple records and verifies cleanly offline", async () => {
    const dir = await makeTempDir();
    const tracePath = NodePath.join(dir, "decision-trace.jsonl");

    const r1 = await appendChainedDecisionTraceJsonl(tracePath, makeSampleTrace(1));
    const r2 = await appendChainedDecisionTraceJsonl(tracePath, makeSampleTrace(2));
    const r3 = await appendChainedDecisionTraceJsonl(tracePath, makeSampleTrace(3));

    expect(r1.metadata.prev_sha256).toBe(TRACE_CHAIN_GENESIS);
    expect(r1.metadata.entry_sha256).toMatch(/^[0-9a-f]{64}$/u);
    expect(r2.metadata.prev_sha256).toBe(r1.metadata.entry_sha256);
    expect(r3.metadata.prev_sha256).toBe(r2.metadata.entry_sha256);

    const verified = await verifyDecisionTraceChain(tracePath);

    expect(verified).toEqual({
      file: tracePath,
      exists: true,
      valid: true,
      totalLines: 3,
      legacyLines: 0,
      chainedLines: 3,
      chainStartLine: 1,
      headSha256: r1.metadata.entry_sha256,
      tailSha256: r3.metadata.entry_sha256,
    });
  });

  it("tolerates legacy unchained prefix lines followed by a GENESIS hash chain", async () => {
    const dir = await makeTempDir();
    const tracePath = NodePath.join(dir, "legacy-then-chained.jsonl");

    // Two legacy unchained lines written directly via jev-core/jsonl
    await appendDecisionTraceJsonl(tracePath, makeSampleTrace(1));
    await appendDecisionTraceJsonl(tracePath, makeSampleTrace(2));

    const onlyLegacy = await verifyDecisionTraceChain(tracePath);
    expect(onlyLegacy.valid).toBe(true);
    expect(onlyLegacy.totalLines).toBe(2);
    expect(onlyLegacy.legacyLines).toBe(2);
    expect(onlyLegacy.chainedLines).toBe(0);
    expect(onlyLegacy.chainStartLine).toBeNull();

    // Now start chaining on top of legacy prefix
    const c1 = await appendChainedDecisionTraceJsonl(tracePath, makeSampleTrace(3));
    const c2 = await appendChainedDecisionTraceJsonl(tracePath, makeSampleTrace(4));

    expect(c1.metadata.prev_sha256).toBe(TRACE_CHAIN_GENESIS);
    expect(c2.metadata.prev_sha256).toBe(c1.metadata.entry_sha256);

    const mixed = await verifyDecisionTraceChain(tracePath);
    expect(mixed).toEqual({
      file: tracePath,
      exists: true,
      valid: true,
      totalLines: 4,
      legacyLines: 2,
      chainedLines: 2,
      chainStartLine: 3,
      headSha256: c1.metadata.entry_sha256,
      tailSha256: c2.metadata.entry_sha256,
    });

    // Appending an unchained entry AFTER chain start MUST fail verification at line 5
    await appendDecisionTraceJsonl(tracePath, makeSampleTrace(5));
    const brokenAfterChain = await verifyDecisionTraceChain(tracePath);
    expect(brokenAfterChain.valid).toBe(false);
    expect(brokenAfterChain.firstError?.line).toBe(5);
    expect(brokenAfterChain.firstError?.reason).toContain("entry_sha256");
  });

  it("detects single-byte edits, decision tampering, deleted lines, swapped lines, and malformed JSON", async () => {
    const dir = await makeTempDir();
    const basePath = NodePath.join(dir, "base.jsonl");

    await appendChainedDecisionTraceJsonl(basePath, makeSampleTrace(1));
    await appendChainedDecisionTraceJsonl(basePath, makeSampleTrace(2));
    await appendChainedDecisionTraceJsonl(basePath, makeSampleTrace(3));
    await appendChainedDecisionTraceJsonl(basePath, makeSampleTrace(4));

    const rawLines = (await NodeFSP.readFile(basePath, "utf8")).trim().split("\n");
    expect(rawLines).toHaveLength(4);

    // 1. Single-byte command edit on line 2
    const cmdTamperedPath = NodePath.join(dir, "tamper-command.jsonl");
    const cmdLines = [...rawLines];
    cmdLines[1] = cmdLines[1]!.replace("git status --short #2", "git status --short #9");
    await NodeFSP.writeFile(cmdTamperedPath, cmdLines.join("\n") + "\n", "utf8");
    const cmdRes = await verifyDecisionTraceChain(cmdTamperedPath);
    expect(cmdRes.valid).toBe(false);
    expect(cmdRes.firstError?.line).toBe(2);
    expect(cmdRes.firstError?.reason).toContain("entry_sha256 mismatch");

    // 2. Decision edit (prediction.value true -> false) on line 3
    const decisionTamperedPath = NodePath.join(dir, "tamper-decision.jsonl");
    const decLines = [...rawLines];
    const parsed3 = JSON.parse(decLines[2]!) as Record<string, unknown>;
    (parsed3.prediction as Record<string, unknown>).value = false;
    decLines[2] = JSON.stringify(parsed3);
    await NodeFSP.writeFile(decisionTamperedPath, decLines.join("\n") + "\n", "utf8");
    const decRes = await verifyDecisionTraceChain(decisionTamperedPath);
    expect(decRes.valid).toBe(false);
    expect(decRes.firstError?.line).toBe(3);
    expect(decRes.firstError?.reason).toContain("entry_sha256 mismatch");

    // 3. Deleted middle line (delete line 2 -> old line 3 is now line 2 with broken prev_sha256)
    const deletedMidPath = NodePath.join(dir, "tamper-delete-mid.jsonl");
    const delMidLines = [rawLines[0]!, rawLines[2]!, rawLines[3]!];
    await NodeFSP.writeFile(deletedMidPath, delMidLines.join("\n") + "\n", "utf8");
    const delMidRes = await verifyDecisionTraceChain(deletedMidPath);
    expect(delMidRes.valid).toBe(false);
    expect(delMidRes.firstError?.line).toBe(2);
    expect(delMidRes.firstError?.reason).toContain("prev_sha256");

    // 4. Deleted genesis line (old line 2 becomes line 1 without prev_sha256 === "GENESIS")
    const deletedGenesisPath = NodePath.join(dir, "tamper-delete-genesis.jsonl");
    await NodeFSP.writeFile(deletedGenesisPath, rawLines.slice(1).join("\n") + "\n", "utf8");
    const delGenRes = await verifyDecisionTraceChain(deletedGenesisPath);
    expect(delGenRes.valid).toBe(false);
    expect(delGenRes.firstError?.line).toBe(1);
    expect(delGenRes.firstError?.reason).toContain(TRACE_CHAIN_GENESIS);

    // 5. Swapped lines (swap line 2 and line 3)
    const swappedPath = NodePath.join(dir, "tamper-swap.jsonl");
    const swappedLines = [rawLines[0]!, rawLines[2]!, rawLines[1]!, rawLines[3]!];
    await NodeFSP.writeFile(swappedPath, swappedLines.join("\n") + "\n", "utf8");
    const swapRes = await verifyDecisionTraceChain(swappedPath);
    expect(swapRes.valid).toBe(false);
    expect(swapRes.firstError?.line).toBe(2);
    expect(swapRes.firstError?.reason).toContain("prev_sha256");

    // 6. Malformed JSON on line 3
    const malformedPath = NodePath.join(dir, "tamper-malformed.jsonl");
    const malformedLines = [...rawLines];
    malformedLines[2] = "{broken json";
    await NodeFSP.writeFile(malformedPath, malformedLines.join("\n") + "\n", "utf8");
    const malformedRes = await verifyDecisionTraceChain(malformedPath);
    expect(malformedRes.valid).toBe(false);
    expect(malformedRes.firstError?.line).toBe(3);
    expect(malformedRes.firstError?.reason).toContain("Malformed JSON");
  });
});

describe("traceLedger advisory lockfile concurrency and stale-lock recovery", () => {
  it("serializes 20 parallel appendChainedDecisionTraceJsonl writes with zero forked links", async () => {
    const dir = await makeTempDir();
    const tracePath = NodePath.join(dir, "concurrent-trace.jsonl");
    const lockPath = `${tracePath}.lock`;
    const count = 20;

    const results = await Promise.all(
      Array.from({ length: count }, (_, idx) =>
        appendChainedDecisionTraceJsonl(tracePath, makeSampleTrace(idx + 1)),
      ),
    );
    expect(results).toHaveLength(count);

    // Lockfile must be cleaned up after all writers finish
    await expect(NodeFSP.access(lockPath)).rejects.toThrow();

    const verified = await verifyDecisionTraceChain(tracePath);
    expect(verified.valid).toBe(true);
    expect(verified.totalLines).toBe(count);
    expect(verified.legacyLines).toBe(0);
    expect(verified.chainedLines).toBe(count);
    expect(verified.chainStartLine).toBe(1);
    expect(verified.firstError).toBeUndefined();

    // Every single trace_id must be present exactly once with zero forked prev_sha256 links
    const writtenLines = (await NodeFSP.readFile(tracePath, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as DecisionTraceRecord);
    expect(writtenLines).toHaveLength(count);

    const seenIds = new Set(writtenLines.map((rec) => rec.trace_id));
    expect(seenIds.size).toBe(count);

    const prevLinks = writtenLines.map((rec) => rec.metadata?.prev_sha256);
    expect(new Set(prevLinks).size).toBe(count);
    expect(prevLinks[0]).toBe(TRACE_CHAIN_GENESIS);
  });

  it("recovers expired lockfiles (>10s old) and dead-PID lockfiles without breaking the chain", async () => {
    const dir = await makeTempDir();
    const tracePath = NodePath.join(dir, "stale-lock-trace.jsonl");
    const lockPath = `${tracePath}.lock`;
    const expiredEpoch = new Date("2020-01-01T00:00:00.000Z");
    const freshEpochMs = Date.parse("2099-01-01T00:00:00.000Z");

    // 1. Pre-create an expired lockfile (>10s old) owned by current PID
    await NodeFSP.writeFile(
      lockPath,
      JSON.stringify({
        pid: process.pid,
        createdAtMs: expiredEpoch.getTime(),
        token: "expired-lock-token",
      }) + "\n",
      "utf8",
    );
    await NodeFSP.utimes(lockPath, expiredEpoch, expiredEpoch);

    const first = await appendChainedDecisionTraceJsonl(tracePath, makeSampleTrace(1));
    expect(first.metadata.prev_sha256).toBe(TRACE_CHAIN_GENESIS);
    await expect(NodeFSP.access(lockPath)).rejects.toThrow();

    // 2. Pre-create a fresh-timestamp lockfile owned by a dead PID
    await NodeFSP.writeFile(
      lockPath,
      JSON.stringify({
        pid: 99999999,
        createdAtMs: freshEpochMs,
        token: "dead-pid-token",
      }) + "\n",
      "utf8",
    );

    const second = await appendChainedDecisionTraceJsonl(tracePath, makeSampleTrace(2));
    expect(second.metadata.prev_sha256).toBe(first.metadata.entry_sha256);
    await expect(NodeFSP.access(lockPath)).rejects.toThrow();

    const verified = await verifyDecisionTraceChain(tracePath);
    expect(verified.valid).toBe(true);
    expect(verified.chainedLines).toBe(2);

    // 3. Fresh lock owned by live process must NOT be stolen; caller times out cleanly
    const livePayload =
      JSON.stringify({
        pid: process.pid,
        createdAtMs: freshEpochMs,
        token: "active-live-holder",
      }) + "\n";
    await NodeFSP.writeFile(lockPath, livePayload, "utf8");
    await expect(
      appendChainedDecisionTraceJsonl(tracePath, makeSampleTrace(3), {
        lockTimeoutMs: 60,
        staleLockMs: 10_000,
      }),
    ).rejects.toThrow(/Timed out/i);
    // Original live lockfile must remain untouched
    expect(await NodeFSP.readFile(lockPath, "utf8")).toBe(livePayload);
    await NodeFSP.unlink(lockPath);
  });
});

describe("guardCommand ledger integration and trace verify CLI", () => {
  it("writes chained traces with metadata.judge_model_id across System 0, System 1, fallback, and kill-switch", async () => {
    const dir = await makeTempDir();
    const traceFilePath = NodePath.join(dir, "decision-trace.jsonl");
    const budgetFilePath = NodePath.join(dir, "budget.json");

    // 1. System 0 deterministic allow
    await guardCommand({
      command: "git status --short",
      cwd: dir,
      traceFilePath,
      budgetFilePath,
      system1Config: { disableSavedConfig: true },
    });

    // 2. System 1 active local model (e.g., future tucana-zeta:0.8b)
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          response: JSON.stringify({
            value: true,
            probabilities: { safe: 0.98, unsafe: 0.02 },
            confidence: 0.98,
          }),
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );

    await guardCommand({
      command: "npm run build:preview",
      cwd: dir,
      traceFilePath,
      budgetFilePath,
      system1Config: {
        disableSavedConfig: true,
        kevUrl: "http://127.0.0.1:11434",
        kevModel: "tucana-zeta:0.8b",
        fetchImpl: mockFetch,
      },
    });

    // 3. System 1 unconfigured fallback
    await guardCommand({
      command: "npm run deploy:staging",
      cwd: dir,
      traceFilePath,
      budgetFilePath,
      system1Config: { disableSavedConfig: true },
    });

    // 4. Budget kill-switch halt
    await setBudgetPolicy({ threadLimitUsd: 0.01, budgetFilePath });
    await recordUsageSpend({ costUsd: 0.05, threadId: "t-kill", budgetFilePath });
    await guardCommand({
      command: "git status --short",
      cwd: dir,
      threadId: "t-kill",
      traceFilePath,
      budgetFilePath,
      system1Config: { disableSavedConfig: true },
    });

    const records = (await NodeFSP.readFile(traceFilePath, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as DecisionTraceRecord);
    expect(records).toHaveLength(4);

    // Every record must remain strictly v0.1.0 top-level schema compliant
    for (const rec of records) {
      expect(rec.schema_version).toBe(DECISION_TRACE_SCHEMA_VERSION);
      for (const key of Object.keys(rec)) {
        expect(ALLOWED_TRACE_TOP_LEVEL_KEYS.has(key)).toBe(true);
      }
      expect(typeof rec.metadata?.prev_sha256).toBe("string");
      expect(typeof rec.metadata?.entry_sha256).toBe("string");
    }

    expect(records[0]?.metadata?.judge_model_id).toBe("system0-deterministic");
    expect(records[1]?.metadata?.judge_model_id).toBe("tucana-zeta:0.8b");
    expect(records[2]?.metadata?.judge_model_id).toBe("system0-fallback");
    expect(records[3]?.metadata?.judge_model_id).toBe("system0-budget");

    const verified = await verifyDecisionTraceChain(traceFilePath);
    expect(verified.valid).toBe(true);
    expect(verified.totalLines).toBe(4);
    expect(verified.chainedLines).toBe(4);
  });

  it("trace verify --json exits 0 on valid traces and exits 1 on tampered or unreadable files", async () => {
    const dir = await makeTempDir();
    const traceFilePath = NodePath.join(dir, "cli-verify.jsonl");

    await appendChainedDecisionTraceJsonl(traceFilePath, makeSampleTrace(1));
    await appendChainedDecisionTraceJsonl(traceFilePath, makeSampleTrace(2));

    // Valid --json -> exit 0
    const okJson = await captureCli(() =>
      runTraceCli("verify", ["--trace-file", traceFilePath, "--json"]),
    );
    expect(okJson.exitCode).toBe(0);
    const parsedOk = JSON.parse(okJson.stdout) as TraceChainVerificationResult;
    expect(parsedOk.valid).toBe(true);
    expect(parsedOk.chainedLines).toBe(2);
    expect(parsedOk.chainStartLine).toBe(1);

    // Valid human output -> exit 0
    const okHuman = await captureCli(() => runTraceCli("verify", ["--trace-file", traceFilePath]));
    expect(okHuman.exitCode).toBe(0);
    expect(okHuman.stdout).toContain("[OK]");

    // Tamper line 2 -> exit 1
    const raw = await NodeFSP.readFile(traceFilePath, "utf8");
    await NodeFSP.writeFile(
      traceFilePath,
      raw.replace("git status --short #2", "git status --short #X"),
      "utf8",
    );

    const failJson = await captureCli(() =>
      runTraceCli("verify", ["--trace-file", traceFilePath, "--json"]),
    );
    expect(failJson.exitCode).toBe(1);
    const parsedFail = JSON.parse(failJson.stdout) as TraceChainVerificationResult;
    expect(parsedFail.valid).toBe(false);
    expect(parsedFail.firstError?.line).toBe(2);

    const failHuman = await captureCli(() =>
      runTraceCli("verify", ["--trace-file", traceFilePath]),
    );
    expect(failHuman.exitCode).toBe(1);
    expect(failHuman.stdout).toContain("[FAIL]");
    expect(failHuman.stdout).toContain("line 2");

    // Unreadable target (directory) -> exit 1
    const dirRes = await captureCli(() => runTraceCli("verify", ["--trace-file", dir, "--json"]));
    expect(dirRes.exitCode).toBe(1);
    const parsedDir = JSON.parse(dirRes.stdout) as TraceChainVerificationResult;
    expect(parsedDir.valid).toBe(false);

    // Trace usage documents verify
    const usageRes = await captureCli(() => runTraceCli("--help", []));
    expect(usageRes.stdout).toContain("trace verify [--trace-file <path>] [--json]");
  });
});
