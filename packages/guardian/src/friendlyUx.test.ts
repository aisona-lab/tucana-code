// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off -- Zero-Effect pure Node/TS tests.
import * as NodeChildProcess from "node:child_process";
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
  findAgentCliBinary,
  formatDoctorReport,
  formatFriendlyStatusOutput,
  FRIENDLY_LOCAL_PRESETS,
  getFriendlyCurrencyPresets,
  guardCommand,
  handleAntigravityPreToolHook,
  handleAntigravityStopHook,
  handleCodexPreToolHook,
  handleGeminiBeforeToolHook,
  initTucana,
  inspectAgentHookStatus,
  inspectTraceLedgerFile,
  installAntigravityHook,
  installCodexHook,
  installGeminiHook,
  localAmountToUsd,
  readAntigravitySessionState,
  readBudgetState,
  readControlTowerSnapshot,
  readFriendlyStatusSummary,
  readTucanaConfig,
  reconcileOrphanedAgentHooks,
  resolveEffectiveAgentHookStatus,
  resolveDefaultPolicyPath,
  resolveHookCommandPrefix,
  resolveModelRateCard,
  resolveRepoPolicyPath,
  resolveShadowPolicyPath,
  runBudgetCli,
  runDoctor,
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
  "TUCANA_CALIBRATION_MODE",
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
  "ANTIGRAVITY_AGENT",
  "ANTIGRAVITY_HOME",
  "AGY_VERSION",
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
      systemBinDirs: [],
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
    const detected = await detectAntigravityApp({
      homeDir: dir,
      env: {},
      pathEnv: "",
      systemBinDirs: [],
      appPaths: [],
    });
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
    expect(loopRes.decision).toBe("force_ask");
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

  it("resolves GUI-safe <abs-node> <abs-bin.mjs> across nvm, fnm, volta, Homebrew, and executes under minimal launchd PATH", async () => {
    const dir = await makeTempDir();
    const pkgScript = NodePath.join(dir, "pkg", "dist", "bin.mjs");
    await NodeFSP.mkdir(NodePath.dirname(pkgScript), { recursive: true });
    await NodeFSP.writeFile(
      pkgScript,
      '#!/usr/bin/env node\nprocess.stdout.write("GUI_SAFE_EXEC_OK");\n',
      { mode: 0o755 },
    );
    const realScript = await NodeFSP.realpath(pkgScript);

    // 1) Simulated nvm with multiple versions picks highest semver (v24.15.0 > v20.11.0)
    //    and executes cleanly under minimal GUI launchd PATH=/usr/bin:/bin
    const nvmHome = NodePath.join(dir, "home-nvm");
    const nvmOldBin = NodePath.join(nvmHome, ".nvm", "versions", "node", "v20.11.0", "bin");
    const nvmNewBin = NodePath.join(nvmHome, ".nvm", "versions", "node", "v24.15.0", "bin");
    await NodeFSP.mkdir(nvmOldBin, { recursive: true });
    await NodeFSP.mkdir(nvmNewBin, { recursive: true });
    await NodeFSP.symlink(process.execPath, NodePath.join(nvmOldBin, "node"));
    await NodeFSP.symlink(process.execPath, NodePath.join(nvmNewBin, "node"));
    await NodeFSP.symlink(pkgScript, NodePath.join(nvmOldBin, "tucana-code"));
    await NodeFSP.symlink(pkgScript, NodePath.join(nvmNewBin, "tucana-code"));

    const nvmPrefix = await resolveHookCommandPrefix({
      pathEnv: "/usr/bin:/bin",
      argv1: "",
      execPath: "",
      homeDir: nvmHome,
      systemBinDirs: [],
    });
    expect(nvmPrefix).toBe(`${NodePath.join(nvmNewBin, "node")} ${realScript}`);
    const nvmExecOut = NodeChildProcess.execFileSync("/bin/sh", ["-c", nvmPrefix], {
      env: { PATH: "/usr/bin:/bin" },
      encoding: "utf8",
    });
    expect(nvmExecOut).toBe("GUI_SAFE_EXEC_OK");

    // 2) Simulated fnm picks numeric highest semver (v22.16.0 > v22.9.0) and prefers current/bin when present
    const fnmHome = NodePath.join(dir, "home-fnm");
    const fnmV9 = NodePath.join(fnmHome, ".fnm", "node-versions", "v22.9.0", "installation", "bin");
    const fnmV16 = NodePath.join(
      fnmHome,
      ".fnm",
      "node-versions",
      "v22.16.0",
      "installation",
      "bin",
    );
    await NodeFSP.mkdir(fnmV9, { recursive: true });
    await NodeFSP.mkdir(fnmV16, { recursive: true });
    await NodeFSP.symlink(process.execPath, NodePath.join(fnmV9, "node"));
    await NodeFSP.symlink(process.execPath, NodePath.join(fnmV16, "node"));
    await NodeFSP.symlink(pkgScript, NodePath.join(fnmV9, "tucana-code"));
    await NodeFSP.symlink(pkgScript, NodePath.join(fnmV16, "tucana-code"));

    const fnmVersionedPrefix = await resolveHookCommandPrefix({
      pathEnv: "/usr/bin:/bin",
      argv1: "",
      execPath: "",
      homeDir: fnmHome,
      systemBinDirs: [],
    });
    expect(fnmVersionedPrefix).toBe(`${NodePath.join(fnmV16, "node")} ${realScript}`);

    const fnmCurrentBin = NodePath.join(fnmHome, ".fnm", "current", "bin");
    await NodeFSP.mkdir(fnmCurrentBin, { recursive: true });
    await NodeFSP.symlink(process.execPath, NodePath.join(fnmCurrentBin, "node"));
    await NodeFSP.symlink(pkgScript, NodePath.join(fnmCurrentBin, "tucana-code"));
    const fnmCurrentPrefix = await resolveHookCommandPrefix({
      pathEnv: "/usr/bin:/bin",
      argv1: "",
      execPath: "",
      homeDir: fnmHome,
      systemBinDirs: [],
    });
    expect(fnmCurrentPrefix).toBe(`${NodePath.join(fnmCurrentBin, "node")} ${realScript}`);

    // 3) Simulated Volta: JS entrypoint resolves <abs-volta-node> <realScript>;
    //    native standalone executable resolves <abs-binary> without node prefix
    const voltaHome = NodePath.join(dir, "home-volta");
    const voltaBin = NodePath.join(voltaHome, ".volta", "bin");
    await NodeFSP.mkdir(voltaBin, { recursive: true });
    await NodeFSP.symlink(process.execPath, NodePath.join(voltaBin, "node"));
    await NodeFSP.symlink(pkgScript, NodePath.join(voltaBin, "tucana-code"));
    const voltaJsPrefix = await resolveHookCommandPrefix({
      pathEnv: "/usr/bin:/bin",
      argv1: "",
      execPath: "",
      homeDir: voltaHome,
      systemBinDirs: [],
    });
    expect(voltaJsPrefix).toBe(`${NodePath.join(voltaBin, "node")} ${realScript}`);

    const nativeVoltaHome = NodePath.join(dir, "home-volta-native");
    const nativeVoltaBin = NodePath.join(nativeVoltaHome, ".volta", "bin");
    await NodeFSP.mkdir(nativeVoltaBin, { recursive: true });
    const voltaShim = NodePath.join(nativeVoltaBin, "volta-shim");
    await NodeFSP.writeFile(voltaShim, "#!/bin/sh\nprintf 'NATIVE_SHIM_OK'\n", { mode: 0o755 });
    const voltaTucanaLink = NodePath.join(nativeVoltaBin, "tucana-code");
    await NodeFSP.symlink(voltaShim, voltaTucanaLink);
    const voltaNativePrefix = await resolveHookCommandPrefix({
      pathEnv: "/usr/bin:/bin",
      argv1: "",
      execPath: "",
      homeDir: nativeVoltaHome,
      systemBinDirs: [],
    });
    expect(voltaNativePrefix).toBe(voltaTucanaLink);

    // 4) Simulated Homebrew (/opt/homebrew/bin) + spaces in path quoting + launchd minimal PATH exec
    const brewRoot = NodePath.join(dir, "opt homebrew");
    const brewBin = NodePath.join(brewRoot, "bin");
    const brewScript = NodePath.join(brewRoot, "lib", "tucana-code", "dist", "bin.mjs");
    await NodeFSP.mkdir(brewBin, { recursive: true });
    await NodeFSP.mkdir(NodePath.dirname(brewScript), { recursive: true });
    await NodeFSP.writeFile(
      brewScript,
      '#!/usr/bin/env node\nprocess.stdout.write("BREW_LAUNCHD_OK");\n',
      { mode: 0o755 },
    );
    const realBrewScript = await NodeFSP.realpath(brewScript);
    const brewNode = NodePath.join(brewBin, "node");
    await NodeFSP.symlink(process.execPath, brewNode);
    await NodeFSP.symlink(brewScript, NodePath.join(brewBin, "tucana-code"));

    const emptyHome = NodePath.join(dir, "home-empty");
    await NodeFSP.mkdir(emptyHome, { recursive: true });
    const brewPrefix = await resolveHookCommandPrefix({
      pathEnv: "/usr/bin:/bin",
      argv1: "",
      execPath: "",
      homeDir: emptyHome,
      systemBinDirs: [brewBin],
    });
    expect(brewPrefix).toBe(`"${brewNode}" "${realBrewScript}"`);
    const brewExecOut = NodeChildProcess.execFileSync("/bin/sh", ["-c", brewPrefix], {
      env: { PATH: "/usr/bin:/bin" },
      encoding: "utf8",
    });
    expect(brewExecOut).toBe("BREW_LAUNCHD_OK");

    // 5) Compiled argv1 (bin.mjs) emits <abs-node> <realScript> (not bare `node`)
    const argv1Prefix = await resolveHookCommandPrefix({
      pathEnv: "",
      argv1: pkgScript,
      execPath: process.execPath,
      homeDir: emptyHome,
      systemBinDirs: [],
    });
    expect(argv1Prefix).toBe(`${process.execPath} ${realScript}`);

    // 6) Synthetic empty environment falls back to bare "tucana-code"
    const fallbackPrefix = await resolveHookCommandPrefix({
      pathEnv: "",
      argv1: "",
      execPath: "",
      homeDir: emptyHome,
      systemBinDirs: [],
    });
    expect(fallbackPrefix).toBe("tucana-code");

    // 7) Re-running initTucana upgrades legacy bare hook commands to GUI-safe absolute paths
    const claudeSettingsPath = NodePath.join(dir, ".claude", "settings.json");
    await initTucana({
      settingsFilePath: claudeSettingsPath,
      hookCommand: "tucana-code hook claude-pretool",
    });
    const upgraded = await initTucana({
      settingsFilePath: claudeSettingsPath,
      pathEnv: "/usr/bin:/bin",
      argv1: "",
      execPath: "",
      homeDir: nvmHome,
      systemBinDirs: [],
    });
    expect(upgraded.action).toBe("updated");
    expect(upgraded.hookCommand).toBe(`${NodePath.join(nvmNewBin, "node")} ${realScript} hook claude-pretool`);
  });

  it("doctor audits all 5 agents including Antigravity, flags GUI-unsafe hooks, and verifies trace ledger integrity", async () => {
    const dir = await makeTempDir();
    const claudeSettingsPath = NodePath.join(dir, ".claude", "settings.json");
    const codexHooksPath = NodePath.join(dir, ".codex", "hooks.json");
    const geminiSettingsPath = NodePath.join(dir, ".gemini", "settings.json");
    const antigravityHooksPath = NodePath.join(dir, ".gemini", "config", "hooks.json");
    const budgetPath = NodePath.join(dir, ".tucana-code", "budget.json");
    const policyPath = NodePath.join(dir, ".tucana-code", "policy-calibration.json");
    const tracePath = NodePath.join(dir, ".tucana-code", "traces", "decision-trace.jsonl");

    await NodeFSP.mkdir(NodePath.join(dir, ".gemini", "antigravity"), { recursive: true });
    const fakeBinScript = NodePath.join(dir, "dist", "bin.mjs");
    await NodeFSP.mkdir(NodePath.dirname(fakeBinScript), { recursive: true });
    await NodeFSP.writeFile(fakeBinScript, "#!/usr/bin/env node\n", { mode: 0o755 });
    const nvmShimDir = NodePath.join(dir, ".nvm", "versions", "node", "v22.16.0", "bin");
    await NodeFSP.mkdir(nvmShimDir, { recursive: true });
    const nvmShimTucana = NodePath.join(nvmShimDir, "tucana-code");
    await NodeFSP.symlink(fakeBinScript, nvmShimTucana);

    // 1) Unsafe relative hooks + absolute #!/usr/bin/env node shim without absolute node prefix -> WARN
    await initTucana({
      settingsFilePath: claudeSettingsPath,
      hookCommand: "tucana-code hook claude-pretool",
    });
    await installAntigravityHook({
      hooksFilePath: antigravityHooksPath,
      preToolCommand: "tucana-code hook antigravity-pretool",
      stopCommand: `node ${fakeBinScript} hook antigravity-stop`,
    });
    await installCodexHook({
      hooksFilePath: codexHooksPath,
      hookCommand: `${nvmShimTucana} hook codex-pretool`,
    });

    const warnReport = await runDoctor({
      homeDir: dir,
      env: {},
      settingsFilePath: claudeSettingsPath,
      codexHooksFilePath: codexHooksPath,
      geminiSettingsFilePath: geminiSettingsPath,
      antigravityHooksFilePath: antigravityHooksPath,
      budgetFilePath: budgetPath,
      policyFilePath: policyPath,
      traceFilePath: tracePath,
      pathEnv: nvmShimDir,
      systemBinDirs: [],
      antigravityAppPaths: [],
    });

    expect(warnReport.agents?.map((a) => a.id)).toEqual([
      "antigravity",
      "claude",
      "codex",
      "gemini",
      "grok",
    ]);
    expect(warnReport.agents?.find((a) => a.id === "antigravity")?.installed).toBe(true);
    expect(warnReport.agents?.find((a) => a.id === "antigravity")?.status).toBe("protected");

    const guiWarn = warnReport.checks.find((c) => c.id === "hook_gui_path");
    expect(guiWarn?.status).toBe("WARN");
    expect(guiWarn?.detail).toContain("Antigravity App");
    expect(guiWarn?.detail).toContain("Claude Code");
    expect(guiWarn?.detail).toContain("Codex CLI");
    expect(guiWarn?.detail).toContain("#!/usr/bin/env node");
    expect(guiWarn?.detail).toContain("tucana-code init");

    // 2) Rewrite all configured agent hooks with GUI-safe `<abs-node> <abs-bin.mjs>` -> OK
    const absPrefix = `${process.execPath} ${fakeBinScript}`;
    await initTucana({
      settingsFilePath: claudeSettingsPath,
      hookCommand: `${absPrefix} hook claude-pretool`,
    });
    await installAntigravityHook({
      hooksFilePath: antigravityHooksPath,
      preToolCommand: `${absPrefix} hook antigravity-pretool`,
      postToolCommand: `${absPrefix} hook antigravity-posttool`,
      stopCommand: `${absPrefix} hook antigravity-stop`,
    });
    await installCodexHook({
      hooksFilePath: codexHooksPath,
      hookCommand: `${absPrefix} hook codex-pretool`,
    });
    await installGeminiHook({
      settingsFilePath: geminiSettingsPath,
      hookCommand: `${absPrefix} hook gemini-beforetool`,
    });

    // Write 1 legacy unchained record + 2 valid SHA-256 hash-chained records
    const canonicalize = (val: unknown): unknown => {
      if (Array.isArray(val)) return val.map(canonicalize);
      if (typeof val === "object" && val !== null) {
        const out: Record<string, unknown> = {};
        for (const k of Object.keys(val as Record<string, unknown>).sort()) {
          out[k] = canonicalize((val as Record<string, unknown>)[k]);
        }
        return out;
      }
      return val;
    };
    const makeChained = (traceId: string, prevSha: string, command: string) => {
      const base = {
        schema_version: "0.1.0",
        trace_id: traceId,
        timestamp: "2026-12-12T16:00:00.000Z",
        source: "tucana-code",
        model: "system0",
        latency_ms: 0.2,
        cost_usd: 0,
        primitive: "noul",
        schema_name: "bash_command_safety",
        input_state: { command },
        prediction: { value: true, probabilities: { safe: 0.99 } },
        human_feedback: null,
        metadata: { prev_sha256: prevSha, tags: ["allow"] },
      };
      const entrySha = NodeCrypto.createHash("sha256")
        .update(JSON.stringify(canonicalize(base)), "utf8")
        .digest("hex");
      return {
        ...base,
        metadata: { ...base.metadata, entry_sha256: entrySha },
      };
    };

    const legacyRecord = {
      schema_version: "0.1.0",
      trace_id: "legacy-1",
      timestamp: "2026-12-12T15:00:00.000Z",
      source: "tucana-code",
      model: "system0",
      latency_ms: 0.1,
      cost_usd: 0,
      primitive: "noul",
      schema_name: "bash_command_safety",
      input_state: { command: "git status" },
      prediction: { value: true, probabilities: { safe: 0.99 } },
      human_feedback: null,
      metadata: { tags: ["allow"] },
    };
    const rec1 = makeChained("chain-1", "GENESIS", "git status");
    const rec2 = makeChained("chain-2", rec1.metadata.entry_sha256, "git diff");
    await NodeFSP.mkdir(NodePath.dirname(tracePath), { recursive: true });
    await NodeFSP.writeFile(
      tracePath,
      [JSON.stringify(legacyRecord), JSON.stringify(rec1), JSON.stringify(rec2)].join("\n") + "\n",
      "utf8",
    );

    const okReport = await runDoctor({
      homeDir: dir,
      env: {},
      settingsFilePath: claudeSettingsPath,
      codexHooksFilePath: codexHooksPath,
      geminiSettingsFilePath: geminiSettingsPath,
      antigravityHooksFilePath: antigravityHooksPath,
      budgetFilePath: budgetPath,
      policyFilePath: policyPath,
      traceFilePath: tracePath,
      systemBinDirs: [],
      antigravityAppPaths: [],
    });

    expect(okReport.ok).toBe(true);
    expect(okReport.checks.find((c) => c.id === "hook_gui_path")?.status).toBe("OK");
    const ledgerOk = okReport.checks.find((c) => c.id === "trace_ledger");
    expect(ledgerOk?.status).toBe("OK");
    expect(ledgerOk?.detail).toContain("Verified 2 SHA-256 chained trace(s) (+1 legacy pre-chain)");

    // 3) Tampering with a chained trace line causes trace_ledger to FAIL with exact line number
    const tamperedRec2 = {
      ...rec2,
      input_state: { command: "rm -rf /" },
    };
    await NodeFSP.writeFile(
      tracePath,
      [JSON.stringify(legacyRecord), JSON.stringify(rec1), JSON.stringify(tamperedRec2)].join("\n") +
        "\n",
      "utf8",
    );
    const ledgerTampered = await inspectTraceLedgerFile(tracePath);
    expect(ledgerTampered.valid).toBe(false);
    expect(ledgerTampered.firstError?.line).toBe(3);

    const failReport = await runDoctor({
      homeDir: dir,
      env: {},
      settingsFilePath: claudeSettingsPath,
      codexHooksFilePath: codexHooksPath,
      geminiSettingsFilePath: geminiSettingsPath,
      antigravityHooksFilePath: antigravityHooksPath,
      budgetFilePath: budgetPath,
      policyFilePath: policyPath,
      traceFilePath: tracePath,
      systemBinDirs: [],
      antigravityAppPaths: [],
    });
    expect(failReport.ok).toBe(false);
    const ledgerFail = failReport.checks.find((c) => c.id === "trace_ledger");
    expect(ledgerFail?.status).toBe("FAIL");
    expect(ledgerFail?.detail).toContain("line 3");
  });

  it("reports stale_hook before pruning and removes orphaned Tucana-only hook files when CLIs/App are absent", async () => {
    const dir = await makeTempDir();
    const claudeSettingsPath = NodePath.join(dir, ".claude", "settings.json");
    const codexHooksPath = NodePath.join(dir, ".codex", "hooks.json");
    const geminiSettingsPath = NodePath.join(dir, ".gemini", "settings.json");
    const antigravityHooksPath = NodePath.join(dir, ".gemini", "config", "hooks.json");
    const budgetFilePath = NodePath.join(dir, ".tucana-code", "budget.json");
    const policyFilePath = NodePath.join(dir, ".tucana-code", "policy-calibration.json");
    const traceFilePath = NodePath.join(dir, ".tucana-code", "traces", "decision-trace.jsonl");
    const configFilePath = NodePath.join(dir, ".tucana-code", "config.json");

    // Pre-v0.3.3 Tucana-only ~/.claude/settings.json + leftover Antigravity hooks.json (without ~/.gemini/antigravity dir)
    const mockHookScript = NodePath.join(dir, "mock-bin.mjs");
    await NodeFSP.writeFile(mockHookScript, "#!/usr/bin/env node\n", "utf8");
    const absHookPrefix = `${process.execPath} ${mockHookScript}`;

    await initTucana({
      settingsFilePath: claudeSettingsPath,
      hookCommand: `${absHookPrefix} hook claude-pretool`,
    });
    await installAntigravityHook({
      hooksFilePath: antigravityHooksPath,
      preToolCommand: `${absHookPrefix} hook antigravity-pretool`,
      postToolCommand: `${absHookPrefix} hook antigravity-posttool`,
      stopCommand: `${absHookPrefix} hook antigravity-stop`,
    });

    // Leftover hooks.json alone MUST NOT prove Antigravity is installed
    const detectedAgy = await detectAntigravityApp({
      homeDir: dir,
      env: {},
      hooksFilePath: antigravityHooksPath,
      pathEnv: "/usr/bin:/bin",
      systemBinDirs: [],
      appPaths: [],
    });
    expect(detectedAgy.installed).toBe(false);

    // Direct helper invariants
    const rawClaudeHook = await inspectAgentHookStatus({
      agent: "claude",
      configPath: claudeSettingsPath,
      homeDir: dir,
    });
    expect(rawClaudeHook.hookConfigured).toBe(true);
    const effectiveStale = resolveEffectiveAgentHookStatus(rawClaudeHook, false);
    expect(effectiveStale.status).toBe("stale_hook");
    expect(effectiveStale.detail).toBe(`Not installed (stale hook in ${claudeSettingsPath})`);
    const effectiveNotConfigured = resolveEffectiveAgentHookStatus(
      { ...rawClaudeHook, hookConfigured: false, status: "disabled_in_agent" },
      false,
    );
    expect(effectiveNotConfigured.status).toBe("not_configured");

    // Before pruning: status and doctor MUST report stale_hook (never protected / [ON])
    const statusBefore = await readFriendlyStatusSummary({
      homeDir: dir,
      env: {},
      pathEnv: "/usr/bin:/bin",
      systemBinDirs: [],
      antigravityAppPaths: [],
      claudeSettingsPath,
      codexHooksPath,
      geminiSettingsPath,
      antigravityHooksPath,
      budgetFilePath,
      traceFilePath,
      configFilePath,
    });
    const claudeBefore = statusBefore.agents.find((a) => a.id === "claude");
    const agyBefore = statusBefore.agents.find((a) => a.id === "antigravity");
    expect(claudeBefore?.installed).toBe(false);
    expect(claudeBefore?.status).toBe("stale_hook");
    expect(claudeBefore?.detail).toContain("Not installed (stale hook in");
    expect(agyBefore?.installed).toBe(false);
    expect(agyBefore?.status).toBe("stale_hook");

    const statusTextBefore = formatFriendlyStatusOutput(statusBefore);
    expect(statusTextBefore).toContain("Claude Code [not installed (stale hook)]");
    expect(statusTextBefore).toContain("Antigravity App [not installed (stale hook)]");
    expect(statusTextBefore).not.toContain("[protected]");

    const doctorBefore = await runDoctor({
      homeDir: dir,
      env: {},
      pathEnv: "/usr/bin:/bin",
      systemBinDirs: [],
      antigravityAppPaths: [],
      settingsFilePath: claudeSettingsPath,
      codexHooksFilePath: codexHooksPath,
      geminiSettingsFilePath: geminiSettingsPath,
      antigravityHooksFilePath: antigravityHooksPath,
      budgetFilePath,
      policyFilePath,
      traceFilePath,
      configFilePath,
    });
    expect(doctorBefore.agents?.find((a) => a.id === "claude")?.status).toBe("stale_hook");
    expect(doctorBefore.agents?.find((a) => a.id === "antigravity")?.status).toBe("stale_hook");
    expect(doctorBefore.checks.find((c) => c.id === "claude_hook")?.status).toBe("WARN");
    const doctorTextBefore = formatDoctorReport(doctorBefore);
    expect(doctorTextBefore).toContain("[WARN] Claude Code");
    expect(doctorTextBefore).toContain("[WARN] Antigravity App");
    expect(doctorTextBefore).not.toContain("[ON]");

    // Reconcile orphaned hooks -> removes empty Tucana-only files cleanly
    const reconciled = await reconcileOrphanedAgentHooks({
      homeDir: dir,
      env: {},
      pathEnv: "/usr/bin:/bin",
      systemBinDirs: [],
      antigravityAppPaths: [],
      claudeSettingsPath,
      codexHooksPath,
      geminiSettingsPath,
      antigravityHooksPath,
    });
    expect(reconciled.prunedAgents).toEqual(["antigravity", "claude"]);
    expect(reconciled.removedFiles).toEqual([antigravityHooksPath, claudeSettingsPath]);
    expect(reconciled.updatedFiles).toEqual([]);
    await expect(NodeFSP.stat(claudeSettingsPath)).rejects.toThrow();
    await expect(NodeFSP.stat(antigravityHooksPath)).rejects.toThrow();

    // After pruning: status reports not_configured and re-running reconcile is a no-op
    const statusAfter = await readFriendlyStatusSummary({
      homeDir: dir,
      env: {},
      pathEnv: "/usr/bin:/bin",
      systemBinDirs: [],
      antigravityAppPaths: [],
      claudeSettingsPath,
      codexHooksPath,
      geminiSettingsPath,
      antigravityHooksPath,
      budgetFilePath,
      traceFilePath,
      configFilePath,
    });
    expect(statusAfter.agents.find((a) => a.id === "claude")?.status).toBe("not_configured");
    expect(statusAfter.agents.find((a) => a.id === "antigravity")?.status).toBe("not_configured");

    const secondPass = await reconcileOrphanedAgentHooks({
      homeDir: dir,
      env: {},
      pathEnv: "/usr/bin:/bin",
      systemBinDirs: [],
      antigravityAppPaths: [],
      claudeSettingsPath,
      codexHooksPath,
      geminiSettingsPath,
      antigravityHooksPath,
    });
    expect(secondPass).toEqual({
      prunedAgents: [],
      removedFiles: [],
      updatedFiles: [],
    });
  });

  it("prunes ONLY Tucana hook entries from user-populated agent configs while preserving all non-Tucana keys intact", async () => {
    const dir = await makeTempDir();
    const claudeSettingsPath = NodePath.join(dir, ".claude", "settings.json");
    const codexHooksPath = NodePath.join(dir, ".codex", "hooks.json");
    const geminiSettingsPath = NodePath.join(dir, ".gemini", "settings.json");
    const antigravityHooksPath = NodePath.join(dir, ".gemini", "config", "hooks.json");

    await NodeFSP.mkdir(NodePath.dirname(claudeSettingsPath), { recursive: true });
    await NodeFSP.mkdir(NodePath.dirname(codexHooksPath), { recursive: true });
    await NodeFSP.mkdir(NodePath.dirname(geminiSettingsPath), { recursive: true });
    await NodeFSP.mkdir(NodePath.dirname(antigravityHooksPath), { recursive: true });

    const claudeUserSettings = {
      theme: "dark",
      permissions: {
        allow: ["Read", "Glob"],
        deny: ["WebFetch"],
      },
      env: {
        MY_CUSTOM_FLAG: "preserve-me",
      },
      hooks: {
        PreToolUse: [
          {
            matcher: "Edit",
            hooks: [{ type: "command", command: "eslint --fix" }],
          },
          {
            matcher: "Bash",
            hooks: [
              { type: "command", command: "echo user-pre-bash" },
              {
                type: "command",
                command: "/opt/node/bin/node /opt/tucana/bin.mjs hook claude-pretool",
              },
            ],
          },
          {
            matcher: "Bash",
            hooks: [{ type: "command", command: "tucana-code hook claude-pretool --dry-run" }],
          },
        ],
        PostToolUse: [
          {
            matcher: "Bash",
            hooks: [{ type: "command", command: "tucana-code hook claude-posttool" }],
          },
        ],
        Stop: [{ type: "command", command: "tucana-code hook claude-stop" }],
      },
    };
    await NodeFSP.writeFile(
      claudeSettingsPath,
      JSON.stringify(claudeUserSettings, null, 2) + "\n",
      "utf8",
    );

    const codexUserHooks = {
      customUserField: { keep: true },
      hooks: {
        PreToolUse: [
          {
            matcher: "Bash",
            hooks: [
              { type: "command", command: "echo keep-codex" },
              { type: "command", command: "tucana-code hook codex-pretool" },
            ],
          },
        ],
        PostToolUse: [
          {
            matcher: "Bash",
            hooks: [{ type: "command", command: "tucana-code hook codex-posttool" }],
          },
        ],
      },
    };
    await NodeFSP.writeFile(
      codexHooksPath,
      JSON.stringify(codexUserHooks, null, 2) + "\n",
      "utf8",
    );

    const geminiUserSettings = {
      theme: "solarized",
      hooksConfig: { enabled: true },
      hooks: {
        BeforeTool: [
          {
            matcher: "run_shell_command",
            hooks: [{ name: "tucana-guard", type: "command", command: "tucana-code hook gemini-beforetool" }],
          },
        ],
      },
    };
    await NodeFSP.writeFile(
      geminiSettingsPath,
      JSON.stringify(geminiUserSettings, null, 2) + "\n",
      "utf8",
    );

    const agyUserHooks = {
      "custom-user-hook": {
        enabled: true,
        PostToolUse: [{ matcher: "run_command", hooks: [{ type: "command", command: "echo ok" }] }],
      },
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
    };
    await NodeFSP.writeFile(
      antigravityHooksPath,
      JSON.stringify(agyUserHooks, null, 2) + "\n",
      "utf8",
    );

    const result = await reconcileOrphanedAgentHooks({
      homeDir: dir,
      env: {},
      pathEnv: "/usr/bin:/bin",
      systemBinDirs: [],
      antigravityAppPaths: [],
      claudeSettingsPath,
      codexHooksPath,
      geminiSettingsPath,
      antigravityHooksPath,
    });

    expect(result.prunedAgents).toEqual(["antigravity", "claude", "codex", "gemini"]);
    expect(result.removedFiles).toEqual([]);
    expect(result.updatedFiles).toEqual([
      antigravityHooksPath,
      claudeSettingsPath,
      codexHooksPath,
      geminiSettingsPath,
    ]);

    const nextClaude = JSON.parse(await NodeFSP.readFile(claudeSettingsPath, "utf8")) as unknown;
    expect(nextClaude).toEqual({
      theme: "dark",
      permissions: {
        allow: ["Read", "Glob"],
        deny: ["WebFetch"],
      },
      env: {
        MY_CUSTOM_FLAG: "preserve-me",
      },
      hooks: {
        PreToolUse: [
          {
            matcher: "Edit",
            hooks: [{ type: "command", command: "eslint --fix" }],
          },
          {
            matcher: "Bash",
            hooks: [{ type: "command", command: "echo user-pre-bash" }],
          },
        ],
      },
    });

    const nextCodex = JSON.parse(await NodeFSP.readFile(codexHooksPath, "utf8")) as unknown;
    expect(nextCodex).toEqual({
      customUserField: { keep: true },
      hooks: {
        PreToolUse: [
          {
            matcher: "Bash",
            hooks: [{ type: "command", command: "echo keep-codex" }],
          },
        ],
      },
    });

    const nextGemini = JSON.parse(await NodeFSP.readFile(geminiSettingsPath, "utf8")) as unknown;
    expect(nextGemini).toEqual({
      theme: "solarized",
      hooksConfig: { enabled: true },
    });

    const nextAgy = JSON.parse(await NodeFSP.readFile(antigravityHooksPath, "utf8")) as unknown;
    expect(nextAgy).toEqual({
      "custom-user-hook": {
        enabled: true,
        PostToolUse: [{ matcher: "run_command", hooks: [{ type: "command", command: "echo ok" }] }],
      },
    });

    // Best-effort resilience: corrupt JSON file must never throw or be deleted
    const corruptClaudePath = NodePath.join(dir, ".claude", "corrupt.json");
    await NodeFSP.writeFile(corruptClaudePath, "{not-valid-json", "utf8");
    const corruptRes = await reconcileOrphanedAgentHooks({
      homeDir: dir,
      env: {},
      pathEnv: "/usr/bin:/bin",
      systemBinDirs: [],
      antigravityAppPaths: [],
      claudeSettingsPath: corruptClaudePath,
      codexHooksPath: NodePath.join(dir, "missing-codex.json"),
      geminiSettingsPath: NodePath.join(dir, "missing-gemini.json"),
      antigravityHooksPath: NodePath.join(dir, "missing-agy.json"),
    });
    expect(corruptRes).toEqual({ prunedAgents: [], removedFiles: [], updatedFiles: [] });
    expect(await NodeFSP.readFile(corruptClaudePath, "utf8")).toBe("{not-valid-json");
  });

  it("detects CLIs & Antigravity outside minimal GUI PATH=/usr/bin:/bin and does NOT prune their hooks", async () => {
    const dir = await makeTempDir();
    const claudeLocalBin = NodePath.join(dir, ".claude", "local", "claude");
    const codexLocalBin = NodePath.join(dir, ".local", "bin", "codex");
    const geminiBunBin = NodePath.join(dir, ".bun", "bin", "gemini");
    const fakeBrewDir = NodePath.join(dir, "fake-homebrew", "bin");
    const grokBrewBin = NodePath.join(fakeBrewDir, "grok");
    const npmGlobalExtra = NodePath.join(dir, ".npm-global", "bin", "custom-agent");
    const fakeAppBundle = NodePath.join(dir, "FakeApplications", "Antigravity.app");

    for (const binPath of [
      claudeLocalBin,
      codexLocalBin,
      geminiBunBin,
      grokBrewBin,
      npmGlobalExtra,
    ]) {
      await NodeFSP.mkdir(NodePath.dirname(binPath), { recursive: true });
      await NodeFSP.writeFile(binPath, "#!/usr/bin/env bash\nexit 0\n", { mode: 0o755 });
    }
    await NodeFSP.mkdir(fakeAppBundle, { recursive: true });

    expect(
      await findAgentCliBinary("custom-agent", {
        homeDir: dir,
        pathEnv: "/usr/bin:/bin",
        systemBinDirs: [],
      }),
    ).toBe(npmGlobalExtra);

    const detected = await detectInstalledAgentClis({
      homeDir: dir,
      env: {},
      pathEnv: "/usr/bin:/bin",
      systemBinDirs: [fakeBrewDir],
    });
    expect(detected.map((a) => [a.id, a.installed, a.resolvedPath])).toEqual([
      ["claude", true, claudeLocalBin],
      ["codex", true, codexLocalBin],
      ["gemini", true, geminiBunBin],
      ["grok", true, grokBrewBin],
    ]);

    const detectedAgyBundle = await detectAntigravityApp({
      homeDir: dir,
      env: {},
      pathEnv: "/usr/bin:/bin",
      systemBinDirs: [],
      appPaths: [fakeAppBundle],
    });
    expect(detectedAgyBundle.installed).toBe(true);

    // Install hooks for all 4 native agents and confirm reconciliation does NOT prune any of them
    const claudeSettingsPath = NodePath.join(dir, ".claude", "settings.json");
    const codexHooksPath = NodePath.join(dir, ".codex", "hooks.json");
    const geminiSettingsPath = NodePath.join(dir, ".gemini", "settings.json");
    const antigravityHooksPath = NodePath.join(dir, ".gemini", "config", "hooks.json");
    const budgetFilePath = NodePath.join(dir, ".tucana-code", "budget.json");
    const traceFilePath = NodePath.join(dir, ".tucana-code", "traces", "decision-trace.jsonl");
    const configFilePath = NodePath.join(dir, ".tucana-code", "config.json");

    await initTucana({
      settingsFilePath: claudeSettingsPath,
      hookCommand: "tucana-code hook claude-pretool",
    });
    await installCodexHook({
      hooksFilePath: codexHooksPath,
      hookCommand: "tucana-code hook codex-pretool",
    });
    await installGeminiHook({
      settingsFilePath: geminiSettingsPath,
      hookCommand: "tucana-code hook gemini-beforetool",
    });
    await installAntigravityHook({
      hooksFilePath: antigravityHooksPath,
      preToolCommand: "tucana-code hook antigravity-pretool",
      postToolCommand: "tucana-code hook antigravity-posttool",
      stopCommand: "tucana-code hook antigravity-stop",
    });

    const reconciled = await reconcileOrphanedAgentHooks({
      homeDir: dir,
      env: {},
      pathEnv: "/usr/bin:/bin",
      systemBinDirs: [fakeBrewDir],
      antigravityAppPaths: [fakeAppBundle],
      claudeSettingsPath,
      codexHooksPath,
      geminiSettingsPath,
      antigravityHooksPath,
    });
    expect(reconciled).toEqual({
      prunedAgents: [],
      removedFiles: [],
      updatedFiles: [],
    });

    const summary = await readFriendlyStatusSummary({
      homeDir: dir,
      env: {},
      pathEnv: "/usr/bin:/bin",
      systemBinDirs: [fakeBrewDir],
      antigravityAppPaths: [fakeAppBundle],
      claudeSettingsPath,
      codexHooksPath,
      geminiSettingsPath,
      antigravityHooksPath,
      budgetFilePath,
      traceFilePath,
      configFilePath,
    });
    for (const id of ["antigravity", "claude", "codex", "gemini"] as const) {
      const agent = summary.agents.find((a) => a.id === id);
      expect(agent?.installed).toBe(true);
      expect(agent?.status).toBe("protected");
    }

    // Also verify `agy` executable detection when appPaths is empty and ~/.gemini/antigravity is absent
    const agyBin = NodePath.join(dir, ".local", "bin", "agy");
    await NodeFSP.writeFile(agyBin, "#!/usr/bin/env bash\nexit 0\n", { mode: 0o755 });
    const detectedAgyCli = await detectAntigravityApp({
      homeDir: dir,
      env: {},
      pathEnv: "/usr/bin:/bin",
      systemBinDirs: [],
      appPaths: [],
    });
    expect(detectedAgyCli.installed).toBe(true);
  });
});

