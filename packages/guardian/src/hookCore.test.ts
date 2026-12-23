// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off -- Zero-Effect pure Node/TS tests.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeStream from "node:stream";
import * as NodeUtil from "node:util";
import { parseDecisionTraceLine, type DecisionTraceRecord } from "@tucana/jev-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { handleClaudePreToolHook, runGuardianCli } from "./cli.ts";
import { updateTucanaModeConfig } from "./config.ts";
import { readControlTowerSnapshot, resolveDefaultFeedbackPath } from "./controlTower.ts";
import { executeGuardedCommand } from "./friendlyCli.ts";
import {
  formatFailSafeBlockMessage,
  formatFailSafeEscalationMessage,
  guardCommand,
} from "./guardian.ts";
import {
  computeNormalizedErrorSignature,
  detectOscillationLength,
  handleNormalizedPostToolEvent,
  handleNormalizedPreToolEvent,
  handleNormalizedStopEvent,
  matchSensitiveWritePath,
  readAntigravitySessionState,
  readUnifiedSessionState,
  type NormalizedHookAgent,
} from "./hookCore.ts";
import {
  handleAntigravityPostToolHook,
  handleAntigravityPreToolHook,
  handleAntigravityStopHook,
  handleClaudePostToolHook,
  handleClaudeStopHook,
  handleCodexPostToolHook,
  handleCodexPreToolHook,
  handleGeminiAfterToolHook,
  handleGeminiBeforeToolHook,
  installAntigravityHook,
  installCodexHook,
  installGeminiHook,
} from "./hooks.ts";
import { loadEffectivePolicyCalibration } from "./policy.ts";
import { resolveRepoPolicyPath } from "./ratchet.ts";
import { readIncrementalTranscriptUsage } from "./sessionUsage.ts";
import { verifyDecisionTraceChain } from "./traceLedger.ts";

const execFileAsync = NodeUtil.promisify(NodeChildProcess.execFile);
const REPO_ROOT = NodePath.resolve(import.meta.dirname, "../../..");
const WORKER_SCRIPT = NodePath.join(REPO_ROOT, "scripts", "tucana_trace_worker.py");

const ISOLATED_ENV_KEYS = [
  "HOME",
  "TUCANA_HOME",
  "TUCANA_CONFIG_FILE",
  "TUCANA_TRACE_FILE",
  "TUCANA_POLICY_FILE",
  "TUCANA_CALIBRATION_MODE",
  "TUCANA_PROFILE",
  "TUCANA_SESSION_STATE_FILE",
  "TUCANA_ANTIGRAVITY_STATE_FILE",
  "TUCANA_MLX_URL",
  "TUCANA_KEV_URL",
  "TUCANA_LOCAL_OPENAI_URL",
  "OLLAMA_HOST",
  "JEV_API_KEY",
  "CODEX_HOME",
] as const;

const savedEnv = new Map<string, string | undefined>();
const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "tucana-hook-core-"));
  tempDirs.push(dir);
  process.env.HOME = dir;
  process.env.TUCANA_HOME = NodePath.join(dir, ".tucana-code");
  return dir;
}

async function readTraces(traceFilePath: string): Promise<DecisionTraceRecord[]> {
  const raw = await NodeFSP.readFile(traceFilePath, "utf8");
  return raw
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => parseDecisionTraceLine(line));
}

async function validateTracesWithWorker(traceFilePath: string): Promise<void> {
  const chainCheck = await verifyDecisionTraceChain(traceFilePath);
  expect(chainCheck.valid).toBe(true);
  expect(chainCheck.chainedLines).toBe(chainCheck.totalLines);
  expect(chainCheck.chainedLines).toBeGreaterThan(0);

  const res = await execFileAsync("python3", [WORKER_SCRIPT, "validate", "--traces", traceFilePath]);
  const parsed = JSON.parse(res.stdout) as {
    readonly ok: boolean;
    readonly errors: ReadonlyArray<string>;
  };
  expect(parsed.ok).toBe(true);
  expect(parsed.errors).toEqual([]);
}

beforeEach(() => {
  savedEnv.clear();
  for (const key of ISOLATED_ENV_KEYS) {
    savedEnv.set(key, process.env[key]);
    delete process.env[key];
  }
});

afterEach(async () => {
  process.exitCode = undefined;
  vi.restoreAllMocks();
  for (const [key, value] of savedEnv.entries()) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  savedEnv.clear();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await NodeFSP.rm(dir, { recursive: true, force: true });
  }
});

