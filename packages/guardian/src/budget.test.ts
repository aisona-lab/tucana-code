// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS CLI tests.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { DECISION_TRACE_SCHEMA_VERSION, type DecisionTraceRecord } from "@tucana/jev-core";
import { appendDecisionTraceJsonl } from "@tucana/jev-core/jsonl";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import {
  checkKillSwitch,
  DEFAULT_FX_RATES,
  DEFAULT_SOFT_WARN_PCT,
  evaluateKillSwitchFromState,
  formatLocalCurrency,
  isSupportedCurrency,
  normalizeSoftWarnPct,
  readBudgetState,
  recordUsageSpend,
  resolveModelRateCard,
  setBudgetPolicy,
  SUPPORTED_CURRENCIES,
  todayUtcDay,
  type BudgetState,
  type LocalCurrency,
} from "./budget.ts";
import { runBudgetCli, runTraceCli } from "./budgetCli.ts";
import { guardCommand } from "./guardian.ts";
import { ingestUsageLogFile, parseUsageLogContent } from "./sessionUsage.ts";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "tucana-budget-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  process.exitCode = undefined;
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await NodeFSP.rm(dir, { recursive: true, force: true });
  }
});

function spyZeroNetwork(): ReturnType<typeof vi.spyOn> {
  return vi.spyOn(globalThis, "fetch").mockImplementation(() => {
    throw new Error("Network calls are forbidden in local budget/sessionUsage modules");
  });
}