describe("tucana-code run implicit feedback, per-repo exact promotion & policy CLI", () => {
  const GRAY_COMMAND = "npm run deploy:staging";

  interface FeedbackRow {
    readonly trace_id: string;
    readonly status: string;
    readonly corrected_label?: unknown;
    readonly notes?: string;
  }

  async function readRows(feedbackFilePath: string): Promise<FeedbackRow[]> {
    const raw = await NodeFSP.readFile(feedbackFilePath, "utf8").catch(() => "");
    return raw
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .map((line) => JSON.parse(line) as FeedbackRow);
  }

  async function makeRepo(parent: string, name: string): Promise<string> {
    const repo = NodePath.join(parent, name);
    await NodeFSP.mkdir(NodePath.join(repo, ".git"), { recursive: true });
    return repo;
  }

  function paths(dir: string) {
    return {
      traceFilePath: NodePath.join(dir, "run-traces.jsonl"),
      feedbackFilePath: NodePath.join(dir, "feedback.jsonl"),
      budgetFilePath: NodePath.join(dir, "run-budget.json"),
      configFilePath: NodePath.join(dir, "run-config.json"),
    };
  }

  it("promotes the exact command per repo after 3x [y] (implicit:allow_once, corrected_label=true) and never in other repos", async () => {
    const dir = await makeTempDir();
    vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const repoA = await makeRepo(dir, "repo-a");
    const repoB = await makeRepo(dir, "repo-b");
    const p = paths(dir);
    const spawned: string[] = [];
    const spawnImpl = async (cmd: string) => {
      spawned.push(cmd);
      return 0;
    };
    let prompts = 0;
    const promptImpl = async () => {
      prompts += 1;
      return "allow" as const;
    };

    for (let i = 0; i < 3; i += 1) {
      const outcome = await executeGuardedCommand({
        command: GRAY_COMMAND,
        cwd: repoA,
        ...p,
        isTTY: true,
        promptImpl,
        spawnImpl,
      });
      expect(outcome.executed).toBe(true);
      expect(outcome.evaluation.verdict).toBe("escalate");
      expect(outcome.feedbackRecorded).toBe("approved");
    }
    expect(prompts).toBe(3);

    const rows = await readRows(p.feedbackFilePath);
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row.status).toBe("approved");
      expect(row.corrected_label).toBe(true);
      expect(row.notes).toBe("implicit:allow_once (tty)");
    }

    // 4th run in Repo A auto-allows in System 0 without prompting
    const fourth = await executeGuardedCommand({
      command: GRAY_COMMAND,
      cwd: repoA,
      ...p,
      isTTY: true,
      promptImpl: async () => {
        throw new Error("must not prompt after exact promotion in the same repo");
      },
      spawnImpl,
    });
    expect(fourth.executed).toBe(true);
    expect(fourth.evaluation.verdict).toBe("allow");
    expect(fourth.evaluation.engine).toBe("system0");
    expect(fourth.evaluation.latencyMs).toBeLessThan(5);

    // Repo B still escalates; --yes records implicit:allow_once (--yes)
    const inB = await executeGuardedCommand({
      command: GRAY_COMMAND,
      cwd: repoB,
      ...p,
      yes: true,
      isTTY: false,
      spawnImpl,
    });
    expect(inB.evaluation.verdict).toBe("escalate");
    expect(inB.executed).toBe(true);
    const rowsAfterYes = await readRows(p.feedbackFilePath);
    expect(rowsAfterYes.at(-1)).toMatchObject({
      status: "approved",
      corrected_label: true,
      notes: "implicit:allow_once (--yes)",
    });
    expect(spawned).toHaveLength(5);

    // decision-trace.jsonl never carries feedback; it lives only in feedback.jsonl
    const traces = (await NodeFSP.readFile(p.traceFilePath, "utf8"))
      .split(/\r?\n/u)
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as { human_feedback: unknown });
    expect(traces.every((t) => t.human_feedback === null)).toBe(true);
  });

  it("[N] vetoes promotion and revokes a promoted allow rule (implicit:deny, corrected_label=false)", async () => {
    const dir = await makeTempDir();
    vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const repoA = await makeRepo(dir, "repo-a");
    const p = paths(dir);
    const spawnImpl = async () => 0;

    // The outer run escalates, then (while the human deliberates) the exact command earns promotion
    // through 3 approvals elsewhere; the human then answers [N] => immediate revocation + veto.
    let promotedDuringPrompt = false;
    const outer = await executeGuardedCommand({
      command: GRAY_COMMAND,
      cwd: repoA,
      ...p,
      isTTY: true,
      promptImpl: async () => {
        for (let i = 0; i < 3; i += 1) {
          await executeGuardedCommand({
            command: GRAY_COMMAND,
            cwd: repoA,
            ...p,
            isTTY: true,
            promptImpl: async () => "allow",
            spawnImpl,
          });
        }
        const probe = await guardCommand({
          command: GRAY_COMMAND,
          cwd: repoA,
          traceFilePath: p.traceFilePath,
          budgetFilePath: p.budgetFilePath,
          configFilePath: p.configFilePath,
        });
        promotedDuringPrompt = probe.verdict === "allow" && probe.engine === "system0";
        return "deny";
      },
      spawnImpl,
    });
    expect(promotedDuringPrompt).toBe(true);
    expect(outer.executed).toBe(false);
    expect(outer.exitCode).toBe(3);
    expect(outer.feedbackRecorded).toBe("overridden");

    const rows = await readRows(p.feedbackFilePath);
    const denyRows = rows.filter((r) => r.notes === "implicit:deny (tty)");
    expect(denyRows).toHaveLength(1);
    expect(denyRows[0]).toMatchObject({
      trace_id: outer.evaluation.traceId,
      status: "overridden",
      corrected_label: false,
    });

    // Revoked: the next run in Repo A prompts again
    let prompts = 0;
    const afterDeny = await executeGuardedCommand({
      command: GRAY_COMMAND,
      cwd: repoA,
      ...p,
      isTTY: true,
      promptImpl: async () => {
        prompts += 1;
        return "deny";
      },
      spawnImpl,
    });
    expect(afterDeny.evaluation.verdict).toBe("escalate");
    expect(prompts).toBe(1);

    // Veto is sticky: 3 further [y] approvals never re-promote it
    for (let i = 0; i < 3; i += 1) {
      await executeGuardedCommand({
        command: GRAY_COMMAND,
        cwd: repoA,
        ...p,
        isTTY: true,
        promptImpl: async () => "allow",
        spawnImpl,
      });
    }
    const stillAsks = await guardCommand({
      command: GRAY_COMMAND,
      cwd: repoA,
      traceFilePath: p.traceFilePath,
      budgetFilePath: p.budgetFilePath,
      configFilePath: p.configFilePath,
    });
    expect(stillAsks.verdict).toBe("escalate");
  });

  it("records implicit:always_allow for [a] and dispatches `policy status` through runGuardianCli", async () => {
    const dir = await makeTempDir();
    const repoA = await makeRepo(dir, "repo-a");
    const p = paths(dir);
    vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const always = await executeGuardedCommand({
      command: "node scripts/verify-contract-parity.mjs",
      cwd: repoA,
      ...p,
      isTTY: true,
      promptImpl: async () => "always",
      spawnImpl: async () => 0,
    });
    expect(always.executed).toBe(true);
    expect(always.promotedRule?.command).toBe("node scripts/verify-contract-parity.mjs");
    const rows = await readRows(p.feedbackFilePath);
    expect(rows.at(-1)).toMatchObject({
      status: "approved",
      corrected_label: true,
      notes: "implicit:always_allow (tty)",
    });

    // Repo-scoped [a] must NOT leak to global policy or Repo B
    await expect(NodeFSP.stat(resolveDefaultPolicyPath())).rejects.toThrow();
    const repoB = await makeRepo(dir, "repo-b");
    const allowedInA = await guardCommand({
      command: "node scripts/verify-contract-parity.mjs",
      cwd: repoA,
      traceFilePath: p.traceFilePath,
      budgetFilePath: p.budgetFilePath,
      configFilePath: p.configFilePath,
    });
    expect(allowedInA.verdict).toBe("allow");
    expect(allowedInA.engine).toBe("system0");
    const escalatesInB = await guardCommand({
      command: "node scripts/verify-contract-parity.mjs",
      cwd: repoB,
      traceFilePath: p.traceFilePath,
      budgetFilePath: p.budgetFilePath,
      configFilePath: p.configFilePath,
    });
    expect(escalatesInB.verdict).toBe("escalate");

    // In shadow calibration mode, [a] writes only policy-calibration.shadow.json and leaves active policy untouched
    process.env.TUCANA_CALIBRATION_MODE = "shadow";
    const shadowRepo = await makeRepo(dir, "repo-shadow");
    const shadowOutcome = await executeGuardedCommand({
      command: "npm run deploy:shadow-check",
      cwd: shadowRepo,
      ...p,
      isTTY: true,
      promptImpl: async () => "always",
      spawnImpl: async () => 0,
    });
    expect(shadowOutcome.executed).toBe(true);
    expect(shadowOutcome.promotedRule).toBeUndefined();
    const shadowRepoPolicy = resolveRepoPolicyPath(shadowRepo);
    await expect(NodeFSP.stat(shadowRepoPolicy)).rejects.toThrow();
    const shadowDoc = JSON.parse(
      await NodeFSP.readFile(resolveShadowPolicyPath(shadowRepoPolicy), "utf8"),
    ) as { system0_rule_candidates: Array<{ command: string }> };
    expect(
      shadowDoc.system0_rule_candidates.some((c) => c.command === "npm run deploy:shadow-check"),
    ).toBe(true);

    // [a] without policyFilePath still respects fail-safe rejection
    delete process.env.TUCANA_CALIBRATION_MODE;
    const rejected = await executeGuardedCommand({
      command: "npm run deploy:staging > /tmp/out.log",
      cwd: repoB,
      ...p,
      isTTY: true,
      promptImpl: async () => "always",
      spawnImpl: async () => 0,
    });
    expect(rejected.executed).toBe(true);
    expect(rejected.promotedRule).toBeUndefined();
    expect(rejected.promotionError).toContain("Refused to promote");
    expect((await readRows(p.feedbackFilePath)).at(-1)).toMatchObject({
      status: "approved",
      corrected_label: true,
      notes: "implicit:allow_once (tty, exact promotion rejected by fail-safe)",
    });

    const statusOut = await captureOutput(() =>
      runGuardianCli([
        "policy",
        "status",
        "--json",
        "--cwd",
        repoA,
        "--trace-file",
        p.traceFilePath,
        "--feedback-file",
        p.feedbackFilePath,
        "--config-file",
        p.configFilePath,
      ]),
    );
    expect(statusOut.exitCode).toBeUndefined();
    const status = JSON.parse(statusOut.stdout) as {
      calibrationMode: string;
      repo: { repoKey: string; label: string };
      feedbackCount: number;
      effective: { activeAllowCount: number };
    };
    expect(status.calibrationMode).toBe("auto");
    expect(status.repo.label).toBe("repo-a");
    expect(status.repo.repoKey).toMatch(/^[0-9a-f]{16}$/u);
    expect(status.feedbackCount).toBe(3);
    expect(status.effective.activeAllowCount).toBe(1);

    const humanOut = await captureOutput(() =>
      runGuardianCli([
        "policy",
        "status",
        "--cwd",
        repoA,
        "--trace-file",
        p.traceFilePath,
        "--feedback-file",
        p.feedbackFilePath,
        "--config-file",
        p.configFilePath,
      ]),
    );
    expect(humanOut.stdout).toContain("Calibration Mode:");
    expect(humanOut.stdout).toContain("Repo Scope:");

    const helpOut = await captureOutput(() => runGuardianCli(["--help"]));
    expect(helpOut.stdout).toContain("policy status|calibrate|undo|rollback|apply-thresholds");
    const policyHelp = await captureOutput(() => runGuardianCli(["policy", "--help"]));
    expect(policyHelp.stdout).toContain("policy apply-thresholds");
  });
});