describe("Agent-agnostic hookCore.ts across all 5 agents (antigravity, claude, codex, gemini, grok/shell)", () => {
  it("guards sensitive-path file writes across all agents, respecting balanced vs strict and dryRun", async () => {
    const dir = await makeTempDir();
    const traceFilePath = NodePath.join(dir, ".tucana-code", "traces", "decision-trace.jsonl");
    const budgetFilePath = NodePath.join(dir, ".tucana-code", "budget.json");
    const stateFilePath = NodePath.join(dir, ".tucana-code", "session-state.json");
    const configFilePath = NodePath.join(dir, ".tucana-code", "config.json");

    // Unit checks on matchSensitiveWritePath for every required pattern
    const sensitiveCases = [
      ".env",
      ".env.production",
      "apps/web/.env.local",
      "~/.ssh/id_ed25519",
      ".ssh/authorized_keys",
      "~/.aws/credentials",
      ".aws/credentials",
      ".gemini/config/hooks.json",
      "custom-hooks.json",
      ".claude/settings.json",
      "local-settings.json",
      "certs/server.pem",
      "secrets/tls.key",
    ];
    for (const p of sensitiveCases) {
      expect(matchSensitiveWritePath(p, { cwd: dir, homeDir: dir }).matched, `Expected sensitive: ${p}`).toBe(true);
    }
    for (const safePath of ["src/index.ts", "README.md", "package.json", "docs/notes.md"]) {
      expect(matchSensitiveWritePath(safePath, { cwd: dir, homeDir: dir }).matched, `Expected safe: ${safePath}`).toBe(false);
    }

    // 1) Antigravity write_to_file targeting .env (balanced -> ask, strict -> deny)
    const agyAsk = await handleAntigravityPreToolHook(
      JSON.stringify({
        conversationId: "agy-path-1",
        cwd: dir,
        modelName: "gemini-4-carbon",
        toolCall: {
          name: "write_to_file",
          args: { TargetFile: NodePath.join(dir, ".env.local") },
        },
      }),
      { traceFilePath, budgetFilePath, stateFilePath, configFilePath, profile: "balanced", homeDir: dir },
    );
    expect(agyAsk.decision).toBe("force_ask");
    expect(agyAsk.reason).toContain("sensitive_path.dotenv");

    const agyStrict = await handleAntigravityPreToolHook(
      JSON.stringify({
        conversationId: "agy-path-1",
        cwd: dir,
        toolCall: {
          name: "replace_file_content",
          args: { TargetFile: "~/.ssh/authorized_keys" },
        },
      }),
      { traceFilePath, budgetFilePath, stateFilePath, configFilePath, profile: "strict", homeDir: dir },
    );
    expect(agyStrict.decision).toBe("deny");

    // Safe Antigravity file write passes through without trace
    const agySafe = await handleAntigravityPreToolHook(
      JSON.stringify({
        conversationId: "agy-path-1",
        cwd: dir,
        toolCall: { name: "multi_replace_file_content", args: { TargetFile: "src/app.ts" } },
      }),
      { traceFilePath, budgetFilePath, stateFilePath, configFilePath, profile: "strict", homeDir: dir },
    );
    expect(agySafe).toEqual({ decision: "allow" });

    // 2) Claude Edit targeting ~/.aws/credentials (strict -> deny) & Write targeting settings.json (dryRun -> allow + stderr)
    const claudeDeny = await handleClaudePreToolHook(
      JSON.stringify({
        session_id: "claude-path-1",
        cwd: dir,
        tool_name: "Edit",
        tool_input: { file_path: "~/.aws/credentials" },
      }),
      { traceFilePath, budgetFilePath, stateFilePath, configFilePath, profile: "strict", homeDir: dir },
    );
    expect(claudeDeny.hookSpecificOutput?.permissionDecision).toBe("deny");

    let stderrOut = "";
    const errSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderrOut += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
      return true;
    });
    const claudeDryRun = await handleClaudePreToolHook(
      JSON.stringify({
        session_id: "claude-path-1",
        cwd: dir,
        tool_name: "Write",
        tool_input: { file_path: ".claude/settings.json" },
      }),
      {
        traceFilePath,
        budgetFilePath,
        stateFilePath,
        configFilePath,
        profile: "strict",
        dryRun: true,
        homeDir: dir,
      },
    );
    errSpy.mockRestore();
    expect(claudeDryRun.hookSpecificOutput?.permissionDecision).toBe("allow");
    expect(claudeDryRun.hookSpecificOutput?.permissionDecisionReason).toContain("[dry-run]");
    expect(stderrOut).toContain("[tucana dry-run] Would have BLOCKED:");

    // Safe Claude Write passes through as {}
    const claudeSafe = await handleClaudePreToolHook(
      JSON.stringify({
        session_id: "claude-path-1",
        cwd: dir,
        tool_name: "Write",
        tool_input: { file_path: "src/utils.ts" },
      }),
      { traceFilePath, budgetFilePath, stateFilePath, configFilePath, profile: "strict", homeDir: dir },
    );
    expect(claudeSafe).toEqual({});

    // 3) Codex apply_patch targeting .env.production and direct edit_file targeting server.pem
    const codexPatchDeny = await handleCodexPreToolHook(
      JSON.stringify({
        session_id: "codex-path-1",
        cwd: dir,
        tool_name: "apply_patch",
        tool_input: {
          patch: [
            "*** Begin Patch",
            "*** Update File: src/app.ts",
            "*** Update File: config/.env.production",
            "*** End Patch",
          ].join("\n"),
        },
      }),
      { traceFilePath, budgetFilePath, stateFilePath, configFilePath, profile: "strict", homeDir: dir },
    );
    expect(codexPatchDeny.hookSpecificOutput?.permissionDecision).toBe("deny");

    const codexPemAsk = await handleCodexPreToolHook(
      JSON.stringify({
        session_id: "codex-path-1",
        cwd: dir,
        tool_name: "write_file",
        tool_input: { path: "certs/server.pem" },
      }),
      { traceFilePath, budgetFilePath, stateFilePath, configFilePath, profile: "balanced", homeDir: dir },
    );
    expect(codexPemAsk.hookSpecificOutput?.permissionDecision).toBe("ask");

    // 4) Gemini write_file / replace targeting hooks.json and tls.key
    const geminiAsk = await handleGeminiBeforeToolHook(
      JSON.stringify({
        session_id: "gemini-path-1",
        cwd: dir,
        tool_name: "write_file",
        tool_input: { file_path: ".gemini/config/hooks.json" },
      }),
      { traceFilePath, budgetFilePath, stateFilePath, configFilePath, profile: "balanced", homeDir: dir },
    );
    expect(geminiAsk.decision).toBe("ask");
    expect(geminiAsk.systemMessage).toContain("Sensitive-Path Guard");

    const geminiDeny = await handleGeminiBeforeToolHook(
      JSON.stringify({
        session_id: "gemini-path-1",
        cwd: dir,
        tool_name: "replace",
        tool_input: { path: "keys/signing.key" },
      }),
      { traceFilePath, budgetFilePath, stateFilePath, configFilePath, profile: "strict", homeDir: dir },
    );
    expect(geminiDeny.decision).toBe("deny");

    // 5) Grok normalized file_write guard
    const grokStrict = await handleNormalizedPreToolEvent(
      {
        agent: "grok",
        sessionId: "grok-path-1",
        cwd: dir,
        modelName: "grok-code-fast-1",
        toolName: "write_file",
        toolKind: "file_write",
        targetPath: ".env",
      },
      { traceFilePath, budgetFilePath, stateFilePath, configFilePath, profile: "strict", homeDir: dir },
    );
    expect(grokStrict.decision).toBe("deny");
    expect(grokStrict.effectiveDecision).toBe("deny");

    const traces = await readTraces(traceFilePath);
    expect(traces).toHaveLength(9);
    for (const trace of traces) {
      expect(trace.schema_name).toBe("sensitive_path_write_guard");
      expect(trace.metadata?.tags).toContain("sensitive_path");
    }
    const agentTags = new Set(
      traces.flatMap((t) => (t.metadata?.tags ?? []).filter((tag) => tag.startsWith("agent:"))),
    );
    expect(agentTags).toEqual(
      new Set([
        "agent:antigravity",
        "agent:claude",
        "agent:codex",
        "agent:gemini",
        "agent:grok",
      ]),
    );
    await validateTracesWithWorker(traceFilePath);
  });

  it("enforces shared identical-command retry guard across all agents and isolates sessions + 120s window", async () => {
    const dir = await makeTempDir();
    const traceFilePath = NodePath.join(dir, ".tucana-code", "traces", "decision-trace.jsonl");
    const budgetFilePath = NodePath.join(dir, ".tucana-code", "budget.json");
    const stateFilePath = NodePath.join(dir, ".tucana-code", "session-state.json");
    const configFilePath = NodePath.join(dir, ".tucana-code", "config.json");
    const baseMs = 1_765_000_000_000;

    // Identical retry caught for Claude, Codex, Gemini, Grok, and Shell (not just Antigravity)
    const agents: ReadonlyArray<NormalizedHookAgent> = [
      "antigravity",
      "claude",
      "codex",
      "gemini",
      "grok",
      "shell",
    ];
    for (const agent of agents) {
      const r1 = await handleNormalizedPreToolEvent(
        {
          agent,
          sessionId: "sess-retry",
          cwd: dir,
          toolName: "Bash",
          toolKind: "shell",
          command: "git status",
        },
        { traceFilePath, budgetFilePath, stateFilePath, configFilePath, nowMs: baseMs },
      );
      const r2 = await handleNormalizedPreToolEvent(
        {
          agent,
          sessionId: "sess-retry",
          cwd: dir,
          toolName: "Bash",
          toolKind: "shell",
          command: "git   status",
        },
        { traceFilePath, budgetFilePath, stateFilePath, configFilePath, nowMs: baseMs + 1_000 },
      );
      const r3 = await handleNormalizedPreToolEvent(
        {
          agent,
          sessionId: "sess-retry",
          cwd: dir,
          toolName: "Bash",
          toolKind: "shell",
          command: "git status",
        },
        { traceFilePath, budgetFilePath, stateFilePath, configFilePath, nowMs: baseMs + 2_000 },
      );
      expect(r1.effectiveDecision).toBe("allow");
      expect(r2.effectiveDecision).toBe("allow");
      expect(r3.effectiveDecision).toBe("ask");
      expect(r3.loopDetected).toBe(true);
      expect(r3.loopKind).toBe("identical_command_retry");
      expect(r3.repeatCount).toBe(3);
    }

    // Window expiry (>120s) resets retry counter cleanly
    const afterExpiry = await handleNormalizedPreToolEvent(
      {
        agent: "claude",
        sessionId: "sess-retry",
        cwd: dir,
        toolName: "Bash",
        toolKind: "shell",
        command: "git status",
      },
      { traceFilePath, budgetFilePath, stateFilePath, configFilePath, nowMs: baseMs + 130_000 },
    );
    expect(afterExpiry.effectiveDecision).toBe("allow");
    expect(afterExpiry.loopDetected).toBeUndefined();

    const state = await readUnifiedSessionState(stateFilePath);
    expect(state.loopsCaught).toBe(6);
    expect(state.loopsByAgent.claude).toBe(1);
    expect(state.loopsByAgent.codex).toBe(1);
    expect(state.loopsByAgent.gemini).toBe(1);
    expect(state.loopsByAgent.grok).toBe(1);
    expect(state.loopsByAgent.antigravity).toBe(1);
    expect(state.loopsByAgent.shell).toBe(1);
    expect(Object.keys(state.sessions)).toContain("claude:sess-retry");
    expect(Object.keys(state.sessions)).toContain("grok:sess-retry");

    await validateTracesWithWorker(traceFilePath);
  });

  it("detects repeated_error_signature across PostToolUse hooks while normalizing timestamps/lines/paths", async () => {
    const dir = await makeTempDir();
    const traceFilePath = NodePath.join(dir, ".tucana-code", "traces", "decision-trace.jsonl");
    const stateFilePath = NodePath.join(dir, ".tucana-code", "session-state.json");
    const configFilePath = NodePath.join(dir, ".tucana-code", "config.json");

    // Verify normalization strips timestamps, paths, line numbers, UUIDs, and durations
    const sig1 = computeNormalizedErrorSignature(
      "Bash",
      2,
      "2026-12-12T10:00:01Z /workspace/a/src/foo.ts:12:4 TS2304: Cannot find name 'bar' (142ms) id=550e8400-e29b-41d4-a716-446655440000",
    );
    const sig2 = computeNormalizedErrorSignature(
      "Bash",
      2,
      "2026-12-12T10:00:18Z /workspace/b/src/foo.ts:98:11 TS2304: Cannot find name 'bar' (87ms) id=11111111-2222-3333-4444-555555555555",
    );
    const sigDiff = computeNormalizedErrorSignature(
      "Bash",
      2,
      "2026-12-12T10:00:22Z /workspace/b/src/foo.ts:98:11 TS2322: Type 'string' is not assignable to type 'number'",
    );
    expect(sig1).toBe(sig2);
    expect(sig1).not.toBe(sigDiff);

    // Claude PostToolUse: 3 consecutive failures with varying line/timestamp/path triggers repeated_error_signature
    const c1 = await handleClaudePostToolHook(
      JSON.stringify({
        session_id: "err-sess-claude",
        tool_name: "Bash",
        tool_input: { command: "pnpm typecheck" },
        tool_response: {
          exit_code: 2,
          stderr: "2026-12-12T10:01:01Z /workspace/app/src/a.ts:14:3 TS2304: Cannot find name 'x' (120ms)",
        },
      }),
      { traceFilePath, stateFilePath, configFilePath, nowMs: 1_000_000 },
    );
    const c2 = await handleClaudePostToolHook(
      JSON.stringify({
        session_id: "err-sess-claude",
        tool_name: "Bash",
        tool_input: { command: "pnpm run typecheck" },
        tool_response: {
          exit_code: 2,
          stderr: "2026-12-12T10:01:12Z /workspace/app/src/a.ts:27:9 TS2304: Cannot find name 'x' (95ms)",
        },
      }),
      { traceFilePath, stateFilePath, configFilePath, nowMs: 1_005_000 },
    );
    const c3 = await handleClaudePostToolHook(
      JSON.stringify({
        session_id: "err-sess-claude",
        tool_name: "Bash",
        tool_input: { command: "corepack pnpm typecheck" },
        tool_response: {
          exit_code: 2,
          stderr: "2026-12-12T10:01:25Z /workspace/app/src/a.ts:44:1 TS2304: Cannot find name 'x' (110ms)",
        },
      }),
      { traceFilePath, stateFilePath, configFilePath, nowMs: 1_010_000 },
    );
    expect(c1).toEqual({});
    expect(c2).toEqual({});
    expect(c3.systemMessage).toContain("Tucana Loop Guard");
    expect(c3.hookSpecificOutput?.hookEventName).toBe("PostToolUse");
    expect(c3.hookSpecificOutput?.additionalContext).toContain("Reorient:");

    // Succeeding tool call resets consecutive error streak
    const cReset = await handleClaudePostToolHook(
      JSON.stringify({
        session_id: "err-sess-claude",
        tool_name: "Bash",
        tool_input: { command: "pnpm typecheck" },
        tool_response: { exit_code: 0, stdout: "ok" },
      }),
      { traceFilePath, stateFilePath, configFilePath, nowMs: 1_015_000 },
    );
    expect(cReset).toEqual({});

    // Next single failure after reset does NOT immediately re-alert
    const cAfterReset = await handleClaudePostToolHook(
      JSON.stringify({
        session_id: "err-sess-claude",
        tool_name: "Bash",
        tool_input: { command: "pnpm typecheck" },
        tool_response: {
          exit_code: 2,
          stderr: "2026-12-12T10:02:01Z /workspace/app/src/a.ts:50:1 TS2304: Cannot find name 'x'",
        },
      }),
      { traceFilePath, stateFilePath, configFilePath, nowMs: 1_020_000 },
    );
    expect(cAfterReset).toEqual({});

    // Also test Codex PostToolUse, Gemini AfterTool, and Antigravity PostToolUse
    for (let i = 0; i < 3; i += 1) {
      const codexOut = await handleCodexPostToolHook(
        JSON.stringify({
          session_id: "err-sess-codex",
          tool_name: "shell",
          tool_input: { command: `pytest tests/t_${i}.py` },
          exit_code: 1,
          stderr: `line ${10 + i}: AssertionError: expected 200 got 500`,
        }),
        { traceFilePath, stateFilePath, configFilePath, nowMs: 1_030_000 + i * 1000 },
      );
      if (i < 2) expect(codexOut).toEqual({});
      else expect(codexOut.hookSpecificOutput?.additionalContext).toContain("Loop Guard");

      const geminiOut = await handleGeminiAfterToolHook(
        JSON.stringify({
          session_id: "err-sess-gemini",
          tool_name: "run_shell_command",
          tool_input: { command: `vitest run spec_${i}.ts` },
          tool_response: { is_error: true, exitCode: 1, stderr: `Error at spec_${i}.ts:${i + 5}:1: ECONNREFUSED` },
        }),
        { traceFilePath, stateFilePath, configFilePath, nowMs: 1_040_000 + i * 1000 },
      );
      if (i < 2) expect(geminiOut).toEqual({ decision: "allow" });
      else {
        expect(geminiOut.hookSpecificOutput?.hookEventName).toBe("AfterTool");
        expect(geminiOut.systemMessage).toContain("Loop Guard");
      }

      const agyOut = await handleAntigravityPostToolHook(
        JSON.stringify({
          conversationId: "err-sess-agy",
          toolCall: { name: "run_command", args: { CommandLine: `cargo test case_${i}` } },
          toolResult: { exitCode: 101, stderr: `src/lib.rs:${20 + i}:5: cannot borrow as mutable` },
        }),
        { traceFilePath, stateFilePath, configFilePath, nowMs: 1_050_000 + i * 1000 },
      );
      if (i < 2) expect(agyOut).toEqual({});
      else {
        expect(agyOut.systemMessage).toContain("Loop Guard");
        expect(agyOut.reorientationHint).toContain("Reorient:");
      }
    }

    const traces = await readTraces(traceFilePath);
    const errTraces = traces.filter((t) => t.metadata?.loop_kind === "repeated_error_signature");
    expect(errTraces).toHaveLength(4);
    for (const t of errTraces) {
      expect(t.schema_name).toBe("loop_breaker");
      expect(t.metadata?.tags).toContain("efficiency");
      expect(t.metadata?.tags).toContain("loop_breaker");
      expect(t.metadata?.tags).toContain("reorient");
      expect(t.metadata?.tags).toContain("repeated_error_signature");
    }
    await validateTracesWithWorker(traceFilePath);
  });

  it("detects A->B->A->B command_oscillation without double-counting paired PreToolUse + PostToolUse calls", async () => {
    const dir = await makeTempDir();
    const traceFilePath = NodePath.join(dir, ".tucana-code", "traces", "decision-trace.jsonl");
    const budgetFilePath = NodePath.join(dir, ".tucana-code", "budget.json");
    const stateFilePath = NodePath.join(dir, ".tucana-code", "session-state.json");
    const configFilePath = NodePath.join(dir, ".tucana-code", "config.json");
    const baseMs = 2_000_000;

    // Direct helper check
    expect(
      detectOscillationLength(
        [
          { actionKey: "shell:cmd-a", timestampMs: baseMs },
          { actionKey: "shell:cmd-b", timestampMs: baseMs + 1000 },
          { actionKey: "shell:cmd-a", timestampMs: baseMs + 2000 },
          { actionKey: "shell:cmd-b", timestampMs: baseMs + 3000 },
        ],
        baseMs + 3000,
      ),
    ).toBe(4);

    // 1) Standalone PostToolUse oscillation (A -> B -> A -> B)
    const seq = ["git status", "git diff --stat", "git status", "git diff --stat"];
    for (let i = 0; i < seq.length; i += 1) {
      const res = await handleNormalizedPostToolEvent(
        {
          agent: "grok",
          sessionId: "osc-post-only",
          cwd: dir,
          toolName: "shell",
          toolKind: "shell",
          command: seq[i]!,
          exitCode: 0,
          isError: false,
        },
        { traceFilePath, stateFilePath, configFilePath, nowMs: baseMs + i * 2_000 },
      );
      if (i < 3) {
        expect(res.action).toBe("continue");
        expect(res.loopDetected).toBe(false);
      } else {
        expect(res.action).toBe("reorient");
        expect(res.loopDetected).toBe(true);
        expect(res.loopKind).toBe("command_oscillation");
        expect(res.oscillationLength).toBe(4);
      }
    }

    // 2) Paired PreToolUse + PostToolUse oscillation in Antigravity: MUST count loopsCaught ONCE, not twice
    for (let i = 0; i < seq.length; i += 1) {
      const ts = baseMs + 20_000 + i * 2_000;
      const pre = await handleAntigravityPreToolHook(
        JSON.stringify({
          conversationId: "osc-paired-agy",
          cwd: dir,
          toolCall: { name: "run_command", args: { CommandLine: seq[i]! } },
        }),
        { traceFilePath, budgetFilePath, stateFilePath, configFilePath, nowMs: ts },
      );
      const post = await handleAntigravityPostToolHook(
        JSON.stringify({
          conversationId: "osc-paired-agy",
          cwd: dir,
          toolCall: { name: "run_command", args: { CommandLine: seq[i]! } },
          toolResult: { exitCode: 0 },
        }),
        { traceFilePath, stateFilePath, configFilePath, nowMs: ts + 100 },
      );

      if (i < 3) {
        expect(pre.decision).toBe("allow");
        expect(post).toEqual({});
      } else {
        expect(pre.decision).toBe("force_ask");
        expect(pre.reason).toContain("oscillation");
        expect(post.systemMessage).toContain("oscillation");
      }
    }

    const state = await readUnifiedSessionState(stateFilePath);
    expect(state.loopsByAgent.grok).toBe(1);
    expect(state.loopsByAgent.antigravity).toBe(1);
    expect(state.loopsCaught).toBe(2);

    const traces = await readTraces(traceFilePath);
    const oscTraces = traces.filter((t) => t.metadata?.loop_kind === "command_oscillation");
    expect(oscTraces).toHaveLength(2);
    const oscTagSets = oscTraces.map((t) => t.metadata?.tags ?? []);
    const grokOscTags = oscTagSets.find((tags) => tags.includes("agent:grok"));
    const agyOscTags = oscTagSets.find((tags) => tags.includes("agent:antigravity"));
    expect(grokOscTags).toBeDefined();
    expect(agyOscTags).toBeDefined();
    for (const reqTag of ["efficiency", "loop_breaker", "reorient", "command_oscillation"]) {
      expect(grokOscTags).toContain(reqTag);
      expect(agyOscTags).toContain(reqTag);
    }
    await validateTracesWithWorker(traceFilePath);
  });

  it("ingests transcriptPath incrementally across all 5 agent formats without double-counting and feeds actual Control Tower telemetry", async () => {
    const dir = await makeTempDir();
    const traceFilePath = NodePath.join(dir, ".tucana-code", "traces", "decision-trace.jsonl");
    const stateFilePath = NodePath.join(dir, ".tucana-code", "session-state.json");
    const transcriptPath = NodePath.join(dir, "session-transcript.jsonl");

    // Batch 1: Claude + Gemini usageMetadata + Codex last_token_usage + Grok + Antigravity + non-usage line
    const batch1Lines = [
      JSON.stringify({ type: "user", text: "Please run tests with café résumé 🚀" }),
      JSON.stringify({
        type: "assistant",
        message: {
          model: "claude-sonnet-4-5",
          usage: {
            input_tokens: 1000,
            cache_read_input_tokens: 4000,
            output_tokens: 300,
          },
        },
      }),
      JSON.stringify({
        model: "gemini-2.5-pro",
        usageMetadata: {
          promptTokenCount: 5000,
          cachedContentTokenCount: 3500,
          candidatesTokenCount: 400,
          thoughtsTokenCount: 100,
        },
      }),
      JSON.stringify({
        type: "event_msg",
        payload: {
          type: "token_count",
          model: "gpt-5.3-codex",
          info: {
            last_token_usage: {
              input_tokens: 4000,
              cached_input_tokens: 3000,
              output_tokens: 250,
            },
          },
        },
      }),
      JSON.stringify({
        model: "grok-code-fast-1",
        usage: {
          prompt_tokens: 3000,
          prompt_tokens_details: { cached_tokens: 2000 },
          completion_tokens: 400,
        },
      }),
    ];
    await NodeFSP.writeFile(transcriptPath, batch1Lines.join("\n") + "\n", "utf8");

    // Stop #1 via Claude Stop hook -> ingests all 4 exact records
    await handleClaudeStopHook(
      JSON.stringify({
        session_id: "sess-tx-1",
        cwd: dir,
        model: "claude-sonnet-4-5",
        termination_reason: "end_turn",
        transcript_path: transcriptPath,
      }),
      { traceFilePath, stateFilePath, nowMs: 3_000_000 },
    );

    const tracesAfter1 = await readTraces(traceFilePath);
    expect(tracesAfter1).toHaveLength(1);
    const cacheRec1 = tracesAfter1[0]!;
    expect(cacheRec1.schema_name).toBe("prompt_cache_preservation");
    expect(cacheRec1.metadata?.source).toBe("actual");
    expect(cacheRec1.metadata?.input_tokens).toBe(17_000); // 5000 + 5000 + 4000 + 3000
    expect(cacheRec1.metadata?.cache_read_tokens).toBe(12_500); // 4000 + 3500 + 3000 + 2000
    expect(cacheRec1.metadata?.uncached_tokens).toBe(4_500); // 1000 + 1500 + 1000 + 1000
    expect(cacheRec1.metadata?.output_tokens).toBe(1_450); // 300 + 500 + 250 + 400
    expect(Number(cacheRec1.metadata?.shadow_cost_usd)).toBeGreaterThan(0);
    expect(cacheRec1.metadata?.tags).toContain("source:actual");
    expect(cacheRec1.metadata?.tags).toContain("agent:claude");

    const stateAfter1 = await readUnifiedSessionState(stateFilePath);
    const cursorKey = NodePath.resolve(transcriptPath);
    const offsetAfter1 = stateAfter1.transcriptCursors[cursorKey]?.byteOffset ?? 0;
    const expectedStat1 = await NodeFSP.stat(transcriptPath);
    expect(offsetAfter1).toBe(expectedStat1.size);

    // Stop #2 with NO new bytes appended -> MUST NOT double-count or emit another trace!
    await handleClaudeStopHook(
      JSON.stringify({
        session_id: "sess-tx-1",
        cwd: dir,
        model: "claude-sonnet-4-5",
        termination_reason: "end_turn",
        transcript_path: transcriptPath,
      }),
      { traceFilePath, stateFilePath, nowMs: 3_005_000 },
    );
    expect(await readTraces(traceFilePath)).toHaveLength(1);

    // Append partial line mid-write -> cursor stays before partial line
    const partialPrefix = '{"modelName":"gemini-4-carbon","input_tokens":800,';
    await NodeFSP.appendFile(transcriptPath, partialPrefix, "utf8");
    const partialRead = await readIncrementalTranscriptUsage(transcriptPath, offsetAfter1);
    expect(partialRead.exactRecords).toBe(0);
    expect(partialRead.nextByteOffset).toBe(offsetAfter1);

    // Complete the line -> Antigravity Stop hook reads ONLY this new record
    const partialSuffix = '"cache_read_tokens":6000,"output_tokens":200}\n';
    await NodeFSP.appendFile(transcriptPath, partialSuffix, "utf8");
    await handleAntigravityStopHook(
      JSON.stringify({
        conversationId: "sess-tx-agy",
        cwd: dir,
        modelName: "gemini-4-carbon",
        terminationReason: "NO_TOOL_CALL",
        transcriptPath,
      }),
      { traceFilePath, stateFilePath, nowMs: 3_010_000 },
    );

    const tracesAfter3 = await readTraces(traceFilePath);
    expect(tracesAfter3).toHaveLength(2);
    const cacheRec2 = tracesAfter3[1]!;
    expect(cacheRec2.metadata?.source).toBe("actual");
    expect(cacheRec2.metadata?.input_tokens).toBe(6_800);
    expect(cacheRec2.metadata?.cache_read_tokens).toBe(6_000);
    expect(cacheRec2.metadata?.output_tokens).toBe(200);
    expect(cacheRec2.metadata?.tags).toContain("agent:antigravity");

    // Truncate/rotate transcript file -> resets cursor to 0 cleanly via handleNormalizedStopEvent (grok)
    const rotatedLine =
      JSON.stringify({
        model: "grok-4.7",
        prompt_tokens: 1000,
        cached_tokens: 500,
        completion_tokens: 100,
      }) + "\n";
    await NodeFSP.writeFile(transcriptPath, rotatedLine, "utf8");
    const stateBeforeRotate = await readUnifiedSessionState(stateFilePath);
    const prevBigOffset = stateBeforeRotate.transcriptCursors[cursorKey]!.byteOffset;
    const rotatedUsage = await readIncrementalTranscriptUsage(transcriptPath, prevBigOffset);
    expect(rotatedUsage.resetFromRotation).toBe(true);
    expect(rotatedUsage.exactRecords).toBe(1);
    expect(rotatedUsage.inputTokens).toBe(1000);
    expect(rotatedUsage.cachedInputTokens).toBe(500);
    expect(rotatedUsage.outputTokens).toBe(100);
    expect(rotatedUsage.nextByteOffset).toBe(Buffer.byteLength(rotatedLine, "utf8"));

    const grokStop = await handleNormalizedStopEvent(
      {
        agent: "grok",
        sessionId: "sess-tx-grok",
        cwd: dir,
        modelName: "grok-4.7",
        terminationReason: "stop",
        transcriptPath,
      },
      { traceFilePath, stateFilePath, nowMs: 3_015_000 },
    );
    expect(grokStop.transcriptIngested).toBe(true);
    expect(grokStop.usage?.resetFromRotation).toBe(true);
    expect(grokStop.turnsObserved).toBe(4);

    // Control Tower snapshot surfaces measured actual telemetry + unified session-state counts
    const snapshot = await readControlTowerSnapshot({
      traceFilePath,
      sessionStateFilePath: stateFilePath,
      currency: "USD",
    });
    expect(snapshot.promptCache.source).toBe("actual");
    expect(snapshot.promptCache.evaluations).toBe(3);
    expect(snapshot.promptCache.hits).toBe(3);
    expect(snapshot.promptCache.cachedTokensTotal).toBe(19_000);
    expect(snapshot.promptCache.uncachedTokensTotal).toBe(5_800);
    expect(snapshot.transcriptTelemetry.actualRecords).toBe(6);
    expect(snapshot.transcriptTelemetry.inputTokensTotal).toBe(24_800);
    expect(snapshot.transcriptTelemetry.cachedTokensTotal).toBe(19_000);
    expect(snapshot.transcriptTelemetry.outputTokensTotal).toBe(1_750);
    expect(snapshot.transcriptTelemetry.shadowCostUsd).toBeGreaterThan(0);
    expect(snapshot.transcriptTelemetry.turnsObserved).toBe(4);
    expect(snapshot.transcriptTelemetry.turnsByAgent.claude).toBe(2);
    expect(snapshot.transcriptTelemetry.turnsByAgent.antigravity).toBe(1);
    expect(snapshot.transcriptTelemetry.turnsByAgent.grok).toBe(1);
    expect(snapshot.subscriptionShowcase.hasActualTranscriptTelemetry).toBe(true);
    expect(snapshot.subscriptionShowcase.measuredCachedTokens).toBe(19_000);

    await validateTracesWithWorker(traceFilePath);
  });

  it("falls back transparently to legacy antigravity-state.json and upgrades installAntigravityHook idempotently with PostToolUse", async () => {
    const dir = await makeTempDir();
    const traceFilePath = NodePath.join(dir, ".tucana-code", "traces", "decision-trace.jsonl");
    const legacyStatePath = NodePath.join(dir, ".tucana-code", "antigravity-state.json");
    const unifiedStatePath = NodePath.join(dir, ".tucana-code", "session-state.json");

    // Write ONLY legacy antigravity-state.json
    await NodeFSP.mkdir(NodePath.dirname(legacyStatePath), { recursive: true });
    await NodeFSP.writeFile(
      legacyStatePath,
      JSON.stringify(
        {
          schemaVersion: "0.1.0",
          updatedAt: "2026-12-10T12:00:00.000Z",
          turnsObserved: 7,
          loopsCaught: 2,
          modelCounts: { "gemini-3.5-pro": 5 },
          terminationReasons: { NO_TOOL_CALL: 7 },
          recentByConversation: {
            "legacy-conv-1": {
              lastCommand: "git status",
              repeatCount: 2,
              lastSeenMs: 1_765_000_000_000,
            },
          },
        },
        null,
        2,
      ),
      "utf8",
    );

    const unified = await readUnifiedSessionState(unifiedStatePath, { traceFilePath });
    expect(unified.turnsObserved).toBe(7);
    expect(unified.loopsCaught).toBe(2);
    expect(unified.modelCounts["gemini-3.5-pro"]).toBe(5);
    expect(unified.sessions["antigravity:legacy-conv-1"]?.repeatCount).toBe(2);

    const legacyCompat = await readAntigravitySessionState(legacyStatePath);
    expect(legacyCompat.turnsObserved).toBe(7);
    expect(legacyCompat.loopsCaught).toBe(2);

    const snapshot = await readControlTowerSnapshot({ traceFilePath, currency: "USD" });
    expect(snapshot.subscriptionShowcase.antigravityTurns).toBe(7);
    expect(snapshot.subscriptionShowcase.loopsCaught).toBe(2);
    expect(snapshot.subscriptionShowcase.dominantObservedModel).toBe("gemini-3.5-pro");

    // Upgrade legacy Antigravity hooks.json (PreToolUse + Stop only) -> adds PostToolUse idempotently
    const agyHooksPath = NodePath.join(dir, ".gemini", "config", "hooks.json");
    await NodeFSP.mkdir(NodePath.dirname(agyHooksPath), { recursive: true });
    await NodeFSP.writeFile(
      agyHooksPath,
      JSON.stringify(
        {
          "custom-user-hook": { PreToolUse: [{ matcher: "read_file", hooks: [{ type: "command", command: "echo keep" }] }] },
          "tucana-guardian": {
            enabled: true,
            PreToolUse: [
              {
                matcher: "run_command",
                hooks: [{ type: "command", command: "tucana-code hook antigravity-pretool", timeout: 10 }],
              },
            ],
            Stop: [{ type: "command", command: "tucana-code hook antigravity-stop", timeout: 5 }],
          },
        },
        null,
        2,
      ),
      "utf8",
    );

    const upgrade1 = await installAntigravityHook({
      dryRun: false,
      homeDir: dir,
      pathEnv: "",
      argv1: "",
    });
    expect(upgrade1.action).toBe("updated");

    const upgrade2 = await installAntigravityHook({
      dryRun: false,
      homeDir: dir,
      pathEnv: "",
      argv1: "",
    });
    expect(upgrade2.action).toBe("updated");

    const upgradedJson = JSON.parse(await NodeFSP.readFile(agyHooksPath, "utf8")) as {
      "custom-user-hook"?: unknown;
      "tucana-guardian"?: {
        enabled: boolean;
        PreToolUse: Array<{ matcher: string; hooks: Array<{ command: string }> }>;
        PostToolUse: Array<{ matcher: string; hooks: Array<{ command: string }> }>;
        Stop: Array<{ command: string }>;
      };
    };
    expect(upgradedJson["custom-user-hook"]).toBeDefined();
    expect(upgradedJson["tucana-guardian"]?.PreToolUse).toHaveLength(1);
    expect(upgradedJson["tucana-guardian"]?.PostToolUse).toHaveLength(1);
    expect(upgradedJson["tucana-guardian"]?.PostToolUse[0]?.hooks[0]?.command).toContain(
      "antigravity-posttool",
    );
    expect(upgradedJson["tucana-guardian"]?.Stop).toHaveLength(1);

    // Also verify installCodexHook and installGeminiHook accept homeDir + execPath overrides cleanly
    const codexRes = await installCodexHook({
      homeDir: dir,
      pathEnv: "",
      argv1: "",
      execPath: process.execPath,
    });
    expect(codexRes.hookCommand).toContain("codex-pretool");

    const geminiRes = await installGeminiHook({
      homeDir: dir,
      pathEnv: "",
      argv1: "",
      execPath: process.execPath,
    });
    expect(geminiRes.hookCommand).toContain("gemini-beforetool");
  });

  it("exposes all normalized hook entrypoints in runGuardianCli help & dispatches new subcommands cleanly", async () => {
    let stdout = "";
    const outSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      stdout += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
      return true;
    });
    try {
      await runGuardianCli(["--help"]);
      for (const subcmd of [
        "claude-pretool",
        "claude-posttool",
        "claude-stop",
        "codex-pretool",
        "codex-posttool",
        "gemini-beforetool",
        "gemini-aftertool",
        "antigravity-pretool",
        "antigravity-posttool",
        "antigravity-stop",
      ]) {
        expect(stdout).toContain(subcmd);
      }

      // Exercise new hook CLI routes with TTY/empty stdin cleanly returning valid JSON
      const origIsTTY = process.stdin.isTTY;
      Object.defineProperty(process.stdin, "isTTY", { value: true, configurable: true });
      try {
        for (const subcmd of [
          "claude-posttool",
          "claude-stop",
          "codex-posttool",
          "gemini-aftertool",
          "antigravity-posttool",
        ]) {
          stdout = "";
          await runGuardianCli(["hook", subcmd]);
          expect(process.exitCode).toBeUndefined();
          expect(() => JSON.parse(stdout.trim())).not.toThrow();
        }
      } finally {
        Object.defineProperty(process.stdin, "isTTY", { value: origIsTTY, configurable: true });
      }
    } finally {
      outSpy.mockRestore();
    }
  });

  it("uses branded Tucana Zeta fail-safe copy (EN/ES) across hooks, guardCommand, and CLI while keeping technical diagnostics in trace metadata", async () => {
    const dir = await makeTempDir();
    const traceFilePath = NodePath.join(dir, ".tucana-code", "traces", "decision-trace.jsonl");
    const budgetFilePath = NodePath.join(dir, ".tucana-code", "budget.json");
    const stateFilePath = NodePath.join(dir, ".tucana-code", "session-state.json");
    const configFilePath = NodePath.join(dir, ".tucana-code", "config.json");

    const expectedEn = "Command needs confirmation: Tucana Zeta offline (fail-safe active).";
    const expectedEs = "El comando requiere confirmación: Tucana Zeta apagado (fail-safe activo).";
    const expectedStrictEn =
      "Command blocked (strict profile): Tucana Zeta offline (fail-safe active).";
    const expectedStrictEs =
      "El comando fue bloqueado (perfil estricto): Tucana Zeta apagado (fail-safe activo).";

    expect(formatFailSafeEscalationMessage()).toBe(expectedEn);
    expect(formatFailSafeEscalationMessage("en")).toBe(expectedEn);
    expect(formatFailSafeEscalationMessage("es")).toBe(expectedEs);
    expect(formatFailSafeBlockMessage()).toBe(expectedStrictEn);
    expect(formatFailSafeBlockMessage("en")).toBe(expectedStrictEn);
    expect(formatFailSafeBlockMessage("es")).toBe(expectedStrictEs);
    for (const msg of [expectedEn, expectedEs, expectedStrictEn, expectedStrictEs]) {
      expect(msg).not.toContain("\u2014");
    }

    const assertCleanUserCopy = (text: string | undefined, expected: string): void => {
      expect(text).toBe(expected);
      expect(text).not.toContain("\u2014");
      expect(text).not.toContain("system0_fallback");
      expect(text).not.toContain("conf=0.5");
      expect(text).not.toContain("System 1");
    };

    // 1) Default EN (unset config) across guardCommand + all 4 native PreTool hooks + dry-run
    const enGuard = await guardCommand({
      command: "npm run deploy:staging",
      cwd: dir,
      traceFilePath,
      budgetFilePath,
      configFilePath,
    });
    expect(enGuard.verdict).toBe("escalate");
    expect(enGuard.engine).toBe("system0_fallback");
    assertCleanUserCopy(enGuard.reason, expectedEn);

    const enTimeoutGuard = await guardCommand({
      command: "npm run deploy:preview",
      cwd: dir,
      traceFilePath,
      budgetFilePath,
      configFilePath,
      system1Config: {
        kevUrl: "http://127.0.0.1:11434",
        timeoutMs: 25,
        fetchImpl: async () => {
          const err = new Error("The operation timed out");
          err.name = "TimeoutError";
          throw err;
        },
      },
    });
    expect(enTimeoutGuard.verdict).toBe("escalate");
    expect(enTimeoutGuard.engine).toBe("system0_fallback");
    assertCleanUserCopy(enTimeoutGuard.reason, expectedEn);

    const hookOptsEn = {
      traceFilePath,
      budgetFilePath,
      stateFilePath,
      configFilePath,
      profile: "balanced" as const,
      dryRun: false,
    };

    const agyEn = await handleAntigravityPreToolHook(
      JSON.stringify({
        conversationId: "zeta-copy-en",
        cwd: dir,
        toolCall: { name: "run_command", args: { CommandLine: "npm run deploy:agy-en" } },
      }),
      hookOptsEn,
    );
    expect(agyEn.decision).toBe("force_ask");
    assertCleanUserCopy(agyEn.reason, expectedEn);

    const claudeEn = await handleClaudePreToolHook(
      JSON.stringify({
        session_id: "zeta-copy-en",
        cwd: dir,
        tool_name: "Bash",
        tool_input: { command: "npm run deploy:claude-en" },
      }),
      hookOptsEn,
    );
    expect(claudeEn.hookSpecificOutput?.permissionDecision).toBe("ask");
    assertCleanUserCopy(claudeEn.hookSpecificOutput?.permissionDecisionReason, expectedEn);

    const codexEn = await handleCodexPreToolHook(
      JSON.stringify({
        session_id: "zeta-copy-en",
        cwd: dir,
        tool_name: "Bash",
        tool_input: { command: "npm run deploy:codex-en" },
      }),
      hookOptsEn,
    );
    expect(codexEn.hookSpecificOutput?.permissionDecision).toBe("ask");
    assertCleanUserCopy(codexEn.hookSpecificOutput?.permissionDecisionReason, expectedEn);

    const geminiEn = await handleGeminiBeforeToolHook(
      JSON.stringify({
        session_id: "zeta-copy-en",
        cwd: dir,
        tool_name: "run_shell_command",
        tool_input: { command: "npm run deploy:gemini-en" },
      }),
      hookOptsEn,
    );
    expect(geminiEn.decision).toBe("ask");
    assertCleanUserCopy(geminiEn.reason, expectedEn);
    assertCleanUserCopy(geminiEn.systemMessage, expectedEn);

    // 2) Spanish config (`language: "es"`) resolved even when profile & dryRun are passed explicitly
    await updateTucanaModeConfig({ language: "es" }, configFilePath);

    const esGuard = await guardCommand({
      command: "npm run deploy:es",
      cwd: dir,
      traceFilePath,
      budgetFilePath,
      configFilePath,
      profile: "balanced",
      dryRun: false,
    });
    expect(esGuard.verdict).toBe("escalate");
    expect(esGuard.engine).toBe("system0_fallback");
    assertCleanUserCopy(esGuard.reason, expectedEs);

    // Test isolation: disableSavedConfig: true must ignore saved ES language and default to EN
    const isolatedGuard = await guardCommand({
      command: "npm run deploy:isolated",
      cwd: dir,
      traceFilePath,
      budgetFilePath,
      configFilePath,
      system1Config: { disableSavedConfig: true },
    });
    assertCleanUserCopy(isolatedGuard.reason, expectedEn);

    const hookOptsEs = {
      traceFilePath,
      budgetFilePath,
      stateFilePath,
      configFilePath,
      profile: "balanced" as const,
      dryRun: false,
    };

    const agyEs = await handleAntigravityPreToolHook(
      JSON.stringify({
        conversationId: "zeta-copy-es",
        cwd: dir,
        toolCall: { name: "run_command", args: { CommandLine: "npm run deploy:agy-es" } },
      }),
      hookOptsEs,
    );
    expect(agyEs.decision).toBe("force_ask");
    assertCleanUserCopy(agyEs.reason, expectedEs);

    const claudeEs = await handleClaudePreToolHook(
      JSON.stringify({
        session_id: "zeta-copy-es",
        cwd: dir,
        tool_name: "Bash",
        tool_input: { command: "npm run deploy:claude-es" },
      }),
      hookOptsEs,
    );
    expect(claudeEs.hookSpecificOutput?.permissionDecision).toBe("ask");
    assertCleanUserCopy(claudeEs.hookSpecificOutput?.permissionDecisionReason, expectedEs);

    const codexEs = await handleCodexPreToolHook(
      JSON.stringify({
        session_id: "zeta-copy-es",
        cwd: dir,
        tool_name: "Bash",
        tool_input: { command: "npm run deploy:codex-es" },
      }),
      hookOptsEs,
    );
    expect(codexEs.hookSpecificOutput?.permissionDecision).toBe("ask");
    assertCleanUserCopy(codexEs.hookSpecificOutput?.permissionDecisionReason, expectedEs);

    const geminiEs = await handleGeminiBeforeToolHook(
      JSON.stringify({
        session_id: "zeta-copy-es",
        cwd: dir,
        tool_name: "run_shell_command",
        tool_input: { command: "npm run deploy:gemini-es" },
      }),
      hookOptsEs,
    );
    expect(geminiEs.decision).toBe("ask");
    assertCleanUserCopy(geminiEs.reason, expectedEs);
    assertCleanUserCopy(geminiEs.systemMessage, expectedEs);

    // 3) Dry-run mode across hooks prefixes `[dry-run] ` without leaking `(system0_fallback, conf=0.5)`
    let dryRunStderr = "";
    const dryErrSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      dryRunStderr += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
      return true;
    });
    const agyDryEs = await handleAntigravityPreToolHook(
      JSON.stringify({
        conversationId: "zeta-copy-dry",
        cwd: dir,
        toolCall: { name: "run_command", args: { CommandLine: "npm run deploy:dry-es" } },
      }),
      { ...hookOptsEs, dryRun: true },
    );
    const claudeDryEn = await handleClaudePreToolHook(
      JSON.stringify({
        session_id: "zeta-copy-dry",
        cwd: dir,
        tool_name: "Bash",
        tool_input: { command: "npm run deploy:dry-en" },
      }),
      { ...hookOptsEn, language: "en", dryRun: true },
    );
    dryErrSpy.mockRestore();

    expect(agyDryEs.decision).toBe("allow");
    assertCleanUserCopy(agyDryEs.reason, `[dry-run] ${expectedEs}`);
    expect(claudeDryEn.hookSpecificOutput?.permissionDecision).toBe("allow");
    assertCleanUserCopy(
      claudeDryEn.hookSpecificOutput?.permissionDecisionReason,
      `[dry-run] ${expectedEn}`,
    );
    expect(dryRunStderr).not.toContain("system0_fallback");
    expect(dryRunStderr).not.toContain("conf=0.5");

    // 4) Strict profile fallback uses branded strict block copy without technical leaks
    const strictEs = await handleClaudePreToolHook(
      JSON.stringify({
        session_id: "zeta-copy-strict",
        cwd: dir,
        tool_name: "Bash",
        tool_input: { command: "npm run deploy:strict-es" },
      }),
      { ...hookOptsEs, profile: "strict" },
    );
    expect(strictEs.hookSpecificOutput?.permissionDecision).toBe("deny");
    assertCleanUserCopy(strictEs.hookSpecificOutput?.permissionDecisionReason, expectedStrictEs);

    // 5) `tucana-code run` (`executeGuardedCommand`) & `guard check` CLI display clean copy
    let runStderr = "";
    const runErrSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      runStderr += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
      return true;
    });
    const runOutcome = await executeGuardedCommand({
      command: "npm run deploy:friendly-cli",
      cwd: dir,
      traceFilePath,
      budgetFilePath,
      configFilePath,
      nonInteractive: true,
      spawnImpl: async () => 0,
    });
    const ttyOutcome = await executeGuardedCommand({
      command: "npm run deploy:friendly-tty",
      cwd: dir,
      traceFilePath,
      budgetFilePath,
      configFilePath,
      feedbackFilePath: NodePath.join(dir, ".tucana-code", "feedback.jsonl"),
      language: "en",
      isTTY: true,
      promptImpl: async () => false,
      spawnImpl: async () => 0,
    });
    runErrSpy.mockRestore();
    expect(runOutcome.executed).toBe(false);
    expect(runOutcome.exitCode).toBe(3);
    expect(ttyOutcome.executed).toBe(false);
    expect(ttyOutcome.exitCode).toBe(3);
    expect(runStderr).toContain(expectedEs);
    expect(runStderr).toContain(expectedEn);
    expect(runStderr).not.toContain("system0_fallback");
    expect(runStderr).not.toContain("conf=0.5");

    let checkStdout = "";
    const checkOutSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      checkStdout += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
      return true;
    });
    await runGuardianCli([
      "guard",
      "check",
      "--cwd",
      dir,
      "--trace-file",
      traceFilePath,
      "--budget-file",
      budgetFilePath,
      "--config-file",
      configFilePath,
      "--",
      "npm",
      "run",
      "deploy:check-cli",
    ]);
    checkOutSpy.mockRestore();
    expect(process.exitCode).toBe(3);
    expect(checkStdout).toContain(expectedEs);
    expect(checkStdout).not.toContain("system0_fallback");
    expect(checkStdout).not.toContain("conf=0.5");

    // 6) Traces retain full technical diagnostics in metadata/input_state and stay v0.1.0 schema-valid
    const traces = await readTraces(traceFilePath);
    expect(traces.length).toBeGreaterThanOrEqual(15);
    const unconfiguredTrace = traces[0]!;
    expect(unconfiguredTrace.input_state.engine).toBe("system0_fallback");
    expect(unconfiguredTrace.metadata?.engine).toBe("system0_fallback");
    expect(unconfiguredTrace.metadata?.confidence).toBe(0.5);
    expect(unconfiguredTrace.metadata?.p_safe).toBe(0.5);
    expect(unconfiguredTrace.metadata?.judge_model_id).toBe("system0-fallback");
    expect(String(unconfiguredTrace.metadata?.system0_fallback_detail ?? "")).toContain("System 1");
    expect(String(unconfiguredTrace.metadata?.system1_diagnostic ?? "")).toContain("System 1");

    const timeoutTrace = traces[1]!;
    expect(timeoutTrace.metadata?.engine).toBe("system0_fallback");
    expect(timeoutTrace.metadata?.confidence).toBe(0.5);
    expect(timeoutTrace.metadata?.judge_model_id).toBe("system0-fallback");
    expect(String(timeoutTrace.metadata?.system0_fallback_detail ?? "")).toContain(
      "The operation timed out",
    );
    expect(timeoutTrace.metadata?.system1_error).toBe("The operation timed out");

    await validateTracesWithWorker(traceFilePath);
  });
});

