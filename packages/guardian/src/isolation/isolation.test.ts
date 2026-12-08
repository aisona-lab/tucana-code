// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off globalConsole:off cryptoRandomUUID:off globalRandom:off -- Zero-Effect pure Node/TS module.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import { parseDecisionTraceLine } from "@tucana/jev-core";
import { afterEach, describe, expect, it } from "vite-plus/test";

import {
  buildBubblewrapArgs,
  buildSeatbeltProfile,
  detectHostSandbox,
  planSandboxExecution,
  prepareIsolatedWorkspace,
  runSandboxCli,
  runSandboxedCommand,
} from "./index.ts";

const execFileAsync = NodeUtil.promisify(NodeChildProcess.execFile);
const tempDirs: string[] = [];

async function makeTempDir(prefix = "tucana-isolation-test-"): Promise<string> {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  process.exitCode = undefined;
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await NodeFSP.rm(dir, { recursive: true, force: true });
    }
  }
});

describe("OS Sandbox detection & backend profile builders", () => {
  it("detects macOS Seatbelt (sandbox-exec) and Linux bubblewrap (bwrap) and reports none when absent", async () => {
    const dir = await makeTempDir();
    const binDir = NodePath.join(dir, "bin");
    await NodeFSP.mkdir(binDir, { recursive: true });

    const fakeSandboxExec = NodePath.join(binDir, "sandbox-exec");
    const fakeBwrap = NodePath.join(binDir, "bwrap");
    await NodeFSP.writeFile(fakeSandboxExec, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    await NodeFSP.writeFile(fakeBwrap, "#!/bin/sh\nexit 0\n", { mode: 0o755 });

    const macDetected = await detectHostSandbox({ platform: "darwin", pathEnv: binDir });
    expect(macDetected.backend).toBe("seatbelt");
    expect(macDetected.available).toBe(true);
    expect(macDetected.binaryPath).toBe(fakeSandboxExec);

    const linuxDetected = await detectHostSandbox({ platform: "linux", pathEnv: binDir });
    expect(linuxDetected.backend).toBe("bubblewrap");
    expect(linuxDetected.available).toBe(true);
    expect(linuxDetected.binaryPath).toBe(fakeBwrap);

    const missingLinux = await detectHostSandbox({ platform: "linux", pathEnv: "" });
    expect(missingLinux.backend).toBe("none");
    expect(missingLinux.available).toBe(false);
    expect(missingLinux.binaryPath).toBeNull();

    const winDetected = await detectHostSandbox({ platform: "win32", pathEnv: binDir });
    expect(winDetected.backend).toBe("none");
    expect(winDetected.available).toBe(false);
  });

  it("builds strict Seatbelt SBPL restricting writes and denying sensitive dirs and network by default", () => {
    const profile = buildSeatbeltProfile({
      workspaceDir: "/tmp/tucana-ws",
      tempDir: "/tmp/tucana-tmp",
      homeDir: "/Users/alice",
    });

    expect(profile).toContain("(version 1)");
    expect(profile).toContain("(deny default)");
    expect(profile).toContain('(import "bsd.sb")');
    expect(profile).toContain('(subpath "/tmp/tucana-ws")');
    expect(profile).toContain('(subpath "/tmp/tucana-tmp")');
    expect(profile).toContain("(deny file-read* file-write*");
    expect(profile).toContain('(subpath "/Users/alice/.ssh")');
    expect(profile).toContain('(subpath "/Users/alice/.aws")');
    expect(profile).toContain('(subpath "/Users/alice/.gnupg")');
    expect(profile).toContain('(subpath "/Users/alice/.config/gcloud")');
    expect(profile).toContain("(deny network*)");
    expect(profile).toContain("(deny network-outbound)");
    expect(profile).not.toContain("(allow network-outbound)");

    const netProfile = buildSeatbeltProfile({
      workspaceDir: "/tmp/tucana-ws",
      allowNetwork: true,
    });
    expect(netProfile).toContain("(allow network-outbound)");
    expect(netProfile).not.toContain("(deny network*)");
  });

  it("builds bubblewrap args with --unshare-all, ro-binds, tmpfs before workspace bind, and gated --share-net", () => {
    const args = buildBubblewrapArgs({
      workspaceDir: "/tmp/tucana-ws",
      command: "echo hello",
    });

    expect(args[0]).toBe("--unshare-all");
    expect(args).not.toContain("--share-net");
    expect(args).toContain("--ro-bind");
    expect(args).toContain("--tmpfs");
    expect(args).toContain("--proc");
    expect(args).toContain("--dev");
    expect(args).toContain("--die-with-parent");
    expect(args).toContain("--chdir");

    const tmpfsIdx = args.indexOf("--tmpfs");
    const bindIdx = args.indexOf("--bind");
    expect(tmpfsIdx).toBeGreaterThan(-1);
    expect(bindIdx).toBeGreaterThan(tmpfsIdx);
    expect(args[bindIdx + 1]).toBe(NodePath.resolve("/tmp/tucana-ws"));
    expect(args[bindIdx + 2]).toBe(NodePath.resolve("/tmp/tucana-ws"));

    const netArgs = buildBubblewrapArgs({
      workspaceDir: "/tmp/tucana-ws",
      allowNetwork: true,
    });
    expect(netArgs).toContain("--share-net");
  });
});

describe("Isolated workspace lifecycle", () => {
  it("creates temp workspace and supports idempotent cleanup", async () => {
    const parent = await makeTempDir();
    const ws = await prepareIsolatedWorkspace({
      taskId: "task/01",
      baseDir: parent,
      useGitWorktree: false,
    });

    expect(ws.mode).toBe("temp_dir");
    const stat = await NodeFSP.stat(ws.workspaceDir);
    expect(stat.isDirectory()).toBe(true);

    await ws.cleanup();
    await expect(NodeFSP.stat(ws.workspaceDir)).rejects.toThrow();
    // Second cleanup call must be strictly idempotent
    await expect(ws.cleanup()).resolves.toBeUndefined();
  });

  it("creates detached git worktree when useGitWorktree=true inside a git repo and cleans it up", async () => {
    const repoDir = await makeTempDir("tucana-git-repo-");
    const worktreeBase = await makeTempDir("tucana-wt-base-");

    await execFileAsync("git", ["init"], { cwd: repoDir });
    await execFileAsync("git", ["config", "user.email", "test@tucana.local"], { cwd: repoDir });
    await execFileAsync("git", ["config", "user.name", "Tucana Test"], { cwd: repoDir });
    await NodeFSP.writeFile(NodePath.join(repoDir, "README.md"), "# test\n", "utf8");
    await execFileAsync("git", ["add", "README.md"], { cwd: repoDir });
    await execFileAsync("git", ["commit", "-m", "initial"], { cwd: repoDir });

    const ws = await prepareIsolatedWorkspace({
      taskId: "wt-task",
      baseDir: worktreeBase,
      repoDir,
      useGitWorktree: true,
    });

    expect(ws.mode).toBe("git_worktree");
    expect(await NodeFSP.readFile(NodePath.join(ws.workspaceDir, "README.md"), "utf8")).toBe(
      "# test\n",
    );

    await ws.cleanup();
    await ws.cleanup();
    await expect(NodeFSP.stat(ws.workspaceDir)).rejects.toThrow();
  });
});

describe("System 0 gated sandbox planner, fail-safe enforce mode, and trace logging", () => {
  it("always blocks System 0 hard-block commands even when OS sandbox is available", async () => {
    const dir = await makeTempDir();
    const traceFilePath = NodePath.join(dir, "decision-trace.jsonl");

    const res = await runSandboxedCommand({
      command: "rm -rf /",
      workspaceDir: dir,
      mode: "enforce",
      traceFilePath,
      detectSandbox: () => ({
        platform: "linux",
        backend: "bubblewrap",
        available: true,
        binaryPath: "/usr/bin/bwrap",
        reason: "mocked",
      }),
    });

    expect(res.blocked).toBe(true);
    expect(res.executed).toBe(false);
    expect(res.system0.verdict).toBe("block");

    const lines = (await NodeFSP.readFile(traceFilePath, "utf8")).trim().split("\n");
    expect(lines).toHaveLength(1);
    const trace = parseDecisionTraceLine(lines[0]!);
    expect(trace.schema_version).toBe("0.1.0");
    expect(trace.primitive).toBe("noul");
    expect(trace.schema_name).toBe("sandbox_execution");
    expect(trace.prediction.value).toBe(false);
    expect(trace.human_feedback).toBeNull();
  });

  it("refuses unsandboxed execution in mode=enforce when backend is unavailable", async () => {
    const dir = await makeTempDir();
    const markerFile = NodePath.join(dir, "should-not-exist.txt");

    const plan = await planSandboxExecution({
      command: `touch ${markerFile}`,
      workspaceDir: dir,
      mode: "enforce",
      detectSandbox: () => ({
        platform: "linux",
        backend: "none",
        available: false,
        binaryPath: null,
        reason: "bwrap not installed",
      }),
    });
    expect(plan.blocked).toBe(true);
    expect(plan.allowed).toBe(false);
    expect(plan.executable).toBeNull();

    const run = await runSandboxedCommand({
      command: `touch ${markerFile}`,
      workspaceDir: dir,
      mode: "enforce",
      detectSandbox: () => ({
        platform: "linux",
        backend: "none",
        available: false,
        binaryPath: null,
        reason: "bwrap not installed",
      }),
    });
    expect(run.blocked).toBe(true);
    expect(run.executed).toBe(false);
    await expect(NodeFSP.stat(markerFile)).rejects.toThrow();
  });

  it("runs best-effort when backend unavailable and executes sandboxed wrapper when available", async () => {
    const dir = await makeTempDir();
    const traceFilePath = NodePath.join(dir, "traces.jsonl");

    const bestEffort = await runSandboxedCommand({
      command: "printf 'best-effort-ok'",
      workspaceDir: dir,
      mode: "best-effort",
      traceFilePath,
      detectSandbox: () => ({
        platform: "linux",
        backend: "none",
        available: false,
        binaryPath: null,
        reason: "missing bwrap",
      }),
    });
    expect(bestEffort.blocked).toBe(false);
    expect(bestEffort.executed).toBe(true);
    expect(bestEffort.sandboxed).toBe(false);
    expect(bestEffort.exitCode).toBe(0);
    expect(bestEffort.stdout).toBe("best-effort-ok");

    // Create a harmless executable shim script acting as fake bwrap that executes args after `--`
    const shimPath = NodePath.join(dir, "fake-bwrap.sh");
    await NodeFSP.writeFile(
      shimPath,
      [
        "#!/bin/sh",
        'while [ "$#" -gt 0 ]; do',
        '  if [ "$1" = "--" ]; then shift; break; fi',
        "  shift",
        "done",
        'exec "$@"',
        "",
      ].join("\n"),
      { mode: 0o755 },
    );

    const sandboxedRun = await runSandboxedCommand({
      command: "printf 'sandboxed-ok'",
      workspaceDir: dir,
      mode: "enforce",
      traceFilePath,
      detectSandbox: () => ({
        platform: "linux",
        backend: "bubblewrap",
        available: true,
        binaryPath: shimPath,
        reason: "test bwrap shim",
      }),
    });
    expect(sandboxedRun.blocked).toBe(false);
    expect(sandboxedRun.executed).toBe(true);
    expect(sandboxedRun.sandboxed).toBe(true);
    expect(sandboxedRun.exitCode).toBe(0);
    expect(sandboxedRun.stdout).toBe("sandboxed-ok");
    expect(sandboxedRun.traceRecord.prediction.value).toBe(true);
  });

  it("handles sandbox status and plan CLI commands", async () => {
    let stdout = "";
    const origOut = process.stdout.write.bind(process.stdout);
    const isTapLine = (text: string): boolean =>
      /^\s*(?:# |ok \d+|not ok \d+|1\.\.\d+|---|\.\.\.|duration_ms:|type:|location:|failureType:|error:|code:|name:|stack:)/u.test(
        text,
      );
    process.stdout.write = ((chunk: string | Uint8Array) => {
      const text = typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
      if (isTapLine(text)) {
        return origOut(chunk);
      }
      stdout += text;
      return true;
    }) as typeof process.stdout.write;

    try {
      await runSandboxCli("status", ["--json"]);
      const statusOut = JSON.parse(stdout) as { backend: string; platform: string };
      expect(typeof statusOut.backend).toBe("string");
      // oxlint-disable-next-line tucana/no-global-process-runtime -- Zero-Effect pure Node/TS module.
      expect(statusOut.platform).toBe(process.platform);

      stdout = "";
      await runSandboxCli("plan", ["--json", "--", "rm", "-rf", "/"]);
      expect(process.exitCode).toBe(2);
      const planOut = JSON.parse(stdout) as { blocked: boolean; system0: { verdict: string } };
      expect(planOut.blocked).toBe(true);
      expect(planOut.system0.verdict).toBe("block");
    } finally {
      process.stdout.write = origOut;
    }
  });
});
