// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off -- Zero-Effect pure Node/TS CLI tests.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeHttp from "node:http";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import * as NodeVM from "node:vm";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { renderStandaloneControlTowerHtml } from "./controlTowerHtml.ts";
import { dispatchTucanaCli } from "./dispatch.ts";
import {
  buildBrowserLaunchCommand,
  openUrlInBrowser,
  parseLauncherArgs,
  resolveOrRestartExistingControlTower,
} from "./launcher.ts";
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

  it("parses launcher flags, workspace opt-in, and port precedence", () => {
    const parsed = parseLauncherArgs(
      ["open", "--port", "5733", "--no-browser", "--standalone"],
      {},
    );
    expect(parsed.port).toBe(5733);
    expect(parsed.noBrowser).toBe(true);
    expect(parsed.standalone).toBe(true);
    expect(parsed.workspace).toBe(false);
    expect(parsed.help).toBe(false);

    const workspaceParsed = parseLauncherArgs(["open", "--workspace"], {});
    expect(workspaceParsed.workspace).toBe(true);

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
    expect(html).toContain("trMetrics.autoApproved");
    expect(html).toContain('thTime: "Hora"');
    expect(html).toContain('modeActive: "Activo"');
    expect(html).toContain('planUnit: "/mes"');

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
    expect(html).toContain("#FAF6EE");
    expect(html).toContain("#0B101B");
    expect(html).toContain("#131B2B");
    expect(html).toContain('class="topbar"');
    expect(html).toContain('aria-label="Tucana Constellation"');
    expect(html).toContain('data-theme-switch="light"');
    expect(html).toContain('data-theme-switch="space"');
    expect(html).toContain('class="theme-icon"');
    expect(html).toContain('class="flag-icon"');
    expect(html).not.toMatch(/data-theme-switch="light"[^>]*>\s*Light\s*<\/button>/);
    expect(html).not.toMatch(/data-theme-switch="space"[^>]*>\s*Space\s*<\/button>/);
    expect(html).not.toMatch(/data-lang-switch="en"[^>]*>\s*EN\s*<\/button>/);
    expect(html).not.toMatch(/data-lang-switch="es"[^>]*>\s*ES\s*<\/button>/);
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
    await dispatchTucanaCli(["status", "--json"], {
      runLauncherImpl,
      runGuardianCliImpl,
    });
    await dispatchTucanaCli(["run", "--", "git", "status"], {
      runLauncherImpl,
      runGuardianCliImpl,
    });
    await dispatchTucanaCli(["pause"], {
      runLauncherImpl,
      runGuardianCliImpl,
    });
    await dispatchTucanaCli(["resume"], {
      runLauncherImpl,
      runGuardianCliImpl,
    });

    expect(calls).toEqual([
      { kind: "guardian", args: ["feedback", "summary", "--json"] },
      { kind: "guardian", args: ["sandbox", "status", "--json"] },
      { kind: "guardian", args: ["mesh", "status", "--json"] },
      { kind: "guardian", args: ["status", "--json"] },
      { kind: "guardian", args: ["run", "--", "git", "status"] },
      { kind: "guardian", args: ["pause"] },
      { kind: "guardian", args: ["resume"] },
    ]);
  });

  it("enforces loopback bind, CSRF POST origin checks, cached probes, 1-click activate, and safe simulator tags", async () => {
    const tmpDir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "tucana-guardrails-"));
    tempDirs.push(tmpDir);
    const tucanaHome = NodePath.join(tmpDir, ".tucana-code");
    const claudeSettingsPath = NodePath.join(tmpDir, ".claude", "settings.json");

    // 1. Refuse non-loopback bind host
    await expect(
      startStandaloneWebServer({ port: 0, host: "0.0.0.0", tucanaHome }),
    ).rejects.toThrow(/loopback/i);

    let probeCount = 0;
    const server = await startStandaloneWebServer({
      port: 0,
      host: "127.0.0.1",
      tucanaHome,
      claudeSettingsPath,
      pathEnv: "",
      probeLocalRuntimesImpl: async () => {
        probeCount += 1;
        return {
          checkedAt: "2026-12-08T12:00:00.000Z",
          runtimes: [],
          xaiConfigured: false,
        };
      },
    });
    cleanups.push(server.close);

    // 2. probe=0 skips network probes; probe=1 runs probe
    await fetch(`${server.url}/api/tucana/status?probe=0`);
    expect(probeCount).toBe(0);
    await fetch(`${server.url}/api/tucana/status?probe=1`);
    expect(probeCount).toBe(1);
    await fetch(`${server.url}/api/tucana/status?probe=0`);
    expect(probeCount).toBe(1);

    // 3. Reject cross-origin and cross-site POST requests (CSRF guard)
    const csrfBadOrigin = await fetch(`${server.url}/api/tucana/try`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://evil.example",
      },
      body: JSON.stringify({ scenario: "safe" }),
    });
    expect(csrfBadOrigin.status).toBe(403);

    const csrfWrongPort = await fetch(`${server.url}/api/tucana/activate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:9999",
      },
      body: JSON.stringify({ currency: "USD" }),
    });
    expect(csrfWrongPort.status).toBe(403);

    const csrfCrossSite = await fetch(`${server.url}/api/tucana/budget`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Sec-Fetch-Site": "cross-site",
      },
      body: JSON.stringify({ currency: "USD", dailyLimitLocal: 5 }),
    });
    expect(csrfCrossSite.status).toBe(403);

    const csrfBadHostStatus = await new Promise<number>((resolve, reject) => {
      const req = NodeHttp.request(
        {
          hostname: "127.0.0.1",
          port: server.port,
          path: "/api/tucana/activate",
          method: "POST",
          headers: {
            Host: "evil.example:5733",
            "Content-Type": "application/json",
          },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.once("error", reject);
      req.end(JSON.stringify({ currency: "USD" }));
    });
    expect(csrfBadHostStatus).toBe(403);

    // 4. Same-origin POST /api/tucana/activate configures local currency, hooks, mode, and onboardingCompleted
    const activateRes = await fetch(`${server.url}/api/tucana/activate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: `http://127.0.0.1:${String(server.port)}`,
      },
      body: JSON.stringify({
        currency: "MXN",
        dailyLimitLocal: 201,
        threadLimitLocal: 40.2,
        mode: "active",
        language: "es",
        agents: { antigravity: true, claude: true, codex: true, gemini: true },
        billingMode: "subscription",
        subscriptionMonthlyLocal: 402,
      }),
    });
    expect(activateRes.status).toBe(200);
    const activated = (await activateRes.json()) as {
      ok: boolean;
      status: {
        onboardingCompleted: boolean;
        claudeHookInstalled: boolean;
        budget: {
          currency: string;
          billingMode: string;
          subscriptionMonthlyUsd: number;
          dailyLimitUsd: number | null;
          threadLimitUsd: number | null;
        };
        agents: Array<{ id: string; status: string }>;
      };
    };
    expect(activated.ok).toBe(true);
    expect(activated.status.onboardingCompleted).toBe(true);
    expect(activated.status.claudeHookInstalled).toBe(true);
    expect(activated.status.budget.currency).toBe("MXN");
    expect(activated.status.budget.billingMode).toBe("subscription");
    expect(activated.status.budget.subscriptionMonthlyUsd).toBeCloseTo(20, 4);
    expect(activated.status.budget.dailyLimitUsd).toBeCloseTo(10, 4);
    expect(activated.status.budget.threadLimitUsd).toBeCloseTo(2, 4);
    expect(activated.status.agents.find((a) => a.id === "antigravity")?.status).toBe("protected");
    expect(activated.status.agents.find((a) => a.id === "codex")?.status).toBe("protected");
    expect(activated.status.agents.find((a) => a.id === "gemini")?.status).toBe("protected");
    expect(activated.status.agents.find((a) => a.id === "grok")?.status).toBe("shell_guard_byok");

    // 5. POST /api/tucana/try evaluates safely without executing and tags traces with ["simulator"]
    const markerFile = NodePath.join(tmpDir, "should-not-exist.txt");
    const tryDanger = await fetch(`${server.url}/api/tucana/try`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: `http://localhost:${String(server.port)}`,
      },
      body: JSON.stringify({ scenario: "dangerous" }),
    });
    expect(tryDanger.status).toBe(200);
    const dangerPayload = (await tryDanger.json()) as {
      ok: boolean;
      evaluation: { verdict: string };
      telemetry: {
        traces: { autoApproved: number; blocked: number };
        recentTraces: Array<{ tags?: string[] }>;
      };
    };
    expect(dangerPayload.evaluation.verdict).toBe("block");
    expect(dangerPayload.telemetry.traces.blocked).toBeGreaterThanOrEqual(1);
    expect(dangerPayload.telemetry.recentTraces[0]?.tags).toContain("simulator");

    const trySafe = await fetch(`${server.url}/api/tucana/try`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: `http://localhost:${String(server.port)}`,
      },
      body: JSON.stringify({ scenario: "safe" }),
    });
    expect(trySafe.status).toBe(200);
    const safePayload = (await trySafe.json()) as {
      telemetry: { traces: { autoApproved: number } };
    };
    expect(safePayload.telemetry.traces.autoApproved).toBeGreaterThanOrEqual(1);

    const tryTouch = await fetch(`${server.url}/api/tucana/try`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scenario: "custom", command: `touch ${markerFile}` }),
    });
    expect(tryTouch.status).toBe(200);
    await expect(NodeFSP.access(markerFile)).rejects.toThrow();
  });

  it("renders valid Homebrew formula from SHA256SUMS.txt and enforces fail-loud NPM_TOKEN guard in release.yml", async () => {
    const tmpDir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "tucana-homebrew-test-"));
    tempDirs.push(tmpDir);

    const thisDir = NodePath.dirname(NodeURL.fileURLToPath(import.meta.url));
    const repoRoot = NodePath.resolve(thisDir, "../../..");
    const scriptPath = NodePath.join(repoRoot, "scripts", "render-homebrew-formula.mjs");
    const checksumsPath = NodePath.join(tmpDir, "SHA256SUMS.txt");
    const outFormulaPath = NodePath.join(tmpDir, "tucana-code.rb");

    const versionedSha = "a".repeat(64);
    const fallbackSha = "b".repeat(64);
    const mjsSha = "c".repeat(64);
    await NodeFSP.writeFile(
      checksumsPath,
      [
        `${mjsSha}  tucana-code.mjs`,
        `${fallbackSha}  tucana-code.tgz`,
        `${versionedSha}  tucana-code-0.3.0.tgz`,
      ].join("\n") + "\n",
      "utf8",
    );

    const runResult = NodeChildProcess.spawnSync(
      process.execPath,
      [scriptPath, "--version", "v0.3.0", "--checksums", checksumsPath, "--out", outFormulaPath],
      { encoding: "utf8" },
    );
    expect(runResult.status).toBe(0);

    const rendered = await NodeFSP.readFile(outFormulaPath, "utf8");
    expect(rendered).toContain("class TucanaCode < Formula");
    expect(rendered).toContain(
      'url "https://github.com/aisona-lab/tucana-code/releases/download/v0.3.0/tucana-code-0.3.0.tgz"',
    );
    expect(rendered).toContain(`sha256 "${versionedSha}"`);
    expect(rendered).toContain('depends_on "node@22"');
    expect(rendered).toContain("Language::Node.std_npm_install_args(libexec)");
    expect(rendered).toContain("bin.install_symlink");
    expect(rendered).toContain("test do");

    // Verify Ruby syntax if ruby is installed on host
    const rubyCheck = NodeChildProcess.spawnSync("ruby", ["-c", outFormulaPath], {
      encoding: "utf8",
    });
    if (!rubyCheck.error) {
      expect(rubyCheck.status).toBe(0);
    }

    // Fallback to tucana-code.tgz when versioned entry is absent
    const fallbackChecksumsPath = NodePath.join(tmpDir, "SHA256SUMS-fallback.txt");
    const fallbackOutPath = NodePath.join(tmpDir, "tucana-code-fallback.rb");
    await NodeFSP.writeFile(fallbackChecksumsPath, `${fallbackSha} *./tucana-code.tgz\n`, "utf8");
    const fallbackRun = NodeChildProcess.spawnSync(
      process.execPath,
      [
        scriptPath,
        "--version",
        "0.3.1",
        "--checksums",
        fallbackChecksumsPath,
        "--out",
        fallbackOutPath,
      ],
      { encoding: "utf8" },
    );
    expect(fallbackRun.status).toBe(0);
    const renderedFallback = await NodeFSP.readFile(fallbackOutPath, "utf8");
    expect(renderedFallback).toContain(`sha256 "${fallbackSha}"`);

    // Missing checksum fails loud (exit code 1)
    const missingChecksumsPath = NodePath.join(tmpDir, "SHA256SUMS-empty.txt");
    await NodeFSP.writeFile(missingChecksumsPath, `${mjsSha}  tucana-code.mjs\n`, "utf8");
    const failRun = NodeChildProcess.spawnSync(
      process.execPath,
      [scriptPath, "--version", "0.3.0", "--checksums", missingChecksumsPath],
      { encoding: "utf8" },
    );
    expect(failRun.status).toBe(1);

    // Verify release workflow includes skip_npm input, fail-loud NPM_TOKEN check, and formula validation
    const releaseYml = await NodeFSP.readFile(
      NodePath.join(repoRoot, ".github", "workflows", "release.yml"),
      "utf8",
    );
    expect(releaseYml).toContain("skip_npm:");
    expect(releaseYml).toContain(
      'if [ "${EVENT_NAME}" = "workflow_dispatch" ] && [ "${SKIP_NPM}" = "true" ]; then',
    );
    expect(releaseYml).toContain("exit 1");
    expect(releaseYml).toContain(
      'npm publish "./release-artifacts/tucana-code-${VERSION}.tgz" --provenance --access public',
    );
    expect(releaseYml).toContain("scripts/render-homebrew-formula.mjs");
    expect(releaseYml).toContain("release-artifacts/tucana-code.rb");
  });

  it("renders Control Tower HTML with Tucana Lab tokens, topbar halo, constellation logo, sun/moon theme icons, and language flags", () => {
    const html = renderStandaloneControlTowerHtml();

    expect(html).toContain("--bg-canvas: #F4EEE3");
    expect(html).toContain("--bg-surface: #FAF6EE");
    expect(html).toContain("--bg-canvas: #0B101B");
    expect(html).toContain("--bg-surface: #131B2B");
    expect(html).toContain("--accent-constellation:");
    expect(html).toContain("--accent-star:");
    expect(html).toContain("--halo-star:");
    expect(html).toContain('class="topbar"');
    expect(html).toContain('aria-label="Tucana Constellation"');
    expect(html).toContain('class="theme-icon"');
    expect(html).toContain('class="flag-icon"');
    expect(html).toContain('data-theme-switch="light"');
    expect(html).toContain('data-theme-switch="space"');
    expect(html).toContain('data-lang-switch="en"');
    expect(html).toContain('data-lang-switch="es"');
    expect(html).not.toMatch(/data-theme-switch="light"[^>]*>\s*Light\s*<\/button>/);
    expect(html).not.toMatch(/data-theme-switch="space"[^>]*>\s*Space\s*<\/button>/);
    expect(html).not.toMatch(/data-lang-switch="en"[^>]*>\s*EN\s*<\/button>/);
    expect(html).not.toMatch(/data-lang-switch="es"[^>]*>\s*ES\s*<\/button>/);
  });

  it("renders polished review pills, Cache Telemetry rows, 2-line clamp with click-to-expand, and actual cache savings in EN and ES", () => {
    const html = renderStandaloneControlTowerHtml();

    // 1. Static CSS/HTML/I18N invariants
    expect(html).toContain('approveAlwaysBtn: "Always Allow"');
    expect(html).toContain('approveAlwaysBtn: "Permitir siempre"');
    expect(html).toContain(
      'approveAlwaysTitle: "Approve and save exact command to policy-calibration.json"',
    );
    expect(html).toContain(
      'approveAlwaysTitle: "Aprobar y guardar el comando exacto en policy-calibration.json"',
    );
    expect(html).not.toContain("Approve & Always Allow");
    expect(html).not.toContain("Aprobar siempre");
    expect(html).toContain('schemaCacheTelemetry: "Cache Telemetry"');
    expect(html).toContain('schemaCacheTelemetry: "Telemetría caché"');
    expect(html).toContain('telemetryOnlyLabel: "Telemetry"');
    expect(html).toContain('telemetryOnlyLabel: "Telemetría"');
    expect(html).toContain("flex-wrap: nowrap;");
    expect(html).toContain("white-space: nowrap;");
    expect(html).toContain("display: -webkit-box;");
    expect(html).toContain("-webkit-line-clamp: 2;");
    expect(html).toContain("-webkit-box-orient: vertical;");
    expect(html).toContain("overflow: hidden;");

    // 2. Runtime DOM execution via node:vm verifying live table, clamp toggle, polling survival, and savings card
    const scriptMatch = /<script>([\s\S]*?)<\/script>/u.exec(html);
    expect(scriptMatch?.[1]).toBeTruthy();
    const scriptBody = scriptMatch![1]!;

    class MockElement {
      tagName: string;
      id = "";
      className = "";
      textContent = "";
      placeholder = "";
      value = "";
      type = "";
      title = "";
      colSpan = 1;
      disabled = false;
      checked = false;
      style: Record<string, string> = {};
      dataset: Record<string, string> = {};
      attributes: Record<string, string> = {};
      children: MockElement[] = [];
      options: MockElement[] = [];
      listeners: Record<string, Array<(event?: unknown) => void>> = {};
      private classes = new Set<string>();

      constructor(tagName: string, id = "") {
        this.tagName = tagName.toUpperCase();
        this.id = id;
      }

      get innerHTML(): string {
        return "";
      }

      set innerHTML(val: string) {
        if (val === "") {
          this.children = [];
        }
      }

      classList = {
        add: (...names: string[]) => {
          for (const n of names) this.classes.add(n);
        },
        remove: (...names: string[]) => {
          for (const n of names) this.classes.delete(n);
        },
        toggle: (name: string, force?: boolean) => {
          if (force === true) this.classes.add(name);
          else if (force === false) this.classes.delete(name);
          else if (this.classes.has(name)) this.classes.delete(name);
          else this.classes.add(name);
        },
        contains: (name: string) => this.classes.has(name),
      };

      setAttribute(name: string, value: string): void {
        this.attributes[name] = value;
      }

      getAttribute(name: string): string | null {
        return this.attributes[name] ?? null;
      }

      removeAttribute(name: string): void {
        delete this.attributes[name];
        if (name === "title") this.title = "";
      }

      appendChild(child: MockElement): MockElement {
        this.children.push(child);
        if (this.tagName === "SELECT" && child.tagName === "OPTION") {
          this.options.push(child);
        }
        return child;
      }

      append(...nodes: Array<MockElement | string>): void {
        for (const node of nodes) {
          if (typeof node === "string") {
            this.textContent += node;
          } else {
            this.appendChild(node);
          }
        }
      }

      addEventListener(eventName: string, listener: (event?: unknown) => void): void {
        const list = this.listeners[eventName] ?? [];
        list.push(listener);
        this.listeners[eventName] = list;
      }

      click(): void {
        for (const fn of this.listeners.click ?? []) {
          fn({});
        }
      }
    }

    const elementsById = new Map<string, MockElement>();
    const getById = (id: string): MockElement => {
      let el = elementsById.get(id);
      if (!el) {
        el = new MockElement(id === "currency-select" ? "select" : "div", id);
        elementsById.set(id, el);
      }
      return el;
    };

    const storage = new Map<string, string>([["tucana_language", "en"]]);
    const mockDocument = {
      documentElement: { dataset: {} as Record<string, string>, lang: "en" },
      visibilityState: "visible",
      getElementById: getById,
      createElement: (tag: string) => new MockElement(tag),
      querySelector: () => null,
      querySelectorAll: () => [],
    };
    const sandbox = {
      document: mockDocument,
      window: { setInterval: () => 0 },
      localStorage: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => {
          storage.set(k, v);
        },
        removeItem: (k: string) => {
          storage.delete(k);
        },
      },
      navigator: { language: "en-US" },
      fetch: () => new Promise(() => {}),
      Intl,
      Date,
      Number,
      Math,
      Set,
      Array,
      Object,
      String,
      Boolean,
      JSON,
      Promise,
      encodeURIComponent,
      __ctTest: undefined as
        | {
            renderStatus: (status: unknown) => void;
            renderTelemetry: (telemetry: unknown) => void;
            renderUpdateState: (update: unknown, revealDismissed?: boolean) => void;
            applyLanguage: (lang: string) => void;
          }
        | undefined,
    };

    NodeVM.runInNewContext(
      `${scriptBody}\nglobalThis.__ctTest = { renderStatus, renderTelemetry, renderUpdateState, applyLanguage };`,
      sandbox,
    );
    const api = sandbox.__ctTest!;
    expect(api).toBeDefined();

    const baseStatus = {
      system0: "active",
      profile: "balanced",
      onboardingCompleted: true,
      recentTraceCount: 4,
      defaults: { currencies: ["USD", "MXN"], lmstudioUrl: "http://127.0.0.1:1234/v1", ollamaUrl: "http://127.0.0.1:11434/v1" },
      currencyPresets: { USD: [] },
      agents: [],
      system1: null,
      budget: {
        currency: "USD",
        billingMode: "subscription",
        formattedSubscriptionMonthly: "$20.00",
        subscriptionMonthlyLocal: 20,
        dailyLimitLocal: null,
        threadLimitLocal: null,
        todaySpendUsd: 0,
        dailyLimitUsd: null,
        summary: "$0.00 today",
      },
    };

    const longCommand =
      "npm run deploy:staging -- --region=us-central1 --environment=staging --verify-checksum --confirm-migrations --verbose-audit-trail";
    const mixedTelemetry = {
      traces: { total: 4, autoApproved: 1, blocked: 1, escalated: 1, killSwitchStops: 0 },
      promptCache: {
        evaluations: 1,
        hits: 1,
        misses: 0,
        hitRate: 1,
        cachedTokensTotal: 25_000,
        uncachedTokensTotal: 1_200,
        source: "actual",
      },
      diffCompaction: { evaluations: 0, compactionsTriggered: 0, tokensSavedEstimate: 0 },
      loopBreaker: { evaluations: 0, reorientations: 0, halts: 0, loopsCaught: 0 },
      router: { total: 0, local: 0, economy: 0, frontier: 0, singleAgentCount: 0, orchestratorWorkerCount: 0 },
      verifiers: { total: 0, passed: 0, failed: 0, skippedMissingTool: 0, blockedSystem0: 0 },
      system1: { evaluations: 0, fallbacks: 0, failSafeOverrides: 0 },
      sandbox: { evaluations: 0, sandboxedRuns: 0, blockedRuns: 0 },
      feedback: { total: 0, approved: 0, overridden: 0, correctedLabel: 0 },
      feedbackByTraceId: {},
      subscriptionShowcase: {
        antigravityChecks: 2,
        loopsCaught: 0,
        dominantObservedModel: "claude-sonnet-4-5",
        hasActualTranscriptTelemetry: true,
        savingsSource: "mixed",
        measuredCacheTokensSaved: 25_000,
        measuredCachedTokens: 25_000,
        measuredCacheApiValueSavedUsd: 0.0675,
        formattedMeasuredCacheApiValueSaved: "$0.07",
        heuristicTokensSaved: 4_350,
        heuristicApiValueSavedUsd: 0.0235,
        totalTokensSaved: 29_350,
        totalApiValueSavedUsd: 0.091,
        formattedTotalApiValueSaved: "$0.09",
        estimatedTokensSaved: 29_350,
        estimatedApiValueSavedUsd: 0.091,
        formattedEstimatedApiValueSaved: "$0.09",
      },
      recentTraces: [
        {
          traceId: "t-esc",
          timestamp: "2026-12-13T12:00:00.000Z",
          schemaName: "bash_command_safety",
          verdict: "escalate",
          summary: longCommand,
          tags: ["agent:antigravity"],
        },
        {
          traceId: "t-allow",
          timestamp: "2026-12-13T12:00:01.000Z",
          schemaName: "bash_command_safety",
          verdict: "allow",
          summary: "git status",
          tags: ["agent:antigravity"],
        },
        {
          traceId: "t-block",
          timestamp: "2026-12-13T12:00:02.000Z",
          schemaName: "bash_command_safety",
          verdict: "block",
          summary: "rm -rf /",
          tags: ["agent:antigravity"],
        },
        {
          traceId: "t-cache",
          timestamp: "2026-12-13T12:00:03.000Z",
          schemaName: "prompt_cache_preservation",
          verdict: "hit",
          summary: "cached=25000 uncached=1200",
          isTelemetryOnly: true,
          tags: ["agent:claude", "source:actual"],
        },
      ],
    };

    const collectButtons = (node: MockElement): MockElement[] => {
      const out: MockElement[] = [];
      if (node.tagName === "BUTTON") out.push(node);
      for (const child of node.children) out.push(...collectButtons(child));
      return out;
    };

    api.renderStatus(baseStatus);
    api.renderTelemetry(mixedTelemetry);

    // Verify top card aggregates actual cache hits + updates subtitle (EN)
    expect(getById("stat-tokens-lbl").textContent).toBe("Cached Tokens");
    expect(getById("stat-shadow-lbl").textContent).toBe("Cache Value");
    expect(getById("stat-tokens-val").textContent).toBe("~29.4k");
    expect(getById("stat-shadow-val").textContent).toBe("$0.09");
    expect(getById("card-limits").textContent).toContain("Actual cache hits (25k tok) + shield est.");

    const tbody = getById("traces-body");
    expect(tbody.children.length).toBe(4);

    // Row 0 (ESCALATE): has Always Allow pill with exact tooltip
    const escRow = tbody.children[0]!;
    const escReviewBtns = collectButtons(escRow.children[4]!);
    expect(escReviewBtns.map((b) => b.textContent)).toEqual(["Approve", "Override", "Always Allow"]);
    const alwaysBtnEn = escReviewBtns[2]!;
    expect(alwaysBtnEn.dataset.promoteExact).toBe("true");
    expect(alwaysBtnEn.title).toBe("Approve and save exact command to policy-calibration.json");

    // Row 1 (ALLOW): NO Always Allow pill
    const allowReviewBtns = collectButtons(tbody.children[1]!.children[4]!);
    expect(allowReviewBtns.map((b) => b.textContent)).toEqual(["Approve", "Override"]);
    expect(allowReviewBtns.some((b) => b.dataset.promoteExact === "true")).toBe(false);

    // Row 2 (BLOCK): NO Always Allow pill
    const blockReviewBtns = collectButtons(tbody.children[2]!.children[4]!);
    expect(blockReviewBtns.map((b) => b.textContent)).toEqual(["Approve", "Override"]);
    expect(blockReviewBtns.some((b) => b.dataset.promoteExact === "true")).toBe(false);

    // Row 3 (HIT prompt_cache_preservation): Cache Telemetry check label, ZERO review buttons, muted indicator
    const cacheRow = tbody.children[3]!;
    expect(cacheRow.children[1]!.children[0]!.textContent).toBe("Cache Telemetry");
    expect(cacheRow.children[1]!.children[1]!.textContent).toBe("Claude");
    expect(collectButtons(cacheRow.children[4]!)).toEqual([]);
    expect(cacheRow.children[4]!.children[0]!.dataset.telemetryOnly).toBe("true");
    expect(cacheRow.children[4]!.children[0]!.textContent).toBe("Telemetry");

    // 2-line clamp + click-to-expand + 4s polling survival
    const cmdBtn = escRow.children[3]!.children[0]!;
    expect(cmdBtn.className).toBe("cmd-toggle");
    expect(cmdBtn.dataset.expanded).toBe("false");
    expect(cmdBtn.getAttribute("aria-expanded")).toBe("false");
    expect(cmdBtn.children[0]!.className).toBe("cmd-clamp");
    expect(cmdBtn.children[0]!.textContent).toBe(longCommand);

    cmdBtn.click();
    expect(cmdBtn.dataset.expanded).toBe("true");
    expect(cmdBtn.getAttribute("aria-expanded")).toBe("true");

    // Simulate 4s poll re-rendering rows: expanded state MUST survive
    api.renderTelemetry(mixedTelemetry);
    const cmdBtnAfterPoll = getById("traces-body").children[0]!.children[3]!.children[0]!;
    expect(cmdBtnAfterPoll.dataset.expanded).toBe("true");
    expect(cmdBtnAfterPoll.getAttribute("aria-expanded")).toBe("true");

    cmdBtnAfterPoll.click();
    expect(cmdBtnAfterPoll.dataset.expanded).toBe("false");
    expect(cmdBtnAfterPoll.getAttribute("aria-expanded")).toBe("false");

    // Switch to Spanish and verify all ES labels, tooltips, Cache Telemetry, and subtitle
    api.applyLanguage("es");
    expect(getById("stat-tokens-lbl").textContent).toBe("Tokens en caché");
    expect(getById("stat-shadow-lbl").textContent).toBe("Valor en caché");
    const tbodyEs = getById("traces-body");
    const escReviewBtnsEs = collectButtons(tbodyEs.children[0]!.children[4]!);
    expect(escReviewBtnsEs.map((b) => b.textContent)).toEqual([
      "Aprobar",
      "Corregir",
      "Permitir siempre",
    ]);
    expect(escReviewBtnsEs[2]!.title).toBe(
      "Aprobar y guardar el comando exacto en policy-calibration.json",
    );
    expect(collectButtons(tbodyEs.children[1]!.children[4]!).map((b) => b.textContent)).toEqual([
      "Aprobar",
      "Corregir",
    ]);
    expect(tbodyEs.children[3]!.children[1]!.children[0]!.textContent).toBe("Telemetría caché");
    expect(collectButtons(tbodyEs.children[3]!.children[4]!)).toEqual([]);
    expect(tbodyEs.children[3]!.children[4]!.children[0]!.textContent).toBe("Telemetría");
    expect(getById("card-limits").textContent).toContain("Caché real (25k tok) + est. escudo");

    // Pure actual cache hits (no heuristic): no tilde prefix
    api.applyLanguage("en");
    api.renderTelemetry({
      ...mixedTelemetry,
      subscriptionShowcase: {
        ...mixedTelemetry.subscriptionShowcase,
        savingsSource: "actual",
        heuristicTokensSaved: 0,
        totalTokensSaved: 25_000,
        estimatedTokensSaved: 25_000,
        formattedTotalApiValueSaved: "$0.07",
        formattedEstimatedApiValueSaved: "$0.07",
      },
    });
    expect(getById("stat-tokens-val").textContent).toBe("25k");
    expect(getById("card-limits").textContent).toContain("Actual cache hits (25k tok)");
    expect(getById("card-limits").textContent).not.toContain("+ shield est.");

    // Estimated fallback when no actual transcript telemetry exists (EN & ES)
    api.renderTelemetry({
      ...mixedTelemetry,
      promptCache: { ...mixedTelemetry.promptCache, source: "none", cachedTokensTotal: 0 },
      subscriptionShowcase: {
        ...mixedTelemetry.subscriptionShowcase,
        hasActualTranscriptTelemetry: false,
        savingsSource: "estimated",
        measuredCacheTokensSaved: 0,
        measuredCachedTokens: 0,
        heuristicTokensSaved: 4_350,
        totalTokensSaved: 4_350,
        estimatedTokensSaved: 4_350,
      },
    });
    expect(getById("stat-tokens-lbl").textContent).toBe("Est. Tok Saved");
    expect(getById("stat-shadow-lbl").textContent).toBe("Est. API Saved");
    expect(getById("stat-tokens-val").textContent).toBe("~4.3k");
    expect(getById("card-limits").textContent).toContain("Savings estimated");
    api.applyLanguage("es");
    expect(getById("card-limits").textContent).toContain("Ahorros estimados");

    // Release update banner contracts: EN/ES, npm-global, git-dev-link, homebrew, and zero em-dashes
    expect(html).toContain('id="update-banner"');
    expect(html).toContain('id="app-version-pill"');
    expect(html).not.toContain("\u2014");

    api.renderStatus({ ...baseStatus, version: "0.3.2" });
    expect(getById("app-version-pill").textContent).toBe("v0.3.2");

    api.applyLanguage("en");
    api.renderUpdateState({
      status: "update_available",
      updateAvailable: true,
      currentVersion: "0.3.1",
      latestVersion: "0.3.2",
      installMethod: "npm-global",
      canSelfUpdate: true,
      fallbackCommand: "curl -fsSL https://raw.githubusercontent.com/aisona-lab/tucana-code/main/install.sh | bash",
      releaseUrl: "https://github.com/aisona-lab/tucana-code/releases/tag/v0.3.2",
      releaseNotesSummary: "1-click self-update banner",
    });
    expect(getById("update-banner").classList.contains("hidden")).toBe(false);
    expect(getById("update-headline").textContent).toContain("v0.3.2");
    expect(getById("update-now-btn").textContent).toBe("Update Now");
    expect(getById("update-now-btn").classList.contains("hidden")).toBe(false);
    expect(getById("update-force-global-btn").classList.contains("hidden")).toBe(true);
    expect(getById("update-fallback-row").classList.contains("hidden")).toBe(true);

    api.applyLanguage("es");
    expect(getById("update-now-btn").textContent).toBe("Actualizar ahora");
    expect(getById("update-dismiss-btn").textContent).toBe("Más tarde");

    api.renderUpdateState({
      status: "update_available",
      updateAvailable: true,
      currentVersion: "0.3.1",
      latestVersion: "0.3.2",
      installMethod: "git-dev-link",
      canSelfUpdate: false,
      fallbackCommand: "git pull && corepack pnpm --filter tucana-code build",
      releaseUrl: "https://github.com/aisona-lab/tucana-code/releases/tag/v0.3.2",
    });
    expect(getById("update-now-btn").classList.contains("hidden")).toBe(true);
    expect(getById("update-force-global-btn").classList.contains("hidden")).toBe(false);
    expect(getById("update-force-global-btn").textContent).toBe("Instalar release global igualmente");
    expect(getById("update-fallback-row").classList.contains("hidden")).toBe(false);
    expect(getById("update-fallback-cmd").textContent).toBe(
      "git pull && corepack pnpm --filter tucana-code build",
    );

    api.renderUpdateState({
      status: "update_available",
      updateAvailable: true,
      currentVersion: "0.3.1",
      latestVersion: "0.3.2",
      installMethod: "homebrew",
      canSelfUpdate: false,
      fallbackCommand: "brew upgrade tucana-code",
      releaseUrl: "https://github.com/aisona-lab/tucana-code/releases/tag/v0.3.2",
    });
    expect(getById("update-now-btn").classList.contains("hidden")).toBe(true);
    expect(getById("update-force-global-btn").classList.contains("hidden")).toBe(true);
    expect(getById("update-fallback-row").classList.contains("hidden")).toBe(false);
    expect(getById("update-fallback-cmd").textContent).toBe("brew upgrade tucana-code");
  });

  it("serves version health, release update endpoints with CSRF & concurrency guards, and stale launcher restart", async () => {
    const tmpDir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "tucana-update-api-"));
    tempDirs.push(tmpDir);
    const tucanaHome = NodePath.join(tmpDir, ".tucana-code");

    const updateCliCalls: Array<{ args: ReadonlyArray<string>; version: string | undefined }> = [];
    await dispatchTucanaCli(["update", "--check", "--json"], {
      version: "0.3.2",
      runUpdateCliImpl: async (args, opts) => {
        updateCliCalls.push({ args, version: opts.version });
      },
    });
    expect(updateCliCalls).toEqual([{ args: ["--check", "--json"], version: "0.3.2" }]);

    const restartCalls: Array<{ host: string; port: number; toVersion: string | null }> = [];
    let resolveInFlight!: () => void;
    let applyCount = 0;

    const server = await startStandaloneWebServer({
      port: 0,
      host: "127.0.0.1",
      version: "0.3.1",
      tucanaHome,
      checkForReleaseUpdateImpl: async ({ currentVersion, force }) => ({
        status: "update_available",
        currentVersion,
        latestVersion: "0.3.2",
        tagName: "v0.3.2",
        updateAvailable: true,
        releaseUrl: "https://github.com/aisona-lab/tucana-code/releases/tag/v0.3.2",
        publishedAt: "2026-12-15T01:00:00Z",
        releaseNotesSummary: force ? "Forced check summary" : "Cached check summary",
        tarballUrl:
          "https://github.com/aisona-lab/tucana-code/releases/download/v0.3.2/tucana-code-0.3.2.tgz",
        tarballAssetName: "tucana-code-0.3.2.tgz",
        standaloneUrl:
          "https://github.com/aisona-lab/tucana-code/releases/download/v0.3.2/tucana-code.mjs",
        checksumsUrl:
          "https://github.com/aisona-lab/tucana-code/releases/download/v0.3.2/SHA256SUMS.txt",
        checkedAt: "2026-12-15T01:05:00Z",
        cached: !force,
        stale: false,
        installMethod: "npm-global",
        canSelfUpdate: true,
        fallbackCommand: "curl -fsSL https://raw.githubusercontent.com/aisona-lab/tucana-code/main/install.sh | bash",
      }),
      applyReleaseUpdateImpl: async ({ currentVersion }) => {
        applyCount += 1;
        await new Promise<void>((resolve) => {
          resolveInFlight = resolve;
        });
        return {
          ok: true,
          updated: true,
          fromVersion: currentVersion,
          toVersion: "0.3.2",
          installMethod: "npm-global",
          restarting: true,
          releaseUrl: "https://github.com/aisona-lab/tucana-code/releases/tag/v0.3.2",
        };
      },
      scheduleRestartImpl: (info) => {
        restartCalls.push(info);
      },
    });
    cleanups.push(server.close);

    const healthRes = await fetch(`${server.url}/api/tucana/health`);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as {
      ok: boolean;
      mode: string;
      version: string;
      pid: number;
    };
    expect(health.ok).toBe(true);
    expect(health.mode).toBe("standalone");
    expect(health.version).toBe("0.3.1");
    expect(health.pid).toBe(process.pid);

    const statusRes = await fetch(`${server.url}/api/tucana/status?probe=0`);
    const statusJson = (await statusRes.json()) as { version: string };
    expect(statusJson.version).toBe("0.3.1");

    const checkRes = await fetch(`${server.url}/api/tucana/update?force=1`);
    expect(checkRes.status).toBe(200);
    const checkJson = (await checkRes.json()) as {
      updateAvailable: boolean;
      latestVersion: string;
      releaseNotesSummary: string;
      updating: boolean;
    };
    expect(checkJson.updateAvailable).toBe(true);
    expect(checkJson.latestVersion).toBe("0.3.2");
    expect(checkJson.releaseNotesSummary).toBe("Forced check summary");
    expect(checkJson.updating).toBe(false);

    // Cross-origin POST rejected (CSRF guard)
    const csrfRes = await fetch(`${server.url}/api/tucana/update`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://evil.example",
      },
      body: JSON.stringify({}),
    });
    expect(csrfRes.status).toBe(403);

    // Concurrent update returns 409 Conflict while first is in flight
    const firstPostPromise = fetch(`${server.url}/api/tucana/update`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    await expect.poll(() => applyCount, { timeout: 1000 }).toBe(1);

    const concurrentRes = await fetch(`${server.url}/api/tucana/update`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(concurrentRes.status).toBe(409);

    resolveInFlight();
    const firstPostRes = await firstPostPromise;
    expect(firstPostRes.status).toBe(200);
    const firstPostJson = (await firstPostRes.json()) as {
      ok: boolean;
      updated: boolean;
      toVersion: string;
      restarting: boolean;
    };
    expect(firstPostJson.ok).toBe(true);
    expect(firstPostJson.updated).toBe(true);
    expect(firstPostJson.toVersion).toBe("0.3.2");
    expect(firstPostJson.restarting).toBe(true);
    await expect
      .poll(() => restartCalls.length, { timeout: 1000 })
      .toBe(1);
    expect(restartCalls[0]).toEqual({
      host: "127.0.0.1",
      port: server.port,
      toVersion: "0.3.2",
    });

    // Launcher stale Control Tower detection stops older PID and starts new instance
    const killed: Array<{ pid: number; signal: string }> = [];
    let oldServerAlive = true;
    const launcherDecision = await resolveOrRestartExistingControlTower({
      probeUrl: "http://127.0.0.1:5733",
      currentVersion: "0.3.2",
      probeHealthImpl: async () =>
        oldServerAlive
          ? { reachable: true, mode: "standalone", version: "0.3.0", pid: 424242 }
          : { reachable: false },
      isAliveImpl: () => oldServerAlive,
      killImpl: (pid, signal) => {
        killed.push({ pid, signal });
        oldServerAlive = false;
      },
      probeWebUrlImpl: async () => false,
    });
    expect(killed).toEqual([{ pid: 424242, signal: "SIGTERM" }]);
    expect(launcherDecision.action).toBe("start_new");
  });
});