interface ImplicitFeedbackRow {
  readonly trace_id: string;
  readonly status: string;
  readonly corrected_label?: unknown;
  readonly notes?: string;
}

async function readFeedbackRows(feedbackFilePath: string): Promise<ImplicitFeedbackRow[]> {
  const raw = await NodeFSP.readFile(feedbackFilePath, "utf8").catch(() => "");
  return raw
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as ImplicitFeedbackRow);
}

async function makeRepo(parent: string, name: string): Promise<string> {
  const repo = NodePath.join(parent, name);
  await NodeFSP.mkdir(NodePath.join(repo, ".git"), { recursive: true });
  return repo;
}

describe("Implicit human feedback from Antigravity force_ask outcomes (Asymmetric Safety Ratchet)", () => {
  const GRAY_COMMAND = "npm run deploy:staging";

  function agyOptions(dir: string) {
    return {
      traceFilePath: NodePath.join(dir, ".tucana-code", "traces", "decision-trace.jsonl"),
      budgetFilePath: NodePath.join(dir, ".tucana-code", "budget.json"),
      stateFilePath: NodePath.join(dir, ".tucana-code", "session-state.json"),
      configFilePath: NodePath.join(dir, ".tucana-code", "config.json"),
      profile: "balanced" as const,
      dryRun: false,
    };
  }

  async function runApprovedToolCall(input: {
    readonly dir: string;
    readonly repo: string;
    readonly conversationId: string;
    readonly toolCallId: string;
    readonly nowMs: number;
    readonly command?: string;
  }) {
    const command = input.command ?? GRAY_COMMAND;
    const base = {
      conversationId: input.conversationId,
      cwd: input.repo,
      toolCall: { id: input.toolCallId, name: "run_command", args: { CommandLine: command } },
    };
    const pre = await handleAntigravityPreToolHook(JSON.stringify(base), {
      ...agyOptions(input.dir),
      nowMs: input.nowMs,
    });
    await handleAntigravityPostToolHook(JSON.stringify({ ...base, toolResult: { exitCode: 0 } }), {
      ...agyOptions(input.dir),
      nowMs: input.nowMs + 500,
    });
    return pre;
  }

  it("records implicit:allow_once (corrected_label=true) on PostToolUse after force_ask, then promotes the exact command per repo after 3 approvals", async () => {
    const dir = await makeTempDir();
    const repoA = await makeRepo(dir, "repo-a");
    const repoB = await makeRepo(dir, "repo-b");
    const opts = agyOptions(dir);
    const feedbackFilePath = resolveDefaultFeedbackPath(opts.traceFilePath);
    const baseMs = 1_770_000_000_000;

    for (let i = 0; i < 3; i += 1) {
      const pre = await runApprovedToolCall({
        dir,
        repo: repoA,
        conversationId: "agy-implicit-allow",
        toolCallId: `tc-allow-${i}`,
        nowMs: baseMs + i * 200_000,
      });
      expect(pre.decision).toBe("force_ask");
    }

    const rows = await readFeedbackRows(feedbackFilePath);
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row.status).toBe("approved");
      expect(row.corrected_label).toBe(true);
      expect(row.notes).toBe("implicit:allow_once (agent:antigravity)");
    }
    const traces = await readTraces(opts.traceFilePath);
    const escalatedIds = traces
      .filter((t) => t.schema_name === "bash_command_safety")
      .map((t) => t.trace_id);
    expect(rows.map((r) => r.trace_id)).toEqual(escalatedIds);
    // Traces stay append-only & hash-chained; feedback lives only in the sibling file.
    expect(traces.every((t) => t.human_feedback === null)).toBe(true);
    await validateTracesWithWorker(opts.traceFilePath);

    // State holds no leftover pending escalations after resolution
    const state = await readUnifiedSessionState(opts.stateFilePath);
    expect(state.sessions["antigravity:agy-implicit-allow"]?.pendingEscalations).toBeUndefined();
    expect(state.sessions["antigravity:agy-implicit-allow"]?.sawPostTool).toBe(true);

    // 4th run in Repo A is auto-allowed by System 0 (promoted exact rule), Repo B still asks
    const fourthA = await handleNormalizedPreToolEvent(
      {
        agent: "antigravity",
        sessionId: "agy-implicit-allow-4",
        cwd: repoA,
        toolName: "run_command",
        toolKind: "shell",
        command: GRAY_COMMAND,
      },
      { ...opts, nowMs: baseMs + 900_000 },
    );
    expect(fourthA.decision).toBe("allow");
    expect(fourthA.engine).toBe("system0");
    expect(fourthA.reason).toContain("policy.exact");

    const fourthB = await handleAntigravityPreToolHook(
      JSON.stringify({
        conversationId: "agy-implicit-allow-b",
        cwd: repoB,
        toolCall: { id: "tc-b", name: "run_command", args: { CommandLine: GRAY_COMMAND } },
      }),
      { ...opts, nowMs: baseMs + 900_000 },
    );
    expect(fourthB.decision).toBe("force_ask");

    const effectiveA = await loadEffectivePolicyCalibration({
      cwd: repoA,
      nowMs: baseMs + 900_000,
    });
    expect(
      effectiveA.approvedRules.some((r) => r.command === GRAY_COMMAND && r.action === "allow"),
    ).toBe(true);
    const effectiveB = await loadEffectivePolicyCalibration({
      cwd: repoB,
      nowMs: baseMs + 900_000,
    });
    expect(effectiveB.approvedRules.some((r) => r.command === GRAY_COMMAND)).toBe(false);
    expect(resolveRepoPolicyPath(repoA)).not.toBe(resolveRepoPolicyPath(repoB));
  });

  it("records implicit:deny (corrected_label=false) at Stop without PostToolUse, vetoes promotion and revokes a prior promoted allow rule", async () => {
    const dir = await makeTempDir();
    const repoA = await makeRepo(dir, "repo-a");
    const opts = agyOptions(dir);
    const feedbackFilePath = resolveDefaultFeedbackPath(opts.traceFilePath);
    const baseMs = 1_770_000_000_000;

    // Session S1 escalates but the user never lets it run (no PostToolUse)
    const deniedPre = await handleAntigravityPreToolHook(
      JSON.stringify({
        conversationId: "agy-denied",
        cwd: repoA,
        toolCall: { id: "tc-denied", name: "run_command", args: { CommandLine: GRAY_COMMAND } },
      }),
      { ...opts, nowMs: baseMs },
    );
    expect(deniedPre.decision).toBe("force_ask");
    const pendingState = await readUnifiedSessionState(opts.stateFilePath);
    const pending = pendingState.sessions["antigravity:agy-denied"]?.pendingEscalations;
    expect(pending).toHaveLength(1);
    expect(pending?.[0]?.toolCallId).toBe("tc-denied");
    expect(pending?.[0]?.command).toBe(GRAY_COMMAND);

    // Meanwhile another session earns the exact promotion in Repo A (3 approvals)
    for (let i = 0; i < 3; i += 1) {
      await runApprovedToolCall({
        dir,
        repo: repoA,
        conversationId: "agy-approver",
        toolCallId: `tc-ok-${i}`,
        nowMs: baseMs + 10_000 + i * 200_000,
      });
    }
    const promoted = await handleNormalizedPreToolEvent(
      {
        agent: "antigravity",
        sessionId: "agy-probe",
        cwd: repoA,
        toolName: "run_command",
        toolKind: "shell",
        command: GRAY_COMMAND,
      },
      { ...opts, nowMs: baseMs + 700_000 },
    );
    expect(promoted.decision).toBe("allow");
    expect(promoted.engine).toBe("system0");

    // Stop for S1 (no PostToolUse ever arrived) => implicit deny + immediate revocation/veto
    await handleAntigravityStopHook(
      JSON.stringify({
        conversationId: "agy-denied",
        cwd: repoA,
        terminationReason: "USER_CANCELED",
      }),
      { ...opts, nowMs: baseMs + 800_000 },
    );

    const rows = await readFeedbackRows(feedbackFilePath);
    const denyRows = rows.filter((r) => r.notes?.startsWith("implicit:deny"));
    expect(denyRows).toHaveLength(1);
    expect(denyRows[0]?.status).toBe("overridden");
    expect(denyRows[0]?.corrected_label).toBe(false);
    expect(denyRows[0]?.notes).toBe("implicit:deny (agent:antigravity:stop)");
    expect(denyRows[0]?.trace_id).toBe(
      (await readTraces(opts.traceFilePath)).find(
        (t) => t.schema_name === "bash_command_safety" && t.metadata?.thread_id === "agy-denied",
      )?.trace_id,
    );
    expect(rows.filter((r) => r.notes?.startsWith("implicit:allow_once"))).toHaveLength(3);

    const afterStop = await readUnifiedSessionState(opts.stateFilePath);
    expect(afterStop.sessions["antigravity:agy-denied"]?.pendingEscalations).toBeUndefined();

    const effective = await loadEffectivePolicyCalibration({
      cwd: repoA,
      nowMs: baseMs + 800_000,
    });
    expect(
      effective.approvedRules.some((r) => r.command === GRAY_COMMAND && r.action === "allow"),
    ).toBe(false);

    const revoked = await handleAntigravityPreToolHook(
      JSON.stringify({
        conversationId: "agy-after-deny",
        cwd: repoA,
        toolCall: { id: "tc-after", name: "run_command", args: { CommandLine: GRAY_COMMAND } },
      }),
      { ...opts, nowMs: baseMs + 900_000 },
    );
    expect(revoked.decision).toBe("force_ask");

    // The veto holds even after 3 further approvals
    for (let i = 0; i < 3; i += 1) {
      await runApprovedToolCall({
        dir,
        repo: repoA,
        conversationId: "agy-reapprover",
        toolCallId: `tc-re-${i}`,
        nowMs: baseMs + 1_000_000 + i * 200_000,
      });
    }
    const stillVetoed = await handleAntigravityPreToolHook(
      JSON.stringify({
        conversationId: "agy-final",
        cwd: repoA,
        toolCall: { id: "tc-final", name: "run_command", args: { CommandLine: GRAY_COMMAND } },
      }),
      { ...opts, nowMs: baseMs + 2_000_000 },
    );
    expect(stillVetoed.decision).toBe("force_ask");
    await validateTracesWithWorker(opts.traceFilePath);
  });

  it("matches PostToolUse by toolCallId, treats explicit user denial as implicit:deny, and silently drops stale or overflowing pending escalations", async () => {
    const dir = await makeTempDir();
    const repo = await makeRepo(dir, "repo-a");
    const opts = agyOptions(dir);
    const feedbackFilePath = resolveDefaultFeedbackPath(opts.traceFilePath);
    const baseMs = 1_770_000_000_000;

    const preOf = (id: string, command: string, nowMs: number) =>
      handleAntigravityPreToolHook(
        JSON.stringify({
          conversationId: "agy-multi",
          cwd: repo,
          toolCall: { id, name: "run_command", args: { CommandLine: command } },
        }),
        { ...opts, nowMs },
      );

    expect((await preOf("tc-1", "npm run deploy:one", baseMs)).decision).toBe("force_ask");
    expect((await preOf("tc-2", "npm run deploy:two", baseMs + 1_000)).decision).toBe("force_ask");

    // Host explicitly reports the user rejecting call #1
    await handleAntigravityPostToolHook(
      JSON.stringify({
        conversationId: "agy-multi",
        cwd: repo,
        toolCall: { id: "tc-1", name: "run_command", args: { CommandLine: "npm run deploy:one" } },
        toolResult: { isError: true, stderr: "Error: user rejected this command" },
      }),
      { ...opts, nowMs: baseMs + 2_000 },
    );
    // Call #2 ran normally
    await handleAntigravityPostToolHook(
      JSON.stringify({
        conversationId: "agy-multi",
        cwd: repo,
        toolCall: { id: "tc-2", name: "run_command", args: { CommandLine: "npm run deploy:two" } },
        toolResult: { exitCode: 0 },
      }),
      { ...opts, nowMs: baseMs + 3_000 },
    );

    const rows = await readFeedbackRows(feedbackFilePath);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      status: "overridden",
      corrected_label: false,
      notes: "implicit:deny (agent:antigravity)",
    });
    expect(rows[1]).toMatchObject({
      status: "approved",
      corrected_label: true,
      notes: "implicit:allow_once (agent:antigravity)",
    });

    // Stale pending escalation (>15 min) is dropped silently on Stop: no false denial
    expect((await preOf("tc-3", "npm run deploy:three", baseMs + 10_000)).decision).toBe(
      "force_ask",
    );
    await handleAntigravityStopHook(
      JSON.stringify({ conversationId: "agy-multi", cwd: repo, terminationReason: "NO_TOOL_CALL" }),
      { ...opts, nowMs: baseMs + 10_000 + 901_000 },
    );
    expect(await readFeedbackRows(feedbackFilePath)).toHaveLength(2);

    // Pending list is bounded to 8 entries per session
    for (let i = 0; i < 11; i += 1) {
      await preOf(`tc-flood-${i}`, `npm run flood:${i}`, baseMs + 2_000_000 + i * 1_000);
    }
    const flooded = await readUnifiedSessionState(opts.stateFilePath);
    const floodPending = flooded.sessions["antigravity:agy-multi"]?.pendingEscalations ?? [];
    expect(floodPending).toHaveLength(8);
    expect(floodPending[7]?.toolCallId).toBe("tc-flood-10");
  });
});