async function captureCliOutput(fn: () => Promise<void>): Promise<{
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

describe("LATAM and EUR currency formatting and policy support", () => {
  it("supports and formats all 8 currencies (USD, MXN, COP, ARS, BRL, CLP, PEN, EUR)", async () => {
    expect(SUPPORTED_CURRENCIES).toEqual(["USD", "MXN", "COP", "ARS", "BRL", "CLP", "PEN", "EUR"]);

    const expectedFormats: Readonly<Record<LocalCurrency, string>> = {
      USD: "$1.50",
      MXN: "MX$30.15",
      COP: "COL$6570",
      ARS: "ARS$1523",
      BRL: "R$8.70",
      CLP: "CLP$1463",
      PEN: "S/5.66",
      EUR: "€1.38",
    };

    const dir = await makeTempDir();
    const budgetFilePath = NodePath.join(dir, "budget.json");

    for (const currency of SUPPORTED_CURRENCIES) {
      expect(isSupportedCurrency(currency)).toBe(true);
      expect(formatLocalCurrency(1.5, currency, DEFAULT_FX_RATES)).toBe(expectedFormats[currency]);

      const state = await setBudgetPolicy({
        currency,
        threadLimitUsd: 1.5,
        budgetFilePath,
      });
      expect(state.currency).toBe(currency);

      const check = await checkKillSwitch({ threadId: "t-curr", budgetFilePath });
      expect(check.currency).toBe(currency);
      expect(check.formattedLimit).toBe(expectedFormats[currency]);
    }

    expect(isSupportedCurrency("JPY")).toBe(false);
  });
});

describe("Actual vs estimated vs mixed kill-switch disclosure", () => {
  it("discloses [actual], [estimated], and [mixed] tags on kill-switch halts", async () => {
    const fetchSpy = spyZeroNetwork();
    const dir = await makeTempDir();

    // 1) Actual spend halt
    const actualPath = NodePath.join(dir, "actual.json");
    await setBudgetPolicy({ currency: "USD", threadLimitUsd: 0.05, budgetFilePath: actualPath });
    await recordUsageSpend({
      costUsd: 0.06,
      threadId: "t-actual",
      model: "claude-sonnet-5-5",
      exactCostProvided: true,
      budgetFilePath: actualPath,
    });
    const actualCheck = await checkKillSwitch({ threadId: "t-actual", budgetFilePath: actualPath });
    expect(actualCheck.halted).toBe(true);
    expect(actualCheck.scope).toBe("thread");
    expect(actualCheck.usageSource).toBe("actual");
    expect(actualCheck.reason).toContain("[actual]");

    // 2) Estimated spend halt (heuristic fallback default when no exact tokens/cost provided)
    const estPath = NodePath.join(dir, "estimated.json");
    await setBudgetPolicy({ currency: "MXN", threadLimitUsd: 0.05, budgetFilePath: estPath });
    await recordUsageSpend({
      costUsd: 0.06,
      threadId: "t-est",
      budgetFilePath: estPath,
    });
    const estCheck = await checkKillSwitch({ threadId: "t-est", budgetFilePath: estPath });
    expect(estCheck.halted).toBe(true);
    expect(estCheck.scope).toBe("thread");
    expect(estCheck.usageSource).toBe("estimated");
    expect(estCheck.reason).toContain("[estimated]");
    expect(estCheck.reason).toContain("MX$");

    // 3) Mixed spend halt (actual + estimated on same thread / daily limit)
    const mixedPath = NodePath.join(dir, "mixed.json");
    await setBudgetPolicy({ currency: "BRL", dailyLimitUsd: 0.1, budgetFilePath: mixedPath });
    await recordUsageSpend({
      costUsd: 0.05,
      threadId: "t-mix",
      source: "actual",
      model: "gpt-5.4",
      budgetFilePath: mixedPath,
    });
    await recordUsageSpend({
      costUsd: 0.06,
      threadId: "t-mix",
      source: "estimated",
      model: "unknown-heuristic",
      budgetFilePath: mixedPath,
    });
    const mixedCheck = await checkKillSwitch({ threadId: "t-mix", budgetFilePath: mixedPath });
    expect(mixedCheck.halted).toBe(true);
    expect(mixedCheck.scope).toBe("daily");
    expect(mixedCheck.usageSource).toBe("mixed");
    expect(mixedCheck.reason).toContain("[mixed]");
    expect(mixedCheck.reason).toContain("R$");

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("stays backwards-compatible with legacy budget.json and tags legacy spend [estimated]", async () => {
    const dir = await makeTempDir();
    const legacyPath = NodePath.join(dir, "legacy-budget.json");
    const today = todayUtcDay();

    await NodeFSP.writeFile(
      legacyPath,
      JSON.stringify({
        schemaVersion: "0.1.0",
        currency: "COP",
        fxRates: DEFAULT_FX_RATES,
        threadLimitUsd: 0.02,
        dailyLimitUsd: 1.0,
        dailySpendUsd: { [today]: 0.03 },
        threadSpendUsd: { "legacy-thread": 0.03 },
      }),
      "utf8",
    );

    const state = await readBudgetState(legacyPath);
    expect(state.dailySpendSource).toEqual({});
    expect(state.spendSourceByThread).toEqual({});

    const check = await checkKillSwitch({
      threadId: "legacy-thread",
      budgetFilePath: legacyPath,
    });
    expect(check.halted).toBe(true);
    expect(check.usageSource).toBe("estimated");
    expect(check.reason).toContain("[estimated]");
    expect(check.reason).toContain("COL$");

    const idleCheck = await checkKillSwitch({
      threadId: "brand-new-thread",
      budgetFilePath: NodePath.join(dir, "missing.json"),
    });
    expect(idleCheck.halted).toBe(false);
    expect(idleCheck.usageSource).toBe("none");
  });
});

describe("sessionUsage.ts local log ingestion (0 network)", () => {
  it("parses Claude Code local JSONL session logs with costUSD and message.usage tokens", () => {
    const fetchSpy = spyZeroNetwork();
    const now = new Date("2026-12-01T10:00:00.000Z");

    const claudeJsonl = [
      JSON.stringify({ type: "user", sessionId: "claude-sess-1", message: { content: "hi" } }),
      JSON.stringify({
        type: "assistant",
        timestamp: "2026-12-01T10:01:00.000Z",
        sessionId: "claude-sess-1",
        costUSD: 0.0185,
        message: {
          model: "claude-sonnet-4-5-20250929",
          usage: {
            input_tokens: 1500,
            cache_read_input_tokens: 4000,
            output_tokens: 420,
          },
        },
      }),
      JSON.stringify({
        type: "assistant",
        timestamp: "2026-12-01T10:02:00.000Z",
        sessionId: "claude-sess-1",
        message: {
          model: "claude-3-5-sonnet-20241022",
          usage: {
            input_tokens: 2000,
            cache_read_input_tokens: 1000,
            output_tokens: 500,
          },
        },
      }),
    ].join("\n");

    const parsed = parseUsageLogContent(claudeJsonl, { now });
    expect(parsed.recordCount).toBe(2);
    expect(parsed.actualCount).toBe(2);
    expect(parsed.estimatedCount).toBe(0);
    expect(parsed.source).toBe("actual");
    expect(parsed.inputTokens).toBe(8500);
    expect(parsed.outputTokens).toBe(920);
    // Entry 1: 0.0185; Entry 2: (2000*3 + 1000*0.3 + 500*15)/1e6 = 0.0138
    expect(parsed.actualCostUsd).toBeCloseTo(0.0323, 6);
    expect(parsed.entries[0]?.threadId).toBe("claude-sess-1");
    expect(parsed.entries[0]?.provider).toBe("claude-code");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("parses OpenRouter / DeepSeek / OpenAI / Anthropic logs and distinguishes heuristic estimates", async () => {
    const fetchSpy = spyZeroNetwork();
    const dir = await makeTempDir();
    const budgetFilePath = NodePath.join(dir, "budget.json");
    const logPath = NodePath.join(dir, "openrouter-usage.jsonl");
    const todayIso = `${todayUtcDay()}T09:15:00.000Z`;

    await setBudgetPolicy({
      currency: "PEN",
      threadLimitUsd: 0.01,
      budgetFilePath,
    });

    const lines = [
      // OpenRouter exact total_cost + prompt/completion tokens
      JSON.stringify({
        id: "gen-or-1",
        model: "deepseek/deepseek-chat",
        created_at: todayIso,
        usage: {
          prompt_tokens: 3000,
          completion_tokens: 600,
          total_cost: 0.0085,
          prompt_tokens_details: { cached_tokens: 1000 },
        },
      }),
      // OpenAI exact token counts (known model -> actual)
      JSON.stringify({
        model: "gpt-4o-mini",
        created_at: todayIso,
        usage: {
          prompt_tokens: 4000,
          completion_tokens: 1000,
        },
      }),
      // Heuristic fallback (unknown model + estimated tokens -> estimated)
      JSON.stringify({
        model: "custom-finetuned-local",
        created_at: todayIso,
        estimated_input_tokens: 1000,
        estimated_output_tokens: 200,
      }),
    ].join("\n");

    await NodeFSP.writeFile(logPath, lines + "\n", "utf8");

    const { parsed, state } = await ingestUsageLogFile({
      logFilePath: logPath,
      budgetFilePath,
      threadId: "or-thread-1",
    });

    expect(parsed.recordCount).toBe(3);
    expect(parsed.actualCount).toBe(2);
    expect(parsed.estimatedCount).toBe(1);
    expect(parsed.source).toBe("mixed");
    // Entry 1: 0.0085; Entry 2: (4000*0.15 + 1000*0.6)/1e6 = 0.0012; Entry 3: (1000*3 + 200*15)/1e6 = 0.006
    expect(parsed.actualCostUsd).toBeCloseTo(0.0097, 6);
    expect(parsed.estimatedCostUsd).toBeCloseTo(0.006, 6);
    expect(parsed.totalCostUsd).toBeCloseTo(0.0157, 6);
    expect(state.spendSourceByThread?.["or-thread-1"]).toBe("mixed");

    const check = await checkKillSwitch({ threadId: "or-thread-1", budgetFilePath });
    expect(check.halted).toBe(true);
    expect(check.usageSource).toBe("mixed");
    expect(check.reason).toContain("[mixed]");
    expect(check.reason).toContain("S/");
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("budgetCli.ts subcommands and read-only trace summary", () => {
  it("runs budget set/record/ingest/status and read-only trace summary without network or trace mutation", async () => {
    const fetchSpy = spyZeroNetwork();
    const dir = await makeTempDir();
    const budgetFilePath = NodePath.join(dir, "budget.json");
    const traceFilePath = NodePath.join(dir, "decision-trace.jsonl");
    const logPath = NodePath.join(dir, "anthropic-log.json");

    // 1) budget set
    const setRes = await captureCliOutput(() =>
      runBudgetCli("set", [
        "--currency",
        "CLP",
        "--thread-limit",
        "0.02",
        "--daily-limit",
        "1.0",
        "--budget-file",
        budgetFilePath,
      ]),
    );
    expect(setRes.exitCode).toBeUndefined();
    expect(JSON.parse(setRes.stdout).currency).toBe("CLP");

    // 2) budget record with --cost-usd
    const recRes = await captureCliOutput(() =>
      runBudgetCli("record", [
        "--model",
        "claude-sonnet-5-5",
        "--input",
        "1000",
        "--output",
        "200",
        "--cost-usd",
        "0.005",
        "--thread-id",
        "cli-t-1",
        "--budget-file",
        budgetFilePath,
      ]),
    );
    expect(recRes.exitCode).toBeUndefined();
    const recJson = JSON.parse(recRes.stdout);
    expect(recJson.source).toBe("actual");
    expect(recJson.halted).toBe(false);

    // 3) budget ingest exceeding limit
    await NodeFSP.writeFile(
      logPath,
      JSON.stringify({
        data: [
          {
            model: "claude-sonnet-4-5",
            timestamp: `${todayUtcDay()}T10:00:00.000Z`,
            usage: { input_tokens: 5000, output_tokens: 1000 },
          },
        ],
      }),
      "utf8",
    );

    const ingestRes = await captureCliOutput(() =>
      runBudgetCli("ingest", [
        logPath,
        "--thread-id",
        "cli-t-1",
        "--currency",
        "CLP",
        "--budget-file",
        budgetFilePath,
      ]),
    );
    expect(ingestRes.exitCode).toBe(2);
    const ingestJson = JSON.parse(ingestRes.stdout);
    expect(ingestJson.halted).toBe(true);
    expect(ingestJson.usageSource).toBe("actual");
    expect(ingestJson.reason).toContain("[actual]");
    expect(ingestJson.reason).toContain("CLP$");

    // 4) budget status
    const statusRes = await captureCliOutput(() =>
      runBudgetCli("status", ["--thread-id", "cli-t-1", "--budget-file", budgetFilePath]),
    );
    expect(JSON.parse(statusRes.stdout).halted).toBe(true);

    // 5) trace summary read-only check (hash unchanged)
    const sampleTrace: DecisionTraceRecord = {
      schema_version: DECISION_TRACE_SCHEMA_VERSION,
      trace_id: "trace-cli-1",
      timestamp: "2026-12-01T10:00:00.000Z",
      source: "tucana-code",
      model: "system0-deterministic",
      model_mode: "local",
      latency_ms: 0.4,
      cost_usd: 0.0025,
      primitive: "noul",
      schema_name: "bash_command_safety",
      input_state: { command: "git status" },
      prediction: { value: true, probabilities: { safe: 0.99, unsafe: 0.01 }, confidence: 0.99 },
      human_feedback: null,
      metadata: { tags: ["system0", "allow"] },
    };
    await appendDecisionTraceJsonl(traceFilePath, sampleTrace);
    const beforeBytes = await NodeFSP.readFile(traceFilePath);
    const beforeHash = NodeCrypto.createHash("sha256").update(beforeBytes).digest("hex");

    const traceRes = await captureCliOutput(() =>
      runTraceCli("summary", ["--trace-file", traceFilePath, "--currency", "ARS"]),
    );
    expect(traceRes.exitCode).toBeUndefined();
    const traceJson = JSON.parse(traceRes.stdout);
    expect(traceJson.total).toBe(1);
    expect(traceJson.autoApproved).toBe(1);
    expect(traceJson.currency).toBe("ARS");
    expect(traceJson.formattedTotalCost).toBe("ARS$3");

    const afterBytes = await NodeFSP.readFile(traceFilePath);
    const afterHash = NodeCrypto.createHash("sha256").update(afterBytes).digest("hex");
    expect(afterHash).toBe(beforeHash);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("soft_warn_pct preventive warning & hard kill-switch preservation", () => {
  it("normalizes percentages/ratios, triggers soft_warn in [soft_warn_pct, 100), and keeps hard halt at >= 100%", async () => {
    expect(DEFAULT_SOFT_WARN_PCT).toBe(80);
    expect(normalizeSoftWarnPct(0.8)).toBe(80);
    expect(normalizeSoftWarnPct(80)).toBe(80);
    expect(normalizeSoftWarnPct(0.75)).toBe(75);
    expect(normalizeSoftWarnPct(null)).toBeNull();
    expect(normalizeSoftWarnPct(0)).toBeUndefined();
    expect(normalizeSoftWarnPct(100)).toBeUndefined();
    expect(normalizeSoftWarnPct(-10)).toBeUndefined();

    const day = "2026-12-07";
    const now = new Date(`${day}T12:00:00.000Z`);
    const baseState: BudgetState = {
      schemaVersion: "0.1.0",
      currency: "MXN",
      fxRates: DEFAULT_FX_RATES,
      threadLimitUsd: 1.0,
      dailyLimitUsd: 10.0,
      softWarnPct: DEFAULT_SOFT_WARN_PCT,
      dailySpendUsd: { [day]: 2.0 },
      threadSpendUsd: { "t-soft": 0.7995 },
      dailySpendSource: { [day]: "actual" },
      spendSourceByThread: { "t-soft": "actual" },
    };

    // Below 80% -> ok
    const belowWarn = evaluateKillSwitchFromState(baseState, { threadId: "t-soft", now });
    expect(belowWarn.halted).toBe(false);
    expect(belowWarn.status).toBe("ok");
    expect(belowWarn.softWarning).toBe(false);
    expect(belowWarn.softWarningScope).toBeNull();
    expect(belowWarn.softWarnPct).toBe(80);
    expect(belowWarn.utilizationPct).toBeCloseTo(79.95, 2);

    // Exact 80% including IEEE-754 float boundary (0.24 / 0.30 = 0.7999999999999999) -> soft_warn
    const floatBoundary = evaluateKillSwitchFromState(
      {
        ...baseState,
        threadLimitUsd: 0.3,
        threadSpendUsd: { "t-soft": 0.24 },
      },
      { threadId: "t-soft", now },
    );
    expect(floatBoundary.halted).toBe(false);
    expect(floatBoundary.status).toBe("soft_warn");
    expect(floatBoundary.softWarning).toBe(true);
    expect(floatBoundary.softWarningScope).toBe("thread");
    expect(floatBoundary.reason).toContain("Soft budget warning");
    expect(floatBoundary.reason).toContain("MX$");
    expect(floatBoundary.formattedLimit).toBe(formatLocalCurrency(0.3, "MXN", DEFAULT_FX_RATES));

    // Daily soft_warn when thread spend is low (82% of daily budget)
    const dailyWarn = evaluateKillSwitchFromState(
      {
        ...baseState,
        dailySpendUsd: { [day]: 8.2 },
        threadSpendUsd: { "t-soft": 0.1 },
      },
      { threadId: "t-soft", now },
    );
    expect(dailyWarn.halted).toBe(false);
    expect(dailyWarn.status).toBe("soft_warn");
    expect(dailyWarn.softWarning).toBe(true);
    expect(dailyWarn.softWarningScope).toBe("daily");
    expect(dailyWarn.utilizationPct).toBe(82);
    expect(dailyWarn.formattedLimit).toBe(formatLocalCurrency(10.0, "MXN", DEFAULT_FX_RATES));

    // Hard kill-switch at 100% takes precedence over soft warning and preserves exact halt behavior
    const exactHardHalt = evaluateKillSwitchFromState(
      {
        ...baseState,
        threadSpendUsd: { "t-soft": 1.0 },
      },
      { threadId: "t-soft", now },
    );
    expect(exactHardHalt.halted).toBe(true);
    expect(exactHardHalt.status).toBe("halted");
    expect(exactHardHalt.scope).toBe("thread");
    expect(exactHardHalt.softWarning).toBe(false);
    expect(exactHardHalt.reason).toContain("Kill-switch [actual]:");

    // Hard daily halt overrides thread soft warning
    const dailyHardBeatsThreadSoft = evaluateKillSwitchFromState(
      {
        ...baseState,
        dailySpendUsd: { [day]: 10.5 },
        threadSpendUsd: { "t-soft": 0.85 },
      },
      { threadId: "t-soft", now },
    );
    expect(dailyHardBeatsThreadSoft.halted).toBe(true);
    expect(dailyHardBeatsThreadSoft.scope).toBe("daily");
    expect(dailyHardBeatsThreadSoft.softWarning).toBe(false);
  });

  it("persists softWarnPct / snake_case soft_warn_pct, integrates with budgetCli and guardCommand, and allows disabling", async () => {
    const fetchSpy = spyZeroNetwork();
    const dir = await makeTempDir();
    const budgetFilePath = NodePath.join(dir, "budget.json");
    const traceFilePath = NodePath.join(dir, "decision-trace.jsonl");

    // Supports fractional softWarnPct (0.75 -> 75%) and invalid threshold rejection
    await expect(
      setBudgetPolicy({ threadLimitUsd: 1, softWarnPct: 100, budgetFilePath }),
    ).rejects.toThrow();

    const policy75 = await setBudgetPolicy({
      currency: "USD",
      threadLimitUsd: 1.0,
      softWarnPct: 0.75,
      budgetFilePath,
    });
    expect(policy75.softWarnPct).toBe(75);

    // Supports reading legacy/snake_case `soft_warn_pct` in budget.json
    const snakePath = NodePath.join(dir, "snake-budget.json");
    await NodeFSP.writeFile(
      snakePath,
      JSON.stringify({
        schemaVersion: "0.1.0",
        currency: "USD",
        threadLimitUsd: 10,
        soft_warn_pct: 65,
        dailySpendUsd: {},
        threadSpendUsd: { "t-snake": 6.6 },
      }),
      "utf8",
    );
    const snakeState = await readBudgetState(snakePath);
    expect(snakeState.softWarnPct).toBe(65);
    const snakeCheck = await checkKillSwitch({ threadId: "t-snake", budgetFilePath: snakePath });
    expect(snakeCheck.halted).toBe(false);
    expect(snakeCheck.softWarning).toBe(true);

    // budgetCli set/record/status workflow around --soft-warn-pct 75
    const cliSet = await captureCliOutput(() =>
      runBudgetCli("set", [
        "--currency",
        "USD",
        "--thread-limit",
        "1.0",
        "--soft-warn-pct",
        "75",
        "--budget-file",
        budgetFilePath,
      ]),
    );
    expect(cliSet.exitCode).toBeUndefined();
    expect(JSON.parse(cliSet.stdout).softWarnPct).toBe(75);

    const cliWarnRec = await captureCliOutput(() =>
      runBudgetCli("record", [
        "--model",
        "claude-sonnet-5-5",
        "--cost-usd",
        "0.80",
        "--thread-id",
        "t-cli-soft",
        "--budget-file",
        budgetFilePath,
      ]),
    );
    // Soft warn does NOT exit 2 (reserved strictly for hard kill-switch)
    expect(cliWarnRec.exitCode).toBeUndefined();
    const warnJson = JSON.parse(cliWarnRec.stdout);
    expect(warnJson.halted).toBe(false);
    expect(warnJson.status).toBe("soft_warn");
    expect(warnJson.softWarning).toBe(true);
    expect(warnJson.softWarningScope).toBe("thread");

    // guardCommand exposes budget soft warning non-blockingly and tags trace
    const guardSoft = await guardCommand({
      command: "git status --short",
      cwd: dir,
      threadId: "t-cli-soft",
      budgetFilePath,
      traceFilePath,
      system1Config: { disableSavedConfig: true },
    });
    expect(guardSoft.verdict).toBe("allow");
    expect(guardSoft.killSwitchHalted).toBe(false);
    expect(guardSoft.budget.softWarning).toBe(true);
    expect(guardSoft.budget.status).toBe("soft_warn");

    const traceRaw = await NodeFSP.readFile(traceFilePath, "utf8");
    const traceRec = JSON.parse(traceRaw.trim()) as {
      input_state: { budget_soft_warning?: boolean; budget_utilization_pct?: number };
      metadata: { tags?: string[] };
    };
    expect(traceRec.input_state.budget_soft_warning).toBe(true);
    expect(traceRec.input_state.budget_utilization_pct).toBe(80);
    expect(traceRec.metadata.tags).toContain("budget_soft_warn");

    // Crossing >= 100% triggers hard kill-switch and exit code 2
    const cliHardRec = await captureCliOutput(() =>
      runBudgetCli("record", [
        "--model",
        "claude-sonnet-5-5",
        "--cost-usd",
        "0.25",
        "--thread-id",
        "t-cli-soft",
        "--budget-file",
        budgetFilePath,
      ]),
    );
    expect(cliHardRec.exitCode).toBe(2);
    const hardJson = JSON.parse(cliHardRec.stdout);
    expect(hardJson.halted).toBe(true);
    expect(hardJson.status).toBe("halted");
    expect(hardJson.softWarning).toBe(false);

    // Explicitly disabling soft warnings via `--soft-warn-pct off`
    const cliDisable = await captureCliOutput(() =>
      runBudgetCli("set", [
        "--thread-limit",
        "2.0",
        "--soft-warn-pct",
        "off",
        "--budget-file",
        budgetFilePath,
      ]),
    );
    expect(cliDisable.exitCode).toBeUndefined();
    expect(JSON.parse(cliDisable.stdout).softWarnPct).toBeNull();

    const disabledCheck = await checkKillSwitch({
      threadId: "t-cli-soft",
      budgetFilePath,
    });
    // 1.05 / 2.0 = 52.5%, even forcing to 90% with option=null must not soft-warn
    expect(disabledCheck.softWarnPct).toBeNull();
    expect(disabledCheck.softWarning).toBe(false);

    await setBudgetPolicy({ threadLimitUsd: 1.1, softWarnPct: null, budgetFilePath });
    const highSpendDisabled = await checkKillSwitch({
      threadId: "t-cli-soft",
      budgetFilePath,
    });
    expect(highSpendDisabled.halted).toBe(false);
    expect(highSpendDisabled.status).toBe("ok");
    expect(highSpendDisabled.softWarning).toBe(false);

    const g4Rate = resolveModelRateCard("gemini-4-hydrogen-xhigh");
    expect(g4Rate.matched).toBe(true);
    expect(g4Rate.rate).toEqual({
      inputPer1M: 2.0,
      cachedInputPer1M: 0.1,
      outputPer1M: 10.0,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
