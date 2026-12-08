// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off -- Zero-Effect pure Node/TS tests.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  buildExactShellCommand,
  computeModelSpendUsd,
  detectAntigravityApp,
  detectInstalledAgentClis,
  detectLocaleCurrency,
  detectPreferredLocale,
  evaluateSystem1Command,
  executeGuardedCommand,
  FRIENDLY_LOCAL_PRESETS,
  getFriendlyCurrencyPresets,
  guardCommand,
  handleAntigravityPreToolHook,
  handleAntigravityStopHook,
  handleCodexPreToolHook,
  handleGeminiBeforeToolHook,
  inspectAgentHookStatus,
  installAntigravityHook,
  installCodexHook,
  installGeminiHook,
  localAmountToUsd,
  readAntigravitySessionState,
  readBudgetState,
  readControlTowerSnapshot,
  readTucanaConfig,
  resolveModelRateCard,
  runBudgetCli,
  runGuardianCli,
  setBudgetPolicy,
  SUPPORTED_CURRENCIES,
  syncAllNativeHooksDryRun,
  updateTucanaModeConfig,
  usdToLocalAmount,
} from "./index.ts";

const ISOLATED_ENV_KEYS = [
  "HOME",
  "TUCANA_HOME",
  "TUCANA_CONFIG_FILE",
  "TUCANA_TRACE_FILE",
  "TUCANA_POLICY_FILE",
  "TUCANA_PROFILE",
  "TUCANA_KEV_URL",
  "TUCANA_KEV_MODEL",
  "TUCANA_LOCAL_OPENAI_URL",
  "TUCANA_LOCAL_OPENAI_MODEL",
  "TUCANA_LOCAL_OPENAI_API_KEY",
  "XAI_API_KEY",
  "CODEX_HOME",
  "OLLAMA_HOST",
  "JEV_API_KEY",
  "JEV_BASE_URL",
] as const;

const savedEnv = new Map<string, string | undefined>();
const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "tucana-friendly-ux-"));
  tempDirs.push(dir);
  process.env.HOME = dir;
  process.env.TUCANA_HOME = NodePath.join(dir, ".tucana-code");
  return dir;
}