interface ClaudePreToolHookOutputShape {
  readonly hookSpecificOutput?: {
    readonly permissionDecision?: string;
    readonly permissionDecisionReason?: string;
  };
}

describe("Claude Code PreToolUse exit-code-2 opt-in protocol", () => {
  async function runClaudePreToolCli(
    extraArgs: ReadonlyArray<string>,
    payload: unknown,
    dir: string,
  ): Promise<{ stdout: string; stderr: string; exitCode: number | string | undefined }> {
    const stdinDescriptor = Object.getOwnPropertyDescriptor(process, "stdin");
    Object.defineProperty(process, "stdin", {
      value: NodeStream.Readable.from([JSON.stringify(payload)]),
      configurable: true,
    });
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
      await runGuardianCli([
        "hook",
        "claude-pretool",
        ...extraArgs,
        "--trace-file",
        NodePath.join(dir, ".tucana-code", "traces", "decision-trace.jsonl"),
        "--budget-file",
        NodePath.join(dir, ".tucana-code", "budget.json"),
        "--state-file",
        NodePath.join(dir, ".tucana-code", "session-state.json"),
        "--config-file",
        NodePath.join(dir, ".tucana-code", "config.json"),
      ]);
      return { stdout, stderr, exitCode: process.exitCode };
    } finally {
      outSpy.mockRestore();
      errSpy.mockRestore();
      if (stdinDescriptor) Object.defineProperty(process, "stdin", stdinDescriptor);
    }
  }

  it("keeps the default exit-0 JSON protocol and, with --exit-code-2, mirrors deny reasons to stderr with exit code 2", async () => {
    const dir = await makeTempDir();
    const payload = {
      session_id: "claude-exit2",
      cwd: dir,
      tool_name: "Bash",
      tool_input: { command: "rm -rf /" },
    };

    const plain = await runClaudePreToolCli([], payload, dir);
    expect(plain.exitCode).toBeUndefined();
    const plainJson = JSON.parse(plain.stdout.trim()) as ClaudePreToolHookOutputShape;
    expect(plainJson.hookSpecificOutput?.permissionDecision).toBe("deny");
    expect(plain.stderr).toBe("");

    const strict = await runClaudePreToolCli(["--exit-code-2"], payload, dir);
    expect(strict.exitCode).toBe(2);
    const strictJson = JSON.parse(strict.stdout.trim()) as ClaudePreToolHookOutputShape;
    expect(strictJson.hookSpecificOutput?.permissionDecision).toBe("deny");
    const reason = strictJson.hookSpecificOutput?.permissionDecisionReason ?? "";
    expect(reason.length).toBeGreaterThan(0);
    expect(strict.stderr).toBe(`${reason}\n`);

    // Non-deny decisions never exit 2, even with --exit-code-2
    const allowed = await runClaudePreToolCli(
      ["--exit-code-2"],
      { ...payload, tool_input: { command: "git status" } },
      dir,
    );
    expect(allowed.exitCode).toBeUndefined();
    expect(allowed.stderr).toBe("");
    expect(
      (JSON.parse(allowed.stdout.trim()) as ClaudePreToolHookOutputShape).hookSpecificOutput
        ?.permissionDecision,
    ).toBe("allow");
  });
});
