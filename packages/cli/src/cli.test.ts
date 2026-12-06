// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off -- Zero-Effect pure Node/TS CLI tests.
import * as NodeFSP from "node:fs/promises";
import * as NodeHttp from "node:http";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { dispatchTucanaCli } from "./dispatch.ts";
import { buildBrowserLaunchCommand, openUrlInBrowser, parseLauncherArgs } from "./launcher.ts";
import { startStandaloneWebServer } from "./standaloneServer.ts";

describe("packages/cli dispatch and browser launcher", () => {
  const tempDirs: string[] = [];
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    process.exitCode = undefined;
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn().catch(() => {});
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      await NodeFSP.rm(dir, { recursive: true, force: true });
    }
  });

  it("routes bare command, open, and ui to the web launcher while preserving Guardian subcommands", async () => {
    const calls: Array<{ kind: "launcher" | "guardian"; args: ReadonlyArray<string> }> = [];
    const runLauncherImpl = async (args: ReadonlyArray<string>) => {
      calls.push({ kind: "launcher", args });
    };
    const runGuardianCliImpl = async (args: ReadonlyArray<string>) => {
      calls.push({ kind: "guardian", args });
    };

    await dispatchTucanaCli([], { runLauncherImpl, runGuardianCliImpl });
    await dispatchTucanaCli(["open", "--port", "5733"], { runLauncherImpl, runGuardianCliImpl });
    await dispatchTucanaCli(["ui", "--no-browser"], { runLauncherImpl, runGuardianCliImpl });
    await dispatchTucanaCli(["--port=5733"], { runLauncherImpl, runGuardianCliImpl });
    await dispatchTucanaCli(["cli", "guard", "check", "--", "git status"], {
      runLauncherImpl,
      runGuardianCliImpl,
    });
    await dispatchTucanaCli(["guard", "check", "--", "git status"], {
      runLauncherImpl,
      runGuardianCliImpl,
    });
    await dispatchTucanaCli(["init", "--dry-run"], { runLauncherImpl, runGuardianCliImpl });
    await dispatchTucanaCli(["doctor"], { runLauncherImpl, runGuardianCliImpl });
    await dispatchTucanaCli(["system1", "status"], { runLauncherImpl, runGuardianCliImpl });
    await dispatchTucanaCli(["hook", "claude-pretool"], { runLauncherImpl, runGuardianCliImpl });
    await dispatchTucanaCli(["budget", "status"], { runLauncherImpl, runGuardianCliImpl });
    await dispatchTucanaCli(["trace", "summary"], { runLauncherImpl, runGuardianCliImpl });

    expect(calls).toEqual([
      { kind: "launcher", args: [] },
      { kind: "launcher", args: ["open", "--port", "5733"] },
      { kind: "launcher", args: ["ui", "--no-browser"] },
      { kind: "launcher", args: ["--port=5733"] },
      { kind: "guardian", args: ["guard", "check", "--", "git status"] },
      { kind: "guardian", args: ["guard", "check", "--", "git status"] },
      { kind: "guardian", args: ["init", "--dry-run"] },
      { kind: "guardian", args: ["doctor"] },
      { kind: "guardian", args: ["system1", "status"] },
      { kind: "guardian", args: ["hook", "claude-pretool"] },
      { kind: "guardian", args: ["budget", "status"] },
      { kind: "guardian", args: ["trace", "summary"] },
    ]);
  });

  it("parses launcher flags and port precedence", () => {
    const parsed = parseLauncherArgs(
      ["open", "--port", "5733", "--no-browser", "--standalone"],
      {},
    );
    expect(parsed.port).toBe(5733);
    expect(parsed.noBrowser).toBe(true);
    expect(parsed.standalone).toBe(true);
    expect(parsed.help).toBe(false);

    const fromEnv = parseLauncherArgs(["ui"], { PORT: "5800", TUCANA_NO_BROWSER: "1" });
    expect(fromEnv.port).toBe(5800);
    expect(fromEnv.noBrowser).toBe(true);
  });

  it("builds OS-specific browser launch commands for macOS, Linux, and Windows", () => {
    expect(buildBrowserLaunchCommand("http://localhost:5733", "darwin", {})).toEqual({
      command: "open",
      args: ["http://localhost:5733"],
    });
    expect(buildBrowserLaunchCommand("http://localhost:5733", "linux", {})).toEqual({
      command: "xdg-open",
      args: ["http://localhost:5733"],
    });
    expect(buildBrowserLaunchCommand("http://localhost:5733", "win32", {})).toEqual({
      command: "cmd.exe",
      args: ["/c", "start", "", "http://localhost:5733"],
    });
    expect(
      buildBrowserLaunchCommand("http://localhost:5733", "linux", { WSL_DISTRO_NAME: "Ubuntu" }),
    ).toEqual({
      command: "cmd.exe",
      args: ["/c", "start", "", "http://localhost:5733"],
    });
  });

  it("invokes the configured browser opener executable with the local URL", async () => {
    const tmpDir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "tucana-browser-test-"));
    tempDirs.push(tmpDir);
    const outFile = NodePath.join(tmpDir, "opened-url.txt");
    const openerScript = NodePath.join(tmpDir, "fake-xdg-open.sh");
    await NodeFSP.writeFile(
      openerScript,
      `#!/usr/bin/env bash\nprintf '%s' "$1" > "${outFile}"\n`,
      { mode: 0o755 },
    );

    const result = await openUrlInBrowser("http://localhost:5733", {
      platform: "linux",
      env: { TUCANA_BROWSER_CMD: openerScript },
    });
    expect(result.launched).toBe(true);

    await expect
      .poll(
        async () => {
          try {
            return await NodeFSP.readFile(outFile, "utf8");
          } catch {
            return "";
          }
        },
        { timeout: 2000 },
      )
      .toBe("http://localhost:5733");
  });

  it("serves standalone onboarding UI and persists status, budget, mode, and LM Studio settings", async () => {
    const tmpDir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "tucana-standalone-"));
    tempDirs.push(tmpDir);
    const tucanaHome = NodePath.join(tmpDir, ".tucana-code");
    const claudeSettingsPath = NodePath.join(tmpDir, ".claude", "settings.json");

    // Mock local LM Studio /v1/models server
    const mockLm = NodeHttp.createServer((req, res) => {
      if (req.url === "/v1/models") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: [{ id: "qwen2.5-coder-7b-instruct" }] }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => mockLm.listen(0, "127.0.0.1", () => resolve()));
    cleanups.push(
      () =>
        new Promise<void>((resolve) => {
          mockLm.close(() => resolve());
        }),
    );
    const mockAddr = mockLm.address();
    if (!mockAddr || typeof mockAddr === "string") {
      throw new Error("Expected numeric mock LM Studio port");
    }

    const server = await startStandaloneWebServer({
      port: 0,
      host: "127.0.0.1",
      tucanaHome,
      claudeSettingsPath,
    });
    cleanups.push(server.close);

    const htmlRes = await fetch(server.url);
    expect(htmlRes.status).toBe(200);
    const html = await htmlRes.text();
    expect(html).toContain("Tucana Code");
    expect(html).toContain("tucana_onboarding_completed");

    const statusRes = await fetch(`${server.url}/api/tucana/status`);
    expect(statusRes.status).toBe(200);
    const initialStatus = (await statusRes.json()) as {
      onboardingCompleted: boolean;
      budget: { currency: string };
    };
    expect(initialStatus.onboardingCompleted).toBe(false);
    expect(initialStatus.budget.currency).toBe("USD");

    const budgetRes = await fetch(`${server.url}/api/tucana/budget`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currency: "MXN", dailyLimitUsd: 2.5, threadLimitUsd: 0.5 }),
    });
    expect(budgetRes.status).toBe(200);
    const budgetStatus = (await budgetRes.json()) as {
      budget: { currency: string; dailyLimitUsd: number | null; threadLimitUsd: number | null };
    };
    expect(budgetStatus.budget.currency).toBe("MXN");
    expect(budgetStatus.budget.dailyLimitUsd).toBe(2.5);
    expect(budgetStatus.budget.threadLimitUsd).toBe(0.5);

    const s1Res = await fetch(`${server.url}/api/tucana/system1`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        preset: "lmstudio",
        url: `http://127.0.0.1:${String(mockAddr.port)}/v1`,
      }),
    });
    expect(s1Res.status).toBe(200);
    const s1Payload = (await s1Res.json()) as {
      reachable: boolean;
      detectedModels: string[];
      system1: { model?: string; adapter?: string };
    };
    expect(s1Payload.reachable).toBe(true);
    expect(s1Payload.detectedModels).toContain("qwen2.5-coder-7b-instruct");
    expect(s1Payload.system1.model).toBe("qwen2.5-coder-7b-instruct");

    const modeRes = await fetch(`${server.url}/api/tucana/mode`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system0: "active",
        profile: "strict",
        onboardingCompleted: true,
      }),
    });
    expect(modeRes.status).toBe(200);
    const modeStatus = (await modeRes.json()) as {
      system0: string;
      profile: string;
      onboardingCompleted: boolean;
    };
    expect(modeStatus.system0).toBe("active");
    expect(modeStatus.profile).toBe("strict");
    expect(modeStatus.onboardingCompleted).toBe(true);

    expect(html).toContain("#F4EEE3");
    expect(html).toContain("#0B101B");
    expect(html).toContain('data-theme-switch="light"');
    expect(html).toContain('data-theme-switch="space"');
    expect(html).toContain("Control Tower Metrics");

    const { guardCommand } = await import("@tucana/guardian");
    const traceFilePath = NodePath.join(tucanaHome, "traces", "decision-trace.jsonl");
    const guardOut = await guardCommand({
      command: "git status",
      cwd: tmpDir,
      traceFilePath,
      budgetFilePath: NodePath.join(tucanaHome, "budget.json"),
      system1Config: { disableSavedConfig: true },
    });
    const tracesBefore = await NodeFSP.readFile(traceFilePath, "utf8");

    const telemetryRes = await fetch(`${server.url}/api/tucana/telemetry`);
    expect(telemetryRes.status).toBe(200);
    const telemetry = (await telemetryRes.json()) as {
      traces: { total: number; autoApproved: number };
      feedback: { total: number };
      recentTraces: Array<{ traceId: string }>;
    };
    expect(telemetry.traces.total).toBe(1);
    expect(telemetry.traces.autoApproved).toBe(1);
    expect(telemetry.feedback.total).toBe(0);
    expect(telemetry.recentTraces[0]?.traceId).toBe(guardOut.traceId);

    const feedbackRes = await fetch(`${server.url}/api/tucana/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        traceId: guardOut.traceId,
        status: "approved",
        notes: "Reviewed in standalone cockpit",
      }),
    });
    expect(feedbackRes.status).toBe(200);
    const feedbackPayload = (await feedbackRes.json()) as {
      ok: boolean;
      feedbackFilePath: string;
      telemetry: {
        feedback: { total: number; approved: number };
        feedbackByTraceId: Record<string, string>;
      };
    };
    expect(feedbackPayload.ok).toBe(true);
    expect(feedbackPayload.feedbackFilePath).toBe(
      NodePath.join(tucanaHome, "traces", "feedback.jsonl"),
    );
    expect(feedbackPayload.telemetry.feedback.total).toBe(1);
    expect(feedbackPayload.telemetry.feedback.approved).toBe(1);
    expect(feedbackPayload.telemetry.feedbackByTraceId[guardOut.traceId]).toBe("approved");

    const tracesAfter = await NodeFSP.readFile(traceFilePath, "utf8");
    expect(tracesAfter).toBe(tracesBefore);
  });

  it("routes feedback, sandbox, and mesh subcommands to Guardian CLI fast-paths", async () => {
    const calls: Array<{ kind: "launcher" | "guardian"; args: ReadonlyArray<string> }> = [];
    const runLauncherImpl = async (args: ReadonlyArray<string>) => {
      calls.push({ kind: "launcher", args });
    };
    const runGuardianCliImpl = async (args: ReadonlyArray<string>) => {
      calls.push({ kind: "guardian", args });
    };

    await dispatchTucanaCli(["feedback", "summary", "--json"], {
      runLauncherImpl,
      runGuardianCliImpl,
    });
    await dispatchTucanaCli(["sandbox", "status", "--json"], {
      runLauncherImpl,
      runGuardianCliImpl,
    });
    await dispatchTucanaCli(["mesh", "status", "--json"], {
      runLauncherImpl,
      runGuardianCliImpl,
    });

    expect(calls).toEqual([
      { kind: "guardian", args: ["feedback", "summary", "--json"] },
      { kind: "guardian", args: ["sandbox", "status", "--json"] },
      { kind: "guardian", args: ["mesh", "status", "--json"] },
    ]);
  });
});