async function captureOutput(fn: () => Promise<void>): Promise<{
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

describe("Friendly UX, local currency, Big 4 hooks, and xAI Grok support", () => {
  it("converts local currency round presets and supports --daily-limit-local in CLI", async () => {
    const dir = await makeTempDir();
    const budgetFilePath = NodePath.join(dir, "budget.json");

    for (const cur of SUPPORTED_CURRENCIES) {
      expect(FRIENDLY_LOCAL_PRESETS[cur]).toHaveLength(4);
      const presets = getFriendlyCurrencyPresets(cur);
      expect(presets).toHaveLength(4);
      for (const p of presets) {
        expect(p.usdAmount).toBeGreaterThan(0);
        const roundTrip = usdToLocalAmount(p.usdAmount, cur);
        expect(Math.abs(roundTrip - p.localAmount)).toBeLessThanOrEqual(cur === "CLP" || cur === "COP" || cur === "ARS" ? 1 : 0.05);
      }
    }

    expect(detectLocaleCurrency("es-MX")).toBe("MXN");
    expect(detectLocaleCurrency("es-CL")).toBe("CLP");
    expect(detectLocaleCurrency("es-CO")).toBe("COP");
    expect(detectLocaleCurrency("es-AR")).toBe("ARS");
    expect(detectLocaleCurrency("pt-BR")).toBe("BRL");
    expect(detectLocaleCurrency("es-PE")).toBe("PEN");
    expect(detectLocaleCurrency("es-ES")).toBe("EUR");
    expect(detectLocaleCurrency("en-US")).toBe("USD");
    expect(detectPreferredLocale({ acceptLanguage: "es-CL,es;q=0.9" })).toEqual({
      language: "es",
      currency: "CLP",
    });

    const out = await captureOutput(() =>
      runBudgetCli("set", [
        "--currency",
        "CLP",
        "--daily-limit-local",
        "9750",
        "--thread-limit-local",
        "1950",
        "--budget-file",
        budgetFilePath,
      ]),
    );
    expect(out.exitCode).toBeUndefined();
    const saved = await readBudgetState(budgetFilePath);
    expect(saved.currency).toBe("CLP");
    expect(saved.dailyLimitUsd).toBeCloseTo(localAmountToUsd(9750, "CLP"), 5);
    expect(saved.threadLimitUsd).toBeCloseTo(localAmountToUsd(1950, "CLP"), 5);
  });

  it("supports xAI Grok rate cards and BYOK without persisting XAI_API_KEY to disk", async () => {
    const dir = await makeTempDir();
    const configPath = NodePath.join(dir, ".tucana-code", "config.json");

    expect(resolveModelRateCard("grok-4.7").matched).toBe(true);
    expect(resolveModelRateCard("grok-code-fast-1").matched).toBe(true);
    expect(resolveModelRateCard("grok-3").matched).toBe(true);
    expect(resolveModelRateCard("grok-3-mini").matched).toBe(true);
    expect(
      computeModelSpendUsd({
        model: "grok-code-fast-1",
        uncachedInputTokens: 1_000_000,
        outputTokens: 500_000,
      }),
    ).toBeCloseTo(2.0, 6);

    process.env.XAI_API_KEY = "xai-secret-should-never-touch-disk";
    const res = await captureOutput(() =>
      runGuardianCli([
        "system1",
        "set",
        "--xai",
        "--model",
        "grok-code-fast-1",
        "--config-file",
        configPath,
        "--json",
      ]),
    );
    expect(res.exitCode).toBeUndefined();
    const rawConfig = await NodeFSP.readFile(configPath, "utf8");
    expect(rawConfig).not.toContain("xai-secret-should-never-touch-disk");
    const parsedConfig = await readTucanaConfig(configPath);
    expect(parsedConfig.system1?.baseUrl).toBe("https://api.x.ai/v1");
    expect(parsedConfig.system1?.model).toBe("grok-code-fast-1");

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          model: "grok-code-fast-1",
          usage: { prompt_tokens: 1000, completion_tokens: 200 },
          choices: [
            {
              message: {
                content: JSON.stringify({ value: false, confidence: 0.92 }),
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const decision = await evaluateSystem1Command({
      command: "npm run deploy:staging",
      cwd: dir,
      config: { configFilePath: configPath, fetchImpl: fetchMock },
    });
    expect(decision.verdict).toBe("block");
    expect(decision.modelMode).toBe("api");
    expect(decision.costUsd).toBeGreaterThan(0);
    const sentInit = fetchMock.mock.calls[0]?.[1];
    expect(String((sentInit?.headers as Record<string, string>)?.authorization ?? "")).toContain(
      "Bearer xai-secret-should-never-touch-disk",
    );
  });

  it("honors saved config.json dry-run/strict profile in guardCommand and propagates extraTags", async () => {
    const dir = await makeTempDir();
    const configPath = NodePath.join(dir, ".tucana-code", "config.json");
    const traceFilePath = NodePath.join(dir, "traces.jsonl");
    const budgetFilePath = NodePath.join(dir, "budget.json");

    await updateTucanaModeConfig({ system0: "dry-run", profile: "strict" }, configPath);

    const res = await guardCommand({
      command: "npm run deploy:staging",
      cwd: dir,
      configFilePath: configPath,
      traceFilePath,
      budgetFilePath,
      extraTags: ["simulator"],
    });
    expect(res.dryRun).toBe(true);
    expect(res.profile).toBe("strict");
    expect(res.verdict).toBe("block");

    const line = JSON.parse((await NodeFSP.readFile(traceFilePath, "utf8")).trim()) as {
      metadata: { tags: string[] };
    };
    expect(line.metadata.tags).toContain("simulator");
    expect(line.metadata.tags).toContain("dry_run");
    expect(line.metadata.tags).toContain("profile:strict");
  });

  it("detects Big 4 agents, manages Codex & Gemini native hooks, and flags Grok as Shell Guard / BYOK", async () => {
    const dir = await makeTempDir();
    const binDir = NodePath.join(dir, "bin");
    await NodeFSP.mkdir(binDir, { recursive: true });
    for (const bin of ["claude", "codex", "gemini", "grok"]) {
      const p = NodePath.join(binDir, bin);
      await NodeFSP.writeFile(p, "#!/usr/bin/env bash\nexit 0\n", { mode: 0o755 });
    }

    const codexHome = NodePath.join(dir, "custom-codex");
    process.env.CODEX_HOME = codexHome;

    const detected = await detectInstalledAgentClis({
      pathEnv: binDir,
      homeDir: dir,
    });
    expect(detected.map((a) => [a.id, a.installed, a.integrationKind, a.hookSupported])).toEqual([
      ["claude", true, "native_hook", true],
      ["codex", true, "native_hook", true],
      ["gemini", true, "native_hook", true],
      ["grok", true, "shell_guard_byok", false],
    ]);

    const codexInstall = await installCodexHook({
      dryRun: false,
      pathEnv: binDir,
      homeDir: dir,
    });
    expect(codexInstall.configPath).toBe(NodePath.join(codexHome, "hooks.json"));
    expect(codexInstall.hookCommand).toBe("tucana-code hook codex-pretool");

    const geminiSettingsPath = NodePath.join(dir, ".gemini", "settings.json");
    await NodeFSP.mkdir(NodePath.dirname(geminiSettingsPath), { recursive: true });
    await NodeFSP.writeFile(
      geminiSettingsPath,
      JSON.stringify({ hooksConfig: { enabled: false } }, null, 2),
      "utf8",
    );
    const geminiInstall = await installGeminiHook({
      dryRun: false,
      settingsFilePath: geminiSettingsPath,
      pathEnv: binDir,
    });
    expect(geminiInstall.hooksDisabledInGeminiConfig).toBe(true);
    const geminiDisabledStatus = await inspectAgentHookStatus({
      agent: "gemini",
      configPath: geminiSettingsPath,
    });
    expect(geminiDisabledStatus.status).toBe("disabled_in_agent");

    await syncAllNativeHooksDryRun({
      mode: "dry-run",
      codexHooksPath: codexInstall.configPath,
      geminiSettingsPath,
      homeDir: dir,
    });
    const codexObs = await inspectAgentHookStatus({
      agent: "codex",
      configPath: codexInstall.configPath,
    });
    expect(codexObs.status).toBe("observing");

    // Verify Codex & Gemini hook payload handlers
    const traceFilePath = NodePath.join(dir, "hook-traces.jsonl");
    const budgetFilePath = NodePath.join(dir, "hook-budget.json");
    const codexBlock = await handleCodexPreToolHook(
      JSON.stringify({ tool_name: "Bash", tool_input: { command: "rm -rf /" } }),
      { traceFilePath, budgetFilePath },
    );
    expect(codexBlock.hookSpecificOutput?.permissionDecision).toBe("deny");

    const geminiBlock = await handleGeminiBeforeToolHook(
      JSON.stringify({ tool_name: "run_shell_command", tool_input: { command: "rm -rf /" } }),
      { traceFilePath, budgetFilePath },
    );
    expect(geminiBlock.decision).toBe("deny");
    expect(geminiBlock.systemMessage).toContain("Tucana Shield blocked");

    const geminiAllow = await handleGeminiBeforeToolHook(
      JSON.stringify({ tool_name: "run_shell_command", tool_input: { command: "git status" } }),
      { traceFilePath, budgetFilePath },
    );
    expect(geminiAllow.decision).toBe("allow");
  });

  it("tucana-code run passes exact command string, never overrides block with --yes, and records feedback on escalate", async () => {
    const dir = await makeTempDir();
    const traceFilePath = NodePath.join(dir, "run-traces.jsonl");
    const feedbackFilePath = NodePath.join(dir, "feedback.jsonl");
    const budgetFilePath = NodePath.join(dir, "run-budget.json");
    const configFilePath = NodePath.join(dir, "run-config.json");

    expect(buildExactShellCommand(["echo", "hello world"])).toBe("echo 'hello world'");
    expect(buildExactShellCommand(["grep", "-n", "hello world", "README.md"])).toBe(
      "grep -n 'hello world' README.md",
    );
    expect(buildExactShellCommand(["git status --short"])).toBe("git status --short");

    const spawned: string[] = [];
    const spawnImpl = async (cmd: string) => {
      spawned.push(cmd);
      return 0;
    };

    // 1) Safe command executes exact evaluated string
    const okOutcome = await executeGuardedCommand({
      command: buildExactShellCommand(["grep", "-n", "hello world", "README.md"]),
      cwd: dir,
      traceFilePath,
      feedbackFilePath,
      budgetFilePath,
      configFilePath,
      spawnImpl,
    });
    expect(okOutcome.executed).toBe(true);
    expect(okOutcome.exitCode).toBe(0);
    expect(spawned).toEqual(["grep -n 'hello world' README.md"]);

    // 2) Destructive block NEVER overridden by --yes
    const blockedWithYes = await executeGuardedCommand({
      command: "rm -rf /",
      cwd: dir,
      traceFilePath,
      feedbackFilePath,
      budgetFilePath,
      configFilePath,
      yes: true,
      spawnImpl,
    });
    expect(blockedWithYes.executed).toBe(false);
    expect(blockedWithYes.exitCode).toBe(2);
    expect(spawned).toHaveLength(1);

    // 3) Budget kill-switch block NEVER overridden by --yes
    await setBudgetPolicy({ currency: "USD", dailyLimitUsd: 0, budgetFilePath });
    const killWithYes = await executeGuardedCommand({
      command: "git status",
      cwd: dir,
      traceFilePath,
      feedbackFilePath,
      budgetFilePath,
      configFilePath,
      yes: true,
      spawnImpl,
    });
    expect(killWithYes.executed).toBe(false);
    expect(killWithYes.exitCode).toBe(2);
    expect(spawned).toHaveLength(1);

    // 4) Escalate prompts on TTY and writes approved feedback without mutating decision-trace.jsonl
    await setBudgetPolicy({ currency: "USD", dailyLimitUsd: 10, budgetFilePath });
    const traceBefore = await NodeFSP.readFile(traceFilePath, "utf8");
    const escalated = await executeGuardedCommand({
      command: "npm run deploy:staging",
      cwd: dir,
      traceFilePath,
      feedbackFilePath,
      budgetFilePath,
      configFilePath,
      isTTY: true,
      promptImpl: async () => true,
      spawnImpl,
    });
    expect(escalated.executed).toBe(true);
    expect(escalated.feedbackRecorded).toBe("approved");
    expect(spawned).toHaveLength(2);

    const fbRaw = await NodeFSP.readFile(feedbackFilePath, "utf8");
    expect(fbRaw).toContain(escalated.evaluation.traceId);
    expect(fbRaw).toContain('"approved"');
    const traceAfter = await NodeFSP.readFile(traceFilePath, "utf8");
    const traceBeforeHash = NodeCrypto.createHash("sha256").update(traceBefore).digest("hex");
    const traceAfterFirstLines = traceAfter
      .split("\n")
      .slice(0, traceBefore.split("\n").length - 1)
      .join("\n") + "\n";
    expect(
      NodeCrypto.createHash("sha256").update(traceAfterFirstLines).digest("hex"),
    ).toBe(traceBeforeHash);
  });

  it("supports zero-flag init, status, pause, and resume CLI commands", async () => {
    const dir = await makeTempDir();
    const binDir = NodePath.join(dir, "bin");
    await NodeFSP.mkdir(binDir, { recursive: true });
    const claudeBin = NodePath.join(binDir, "claude");
    await NodeFSP.writeFile(claudeBin, "#!/usr/bin/env bash\nexit 0\n", { mode: 0o755 });
    const origPath = process.env.PATH;
    process.env.PATH = binDir;

    try {
      // Zero-flag init!
      const initOut = await captureOutput(() => runGuardianCli(["init"]));
      expect(initOut.exitCode).toBeUndefined();
      expect(initOut.stdout).toContain("Tucana initialized");

      const statusJsonOut = await captureOutput(() => runGuardianCli(["status", "--json"]));
      expect(statusJsonOut.exitCode).toBeUndefined();
      const statusJson = JSON.parse(statusJsonOut.stdout) as {
        mode: string;
        agents: Array<{ id: string; status: string }>;
      };
      expect(statusJson.mode).toBe("active");
      expect(statusJson.agents.find((a) => a.id === "claude")?.status).toBe("protected");

      const pauseOut = await captureOutput(() => runGuardianCli(["pause", "--json"]));
      expect(pauseOut.exitCode).toBeUndefined();
      expect(JSON.parse(pauseOut.stdout).system0).toBe("dry-run");

      const resumeOut = await captureOutput(() => runGuardianCli(["resume", "--strict", "--json"]));
      expect(resumeOut.exitCode).toBeUndefined();
      const resumed = JSON.parse(resumeOut.stdout) as { system0: string; profile: string };
      expect(resumed.system0).toBe("active");
      expect(resumed.profile).toBe("strict");
    } finally {
      process.env.PATH = origPath;
    }
  });

  it("installs Antigravity hooks, catches repeated loops, and computes subscription token/API savings", async () => {
    const dir = await makeTempDir();
    await NodeFSP.mkdir(NodePath.join(dir, ".gemini", "antigravity"), { recursive: true });
    const detected = await detectAntigravityApp({ homeDir: dir });
    expect(detected.installed).toBe(true);
    expect(detected.hookConfigPath).toBe(NodePath.join(dir, ".gemini", "config", "hooks.json"));

    const existingHooks = {
      "custom-user-hook": {
        PostToolUse: [{ matcher: "run_command", hooks: [{ type: "command", command: "echo ok" }] }],
      },
    };
    await NodeFSP.mkdir(NodePath.dirname(detected.hookConfigPath), { recursive: true });
    await NodeFSP.writeFile(detected.hookConfigPath, JSON.stringify(existingHooks, null, 2), "utf8");

    const installed = await installAntigravityHook({
      dryRun: false,
      homeDir: dir,
      pathEnv: "",
      argv1: "",
    });
    expect(installed.agent).toBe("antigravity");
    expect(installed.action).toBe("added");

    const written = JSON.parse(await NodeFSP.readFile(detected.hookConfigPath, "utf8")) as {
      "custom-user-hook"?: unknown;
      "tucana-guardian"?: {
        enabled: boolean;
        PreToolUse: Array<{ matcher: string; hooks: Array<{ command: string }> }>;
        Stop: Array<{ command: string }>;
      };
    };
    expect(written["custom-user-hook"]).toBeDefined();
    expect(written["tucana-guardian"]?.enabled).toBe(true);
    expect(written["tucana-guardian"]?.PreToolUse[0]?.matcher).toBe("run_command");
    expect(written["tucana-guardian"]?.PreToolUse[0]?.hooks[0]?.command).toContain(
      "antigravity-pretool",
    );
    expect(written["tucana-guardian"]?.Stop[0]?.command).toContain("antigravity-stop");

    const activeStatus = await inspectAgentHookStatus({
      agent: "antigravity",
      homeDir: dir,
    });
    expect(activeStatus.status).toBe("protected");

    await syncAllNativeHooksDryRun({ mode: "dry-run", homeDir: dir });
    const obsStatus = await inspectAgentHookStatus({
      agent: "antigravity",
      homeDir: dir,
    });
    expect(obsStatus.status).toBe("observing");

    const traceFilePath = NodePath.join(dir, ".tucana-code", "traces", "decision-trace.jsonl");
    const budgetFilePath = NodePath.join(dir, ".tucana-code", "budget.json");
    const stateFilePath = NodePath.join(dir, ".tucana-code", "antigravity-state.json");
    const configFilePath = NodePath.join(dir, ".tucana-code", "config.json");

    await setBudgetPolicy({
      currency: "MXN",
      billingMode: "subscription",
      subscriptionMonthlyUsd: 20,
      budgetFilePath,
    });

    const allowRes = await handleAntigravityPreToolHook(
      JSON.stringify({
        conversationId: "conv-1",
        modelName: "gemini-3.5-pro",
        cwd: dir,
        toolCall: { id: "tc-1", name: "run_command", args: { CommandLine: "git status" } },
      }),
      { traceFilePath, budgetFilePath, stateFilePath, configFilePath },
    );
    expect(allowRes.decision).toBe("allow");

    // 2nd + 3rd identical command triggers Loop Guard to save subscription turns
    await handleAntigravityPreToolHook(
      JSON.stringify({
        conversationId: "conv-1",
        modelName: "gemini-3.5-pro",
        cwd: dir,
        toolCall: { id: "tc-2", name: "run_command", args: { CommandLine: "git status" } },
      }),
      { traceFilePath, budgetFilePath, stateFilePath, configFilePath },
    );
    const loopRes = await handleAntigravityPreToolHook(
      JSON.stringify({
        conversationId: "conv-1",
        modelName: "gemini-3.5-pro",
        cwd: dir,
        toolCall: { id: "tc-3", name: "run_command", args: { CommandLine: "git status" } },
      }),
      { traceFilePath, budgetFilePath, stateFilePath, configFilePath },
    );
    expect(loopRes.decision).toBe("ask");
    expect(loopRes.reason).toContain("Loop Guard");

    const denyRes = await handleAntigravityPreToolHook(
      JSON.stringify({
        conversationId: "conv-1",
        modelName: "gemini-3.5-pro",
        cwd: dir,
        toolCall: { id: "tc-4", name: "run_command", args: { CommandLine: "rm -rf /" } },
      }),
      { traceFilePath, budgetFilePath, stateFilePath, configFilePath },
    );
    expect(denyRes.decision).toBe("deny");

    await handleAntigravityStopHook(
      JSON.stringify({
        conversationId: "conv-1",
        executionNum: 4,
        terminationReason: "NO_TOOL_CALL",
        modelName: "gemini-3.5-pro",
      }),
      { stateFilePath, traceFilePath },
    );
    const savedState = await readAntigravitySessionState(stateFilePath);
    expect(savedState.turnsObserved).toBe(1);
    expect(savedState.loopsCaught).toBe(1);

    const snapshot = await readControlTowerSnapshot({
      traceFilePath,
      antigravityStateFilePath: stateFilePath,
      currency: "MXN",
    });
    expect(snapshot.subscriptionShowcase.antigravityChecks).toBe(4);
    expect(snapshot.subscriptionShowcase.antigravityBlocked).toBe(1);
    expect(snapshot.subscriptionShowcase.loopsCaught).toBe(1);
    expect(snapshot.subscriptionShowcase.estimatedTokensSaved).toBeGreaterThan(0);
    expect(snapshot.subscriptionShowcase.estimatedApiValueSavedUsd).toBeGreaterThan(0);
    expect(snapshot.subscriptionShowcase.dominantObservedModel).toBe("gemini-3.5-pro");
  });
});
