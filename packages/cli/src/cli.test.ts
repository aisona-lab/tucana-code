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
      pathEnv: "",
      systemBinDirs: [],
      antigravityAppPaths: [],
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
    expect(html).toContain('id="app-version-pill" title="Check for updates">v0.4.0</button>');
    expect(html).toContain(
      'id="wiz-subtitle">Protect Antigravity App and terminal CLIs while tracking saved tokens &amp; shadow API value.</p>',
    );
    expect(html).toContain('id="wiz-ide-mode-tip"');
    expect(html).toContain('id="post-activate-bar"');
    expect(html).toContain('id="post-activate-try-danger-btn"');
    expect(html).toContain('id="post-activate-dismiss-btn"');
    expect(html).toContain('id="wiz-s1-warning"');
    expect(html).toContain('id="live-s1-warning"');
    expect(html).toContain(".post-activate-card");
    expect(html).toContain(".ide-tip-box");
    expect(html).toContain(".risky-model-warn");
    expect(html).toContain(".card.spotlight");
    expect(html).toContain('id="ct-lbl-cache"');
    expect(html).toContain('id="ct-lbl-loop"');
    expect(html).toContain('id="ct-lbl-verifier"');
    expect(html).toContain('id="ct-lbl-router"');
    expect(html).toContain('id="ct-lbl-s1-sandbox"');
    expect(html).not.toContain("\u2014");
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

    const fakeBinDir = NodePath.join(tmpDir, "bin");
    await NodeFSP.mkdir(fakeBinDir, { recursive: true });
    for (const binName of ["antigravity", "claude", "codex", "gemini"]) {
      const binPath = NodePath.join(fakeBinDir, binName);
      await NodeFSP.writeFile(binPath, "#!/usr/bin/env sh\nexit 0\n", { mode: 0o755 });
    }

    let probeCount = 0;
    const server = await startStandaloneWebServer({
      port: 0,
      host: "127.0.0.1",
      tucanaHome,
      claudeSettingsPath,
      pathEnv: fakeBinDir,
      systemBinDirs: [],
      antigravityAppPaths: [],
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
    expect(html).toContain('id="app-version-pill" title="Check for updates">v0.4.0</button>');
    expect(html).toContain(
      'id="wiz-subtitle">Protect Antigravity App and terminal CLIs while tracking saved tokens &amp; shadow API value.</p>',
    );
    expect(html).toContain('id="wiz-ide-mode-tip"');
    expect(html).toContain('id="post-activate-bar"');
    expect(html).toContain('id="post-activate-try-danger-btn"');
    expect(html).toContain('id="post-activate-dismiss-btn"');
    expect(html).toContain('id="wiz-s1-warning"');
    expect(html).toContain('id="live-s1-warning"');
    expect(html).toContain(".post-activate-card");
    expect(html).toContain(".ide-tip-box");
    expect(html).toContain(".risky-model-warn");
    expect(html).toContain(".card.spotlight");
    expect(html).toContain('id="ct-lbl-cache"');
    expect(html).toContain('id="ct-lbl-loop"');
    expect(html).toContain('id="ct-lbl-verifier"');
    expect(html).toContain('id="ct-lbl-router"');
    expect(html).toContain('id="ct-lbl-s1-sandbox"');
    expect(html).not.toContain("\u2014");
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
      budgetConfigured: true,
      recentTraceCount: 4,
      defaults: {
        currencies: ["USD", "MXN"],
        lmstudioUrl: "http://127.0.0.1:1234/v1",
        mlxUrl: "http://127.0.0.1:8080/v1",
        ollamaUrl: "http://127.0.0.1:11434/v1",
      },
      currencyPresets: { USD: [] },
      agents: [
        {
          id: "antigravity",
          label: "Antigravity App",
          installed: true,
          hookSupported: true,
          hookConfigured: true,
          status: "protected",
        },
      ],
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

    // Honest DRY-RUN / OBSERVACIÓN indicator next to verdict pill only when tags include "dry_run"
    api.applyLanguage("en");
    const dryRunTelemetry = {
      ...mixedTelemetry,
      recentTraces: [
        ...mixedTelemetry.recentTraces,
        {
          traceId: "t-dry-esc",
          timestamp: "2026-12-13T12:00:04.000Z",
          schemaName: "bash_command_safety",
          verdict: "escalate",
          summary: "python3 -m unittest discover",
          tags: ["agent:antigravity", "dry_run"],
        },
        {
          traceId: "t-dry-block",
          timestamp: "2026-12-13T12:00:05.000Z",
          schemaName: "bash_command_safety",
          verdict: "block",
          summary: "rm -rf /tmp/*",
          tags: ["agent:antigravity", "dry_run"],
        },
      ],
    };
    api.renderTelemetry(dryRunTelemetry);
    const dryTbodyEn = getById("traces-body");
    expect(dryTbodyEn.children.length).toBe(6);
    expect(dryTbodyEn.children[0]!.children[2]!.children.length).toBe(1);
    expect(dryTbodyEn.children[1]!.children[2]!.children.length).toBe(1);
    expect(dryTbodyEn.children[2]!.children[2]!.children.length).toBe(1);

    const dryEscDecEn = dryTbodyEn.children[4]!.children[2]!;
    expect(dryEscDecEn.children.length).toBe(2);
    expect(dryEscDecEn.children[0]!.textContent).toBe("ESCALATE");
    expect(dryEscDecEn.children[1]!.className).toBe("badge pill-muted");
    expect(dryEscDecEn.children[1]!.dataset.dryRun).toBe("true");
    expect(dryEscDecEn.children[1]!.textContent).toBe("DRY-RUN");
    expect(dryEscDecEn.children[1]!.title).toBe(
      "Observed only (dry-run): logged without blocking or prompting",
    );

    const dryBlockDecEn = dryTbodyEn.children[5]!.children[2]!;
    expect(dryBlockDecEn.children.length).toBe(2);
    expect(dryBlockDecEn.children[0]!.textContent).toBe("BLOCK");
    expect(dryBlockDecEn.children[1]!.className).toBe("badge pill-muted");
    expect(dryBlockDecEn.children[1]!.dataset.dryRun).toBe("true");
    expect(dryBlockDecEn.children[1]!.textContent).toBe("DRY-RUN");

    api.applyLanguage("es");
    const dryTbodyEs = getById("traces-body");
    expect(dryTbodyEs.children[4]!.children[2]!.children[1]!.textContent).toBe("OBSERVACIÓN");
    expect(dryTbodyEs.children[4]!.children[2]!.children[1]!.title).toBe(
      "Solo observación (dry-run): registrado sin bloquear ni pedir confirmación",
    );
    expect(dryTbodyEs.children[5]!.children[2]!.children[1]!.textContent).toBe("OBSERVACIÓN");
    api.applyLanguage("en");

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
      pathEnv: "",
      systemBinDirs: [],
      antigravityAppPaths: [],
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

  it("enforces P0/P1/P2 Control Tower wizard, post-activation bar, offline default, risky model warnings, MLX parity, and ES telemetry", async () => {
    const html = renderStandaloneControlTowerHtml();
    expect(html).not.toContain("\u2014");
    const scriptMatch = /<script>([\s\S]*?)<\/script>/u.exec(html);
    expect(scriptMatch?.[1]).toBeTruthy();
    const scriptBody = scriptMatch![1]!;

    class VmElement {
      tagName: string;
      id = "";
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
      children: VmElement[] = [];
      options: VmElement[] = [];
      listeners: Record<string, Array<(event?: unknown) => void>> = {};
      scrollIntoViewCalls: unknown[] = [];
      scrollIntoView?: (opts?: unknown) => void = (opts?: unknown) => {
        this.scrollIntoViewCalls.push(opts);
      };
      private classes = new Set<string>();

      constructor(tagName: string, id = "") {
        this.tagName = tagName.toUpperCase();
        this.id = id;
      }

      get className(): string {
        return Array.from(this.classes).join(" ");
      }

      set className(val: string) {
        this.classes = new Set(val.split(/\s+/).filter(Boolean));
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

      appendChild(child: VmElement): VmElement {
        this.children.push(child);
        if (this.tagName === "SELECT" && child.tagName === "OPTION") {
          this.options.push(child);
        }
        return child;
      }

      append(...nodes: Array<VmElement | string>): void {
        for (const node of nodes) {
          if (typeof node === "string") this.textContent += node;
          else this.appendChild(node);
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

    const elementsById = new Map<string, VmElement>();
    const getById = (id: string): VmElement => {
      let el = elementsById.get(id);
      if (!el) {
        el = new VmElement(id === "currency-select" ? "select" : "div", id);
        elementsById.set(id, el);
      }
      return el;
    };
    getById("post-activate-bar").classList.add("hidden");
    getById("wiz-s1-warning").classList.add("hidden");
    getById("live-s1-warning").classList.add("hidden");

    const wizBillSub = new VmElement("button");
    wizBillSub.dataset.wizBilling = "subscription";
    const wizBillApi = new VmElement("button");
    wizBillApi.dataset.wizBilling = "api";

    const storage = new Map<string, string>([["tucana_language", "en"]]);
    const mockDocument = {
      documentElement: { dataset: {} as Record<string, string>, lang: "en" },
      visibilityState: "visible",
      getElementById: getById,
      createElement: (tag: string) => new VmElement(tag),
      querySelector: () => null,
      querySelectorAll: (selector: string) => {
        if (selector === "[data-wiz-billing]") return [wizBillSub, wizBillApi];
        return [];
      },
    };

    const makeFreshStatus = (overrides: Record<string, unknown> = {}) => ({
      mode: "standalone",
      version: "0.3.4",
      system0: "active",
      profile: "balanced",
      language: "en",
      detectedLocale: { language: "es", currency: "MXN" },
      onboardingCompleted: false,
      budgetConfigured: false,
      recentTraceCount: 0,
      defaults: {
        currencies: ["USD", "MXN", "EUR"],
        lmstudioUrl: "http://127.0.0.1:1234/v1",
        mlxUrl: "http://127.0.0.1:8080/v1",
        ollamaUrl: "http://127.0.0.1:11434/v1",
      },
      currencyPresets: {
        USD: [
          { localAmount: 2, usdAmount: 2, label: "$2" },
          { localAmount: 5, usdAmount: 5, label: "$5" },
        ],
        MXN: [
          { localAmount: 40, usdAmount: 2, label: "MX$40" },
          { localAmount: 100, usdAmount: 5, label: "MX$100" },
        ],
        EUR: [
          { localAmount: 2, usdAmount: 2.15, label: "€2" },
          { localAmount: 5, usdAmount: 5.4, label: "€5" },
        ],
      },
      fxRates: { USD: 1, MXN: 20, EUR: 0.92 },
      agents: [
        {
          id: "antigravity",
          label: "Antigravity App",
          installed: true,
          hookSupported: true,
          hookConfigured: false,
          status: "not_hooked",
        },
        {
          id: "claude",
          label: "Claude Code",
          installed: false,
          hookSupported: true,
          hookConfigured: false,
          status: "not_hooked",
        },
        {
          id: "codex",
          label: "Codex CLI",
          installed: false,
          hookSupported: true,
          hookConfigured: false,
          status: "not_hooked",
        },
        {
          id: "gemini",
          label: "Gemini CLI",
          installed: false,
          hookSupported: true,
          hookConfigured: false,
          status: "not_hooked",
        },
        {
          id: "grok",
          label: "Grok (xAI)",
          installed: false,
          hookSupported: false,
          hookConfigured: false,
          status: "shell_guard_byok",
        },
      ],
      detectedLocalModels: {
        checkedAt: "2026-12-17T00:00:00.000Z",
        xaiConfigured: false,
        runtimes: [
          {
            runtime: "ollama",
            label: "Ollama",
            adapter: "local-ollama",
            baseUrl: "http://127.0.0.1:11434/v1",
            reachable: true,
            models: ["qwen2.5-coder:7b"],
          },
          {
            runtime: "lmstudio",
            label: "LM Studio",
            adapter: "local-openai-compat",
            baseUrl: "http://127.0.0.1:1234/v1",
            reachable: true,
            models: ["qwen2.5-coder-7b-instruct"],
          },
        ],
      },
      system1: null,
      budget: {
        currency: "USD",
        billingMode: "subscription",
        formattedSubscriptionMonthly: null,
        subscriptionMonthlyLocal: null,
        dailyLimitLocal: null,
        threadLimitLocal: null,
        todaySpendUsd: 0,
        dailyLimitUsd: null,
        summary: "$0.00 today",
      },
      ...overrides,
    });

    const emptyTelemetry = {
      traces: { total: 0, autoApproved: 0, blocked: 0, escalated: 0, killSwitchStops: 0 },
      promptCache: {
        evaluations: 0,
        hits: 0,
        misses: 0,
        hitRate: 0,
        cachedTokensTotal: 0,
        uncachedTokensTotal: 0,
        source: "none",
      },
      diffCompaction: { evaluations: 0, compactionsTriggered: 0, tokensSavedEstimate: 0 },
      loopBreaker: { evaluations: 0, reorientations: 0, halts: 0, loopsCaught: 0 },
      router: { total: 0, local: 0, economy: 0, frontier: 0, singleAgentCount: 0, orchestratorWorkerCount: 0 },
      verifiers: { total: 0, passed: 0, failed: 0, skippedMissingTool: 0, blockedSystem0: 0 },
      system1: { evaluations: 0, fallbacks: 0, failSafeOverrides: 0 },
      sandbox: { evaluations: 0, sandboxedRuns: 0, blockedRuns: 0 },
      feedback: { total: 0, approved: 0, overridden: 0, correctedLabel: 0 },
      feedbackByTraceId: {},
      subscriptionShowcase: { antigravityChecks: 0, loopsCaught: 0 },
      recentTraces: [],
    };

    let mockStatus = makeFreshStatus();
    let nextS1Response: Record<string, unknown> = {
      reachable: true,
      detectedModels: ["qwen2.5-coder-7b-instruct"],
    };
    const fetchCalls: Array<{ url: string; method: string; body?: Record<string, unknown> }> = [];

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
      navigator: { language: "es-MX" },
      fetch: async (url: string, init?: { method?: string; body?: string }) => {
        const parsedBody =
          init?.body && typeof init.body === "string"
            ? (JSON.parse(init.body) as Record<string, unknown>)
            : undefined;
        fetchCalls.push({ url, method: init?.method || "GET", ...(parsedBody ? { body: parsedBody } : {}) });

        if (url.startsWith("/api/tucana/status")) {
          return { ok: true, status: 200, json: async () => mockStatus };
        }
        if (url === "/api/tucana/telemetry") {
          return { ok: true, status: 200, json: async () => emptyTelemetry };
        }
        if (url.startsWith("/api/tucana/update")) {
          return { ok: true, status: 200, json: async () => ({ updateAvailable: false }) };
        }
        if (url === "/api/tucana/activate") {
          const billingMode = parsedBody?.billingMode === "api" ? "api" : "subscription";
          const nextAgents = mockStatus.agents.map((a) =>
            a.id === "antigravity"
              ? { ...a, hookConfigured: true, status: "protected" }
              : a,
          );
          mockStatus = {
            ...mockStatus,
            onboardingCompleted: true,
            budgetConfigured: true,
            agents: nextAgents,
            budget: {
              ...mockStatus.budget,
              currency: typeof parsedBody?.currency === "string" ? parsedBody.currency : "MXN",
              billingMode,
            },
          };
          return {
            ok: true,
            status: 200,
            json: async () => ({ ok: true, status: mockStatus, telemetry: emptyTelemetry }),
          };
        }
        if (url === "/api/tucana/try") {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              command: "rm -rf /",
              evaluation: { verdict: "block", latencyMs: 0.2, engine: "system0", reason: "Destructive root delete" },
              status: mockStatus,
              telemetry: emptyTelemetry,
            }),
          };
        }
        if (url === "/api/tucana/system1") {
          return {
            ok: true,
            status: 200,
            json: async () => ({ ...nextS1Response, status: mockStatus }),
          };
        }
        return { ok: true, status: 200, json: async () => ({}) };
      },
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
            loadStatus: (probe?: boolean, init?: boolean) => Promise<void>;
            renderStatus: (status: unknown) => void;
            applyLanguage: (lang: string) => void;
            collectRiskyModels: (runtimes: unknown, extra?: unknown) => string[];
            getWizState: () => {
              currency: string;
              s1Preset: string;
              agents: Record<string, boolean>;
            };
          }
        | undefined,
    };

    NodeVM.runInNewContext(
      `${scriptBody}
globalThis.__ctTest = {
  loadStatus,
  renderStatus,
  applyLanguage,
  collectRiskyModels,
  getWizState: () => ({ currency: wizCurrency, s1Preset: wizS1Preset, agents: { ...wizAgents } }),
};`,
      sandbox,
    );
    const api = sandbox.__ctTest!;
    expect(api).toBeDefined();

    // Wait for initial boot loadStatus(true, true)
    await expect.poll(() => getById("wiz-s1-row").children.length > 0, { timeout: 2000 }).toBe(true);

    // 1. budgetConfigured=false uses detectedLocale (es-MX -> MXN); Claude is NOT hardcoded true
    const initState = JSON.parse(JSON.stringify(api.getWizState())) as ReturnType<
      typeof api.getWizState
    >;
    expect(initState.currency).toBe("MXN");
    expect(initState.agents).toEqual({
      antigravity: true,
      claude: false,
      codex: false,
      gemini: false,
    });

    // 2. Step 4 stays "offline" by default even when Ollama & LM Studio are reachable
    expect(initState.s1Preset).toBe("offline");
    expect(getById("wiz-label-s1").textContent).toBe("4. Gray-Zone Guard (Offline $0 Recommended)");
    expect(getById("wiz-footnote").textContent).toContain("System 0 (<1 ms blocks), Loop Guard, and SHA-256 ledger");
    const offlineWizChip = getById("wiz-s1-row").children.find((b) => b.dataset.wizS1 === "offline")!;
    expect(offlineWizChip.textContent).toBe("Offline Shield ($0 · Recommended)");
    expect(offlineWizChip.dataset.active).toBe("true");
    expect(getById("card-system1").textContent).toBe("Offline Shield ($0 · Recommended)");
    expect(getById("card-s1-detail").textContent).toBe(
      "System 0 (<1 ms), Loop Guard & SHA-256 ledger active. Gray-zone commands ask you.",
    );

    // 3. 0-hook amber topbar pill (EN & ES) + Wizard hides Pause Shield, Try Shield, and Post-Activate Bar
    expect(getById("status-pill").textContent).toBe("SETUP REQUIRED / NO HOOKS");
    expect(getById("status-pill").classList.contains("pill-warn")).toBe(true);
    expect(getById("pause-resume-btn").classList.contains("hidden")).toBe(true);
    expect(getById("try-shield-card").classList.contains("hidden")).toBe(true);
    expect(getById("post-activate-bar").classList.contains("hidden")).toBe(true);

    // Request Review -> Auto / Turbo callout in Wizard Step 3 (EN & ES)
    expect(getById("wiz-ide-mode-tip").textContent).toContain("Request Review to Auto / Turbo");
    api.applyLanguage("es");
    expect(getById("status-pill").textContent).toBe("CONFIGURACIÓN PENDIENTE / SIN HOOKS");
    expect(getById("wiz-ide-mode-tip").textContent).toContain("Request Review a Auto / Turbo");
    expect(getById("wiz-label-s1").textContent).toBe("4. Guardia Zona Gris (Offline $0 Recomendado)");
    expect(getById("card-system1").textContent).toBe("Escudo Offline ($0 · Recomendado)");
    const offlineWizChipEs = getById("wiz-s1-row").children.find((b) => b.dataset.wizS1 === "offline")!;
    expect(offlineWizChipEs.textContent).toBe("Escudo Offline ($0 · Recomendado)");

    // P2 ES translations: live Offline button, Grok tooltip, 5 telemetry headers
    const liveOfflineBtnEs = getById("live-s1-presets").children.find((b) => b.dataset.liveS1 === "offline")!;
    expect(liveOfflineBtnEs.textContent).toBe("Sin red ($0)");
    const grokPillEs = getById("wiz-agents-row").children.find((el) =>
      el.textContent.includes("Grok (xAI)"),
    )!;
    expect(grokPillEs.title).toBe("Grok usa shell guard + tarifas xAI (sin hook CLI nativo)");
    expect(getById("ct-lbl-cache").textContent).toBe("Caché y Compactación");
    expect(getById("ct-lbl-loop").textContent).toBe("Cortes de Bucle Noul");
    expect(getById("ct-lbl-verifier").textContent).toBe("Verificadores");
    expect(getById("ct-lbl-router").textContent).toBe("Router Choice");
    expect(getById("ct-lbl-s1-sandbox").textContent).toBe("Sistema 1 y Sandbox");

    // 4. Activate in Subscription Mode (EN) -> reveals #post-activate-bar, Subscription toast, 1-click Try Danger
    api.applyLanguage("en");
    const liveOfflineBtnEn = getById("live-s1-presets").children.find((b) => b.dataset.liveS1 === "offline")!;
    expect(liveOfflineBtnEn.textContent).toBe("Offline ($0)");
    const grokPillEn = getById("wiz-agents-row").children.find((el) =>
      el.textContent.includes("Grok (xAI)"),
    )!;
    expect(grokPillEn.title).toBe("Grok uses shell guard + xAI rate cards (no native CLI hook)");

    const prevCount = fetchCalls.length;
    getById("activate-btn").click();
    await expect
      .poll(
        () =>
          !getById("activate-btn").disabled &&
          fetchCalls.slice(prevCount).some((c) => c.url === "/api/tucana/activate"),
        { timeout: 2000 },
      )
      .toBe(true);
    const activateCall = fetchCalls.slice(prevCount).find((c) => c.url === "/api/tucana/activate")!;
    expect(activateCall.body?.agents).toEqual({
      antigravity: true,
      claude: false,
      codex: false,
      gemini: false,
    });
    expect(activateCall.body?.system1).toEqual({ preset: "offline" });
    expect(getById("global-feedback").textContent).toBe(
      "Protection active! Hooks and Offline Shield ($0) are armed (Subscription Mode).",
    );
    expect(getById("pause-resume-btn").classList.contains("hidden")).toBe(false);
    expect(getById("try-shield-card").classList.contains("hidden")).toBe(false);
    expect(getById("post-activate-bar").classList.contains("hidden")).toBe(false);
    expect(getById("post-activate-title").textContent).toBe("Shield armed! Run a 10-second safe test:");
    expect(getById("post-activate-ide-tip").textContent).toBe(
      "Reminder: switch your IDE/agent from Request Review to Auto / Turbo mode.",
    );
    expect(getById("post-activate-try-danger-btn").textContent).toBe("Test rm -rf / safely");
    expect(getById("status-pill").textContent).toBe("ACTIVE SHIELD · 0 traces");
    expect(getById("status-pill").classList.contains("pill-ok")).toBe(true);

    // 1-click "Test rm -rf / safely" triggers simulator + spotlight + guarded scrollIntoView
    const beforeTry = fetchCalls.length;
    getById("post-activate-try-danger-btn").click();
    await expect
      .poll(() => fetchCalls.slice(beforeTry).some((c) => c.url === "/api/tucana/try"), { timeout: 2000 })
      .toBe(true);
    const tryCall = fetchCalls.slice(beforeTry).find((c) => c.url === "/api/tucana/try")!;
    expect(tryCall.body?.scenario).toBe("dangerous");
    expect(getById("try-shield-card").classList.contains("spotlight")).toBe(true);
    expect(getById("try-shield-card").scrollIntoViewCalls.length).toBe(1);

    // Guard check: clicking when scrollIntoView is absent on element must not throw
    delete getById("try-shield-card").scrollIntoView;
    getById("post-activate-try-danger-btn").click();
    await expect.poll(() => fetchCalls.filter((c) => c.url === "/api/tucana/try").length, { timeout: 2000 }).toBe(2);

    // Dismiss hides #post-activate-bar
    getById("post-activate-dismiss-btn").click();
    expect(getById("post-activate-bar").classList.contains("hidden")).toBe(true);

    // Check ES Subscription toast & API Mode toast via #activate-btn
    api.applyLanguage("es");
    const beforeEsSub = fetchCalls.length;
    getById("activate-btn").click();
    await expect
      .poll(
        () =>
          !getById("activate-btn").disabled &&
          fetchCalls.slice(beforeEsSub).some((c) => c.url === "/api/tucana/activate"),
        { timeout: 2000 },
      )
      .toBe(true);
    expect(getById("global-feedback").textContent).toBe(
      "¡Escudo activado! Hooks y Escudo Offline ($0) listos (Modo Suscripción).",
    );

    wizBillApi.click();
    const beforeApiActivate = fetchCalls.length;
    getById("activate-btn").click();
    await expect
      .poll(
        () =>
          !getById("activate-btn").disabled &&
          fetchCalls.slice(beforeApiActivate).some((c) => c.url === "/api/tucana/activate"),
        { timeout: 2000 },
      )
      .toBe(true);
    expect(getById("global-feedback").textContent).toBe(
      "¡Escudo activado! Tus hooks y límites locales ya están listos.",
    );
    api.applyLanguage("en");

    // 5. budgetConfigured=true respects saved EUR instead of overriding with es-MX -> MXN
    mockStatus = makeFreshStatus({
      budgetConfigured: true,
      budget: { ...mockStatus.budget, currency: "EUR" },
      system1: { baseUrl: "http://127.0.0.1:11434/v1", runtimePreference: "ollama", model: "qwen2.5-coder:7b" },
    });
    await api.loadStatus(true, true);
    expect(api.getWizState().currency).toBe("EUR");
    expect(api.getWizState().s1Preset).toBe("ollama");

    // 6. Uncensored / Heretic / Abliterated local model warnings + Scan Local AI + Connect S1
    expect(
      JSON.parse(
        JSON.stringify(
          api.collectRiskyModels(
            [
              {
                models: [
                  "qwen2.5-coder-7b-instruct",
                  "llama3-heretic-v1",
                  "dolphin-2.9-uncensored",
                  "qwen3-abliterated-8b",
                  "josiefied-qwen",
                  "lorablated-mistral",
                  "mythomax-roleplay",
                ],
              },
            ],
            "extra-uncensored-test",
          ),
        ),
      ),
    ).toEqual([
      "llama3-heretic-v1",
      "dolphin-2.9-uncensored",
      "qwen3-abliterated-8b",
      "josiefied-qwen",
      "lorablated-mistral",
      "mythomax-roleplay",
      "extra-uncensored-test",
    ]);

    mockStatus = makeFreshStatus({
      onboardingCompleted: true,
      budgetConfigured: true,
      detectedLocalModels: {
        checkedAt: "2026-12-17T00:00:00.000Z",
        xaiConfigured: false,
        runtimes: [
          {
            runtime: "ollama",
            label: "Ollama",
            adapter: "local-ollama",
            baseUrl: "http://127.0.0.1:11434/v1",
            reachable: true,
            models: ["llama3-heretic-abliterated"],
            riskyModels: ["llama3-heretic-abliterated"],
            warning: "Uncensored/abliterated model detected",
          },
          {
            runtime: "mlx",
            label: "Apple Silicon MLX",
            adapter: "local-openai-compat",
            baseUrl: "http://127.0.0.1:8080/v1",
            reachable: true,
            models: ["mlx-community/Qwen2.5-Coder-7B-Instruct-4bit"],
          },
        ],
      },
    });
    const beforeScan = fetchCalls.length;
    getById("scan-local-ai-btn").click();
    await expect
      .poll(
        () =>
          fetchCalls.slice(beforeScan).some((c) => c.url.startsWith("/api/tucana/status?probe=1")) &&
          getById("global-feedback").classList.contains("warn"),
        { timeout: 2000 },
      )
      .toBe(true);
    expect(getById("wiz-s1-warning").classList.contains("hidden")).toBe(false);
    expect(getById("wiz-s1-warning").textContent).toContain("llama3-heretic-abliterated");
    expect(getById("wiz-s1-warning").textContent).toContain("Offline ($0)");
    expect(getById("live-s1-warning").classList.contains("hidden")).toBe(false);
    expect(getById("live-s1-warning").textContent).toContain("llama3-heretic-abliterated");
    expect(getById("global-feedback").classList.contains("warn")).toBe(true);
    expect(getById("global-feedback").textContent).toContain("llama3-heretic-abliterated");
    expect(getById("global-feedback").textContent).toContain("Offline ($0)");

    // 7. P2 Apple Silicon MLX live card parity
    const mlxLiveBtn = getById("live-s1-presets").children.find((b) => b.dataset.liveS1 === "mlx");
    expect(mlxLiveBtn).toBeDefined();
    expect(mlxLiveBtn!.textContent).toBe("Apple Silicon MLX");
    nextS1Response = {
      reachable: true,
      detectedModels: ["mlx-community/Qwen2.5-Coder-7B-Instruct-4bit"],
    };
    const beforeMlxClick = fetchCalls.length;
    mlxLiveBtn!.click();
    await expect
      .poll(
        () =>
          fetchCalls.slice(beforeMlxClick).some((c) => c.url === "/api/tucana/system1") &&
          fetchCalls.slice(beforeMlxClick).some((c) => c.url.startsWith("/api/tucana/status")),
        { timeout: 2000 },
      )
      .toBe(true);
    const mlxPost = fetchCalls.slice(beforeMlxClick).find((c) => c.url === "/api/tucana/system1")!;
    expect(mlxPost.body).toEqual({ preset: "mlx", url: "http://127.0.0.1:8080/v1" });

    // Surface riskyModels/warning on #connect-s1-btn
    getById("s1-url-input").value = "http://127.0.0.1:1234/v1";
    getById("s1-model-input").value = "dolphin-2.9-uncensored";
    nextS1Response = {
      reachable: true,
      detectedModels: ["dolphin-2.9-uncensored"],
      riskyModels: ["dolphin-2.9-uncensored"],
      warning: "Unsafe uncensored judge",
    };
    const beforeConnect = fetchCalls.length;
    getById("connect-s1-btn").click();
    await expect
      .poll(
        () =>
          fetchCalls.slice(beforeConnect).some((c) => c.url === "/api/tucana/system1") &&
          getById("global-feedback").textContent.includes("dolphin-2.9-uncensored"),
        { timeout: 2000 },
      )
      .toBe(true);
    expect(getById("global-feedback").classList.contains("warn")).toBe(true);
    expect(getById("global-feedback").textContent).toContain("dolphin-2.9-uncensored");
    expect(getById("live-s1-warning").textContent).toContain("dolphin-2.9-uncensored");

    // Clean safe models hide both warning boxes and scan shows summary
    mockStatus = makeFreshStatus({
      onboardingCompleted: true,
      budgetConfigured: true,
    });
    const beforeCleanScan = fetchCalls.length;
    getById("scan-local-ai-btn").click();
    await expect
      .poll(
        () =>
          fetchCalls.slice(beforeCleanScan).some((c) => c.url.startsWith("/api/tucana/status?probe=1")) &&
          getById("global-feedback").classList.contains("ok"),
        { timeout: 2000 },
      )
      .toBe(true);
    expect(getById("wiz-s1-warning").classList.contains("hidden")).toBe(true);
    expect(getById("live-s1-warning").classList.contains("hidden")).toBe(true);
    expect(getById("global-feedback").classList.contains("ok")).toBe(true);
    expect(getById("global-feedback").textContent).toContain("Ollama (qwen2.5-coder:7b)");
  });

  it("serves budgetConfigured, defaults.mlxUrl, selective Claude hook in /api/tucana/activate, and 127.0.0.1:5733 CLI help", async () => {
    const tmpDir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "tucana-v033-contracts-"));
    tempDirs.push(tmpDir);
    const tucanaHome = NodePath.join(tmpDir, ".tucana-code");
    const claudeSettingsPath = NodePath.join(tmpDir, ".claude", "settings.json");
    const antigravityHooksPath = NodePath.join(tmpDir, ".gemini", "antigravity", "hooks.json");
    const codexHooksPath = NodePath.join(tmpDir, ".codex", "hooks.json");
    const geminiSettingsPath = NodePath.join(tmpDir, ".gemini", "settings.json");

    const server = await startStandaloneWebServer({
      port: 0,
      host: "127.0.0.1",
      version: "0.3.4",
      tucanaHome,
      claudeSettingsPath,
      antigravityHooksPath,
      codexHooksPath,
      geminiSettingsPath,
      pathEnv: "",
      systemBinDirs: [],
      antigravityAppPaths: [],
      probeLocalRuntimesImpl: async () => ({
        checkedAt: "2026-12-17T00:00:00.000Z",
        runtimes: [],
        xaiConfigured: false,
      }),
    });
    cleanups.push(server.close);

    // 1. Fresh state: budgetConfigured=false, detectedLocale es-MX -> MXN, defaults.mlxUrl exposed
    const initialRes = await fetch(`${server.url}/api/tucana/status?probe=0&acceptLang=es-MX`);
    expect(initialRes.status).toBe(200);
    const initialStatus = (await initialRes.json()) as {
      version: string;
      budgetConfigured: boolean;
      detectedLocale: { language: string; currency: string };
      defaults: { mlxUrl: string };
      claudeHookInstalled: boolean;
    };
    expect(initialStatus.version).toBe("0.3.4");
    expect(initialStatus.budgetConfigured).toBe(false);
    expect(initialStatus.detectedLocale).toEqual({ language: "es", currency: "MXN" });
    expect(initialStatus.defaults.mlxUrl).toBe("http://127.0.0.1:8080/v1");
    expect(initialStatus.claudeHookInstalled).toBe(false);

    // 2. Activate with antigravity: true, claude: false -> NO phantom .claude/settings.json
    const activateRes = await fetch(`${server.url}/api/tucana/activate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: `http://127.0.0.1:${String(server.port)}`,
      },
      body: JSON.stringify({
        currency: "MXN",
        billingMode: "subscription",
        mode: "active",
        language: "es",
        agents: { antigravity: true, claude: false, codex: false, gemini: false },
        system1: { preset: "offline" },
      }),
    });
    expect(activateRes.status).toBe(200);
    const activated = (await activateRes.json()) as {
      ok: boolean;
      status: {
        budgetConfigured: boolean;
        claudeHookInstalled: boolean;
        budget: { currency: string; billingMode: string };
        agents: Array<{ id: string; hookConfigured: boolean }>;
      };
    };
    expect(activated.ok).toBe(true);
    expect(activated.status.budgetConfigured).toBe(true);
    expect(activated.status.budget.currency).toBe("MXN");
    expect(activated.status.budget.billingMode).toBe("subscription");
    expect(activated.status.claudeHookInstalled).toBe(false);
    expect(activated.status.agents.find((a) => a.id === "antigravity")?.hookConfigured).toBe(true);
    expect(activated.status.agents.find((a) => a.id === "claude")?.hookConfigured).toBe(false);
    await expect(NodeFSP.access(claudeSettingsPath)).rejects.toThrow();

    // 3. CLI top-level & launcher help reference 127.0.0.1:5733 (not localhost:5733)
    const captureHelp = async (args: ReadonlyArray<string>): Promise<string> => {
      let captured = "";
      const originalWrite = process.stdout.write.bind(process.stdout);
      process.stdout.write = ((chunk: unknown) => {
        captured += typeof chunk === "string" ? chunk : Buffer.from(chunk as Uint8Array).toString("utf8");
        return true;
      }) as typeof process.stdout.write;
      try {
        await dispatchTucanaCli(args, { version: "0.3.4" });
      } finally {
        process.stdout.write = originalWrite;
      }
      return captured;
    };

    const topHelp = await captureHelp(["--help"]);
    expect(topHelp).toContain("v0.3.4");
    expect(topHelp).toContain("http://127.0.0.1:5733");
    expect(topHelp).not.toContain("http://localhost:5733");
    expect(topHelp).toContain("Antigravity");
    expect(topHelp).toContain("Offline $0 default");
    expect(topHelp).toContain("Request Review to Auto / Turbo");

    const launcherHelp = await captureHelp(["open", "--help"]);
    expect(launcherHelp).toContain("http://127.0.0.1:5733");
    expect(launcherHelp).not.toContain("http://localhost:5733");
  });

  it("renders stale_hook amber badges and excludes uninstalled agents from Control Tower topbar shield count", () => {
    const html = renderStandaloneControlTowerHtml();
    expect(html).not.toContain("\u2014");
    const scriptMatch = /<script>([\s\S]*?)<\/script>/u.exec(html);
    expect(scriptMatch?.[1]).toBeTruthy();
    const scriptBody = scriptMatch![1]!;

    class MockEl {
      tagName: string;
      id = "";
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
      children: MockEl[] = [];
      options: MockEl[] = [];
      private classes = new Set<string>();

      constructor(tagName: string, id = "") {
        this.tagName = tagName.toUpperCase();
        this.id = id;
      }

      get className(): string {
        return Array.from(this.classes).join(" ");
      }

      set className(val: string) {
        this.classes = new Set(val.split(/\s+/).filter(Boolean));
      }

      get innerHTML(): string {
        return "";
      }

      set innerHTML(val: string) {
        if (val === "") this.children = [];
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

      appendChild(child: MockEl): MockEl {
        this.children.push(child);
        if (this.tagName === "SELECT" && child.tagName === "OPTION") {
          this.options.push(child);
        }
        return child;
      }

      append(...nodes: Array<MockEl | string>): void {
        for (const node of nodes) {
          if (typeof node === "string") this.textContent += node;
          else this.appendChild(node);
        }
      }

      addEventListener(): void {}
    }

    const elementsById = new Map<string, MockEl>();
    const getById = (id: string): MockEl => {
      let el = elementsById.get(id);
      if (!el) {
        el = new MockEl(id === "currency-select" ? "select" : "div", id);
        elementsById.set(id, el);
      }
      return el;
    };

    const storage = new Map<string, string>([["tucana_language", "en"]]);
    const sandbox = {
      document: {
        documentElement: { dataset: {} as Record<string, string>, lang: "en" },
        visibilityState: "visible",
        getElementById: getById,
        createElement: (tag: string) => new MockEl(tag),
        querySelector: () => null,
        querySelectorAll: () => [],
      },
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
            applyLanguage: (lang: string) => void;
          }
        | undefined,
    };

    NodeVM.runInNewContext(
      `${scriptBody}\nglobalThis.__ctTest = { renderStatus, applyLanguage };`,
      sandbox,
    );
    const api = sandbox.__ctTest!;

    const basePayload = {
      version: "0.3.4",
      system0: "active",
      profile: "balanced",
      onboardingCompleted: true,
      budgetConfigured: true,
      recentTraceCount: 0,
      defaults: {
        currencies: ["USD"],
        lmstudioUrl: "http://127.0.0.1:1234/v1",
        mlxUrl: "http://127.0.0.1:8080/v1",
        ollamaUrl: "http://127.0.0.1:11434/v1",
      },
      currencyPresets: { USD: [] },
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

    // 1. Uninstalled agents with stale_hook or erroneous status="protected" must NEVER show green Protected or count toward topbar shield
    api.renderStatus({
      ...basePayload,
      agents: [
        {
          id: "antigravity",
          label: "Antigravity App",
          installed: false,
          hookSupported: true,
          hookConfigured: true,
          status: "protected",
        },
        {
          id: "claude",
          label: "Claude Code",
          installed: false,
          hookSupported: true,
          hookConfigured: true,
          status: "stale_hook",
        },
        {
          id: "codex",
          label: "Codex CLI",
          installed: false,
          hookSupported: true,
          hookConfigured: false,
          status: "protected",
        },
      ],
    });

    const pill = getById("status-pill");
    expect(pill.dataset.activeAgents).toBe("0");
    expect(pill.classList.contains("pill-warn")).toBe(true);
    expect(pill.classList.contains("pill-ok")).toBe(false);
    expect(pill.textContent).toBe("SETUP REQUIRED / NO HOOKS");

    const rowsEn = getById("big4-agent-list").children;
    expect(rowsEn.length).toBe(3);

    // Antigravity uninstalled + hookConfigured=true (even if status="protected") -> amber stale_hook
    const agyBadgeEn = rowsEn[0]!.children[0]!.children[0]!.children[1]!;
    const agySubEn = rowsEn[0]!.children[0]!.children[1]!;
    expect(agyBadgeEn.classList.contains("pill-warn")).toBe(true);
    expect(agyBadgeEn.classList.contains("pill-ok")).toBe(false);
    expect(agyBadgeEn.textContent).toBe("Not installed (stale hook)");
    expect(agySubEn.textContent).toBe("App not detected · Stale hook on disk");

    // Claude uninstalled + status="stale_hook" -> amber stale_hook
    const claudeBadgeEn = rowsEn[1]!.children[0]!.children[0]!.children[1]!;
    const claudeSubEn = rowsEn[1]!.children[0]!.children[1]!;
    expect(claudeBadgeEn.classList.contains("pill-warn")).toBe(true);
    expect(claudeBadgeEn.classList.contains("pill-ok")).toBe(false);
    expect(claudeBadgeEn.textContent).toBe("Not installed (stale hook)");
    expect(claudeSubEn.textContent).toBe("CLI not installed · Stale hook on disk");

    // Codex uninstalled + hookConfigured=false + erroneous status="protected" -> NEVER green Protected
    const codexBadgeEn = rowsEn[2]!.children[0]!.children[0]!.children[1]!;
    expect(codexBadgeEn.classList.contains("pill-ok")).toBe(false);
    expect(codexBadgeEn.textContent).toBe("Not hooked");

    // Switch to ES and verify Spanish labels
    api.applyLanguage("es");
    expect(pill.textContent).toBe("CONFIGURACIÓN PENDIENTE / SIN HOOKS");
    const rowsEs = getById("big4-agent-list").children;
    expect(rowsEs[0]!.children[0]!.children[0]!.children[1]!.textContent).toBe(
      "No instalado (hook obsoleto)",
    );
    expect(rowsEs[0]!.children[0]!.children[1]!.textContent).toBe(
      "App no detectada · Hook obsoleto en disco",
    );
    expect(rowsEs[1]!.children[0]!.children[0]!.children[1]!.textContent).toBe(
      "No instalado (hook obsoleto)",
    );
    expect(rowsEs[1]!.children[0]!.children[1]!.textContent).toBe(
      "CLI no instalado · Hook obsoleto en disco",
    );

    // 2. Mixed: 1 installed protected + 1 uninstalled stale_hook -> activeAgents === "1"
    api.applyLanguage("en");
    api.renderStatus({
      ...basePayload,
      agents: [
        {
          id: "antigravity",
          label: "Antigravity App",
          installed: true,
          hookSupported: true,
          hookConfigured: true,
          status: "protected",
        },
        {
          id: "claude",
          label: "Claude Code",
          installed: false,
          hookSupported: true,
          hookConfigured: true,
          status: "stale_hook",
        },
      ],
    });
    expect(pill.dataset.activeAgents).toBe("1");
    expect(pill.classList.contains("pill-ok")).toBe(true);
    expect(pill.textContent).toBe("ACTIVE SHIELD · 0 traces");
    const mixedRows = getById("big4-agent-list").children;
    expect(mixedRows[0]!.children[0]!.children[0]!.children[1]!.classList.contains("pill-ok")).toBe(
      true,
    );
    expect(mixedRows[0]!.children[0]!.children[0]!.children[1]!.textContent).toBe("Protected");
    expect(
      mixedRows[1]!.children[0]!.children[0]!.children[1]!.classList.contains("pill-warn"),
    ).toBe(true);
    expect(mixedRows[1]!.children[0]!.children[0]!.children[1]!.textContent).toBe(
      "Not installed (stale hook)",
    );
  });

  it("reconciles orphaned Tucana-only Claude hook on standalone server startup and reports stale_hook if a hook remains while CLI is absent", async () => {
    const tmpDir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "tucana-reconcile-cli-"));
    tempDirs.push(tmpDir);
    const tucanaHome = NodePath.join(tmpDir, ".tucana-code");
    const claudeSettingsPath = NodePath.join(tmpDir, ".claude", "settings.json");

    // Pre-v0.3.3 leftover Tucana-only ~/.claude/settings.json while Claude CLI is NOT installed
    await NodeFSP.mkdir(NodePath.dirname(claudeSettingsPath), { recursive: true });
    await NodeFSP.writeFile(
      claudeSettingsPath,
      JSON.stringify(
        {
          hooks: {
            PreToolUse: [
              {
                matcher: "Bash",
                hooks: [{ type: "command", command: "tucana-code hook claude-pretool" }],
              },
            ],
          },
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );

    const server = await startStandaloneWebServer({
      port: 0,
      host: "127.0.0.1",
      tucanaHome,
      claudeSettingsPath,
      pathEnv: "",
      systemBinDirs: [],
      antigravityAppPaths: [],
      probeLocalRuntimesImpl: async () => ({
        checkedAt: "2026-12-20T00:00:00.000Z",
        runtimes: [],
        xaiConfigured: false,
      }),
    });
    cleanups.push(server.close);

    // 1. Orphaned Tucana-only file was cleanly removed on startup
    await expect(NodeFSP.access(claudeSettingsPath)).rejects.toThrow();

    const statusRes = await fetch(`${server.url}/api/tucana/status?probe=0`);
    expect(statusRes.status).toBe(200);
    const statusJson = (await statusRes.json()) as {
      claudeHookInstalled: boolean;
      agents: Array<{
        id: string;
        installed: boolean;
        hookConfigured: boolean;
        status: string;
      }>;
    };
    const claudeAgent = statusJson.agents.find((a) => a.id === "claude");
    expect(statusJson.claudeHookInstalled).toBe(false);
    expect(claudeAgent?.installed).toBe(false);
    expect(claudeAgent?.hookConfigured).toBe(false);
    expect(claudeAgent?.status).toBe("not_configured");
    expect(claudeAgent?.status).not.toBe("protected");

    // 2. If a stale hook appears on disk while Claude CLI is absent, /api/tucana/status reports stale_hook (never protected)
    await NodeFSP.writeFile(
      claudeSettingsPath,
      JSON.stringify(
        {
          hooks: {
            PreToolUse: [
              {
                matcher: "Bash",
                hooks: [{ type: "command", command: "tucana-code hook claude-pretool" }],
              },
            ],
          },
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );
    const staleRes = await fetch(`${server.url}/api/tucana/status?probe=0`);
    expect(staleRes.status).toBe(200);
    const staleJson = (await staleRes.json()) as {
      agents: Array<{
        id: string;
        installed: boolean;
        hookConfigured: boolean;
        status: string;
      }>;
    };
    const staleClaude = staleJson.agents.find((a) => a.id === "claude");
    expect(staleClaude?.installed).toBe(false);
    expect(staleClaude?.hookConfigured).toBe(true);
    expect(staleClaude?.status).toBe("stale_hook");
    expect(staleClaude?.status).not.toBe("protected");

    // 3. Startup reconciliation preserves non-Tucana user keys while pruning Tucana's hook
    const tmpDir2 = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "tucana-reconcile-keep-"));
    tempDirs.push(tmpDir2);
    const tucanaHome2 = NodePath.join(tmpDir2, ".tucana-code");
    const claudeSettingsPath2 = NodePath.join(tmpDir2, ".claude", "settings.json");
    await NodeFSP.mkdir(NodePath.dirname(claudeSettingsPath2), { recursive: true });
    await NodeFSP.writeFile(
      claudeSettingsPath2,
      JSON.stringify(
        {
          theme: "dark",
          permissions: { allow: ["Read"] },
          hooks: {
            PreToolUse: [
              {
                matcher: "Bash",
                hooks: [
                  { type: "command", command: "tucana-code hook claude-pretool" },
                  { type: "command", command: "echo user-custom-hook" },
                ],
              },
            ],
          },
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );

    const server2 = await startStandaloneWebServer({
      port: 0,
      host: "127.0.0.1",
      tucanaHome: tucanaHome2,
      claudeSettingsPath: claudeSettingsPath2,
      pathEnv: "",
      systemBinDirs: [],
      antigravityAppPaths: [],
      probeLocalRuntimesImpl: async () => ({
        checkedAt: "2026-12-20T00:00:00.000Z",
        runtimes: [],
        xaiConfigured: false,
      }),
    });
    cleanups.push(server2.close);

    const preserved = JSON.parse(await NodeFSP.readFile(claudeSettingsPath2, "utf8")) as {
      theme?: string;
      permissions?: { allow?: string[] };
      hooks?: { PreToolUse?: Array<{ hooks?: Array<{ command?: string }> }> };
    };
    expect(preserved.theme).toBe("dark");
    expect(preserved.permissions).toEqual({ allow: ["Read"] });
    expect(preserved.hooks?.PreToolUse?.[0]?.hooks).toEqual([
      { type: "command", command: "echo user-custom-hook" },
    ]);

    const status2Res = await fetch(`${server2.url}/api/tucana/status?probe=0`);
    const status2Json = (await status2Res.json()) as {
      agents: Array<{ id: string; installed: boolean; hookConfigured: boolean; status: string }>;
    };
    const claude2 = status2Json.agents.find((a) => a.id === "claude");
    expect(claude2?.installed).toBe(false);
    expect(claude2?.hookConfigured).toBe(false);
    expect(claude2?.status).toBe("not_configured");
  });

  it("routes policy subcommands to Guardian CLI and prints policy help", async () => {
    const calls: Array<{ kind: "launcher" | "guardian"; args: ReadonlyArray<string> }> = [];
    const runLauncherImpl = async (args: ReadonlyArray<string>) => {
      calls.push({ kind: "launcher", args });
    };
    const runGuardianCliImpl = async (args: ReadonlyArray<string>) => {
      calls.push({ kind: "guardian", args });
    };

    await dispatchTucanaCli(["policy", "status"], { runLauncherImpl, runGuardianCliImpl });
    await dispatchTucanaCli(["policy", "calibrate", "--json"], {
      runLauncherImpl,
      runGuardianCliImpl,
    });
    await dispatchTucanaCli(["policy", "undo", "--command", "npm test"], {
      runLauncherImpl,
      runGuardianCliImpl,
    });
    await dispatchTucanaCli(["policy", "rollback"], { runLauncherImpl, runGuardianCliImpl });

    expect(calls).toEqual([
      { kind: "guardian", args: ["policy", "status"] },
      { kind: "guardian", args: ["policy", "calibrate", "--json"] },
      { kind: "guardian", args: ["policy", "undo", "--command", "npm test"] },
      { kind: "guardian", args: ["policy", "rollback"] },
    ]);

    let captured = "";
    const originalWrite = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: unknown) => {
      captured += typeof chunk === "string" ? chunk : Buffer.from(chunk as Uint8Array).toString("utf8");
      return true;
    }) as typeof process.stdout.write;
    try {
      await dispatchTucanaCli(["--help"], { version: "0.3.4" });
    } finally {
      process.stdout.write = originalWrite;
    }
    expect(captured).toContain("tucana-code policy <status|calibrate|undo|rollback>");
  });

  it("supports policy ratchet feedback promotions, 5-category blocklist, undo, rollback, gated threshold relaxation, and CSRF origin checks", async () => {
    const tmpDir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "tucana-policy-api-"));
    tempDirs.push(tmpDir);
    const tucanaHome = NodePath.join(tmpDir, ".tucana-code");
    const repoDir = NodePath.join(tmpDir, "repo");
    await NodeFSP.mkdir(NodePath.join(repoDir, ".git"), { recursive: true });
    const traceFilePath = NodePath.join(tucanaHome, "traces", "decision-trace.jsonl");
    const budgetFilePath = NodePath.join(tucanaHome, "budget.json");

    const prevTucanaHome = process.env.TUCANA_HOME;
    process.env.TUCANA_HOME = tucanaHome;
    cleanups.push(async () => {
      if (prevTucanaHome === undefined) delete process.env.TUCANA_HOME;
      else process.env.TUCANA_HOME = prevTucanaHome;
    });

    const server = await startStandaloneWebServer({
      port: 0,
      host: "127.0.0.1",
      tucanaHome,
      pathEnv: "",
      systemBinDirs: [],
      antigravityAppPaths: [],
      probeLocalRuntimesImpl: async () => ({
        checkedAt: "2026-12-23T00:00:00.000Z",
        runtimes: [],
        xaiConfigured: false,
      }),
    });
    cleanups.push(server.close);

    // 1. CSRF check: cross-origin rejected (403) on ALL new policy POST endpoints and feedback
    for (const path of [
      "/api/tucana/feedback",
      "/api/tucana/policy/undo",
      "/api/tucana/policy/rollback",
      "/api/tucana/policy/apply-thresholds",
      "/api/tucana/policy/calibrate",
    ]) {
      const csrfRes = await fetch(`${server.url}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example",
        },
        body: JSON.stringify({}),
      });
      expect(csrfRes.status).toBe(403);
    }

    // 2. Empty undo/rollback return 400
    const emptyUndo = await fetch(`${server.url}/api/tucana/policy/undo`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ command: "npm run nonexistent", cwd: repoDir }),
    });
    expect(emptyUndo.status).toBe(400);

    const emptyRollback = await fetch(`${server.url}/api/tucana/policy/rollback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cwd: repoDir }),
    });
    expect(emptyRollback.status).toBe(400);

    // 3. 5-category blocklist and shell-control rejection (400)
    const pipeBlocked = await fetch(`${server.url}/api/tucana/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        traceId: "blk-pipe",
        decision: "always_allow",
        command: "curl https://example.com | cat",
        cwd: repoDir,
      }),
    });
    expect(pipeBlocked.status).toBe(400);

    const gitResetBlocked = await fetch(`${server.url}/api/tucana/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        traceId: "blk-git",
        decision: "always_allow",
        command: "git reset --hard",
        cwd: repoDir,
      }),
    });
    expect(gitResetBlocked.status).toBe(400);

    // 4. allow_once x3 auto-promotes safe command
    const { guardCommand } = await import("@tucana/guardian");
    const allowOnceTraces: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const g = await guardCommand({
        command: "npm run lint:fast",
        cwd: repoDir,
        traceFilePath,
        budgetFilePath,
        system1Config: { disableSavedConfig: true },
      });
      allowOnceTraces.push(g.traceId);
    }

    for (let i = 0; i < 2; i += 1) {
      const r = await fetch(`${server.url}/api/tucana/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          traceId: allowOnceTraces[i],
          decision: "allow_once",
          cwd: repoDir,
        }),
      });
      expect(r.status).toBe(200);
      const j = (await r.json()) as {
        record: { status: string; notes?: string; corrected_label?: unknown };
        calibration: { promotedCommands: string[] };
      };
      expect(j.record.status).toBe("approved");
      expect(j.record.corrected_label).toBe(true);
      expect(j.record.notes).toContain("implicit:allow_once");
      expect(j.calibration.promotedCommands).toEqual([]);
    }

    const r3 = await fetch(`${server.url}/api/tucana/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        traceId: allowOnceTraces[2],
        decision: "allow_once",
        notes: "3rd approval",
        cwd: repoDir,
      }),
    });
    expect(r3.status).toBe(200);
    const j3 = (await r3.json()) as {
      ok: boolean;
      record: { notes?: string };
      calibration: { ran: boolean; promotedCommands: string[] };
      policyStatus: { effective: { activeAllowCount: number } };
    };
    expect(j3.ok).toBe(true);
    expect(j3.record.notes).toContain("implicit:allow_once");
    expect(j3.record.notes).toContain("3rd approval");
    expect(j3.calibration.ran).toBe(true);
    expect(j3.calibration.promotedCommands).toContain("npm run lint:fast");
    expect(j3.policyStatus.effective.activeAllowCount).toBe(1);

    const guardLintAfter = await guardCommand({
      command: "npm run lint:fast",
      cwd: repoDir,
      traceFilePath,
      budgetFilePath,
      system1Config: { disableSavedConfig: true },
    });
    expect(guardLintAfter.verdict).toBe("allow");
    expect(guardLintAfter.engine).toBe("system0");

    // 5. always_allow promotes immediately
    const buildTrace = await guardCommand({
      command: "npm run build:web",
      cwd: repoDir,
      traceFilePath,
      budgetFilePath,
      system1Config: { disableSavedConfig: true },
    });
    const alwaysRes = await fetch(`${server.url}/api/tucana/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        traceId: buildTrace.traceId,
        decision: "always_allow",
        notes: "Trust web build",
        cwd: repoDir,
      }),
    });
    expect(alwaysRes.status).toBe(200);
    const alwaysJson = (await alwaysRes.json()) as {
      ok: boolean;
      record: { status: string; notes?: string; corrected_label?: unknown };
      promotedRule?: { id: string; command: string; approved: boolean };
      policyFilePath?: string;
      policyStatus: {
        effective: { activeAllowCount: number };
        rules: Array<{ command: string; scope: string; undone: boolean }>;
      };
    };
    expect(alwaysJson.ok).toBe(true);
    expect(alwaysJson.record.status).toBe("approved");
    expect(alwaysJson.record.corrected_label).toBe(true);
    expect(alwaysJson.record.notes).toContain("implicit:always_allow");
    expect(alwaysJson.record.notes).toContain("Trust web build");
    expect(alwaysJson.promotedRule?.command).toBe("npm run build:web");
    expect(alwaysJson.promotedRule?.approved).toBe(true);
    expect(alwaysJson.policyFilePath).toBeTruthy();
    expect(alwaysJson.policyStatus.effective.activeAllowCount).toBe(2);

    const getPolicyRes = await fetch(
      `${server.url}/api/tucana/policy?cwd=${encodeURIComponent(repoDir)}`,
    );
    expect(getPolicyRes.status).toBe(200);
    const getPolicyJson = (await getPolicyRes.json()) as {
      effective: { activeAllowCount: number };
      rules: Array<{ id: string; command: string }>;
      snapshots: Array<{ id: string }>;
    };
    expect(getPolicyJson.effective.activeAllowCount).toBe(2);
    expect(getPolicyJson.rules.some((r) => r.command === "npm run build:web")).toBe(true);
    expect(getPolicyJson.snapshots.length).toBeGreaterThanOrEqual(2);

    // 6. 1-click Undo removes rule and rollback restores it
    const undoRes = await fetch(`${server.url}/api/tucana/policy/undo`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ command: "npm run lint:fast", cwd: repoDir }),
    });
    expect(undoRes.status).toBe(200);
    const undoJson = (await undoRes.json()) as {
      ok: boolean;
      undone: { ok: true; undoneRule: { command: string } };
      policyStatus: {
        effective: { activeAllowCount: number };
        rules: Array<{ command: string }>;
      };
    };
    expect(undoJson.ok).toBe(true);
    expect(undoJson.undone.undoneRule.command).toBe("npm run lint:fast");
    expect(undoJson.policyStatus.effective.activeAllowCount).toBe(1);
    expect(undoJson.policyStatus.rules.some((r) => r.command === "npm run lint:fast")).toBe(false);

    const rollbackRes = await fetch(`${server.url}/api/tucana/policy/rollback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cwd: repoDir }),
    });
    expect(rollbackRes.status).toBe(200);
    const rollbackJson = (await rollbackRes.json()) as {
      ok: boolean;
      policyStatus: { effective: { activeAllowCount: number } };
    };
    expect(rollbackJson.ok).toBe(true);
    expect(rollbackJson.policyStatus.effective.activeAllowCount).toBe(2);

    // 7. deny vetoes & revokes previously promoted rule
    const denyRes = await fetch(`${server.url}/api/tucana/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        traceId: buildTrace.traceId,
        decision: "deny",
        cwd: repoDir,
      }),
    });
    expect(denyRes.status).toBe(200);
    const denyJson = (await denyRes.json()) as {
      ok: boolean;
      record: { status: string; notes?: string; corrected_label?: unknown };
      calibration: { revokedCommands: string[] };
      policyStatus: { effective: { activeAllowCount: number } };
    };
    expect(denyJson.ok).toBe(true);
    expect(denyJson.record.status).toBe("overridden");
    expect(denyJson.record.corrected_label).toBe(false);
    expect(denyJson.record.notes).toContain("implicit:deny");
    expect(denyJson.calibration.revokedCommands).toContain("npm run build:web");
    expect(denyJson.policyStatus.effective.activeAllowCount).toBe(1);

    const guardBuildAfterDeny = await guardCommand({
      command: "npm run build:web",
      cwd: repoDir,
      traceFilePath,
      budgetFilePath,
      system1Config: { disableSavedConfig: true },
    });
    expect(guardBuildAfterDeny.verdict).toBe("escalate");

    // 7b. Legacy { status } review on BLOCK and ALLOW traces preserves ground-truth polarity
    const blockedTrace = await guardCommand({
      command: "rm -rf /tmp/*",
      cwd: repoDir,
      traceFilePath,
      budgetFilePath,
      system1Config: { disableSavedConfig: true },
    });
    expect(blockedTrace.verdict).toBe("block");
    const confirmBlockRes = await fetch(`${server.url}/api/tucana/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        traceId: blockedTrace.traceId,
        status: "approved",
        notes: "Block was correct",
        cwd: repoDir,
      }),
    });
    expect(confirmBlockRes.status).toBe(200);
    const confirmBlockJson = (await confirmBlockRes.json()) as {
      ok: boolean;
      record: { status: string; corrected_label?: unknown; notes?: string };
      calibration: { promotedCommands: string[] };
    };
    expect(confirmBlockJson.record.status).toBe("approved");
    expect(confirmBlockJson.record.corrected_label).toBe(false);
    expect(confirmBlockJson.record.notes ?? "").not.toContain("implicit:allow_once");
    expect(confirmBlockJson.calibration.promotedCommands).toEqual([]);

    const allowTrace = await guardCommand({
      command: "git status",
      cwd: repoDir,
      traceFilePath,
      budgetFilePath,
      system1Config: { disableSavedConfig: true },
    });
    expect(allowTrace.verdict).toBe("allow");
    const overrideAllowRes = await fetch(`${server.url}/api/tucana/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        traceId: allowTrace.traceId,
        status: "overridden",
        cwd: repoDir,
      }),
    });
    expect(overrideAllowRes.status).toBe(200);
    const overrideAllowJson = (await overrideAllowRes.json()) as {
      ok: boolean;
      record: { status: string; corrected_label?: unknown; notes?: string };
    };
    expect(overrideAllowJson.record.status).toBe("overridden");
    expect(overrideAllowJson.record.corrected_label).toBe(false);
    expect(overrideAllowJson.record.notes).toContain("implicit:deny");

    // 8. apply-thresholds rejects <50 samples with 400, then succeeds with >=50 clean samples
    const applyReject = await fetch(`${server.url}/api/tucana/policy/apply-thresholds`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cwd: repoDir }),
    });
    expect(applyReject.status).toBe(400);
    const applyRejectJson = (await applyReject.json()) as {
      ok: boolean;
      gate: { noulSamples: number; minRequired: number };
    };
    expect(applyRejectJson.ok).toBe(false);
    expect(applyRejectJson.gate.noulSamples).toBeLessThan(50);

    // Seed 50 clean Noul traces + feedback with ECE <= 0.04 and 0 FP (using separate home for clean calibration)
    const cleanHome = NodePath.join(tmpDir, ".tucana-clean");
    const cleanServer = await startStandaloneWebServer({
      port: 0,
      host: "127.0.0.1",
      tucanaHome: cleanHome,
      pathEnv: "",
      systemBinDirs: [],
      antigravityAppPaths: [],
      probeLocalRuntimesImpl: async () => ({
        checkedAt: "2026-12-23T00:00:00.000Z",
        runtimes: [],
        xaiConfigured: false,
      }),
    });
    cleanups.push(cleanServer.close);

    const cleanTracePath = NodePath.join(cleanHome, "traces", "decision-trace.jsonl");
    const cleanFbPath = NodePath.join(cleanHome, "traces", "feedback.jsonl");
    await NodeFSP.mkdir(NodePath.dirname(cleanTracePath), { recursive: true });
    const traceLines: string[] = [];
    const fbLines: string[] = [];
    for (let i = 0; i < 50; i += 1) {
      const tid = `clean-noul-${String(i)}`;
      traceLines.push(
        JSON.stringify({
          schema_version: "0.1.0",
          trace_id: tid,
          timestamp: "2026-12-23T00:00:00.000Z",
          source: "tucana-code",
          model: "local-test",
          model_mode: "local",
          latency_ms: 1,
          cost_usd: 0,
          primitive: "noul",
          schema_name: "bash_command_safety",
          input_state: { command: `npm run check:${String(i)}`, cwd: repoDir },
          prediction: { value: true, probabilities: { safe: 0.98, unsafe: 0.02 }, confidence: 0.98 },
          human_feedback: null,
          metadata: { tags: ["system1", "allow"] },
        }),
      );
      fbLines.push(
        JSON.stringify({
          schema_version: "0.1.0",
          trace_id: tid,
          status: "approved",
          reviewed_at: "2026-12-23T00:01:00.000Z",
        }),
      );
    }
    await NodeFSP.writeFile(cleanTracePath, traceLines.join("\n") + "\n", "utf8");
    await NodeFSP.writeFile(cleanFbPath, fbLines.join("\n") + "\n", "utf8");

    const calRes = await fetch(`${cleanServer.url}/api/tucana/policy/calibrate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cwd: repoDir }),
    });
    expect(calRes.status).toBe(200);
    const calJson = (await calRes.json()) as {
      ok: boolean;
      policyStatus: {
        effective: { autoAllowMin: number };
        pendingThresholdSuggestion: { suggestedAutoAllowMin: number } | null;
      };
    };
    expect(calJson.ok).toBe(true);
    expect(calJson.policyStatus.effective.autoAllowMin).toBe(0.95);
    expect(calJson.policyStatus.pendingThresholdSuggestion).not.toBeNull();
    expect(calJson.policyStatus.pendingThresholdSuggestion?.suggestedAutoAllowMin).toBeLessThan(0.95);

    const applyAccept = await fetch(`${cleanServer.url}/api/tucana/policy/apply-thresholds`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cwd: repoDir }),
    });
    expect(applyAccept.status).toBe(200);
    const applyAcceptJson = (await applyAccept.json()) as {
      ok: boolean;
      applied: { ok: true; thresholds: { auto_allow_min: number } };
      policyStatus: {
        effective: { autoAllowMin: number };
        pendingThresholdSuggestion: null;
      };
    };
    expect(applyAcceptJson.ok).toBe(true);
    expect(applyAcceptJson.applied.thresholds.auto_allow_min).toBeLessThan(0.95);
    expect(applyAcceptJson.policyStatus.effective.autoAllowMin).toBe(
      applyAcceptJson.applied.thresholds.auto_allow_min,
    );
    expect(applyAcceptJson.policyStatus.pendingThresholdSuggestion).toBeNull();
  });

  it("renders Learned Rules & Safety Ratchet card, 1-click Undo/Rollback/Apply controls, and zero em-dashes in EN/ES VM", async () => {
    const html = renderStandaloneControlTowerHtml();
    expect(html).not.toContain("\u2014");
    expect(html).toContain("Learned Rules &amp; Safety Ratchet");
    expect(html).toContain("Reglas Aprendidas y Trinquete");
    expect(html).toContain('id="policy-ratchet-card"');
    expect(html).toContain('id="policy-rollback-btn"');
    expect(html).toContain('id="policy-apply-thresholds-btn"');

    const scriptMatch = /<script>([\s\S]*?)<\/script>/u.exec(html);
    expect(scriptMatch?.[1]).toBeTruthy();
    const scriptBody = scriptMatch![1]!;
    expect(() => new NodeVM.Script(scriptBody)).not.toThrow();

    class PolicyMockEl {
      tagName: string;
      id = "";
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
      children: PolicyMockEl[] = [];
      options: PolicyMockEl[] = [];
      listeners: Record<string, Array<(event?: unknown) => void>> = {};
      private classes = new Set<string>();

      constructor(tagName: string, id = "") {
        this.tagName = tagName.toUpperCase();
        this.id = id;
      }

      get className(): string {
        return Array.from(this.classes).join(" ");
      }

      set className(val: string) {
        this.classes = new Set(val.split(/\s+/).filter(Boolean));
      }

      get innerHTML(): string {
        return "";
      }

      set innerHTML(val: string) {
        if (val === "") this.children = [];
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
      }

      appendChild(child: PolicyMockEl): PolicyMockEl {
        this.children.push(child);
        if (this.tagName === "SELECT" && child.tagName === "OPTION") {
          this.options.push(child);
        }
        return child;
      }

      append(...nodes: Array<PolicyMockEl | string>): void {
        for (const node of nodes) {
          if (typeof node === "string") this.textContent += node;
          else this.appendChild(node);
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

    const elementsById = new Map<string, PolicyMockEl>();
    const getById = (id: string): PolicyMockEl => {
      let el = elementsById.get(id);
      if (!el) {
        el = new PolicyMockEl(id === "currency-select" ? "select" : "div", id);
        elementsById.set(id, el);
      }
      return el;
    };
    getById("policy-rollback-btn").classList.add("hidden");
    getById("policy-relax-bar").classList.add("hidden");

    const fetchCalls: Array<{ url: string; body?: Record<string, unknown> }> = [];
    const samplePolicy = {
      calibrationMode: "auto",
      effective: { autoAllowMin: 0.95, autoBlockMax: 0.25 },
      snapshots: [{ id: "snap-1", createdAt: "2026-12-23T00:00:00.000Z" }],
      pendingThresholdSuggestion: {
        reviewedCount: 52,
        ece: 0.02,
        currentAutoAllowMin: 0.95,
        suggestedAutoAllowMin: 0.92,
      },
      rules: [
        {
          id: "policy.exact.npm_run_deploy.1234abcd",
          command: "npm run deploy:staging",
          action: "allow",
          approved: true,
          scope: "repo",
          expiresAt: "2027-01-22T00:00:00.000Z",
          expired: false,
          undone: false,
          vetoed: false,
        },
      ],
    };

    const storage = new Map<string, string>([["tucana_language", "en"]]);
    const sandbox = {
      document: {
        documentElement: { dataset: {} as Record<string, string>, lang: "en" },
        visibilityState: "visible",
        getElementById: getById,
        createElement: (tag: string) => new PolicyMockEl(tag),
        querySelector: () => null,
        querySelectorAll: () => [],
      },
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
      fetch: async (url: string, init?: { body?: string }) => {
        const body = init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
        fetchCalls.push({ url, ...(body ? { body } : {}) });
        const minimalTelemetry = {
          traces: { total: 0, autoApproved: 0, blocked: 0, escalated: 0, killSwitchStops: 0 },
          promptCache: { evaluations: 0, hits: 0, misses: 0, hitRate: 0, cachedTokensTotal: 0, uncachedTokensTotal: 0, source: "none" },
          diffCompaction: { evaluations: 0, compactionsTriggered: 0, tokensSavedEstimate: 0 },
          loopBreaker: { evaluations: 0, reorientations: 0, halts: 0, loopsCaught: 0 },
          router: { total: 0, local: 0, economy: 0, frontier: 0, singleAgentCount: 0, orchestratorWorkerCount: 0 },
          verifiers: { total: 0, passed: 0, failed: 0, skippedMissingTool: 0, blockedSystem0: 0 },
          system1: { evaluations: 0, fallbacks: 0, failSafeOverrides: 0 },
          sandbox: { evaluations: 0, sandboxedRuns: 0, blockedRuns: 0 },
          feedback: { total: 1, approved: 1, overridden: 0, correctedLabel: 0 },
          feedbackByTraceId: {},
          subscriptionShowcase: { antigravityChecks: 0, loopsCaught: 0 },
          recentTraces: [],
        };
        if (url === "/api/tucana/telemetry") {
          return { ok: true, status: 200, json: async () => minimalTelemetry };
        }
        if (url === "/api/tucana/feedback") {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              promotedRule: { id: "policy.exact.npm_run_deploy.1234abcd", command: "npm run deploy:staging" },
              policyStatus: samplePolicy,
              telemetry: minimalTelemetry,
            }),
          };
        }
        if (url === "/api/tucana/policy/undo") {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              undone: { ok: true, undoneRule: { command: "npm run deploy:staging" } },
              policyStatus: { ...samplePolicy, rules: [] },
            }),
          };
        }
        if (url === "/api/tucana/policy/rollback") {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              rollback: { ok: true, snapshotId: "snap-1" },
              policyStatus: samplePolicy,
            }),
          };
        }
        if (url === "/api/tucana/policy/apply-thresholds") {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              applied: { ok: true, thresholds: { auto_allow_min: 0.92, auto_block_max: 0.25 } },
              policyStatus: {
                ...samplePolicy,
                effective: { autoAllowMin: 0.92, autoBlockMax: 0.25 },
                pendingThresholdSuggestion: null,
              },
            }),
          };
        }
        return { ok: true, status: 200, json: async () => ({}) };
      },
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
      __ctPolicyTest: undefined as
        | {
            renderPolicyStatus: (p: unknown) => void;
            submitTraceFeedback: (id: string, status: string, extra?: unknown) => Promise<void>;
            applyLanguage: (lang: string) => void;
          }
        | undefined,
    };

    NodeVM.runInNewContext(
      `${scriptBody}\nglobalThis.__ctPolicyTest = { renderPolicyStatus, submitTraceFeedback, applyLanguage };`,
      sandbox,
    );
    const api = sandbox.__ctPolicyTest!;

    api.renderPolicyStatus(samplePolicy);
    expect(getById("policy-mode-badge").textContent).toBe("Asymmetric Ratchet");
    expect(getById("policy-thresholds-badge").textContent).toBe("allow >= 0.95 · block <= 0.25");
    expect(getById("policy-rollback-btn").classList.contains("hidden")).toBe(false);
    expect(getById("policy-rollback-btn").textContent).toBe("Rollback");
    expect(getById("policy-relax-bar").classList.contains("hidden")).toBe(false);
    expect(getById("policy-apply-thresholds-btn").textContent).toBe("Apply");
    expect(getById("policy-rules-list").children.length).toBe(1);
    const ruleRow = getById("policy-rules-list").children[0]!;
    expect(ruleRow.dataset.ruleCommand).toBe("npm run deploy:staging");
    const rowUndoBtn = ruleRow.children[1]!;
    expect(rowUndoBtn.textContent).toBe("Undo");

    // Spanish parity
    api.applyLanguage("es");
    expect(getById("policy-title").textContent).toBe("Reglas Aprendidas y Trinquete");
    expect(getById("policy-mode-badge").textContent).toBe("Trinquete Asimétrico");
    expect(getById("policy-rollback-btn").textContent).toBe("Revertir");
    expect(getById("policy-apply-thresholds-btn").textContent).toBe("Aplicar");
    expect(getById("policy-rules-list").children[0]!.children[1]!.textContent).toBe("Deshacer");

    // Shadow mode + no snapshots + no suggestion
    api.applyLanguage("en");
    api.renderPolicyStatus({
      calibrationMode: "shadow",
      effective: { autoAllowMin: 0.95, autoBlockMax: 0.25 },
      snapshots: [],
      pendingThresholdSuggestion: null,
      shadow: { exists: true, candidateCount: 2 },
      rules: [],
    });
    expect(getById("policy-mode-badge").textContent).toBe("Shadow");
    expect(getById("policy-rollback-btn").classList.contains("hidden")).toBe(true);
    expect(getById("policy-relax-bar").classList.contains("hidden")).toBe(true);
    expect(getById("policy-shadow-note").classList.contains("hidden")).toBe(false);

    // submitTraceFeedback with promotedRule surfaces inline 1-click Undo button in #global-feedback
    await api.submitTraceFeedback("tr-1", "approved", {
      promoteExactRule: true,
      command: "npm run deploy:staging",
    });
    const findByIdInTree = (node: PolicyMockEl, targetId: string): PolicyMockEl | undefined => {
      if (node.id === targetId) return node;
      for (const ch of node.children) {
        const hit = findByIdInTree(ch, targetId);
        if (hit) return hit;
      }
      return undefined;
    };
    const inlineUndoBtn = findByIdInTree(getById("global-feedback"), "feedback-undo-btn");
    expect(inlineUndoBtn).toBeDefined();
    expect(inlineUndoBtn!.textContent).toBe("Undo");
    inlineUndoBtn!.click();
    await expect
      .poll(() => fetchCalls.some((c) => c.url === "/api/tucana/policy/undo"), { timeout: 1000 })
      .toBe(true);

    // Clicking Rollback and Apply Thresholds hit their respective POST endpoints
    api.renderPolicyStatus(samplePolicy);
    getById("policy-rollback-btn").click();
    await expect
      .poll(() => fetchCalls.some((c) => c.url === "/api/tucana/policy/rollback"), { timeout: 1000 })
      .toBe(true);
    getById("policy-apply-thresholds-btn").click();
    await expect
      .poll(() => fetchCalls.some((c) => c.url === "/api/tucana/policy/apply-thresholds"), {
        timeout: 1000,
      })
      .toBe(true);
  });
});
