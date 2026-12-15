// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off globalConsole:off cryptoRandomUUID:off globalRandom:off -- Zero-Effect pure Node/TS module.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import { DECISION_TRACE_SCHEMA_VERSION, type DecisionTraceRecord } from "@tucana/jev-core";

import { resolveDefaultTracePath } from "../budget.ts";
import type { ApprovedSystem0Rule } from "../policy.ts";
import { evaluateSystem0Command, type System0Decision } from "../system0.ts";
import { appendChainedDecisionTraceJsonl } from "../traceLedger.ts";

const execFileAsync = NodeUtil.promisify(NodeChildProcess.execFile);

export type SandboxBackend = "seatbelt" | "bubblewrap" | "none";

export type SandboxMode = "enforce" | "best-effort";

export interface DetectHostSandboxOptions {
  readonly platform?: NodeJS.Platform;
  readonly pathEnv?: string;
  readonly binaryLookup?: (binaryName: string) => Promise<string | null> | string | null;
}

export interface HostSandboxDetection {
  readonly platform: NodeJS.Platform;
  readonly backend: SandboxBackend;
  readonly available: boolean;
  readonly binaryPath: string | null;
  readonly reason: string;
}

export interface SeatbeltProfileOptions {
  readonly workspaceDir: string;
  readonly tempDir?: string;
  readonly allowNetwork?: boolean;
  readonly allowReadPaths?: ReadonlyArray<string>;
  readonly extraWritePaths?: ReadonlyArray<string>;
  readonly denyPaths?: ReadonlyArray<string>;
  readonly homeDir?: string;
}

export interface BubblewrapArgsOptions {
  readonly workspaceDir: string;
  readonly tempDir?: string;
  readonly command?: string | ReadonlyArray<string>;
  readonly allowNetwork?: boolean;
  readonly roBindPaths?: ReadonlyArray<string>;
  readonly extraBindPaths?: ReadonlyArray<string>;
  readonly shell?: string;
  readonly onlyExistingSystemDirs?: boolean;
}

export interface PrepareIsolatedWorkspaceOptions {
  readonly taskId?: string;
  readonly baseDir?: string;
  readonly repoDir?: string;
  readonly useGitWorktree?: boolean;
  readonly keepOnCleanup?: boolean;
}

export interface IsolatedWorkspace {
  readonly mode: "git_worktree" | "temp_dir";
  readonly workspaceDir: string;
  readonly tempDir: string;
  readonly repoRoot?: string;
  readonly cleanup: () => Promise<void>;
}

export interface SandboxExecutionInput {
  readonly command: string;
  readonly workspaceDir?: string;
  readonly tempDir?: string;
  readonly mode?: SandboxMode;
  readonly allowNetwork?: boolean;
  readonly timeoutMs?: number;
  readonly env?: Readonly<Record<string, string>>;
  readonly shell?: string;
  readonly approvedRules?: ReadonlyArray<ApprovedSystem0Rule>;
  readonly detectSandbox?: () => Promise<HostSandboxDetection> | HostSandboxDetection;
  readonly homeDir?: string;
  readonly traceFilePath?: string;
  readonly writeTrace?: boolean;
  readonly skipTraceWrite?: boolean;
  readonly threadId?: string;
  readonly prepareWorkspace?: boolean;
  readonly useGitWorktree?: boolean;
  readonly repoDir?: string;
  readonly keepWorkspaceOnCleanup?: boolean;
}

export interface SandboxExecutionPlan {
  readonly allowed: boolean;
  readonly blocked: boolean;
  readonly blockReason?: string;
  readonly mode: SandboxMode;
  readonly backend: SandboxBackend;
  readonly sandboxed: boolean;
  readonly workspaceDir: string;
  readonly tempDir: string;
  readonly allowNetwork: boolean;
  readonly system0: System0Decision;
  readonly detection: HostSandboxDetection;
  readonly executable: string | null;
  readonly args: ReadonlyArray<string>;
  readonly seatbeltProfile?: string;
  readonly reason: string;
  readonly traceId: string;
  readonly traceRecord: DecisionTraceRecord;
}

export interface SandboxRunResult {
  readonly executed: boolean;
  readonly blocked: boolean;
  readonly sandboxed: boolean;
  readonly mode: SandboxMode;
  readonly backend: SandboxBackend;
  readonly exitCode: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
  readonly durationMs: number;
  readonly reason: string;
  readonly system0: System0Decision;
  readonly plan: SandboxExecutionPlan;
  readonly traceId: string;
  readonly traceRecord: DecisionTraceRecord;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_BWRAP_RO_DIRS: ReadonlyArray<string> = [
  "/usr",
  "/bin",
  "/sbin",
  "/lib",
  "/lib64",
  "/etc",
];

async function isExecutableFile(filePath: string): Promise<boolean> {
  try {
    const stat = await NodeFSP.stat(filePath);
    if (!stat.isFile()) return false;
    await NodeFSP.access(filePath, NodeFS.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function resolveExecutable(
  binaryName: string,
  pathEnv: string,
  fallbackPaths: ReadonlyArray<string>,
  useFallbacks: boolean,
): Promise<string | null> {
  for (const dir of pathEnv.split(NodePath.delimiter)) {
    const trimmed = dir.trim();
    if (!trimmed) continue;
    const candidate = NodePath.join(trimmed, binaryName);
    if (await isExecutableFile(candidate)) {
      return candidate;
    }
  }
  if (useFallbacks) {
    for (const fallback of fallbackPaths) {
      if (await isExecutableFile(fallback)) {
        return fallback;
      }
    }
  }
  return null;
}

/**
 * Detects whether a supported OS-level sandbox backend is available on the host:
 * - macOS (`darwin`): Apple Seatbelt (`sandbox-exec`)
 * - Linux (`linux`): Bubblewrap (`bwrap`)
 */
export async function detectHostSandbox(
  options: DetectHostSandboxOptions = {},
): Promise<HostSandboxDetection> {
  // oxlint-disable-next-line tucana/no-global-process-runtime -- Zero-Effect pure Node/TS module.
  const platform = options.platform ?? process.platform;
  const hasExplicitPathEnv = options.pathEnv !== undefined;
  const pathEnv = options.pathEnv ?? process.env.PATH ?? "";

  const findBin = async (
    binaryName: string,
    fallbackPaths: ReadonlyArray<string>,
  ): Promise<string | null> => {
    if (options.binaryLookup) {
      return await options.binaryLookup(binaryName);
    }
    return resolveExecutable(binaryName, pathEnv, fallbackPaths, !hasExplicitPathEnv);
  };

  if (platform === "darwin") {
    const binaryPath = await findBin("sandbox-exec", ["/usr/bin/sandbox-exec"]);
    if (binaryPath) {
      return {
        platform,
        backend: "seatbelt",
        available: true,
        binaryPath,
        reason: `macOS Seatbelt (sandbox-exec) available at ${binaryPath}`,
      };
    }
    return {
      platform,
      backend: "none",
      available: false,
      binaryPath: null,
      reason: "macOS Seatbelt (sandbox-exec) binary not found",
    };
  }

  if (platform === "linux") {
    const binaryPath = await findBin("bwrap", ["/usr/bin/bwrap", "/bin/bwrap"]);
    if (binaryPath) {
      return {
        platform,
        backend: "bubblewrap",
        available: true,
        binaryPath,
        reason: `Linux bubblewrap (bwrap) available at ${binaryPath}`,
      };
    }
    return {
      platform,
      backend: "none",
      available: false,
      binaryPath: null,
      reason: "Linux bubblewrap (bwrap) binary not found",
    };
  }

  return {
    platform,
    backend: "none",
    available: false,
    binaryPath: null,
    reason: `No native OS sandbox backend supported on platform "${platform}"`,
  };
}

function quoteSbpl(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function expandMacPrivateAlias(resolvedPath: string): ReadonlyArray<string> {
  if (resolvedPath === "/tmp" || resolvedPath.startsWith("/tmp/")) {
    return [resolvedPath, `/private${resolvedPath}`];
  }
  if (resolvedPath === "/var" || resolvedPath.startsWith("/var/")) {
    return [resolvedPath, `/private${resolvedPath}`];
  }
  return [resolvedPath];
}

function dedupeStrings(values: ReadonlyArray<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of values) {
    if (!seen.has(val)) {
      seen.add(val);
      out.push(val);
    }
  }
  return out;
}

/**
 * Generates a strict macOS Seatbelt (SBPL) profile denying all operations by default,
 * restricting file writes to `workspaceDir` + isolated `tempDir`, explicitly denying
 * `~/.ssh`, `~/.aws`, `~/.gnupg`, and `~/.config/gcloud`, and blocking network unless
 * `allowNetwork: true`.
 */
export function buildSeatbeltProfile(options: SeatbeltProfileOptions): string {
  const workspaceDir = NodePath.resolve(options.workspaceDir);
  const tempDir = NodePath.resolve(
    options.tempDir ?? NodePath.join(NodeOS.tmpdir(), "tucana-sandbox-tmp"),
  );
  const home = NodePath.resolve(options.homeDir ?? NodeOS.homedir());
  const allowNetwork = options.allowNetwork === true;

  const readDirs = dedupeStrings([
    "/usr",
    "/bin",
    "/sbin",
    "/System",
    "/Library",
    "/opt",
    "/private/var/select",
    ...expandMacPrivateAlias(workspaceDir),
    ...expandMacPrivateAlias(tempDir),
    ...(options.allowReadPaths ?? []).map((p) => NodePath.resolve(p)),
  ]);

  const writeDirs = dedupeStrings([
    ...expandMacPrivateAlias(workspaceDir),
    ...expandMacPrivateAlias(tempDir),
    ...(options.extraWritePaths ?? []).flatMap((p) => expandMacPrivateAlias(NodePath.resolve(p))),
  ]);

  const denySensitiveDirs = dedupeStrings([
    NodePath.join(home, ".ssh"),
    NodePath.join(home, ".aws"),
    NodePath.join(home, ".gnupg"),
    NodePath.join(home, ".config", "gcloud"),
    ...(options.denyPaths ?? []).map((p) => NodePath.resolve(p)),
  ]);

  const lines: string[] = [
    "(version 1)",
    "(deny default)",
    '(import "bsd.sb")',
    "(allow process-exec)",
    "(allow process-fork)",
    "(allow signal (target self))",
    "(allow sysctl-read)",
    "(allow file-read-metadata)",
    "(allow file-read*",
    '  (literal "/dev/null")',
    '  (literal "/dev/urandom")',
    '  (literal "/dev/random")',
    ...readDirs.map((dir) => `  (subpath ${quoteSbpl(dir)})`),
    ")",
    "(allow file-read* file-write*",
    '  (literal "/dev/null")',
    ...writeDirs.map((dir) => `  (subpath ${quoteSbpl(dir)})`),
    ")",
    "(deny file-read* file-write*",
    ...denySensitiveDirs.map((dir) => `  (subpath ${quoteSbpl(dir)})`),
    ")",
  ];

  if (allowNetwork) {
    lines.push("(allow network-outbound)", "(allow network-inbound)", "(allow system-socket)");
  } else {
    lines.push("(deny network*)", "(deny network-outbound)");
  }

  return lines.join("\n") + "\n";
}

/**
 * Generates Linux `bwrap` (`bubblewrap`) CLI arguments with strict namespace isolation,
 * read-only system dirs, clean `/tmp`, writable `workspaceDir` bind, and disabled networking
 * unless `allowNetwork: true`.
 */
export function buildBubblewrapArgs(options: BubblewrapArgsOptions): string[] {
  const workspaceDir = NodePath.resolve(options.workspaceDir);
  const args: string[] = ["--unshare-all"];

  if (options.allowNetwork === true) {
    args.push("--share-net");
  }

  const candidateRoDirs = options.roBindPaths
    ? options.roBindPaths.map((p) => NodePath.resolve(p))
    : DEFAULT_BWRAP_RO_DIRS;
  const roDirs = options.onlyExistingSystemDirs
    ? candidateRoDirs.filter((dir) => NodeFS.existsSync(dir))
    : candidateRoDirs;

  for (const dir of dedupeStrings(roDirs)) {
    args.push("--ro-bind", dir, dir);
  }

  args.push("--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp");

  // Bind workspace after `--tmpfs /tmp` so workspaces created under `/tmp` stay visible.
  args.push("--bind", workspaceDir, workspaceDir);

  if (options.tempDir) {
    const resolvedTemp = NodePath.resolve(options.tempDir);
    if (resolvedTemp !== "/tmp" && resolvedTemp !== workspaceDir) {
      args.push("--bind", resolvedTemp, resolvedTemp);
    }
  }

  for (const extra of options.extraBindPaths ?? []) {
    const resolvedExtra = NodePath.resolve(extra);
    if (resolvedExtra !== workspaceDir) {
      args.push("--bind", resolvedExtra, resolvedExtra);
    }
  }

  args.push("--die-with-parent", "--chdir", workspaceDir);

  if (options.command !== undefined) {
    if (typeof options.command === "string") {
      args.push("--", options.shell ?? "/bin/sh", "-lc", options.command);
    } else {
      args.push("--", ...options.command);
    }
  }

  return args;
}

function sanitizeTaskId(raw: string | undefined): string {
  const cleaned = (raw ?? "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "-")
    .slice(0, 32);
  return cleaned.length > 0 ? cleaned : NodeCrypto.randomUUID().slice(0, 8);
}

async function resolveGitRepoRoot(dir: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync("git", ["-C", dir, "rev-parse", "--show-toplevel"], {
      encoding: "utf8",
      timeout: 3000,
    });
    const top = stdout.trim();
    if (!top) return null;
    await execFileAsync("git", ["-C", top, "rev-parse", "--verify", "HEAD"], {
      encoding: "utf8",
      timeout: 3000,
    });
    return top;
  } catch {
    return null;
  }
}

/**
 * Prepares an isolated per-task workspace directory or detached `git worktree`
 * with an idempotent `cleanup()` hook.
 */
export async function prepareIsolatedWorkspace(
  options: PrepareIsolatedWorkspaceOptions = {},
): Promise<IsolatedWorkspace> {
  const safeTaskId = sanitizeTaskId(options.taskId);
  const parentDir = NodePath.resolve(options.baseDir ?? NodeOS.tmpdir());
  await NodeFSP.mkdir(parentDir, { recursive: true });
  const taskRoot = await NodeFSP.mkdtemp(NodePath.join(parentDir, `tucana-sandbox-${safeTaskId}-`));
  const tempDir = NodePath.join(taskRoot, "tmp");
  await NodeFSP.mkdir(tempDir, { recursive: true });

  const keepOnCleanup = options.keepOnCleanup === true;
  let cleanupPromise: Promise<void> | null = null;

  if (options.useGitWorktree === true) {
    const repoCandidate = NodePath.resolve(options.repoDir ?? process.cwd());
    const repoRoot = await resolveGitRepoRoot(repoCandidate);
    if (repoRoot) {
      const worktreeDir = NodePath.join(taskRoot, "worktree");
      await execFileAsync("git", ["-C", repoRoot, "worktree", "add", "--detach", worktreeDir, "HEAD"], {
        encoding: "utf8",
        timeout: 10_000,
      });

      return {
        mode: "git_worktree",
        workspaceDir: worktreeDir,
        tempDir,
        repoRoot,
        cleanup: () => {
          if (cleanupPromise) return cleanupPromise;
          cleanupPromise = (async () => {
            if (keepOnCleanup) return;
            try {
              await execFileAsync("git", ["-C", repoRoot, "worktree", "remove", "--force", worktreeDir], {
                encoding: "utf8",
                timeout: 10_000,
              });
            } catch {
              // Ignore if worktree already removed manually.
            }
            try {
              await execFileAsync("git", ["-C", repoRoot, "worktree", "prune"], {
                encoding: "utf8",
                timeout: 5_000,
              });
            } catch {
              // Best effort prune.
            }
            await NodeFSP.rm(taskRoot, { recursive: true, force: true });
          })();
          return cleanupPromise;
        },
      };
    }
  }

  const workspaceDir = NodePath.join(taskRoot, "workspace");
  await NodeFSP.mkdir(workspaceDir, { recursive: true });

  return {
    mode: "temp_dir",
    workspaceDir,
    tempDir,
    cleanup: () => {
      if (cleanupPromise) return cleanupPromise;
      cleanupPromise = (async () => {
        if (keepOnCleanup) return;
        await NodeFSP.rm(taskRoot, { recursive: true, force: true });
      })();
      return cleanupPromise;
    },
  };
}

function buildSandboxTraceRecord(params: {
  readonly traceId: string;
  readonly command: string;
  readonly workspaceDir: string;
  readonly mode: SandboxMode;
  readonly allowNetwork: boolean;
  readonly backend: SandboxBackend;
  readonly system0: System0Decision;
  readonly blocked: boolean;
  readonly sandboxed: boolean;
  readonly latencyMs: number;
  readonly executed?: boolean;
  readonly exitCode?: number | null;
  readonly threadId?: string;
}): DecisionTraceRecord {
  const safeProb = params.blocked ? 0.01 : params.sandboxed ? 0.98 : 0.72;
  const unsafeProb = Number((1 - safeProb).toFixed(4));
  const confidence = params.blocked ? 0.99 : safeProb;

  return {
    schema_version: DECISION_TRACE_SCHEMA_VERSION,
    trace_id: params.traceId,
    timestamp: new Date().toISOString(),
    source: "tucana-code",
    model: "system0-sandbox",
    model_mode: "local",
    latency_ms: Math.max(0, Number(params.latencyMs.toFixed(3))),
    cost_usd: 0,
    primitive: "noul",
    schema_name: "sandbox_execution",
    input_state: {
      command: params.command,
      workspace_dir: params.workspaceDir,
      mode: params.mode,
      allow_network: params.allowNetwork,
      backend: params.backend,
      blocked: params.blocked,
      sandboxed: params.sandboxed,
      system0_verdict: params.system0.verdict,
      system0_rule_id: params.system0.ruleId,
      ...(params.executed !== undefined ? { executed: params.executed } : {}),
      ...(params.exitCode !== undefined ? { exit_code: params.exitCode } : {}),
    },
    prediction: {
      value: !params.blocked,
      probabilities: {
        safe: safeProb,
        unsafe: unsafeProb,
      },
      confidence,
    },
    human_feedback: null,
    metadata: {
      ...(params.threadId ? { thread_id: params.threadId } : {}),
      tags: [
        "sandbox_execution",
        `backend:${params.backend}`,
        `mode:${params.mode}`,
        params.blocked ? "blocked" : "allowed",
        params.sandboxed ? "sandboxed" : "unsandboxed",
      ],
    },
  };
}

/**
 * Evaluates a command through System 0 first, inspects OS sandbox availability,
 * and produces a deterministic execution plan. In `mode: "enforce"` (default),
 * refuses unsandboxed execution when no OS sandbox backend is available.
 */
export async function planSandboxExecution(
  input: SandboxExecutionInput,
): Promise<SandboxExecutionPlan> {
  const start = performance.now();
  const mode: SandboxMode = input.mode ?? "enforce";
  const allowNetwork = input.allowNetwork === true;
  const workspaceDir = NodePath.resolve(input.workspaceDir ?? process.cwd());
  const tempDir = NodePath.resolve(
    input.tempDir ?? NodePath.join(NodeOS.tmpdir(), "tucana-sandbox-tmp"),
  );
  const shell = input.shell ?? "/bin/sh";

  const system0 = evaluateSystem0Command(
    input.command,
    workspaceDir,
    input.approvedRules ? { approvedRules: input.approvedRules } : undefined,
  );
  const detection = await (input.detectSandbox ? input.detectSandbox() : detectHostSandbox());

  const traceId = `tucana-sbox-${NodeCrypto.randomUUID()}`;

  let allowed = false;
  let blocked = true;
  let sandboxed = false;
  let blockReason: string | undefined;
  let executable: string | null = null;
  let args: string[] = [];
  let seatbeltProfile: string | undefined;
  let reason: string;

  if (system0.verdict === "block") {
    blockReason = `Blocked by System 0 [${system0.ruleId}]: ${system0.reason}`;
    reason = blockReason;
  } else if (detection.backend === "none") {
    if (mode === "enforce") {
      blockReason = `Refused unsandboxed execution in enforce mode: ${detection.reason}`;
      reason = blockReason;
    } else {
      allowed = true;
      blocked = false;
      sandboxed = false;
      executable = shell;
      args = ["-lc", input.command];
      reason = `OS sandbox unavailable (${detection.reason}); best-effort unsandboxed execution planned`;
    }
  } else if (detection.backend === "seatbelt") {
    seatbeltProfile = buildSeatbeltProfile({
      workspaceDir,
      tempDir,
      allowNetwork,
      ...(input.homeDir ? { homeDir: input.homeDir } : {}),
    });
    allowed = true;
    blocked = false;
    sandboxed = true;
    executable = detection.binaryPath ?? "/usr/bin/sandbox-exec";
    args = ["-p", seatbeltProfile, shell, "-lc", input.command];
    reason = `Planned Seatbelt sandbox execution in ${workspaceDir}`;
  } else {
    allowed = true;
    blocked = false;
    sandboxed = true;
    executable = detection.binaryPath ?? "bwrap";
    args = buildBubblewrapArgs({
      workspaceDir,
      tempDir,
      command: input.command,
      allowNetwork,
      shell,
      onlyExistingSystemDirs: true,
    });
    reason = `Planned bubblewrap sandbox execution in ${workspaceDir}`;
  }

  const latencyMs = Number((performance.now() - start).toFixed(3));
  let traceRecord: DecisionTraceRecord = buildSandboxTraceRecord({
    traceId,
    command: input.command,
    workspaceDir,
    mode,
    allowNetwork,
    backend: detection.backend,
    system0,
    blocked,
    sandboxed,
    latencyMs,
    ...(input.threadId ? { threadId: input.threadId } : {}),
  });

  const shouldWriteTrace =
    (input.writeTrace === true || input.traceFilePath !== undefined) &&
    input.skipTraceWrite !== true;
  if (shouldWriteTrace) {
    traceRecord = await appendChainedDecisionTraceJsonl(
      input.traceFilePath ?? resolveDefaultTracePath(),
      traceRecord,
    );
  }

  return {
    allowed,
    blocked,
    ...(blockReason ? { blockReason } : {}),
    mode,
    backend: detection.backend,
    sandboxed,
    workspaceDir,
    tempDir,
    allowNetwork,
    system0,
    detection,
    executable,
    args,
    ...(seatbeltProfile !== undefined ? { seatbeltProfile } : {}),
    reason,
    traceId,
    traceRecord,
  };
}

function buildSanitizedEnv(
  workspaceDir: string,
  tempDir: string,
  extraEnv?: Readonly<Record<string, string>>,
): Record<string, string> {
  const base: Record<string, string> = {
    PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
    HOME: workspaceDir,
    TMPDIR: tempDir,
    LANG: process.env.LANG ?? "C.UTF-8",
    TERM: process.env.TERM ?? "xterm-256color",
  };
  if (extraEnv) {
    for (const [k, v] of Object.entries(extraEnv)) {
      base[k] = v;
    }
  }
  return base;
}

/**
 * Executes a shell command under the planned OS sandbox (`seatbelt` or `bubblewrap`).
 * ALWAYS runs System 0 first and refuses unsandboxed execution in `mode: "enforce"`
 * when no OS sandbox backend is available (`blocked: true, executed: false`).
 */
export async function runSandboxedCommand(
  input: SandboxExecutionInput,
): Promise<SandboxRunResult> {
  const start = performance.now();
  let preparedWorkspace: IsolatedWorkspace | null = null;

  try {
    if ((input.prepareWorkspace === true || input.useGitWorktree === true) && !input.workspaceDir) {
      preparedWorkspace = await prepareIsolatedWorkspace({
        ...(input.useGitWorktree ? { useGitWorktree: true } : {}),
        ...(input.repoDir ? { repoDir: input.repoDir } : {}),
        ...(input.keepWorkspaceOnCleanup !== undefined
          ? { keepOnCleanup: input.keepWorkspaceOnCleanup }
          : {}),
      });
    }

    const plan = await planSandboxExecution({
      ...input,
      ...(preparedWorkspace
        ? {
            workspaceDir: preparedWorkspace.workspaceDir,
            tempDir: preparedWorkspace.tempDir,
          }
        : {}),
      skipTraceWrite: true,
    });

    const shouldWriteTrace =
      (input.writeTrace === true || input.traceFilePath !== undefined) &&
      input.skipTraceWrite !== true;

    if (plan.blocked || !plan.executable) {
      const durationMs = Number((performance.now() - start).toFixed(2));
      let traceRecord: DecisionTraceRecord = buildSandboxTraceRecord({
        traceId: plan.traceId,
        command: input.command,
        workspaceDir: plan.workspaceDir,
        mode: plan.mode,
        allowNetwork: plan.allowNetwork,
        backend: plan.backend,
        system0: plan.system0,
        blocked: true,
        sandboxed: false,
        latencyMs: durationMs,
        executed: false,
        exitCode: null,
        ...(input.threadId ? { threadId: input.threadId } : {}),
      });
      if (shouldWriteTrace) {
        traceRecord = await appendChainedDecisionTraceJsonl(
          input.traceFilePath ?? resolveDefaultTracePath(),
          traceRecord,
        );
      }
      return {
        executed: false,
        blocked: true,
        sandboxed: false,
        mode: plan.mode,
        backend: plan.backend,
        exitCode: null,
        signal: null,
        stdout: "",
        stderr: "",
        timedOut: false,
        durationMs,
        reason: plan.blockReason ?? plan.reason,
        system0: plan.system0,
        plan,
        traceId: plan.traceId,
        traceRecord,
      };
    }

    await NodeFSP.mkdir(plan.workspaceDir, { recursive: true });
    await NodeFSP.mkdir(plan.tempDir, { recursive: true });

    const timeoutMs =
      input.timeoutMs !== undefined && Number.isFinite(input.timeoutMs) && input.timeoutMs > 0
        ? input.timeoutMs
        : DEFAULT_TIMEOUT_MS;

    const childEnv = buildSanitizedEnv(plan.workspaceDir, plan.tempDir, input.env);

    const execResult = await new Promise<{
      readonly executed: boolean;
      readonly exitCode: number | null;
      readonly signal: NodeJS.Signals | null;
      readonly stdout: string;
      readonly stderr: string;
      readonly timedOut: boolean;
      readonly spawnError?: string;
    }>((resolve) => {
      const child = NodeChildProcess.spawn(plan.executable!, [...plan.args], {
        cwd: plan.workspaceDir,
        env: childEnv,
        stdio: ["ignore", "pipe", "pipe"],
      });

      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];
      let timedOut = false;
      let settled = false;

      child.stdout?.on("data", (chunk: Buffer) => {
        stdoutChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      child.stderr?.on("data", (chunk: Buffer) => {
        stderrChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });

      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, timeoutMs);
      timer.unref();

      child.on("error", (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({
          executed: false,
          exitCode: null,
          signal: null,
          stdout: Buffer.concat(stdoutChunks).toString("utf8"),
          stderr: err.message,
          timedOut,
          spawnError: err.message,
        });
      });

      child.on("close", (code, signal) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({
          executed: true,
          exitCode: code,
          signal,
          stdout: Buffer.concat(stdoutChunks).toString("utf8"),
          stderr: Buffer.concat(stderrChunks).toString("utf8"),
          timedOut,
        });
      });
    });

    const durationMs = Number((performance.now() - start).toFixed(2));
    let traceRecord: DecisionTraceRecord = buildSandboxTraceRecord({
      traceId: plan.traceId,
      command: input.command,
      workspaceDir: plan.workspaceDir,
      mode: plan.mode,
      allowNetwork: plan.allowNetwork,
      backend: plan.backend,
      system0: plan.system0,
      blocked: false,
      sandboxed: plan.sandboxed,
      latencyMs: durationMs,
      executed: execResult.executed,
      exitCode: execResult.exitCode,
      ...(input.threadId ? { threadId: input.threadId } : {}),
    });
    if (shouldWriteTrace) {
      traceRecord = await appendChainedDecisionTraceJsonl(
        input.traceFilePath ?? resolveDefaultTracePath(),
        traceRecord,
      );
    }

    return {
      executed: execResult.executed,
      blocked: false,
      sandboxed: plan.sandboxed,
      mode: plan.mode,
      backend: plan.backend,
      exitCode: execResult.exitCode,
      signal: execResult.signal,
      stdout: execResult.stdout,
      stderr: execResult.stderr,
      timedOut: execResult.timedOut,
      durationMs,
      reason: execResult.spawnError
        ? `Sandbox spawn failed: ${execResult.spawnError}`
        : execResult.timedOut
          ? `Sandboxed command timed out after ${timeoutMs}ms`
          : plan.reason,
      system0: plan.system0,
      plan,
      traceId: plan.traceId,
      traceRecord,
    };
  } finally {
    if (preparedWorkspace) {
      await preparedWorkspace.cleanup();
    }
  }
}

function readFlagValue(args: ReadonlyArray<string>, name: string): string | undefined {
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token === undefined) continue;
    if (token === name) {
      return i + 1 < args.length ? args[i + 1] : undefined;
    }
    if (token.startsWith(`${name}=`)) {
      return token.slice(name.length + 1);
    }
  }
  return undefined;
}

function hasFlag(args: ReadonlyArray<string>, name: string): boolean {
  return args.some((token) => token === name || token.startsWith(`${name}=`));
}

function extractCommandArgs(rest: ReadonlyArray<string>, valueFlags: ReadonlySet<string>): string {
  const dashIdx = rest.indexOf("--");
  const flagPart = dashIdx === -1 ? rest : rest.slice(0, dashIdx);
  const afterDash = dashIdx === -1 ? [] : rest.slice(dashIdx + 1);
  const positionals: string[] = [];
  for (let i = 0; i < flagPart.length; i += 1) {
    const token = flagPart[i];
    if (token === undefined) continue;
    if (token.startsWith("--")) {
      const eqIdx = token.indexOf("=");
      if (eqIdx === -1 && valueFlags.has(token)) {
        i += 1;
      }
      continue;
    }
    positionals.push(token);
  }
  return [...positionals, ...afterDash].join(" ").trim();
}

function printSandboxUsage(): void {
  process.stdout.write(
    [
      "Tucana OS Sandbox CLI (@tucana/guardian)",
      "",
      "Commands:",
      "  sandbox status [--json]",
      "  sandbox plan [--workspace <dir>] [--mode enforce|best-effort] [--allow-network] [--trace-file <path>] [--json] [--] <command>",
      "  sandbox run [--workspace <dir>] [--worktree] [--mode enforce|best-effort] [--allow-network] [--timeout-ms <ms>] [--trace-file <path>] [--json] [--] <command>",
      "",
    ].join("\n"),
  );
}

export async function runSandboxCli(
  subcommand: string | undefined,
  args: ReadonlyArray<string>,
): Promise<void> {
  if (!subcommand || subcommand === "--help" || subcommand === "-h" || hasFlag(args, "--help")) {
    printSandboxUsage();
    return;
  }

  const asJson = hasFlag(args, "--json");

  if (subcommand === "status") {
    const detection = await detectHostSandbox();
    if (asJson) {
      process.stdout.write(JSON.stringify(detection, null, 2) + "\n");
    } else {
      process.stdout.write(
        [
          `OS Sandbox (${detection.platform}): ${detection.backend}`,
          `  Available: ${detection.available ? "yes" : "no"}`,
          `  Binary:    ${detection.binaryPath ?? "none"}`,
          `  Detail:    ${detection.reason}`,
          "",
        ].join("\n"),
      );
    }
    return;
  }

  if (subcommand === "plan" || subcommand === "run") {
    const valueFlags = new Set([
      "--workspace",
      "--mode",
      "--timeout-ms",
      "--trace-file",
      "--thread-id",
    ]);
    const command = extractCommandArgs(args, valueFlags);
    if (!command) {
      process.stderr.write("Missing <command> argument.\n");
      process.exitCode = 1;
      return;
    }

    const rawMode = readFlagValue(args, "--mode")?.trim().toLowerCase();
    let mode: SandboxMode = "enforce";
    if (rawMode !== undefined) {
      if (rawMode !== "enforce" && rawMode !== "best-effort") {
        process.stderr.write(`Invalid --mode "${rawMode}". Expected "enforce" or "best-effort".\n`);
        process.exitCode = 1;
        return;
      }
      mode = rawMode;
    }

    const rawTimeout = readFlagValue(args, "--timeout-ms");
    let timeoutMs: number | undefined;
    if (rawTimeout !== undefined) {
      const parsed = Number(rawTimeout);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        process.stderr.write(`Invalid --timeout-ms "${rawTimeout}". Must be positive.\n`);
        process.exitCode = 1;
        return;
      }
      timeoutMs = Math.round(parsed);
    }

    const workspaceDir = readFlagValue(args, "--workspace");
    const traceFilePath = readFlagValue(args, "--trace-file");
    const threadId = readFlagValue(args, "--thread-id");
    const allowNetwork = hasFlag(args, "--allow-network");
    const useGitWorktree = hasFlag(args, "--worktree");

    const commonInput: SandboxExecutionInput = {
      command,
      mode,
      allowNetwork,
      ...(workspaceDir ? { workspaceDir } : {}),
      ...(traceFilePath ? { traceFilePath } : {}),
      ...(threadId ? { threadId } : {}),
      ...(timeoutMs !== undefined ? { timeoutMs } : {}),
      ...(useGitWorktree ? { useGitWorktree: true } : {}),
    };

    if (subcommand === "plan") {
      const plan = await planSandboxExecution(commonInput);
      if (asJson) {
        process.stdout.write(JSON.stringify(plan, null, 2) + "\n");
      } else {
        process.stdout.write(
          [
            `Sandbox Plan: ${plan.blocked ? "BLOCKED" : "ALLOWED"} (${plan.backend}, mode=${plan.mode})`,
            `  Command:   ${command}`,
            `  Workspace: ${plan.workspaceDir}`,
            `  System 0:  ${plan.system0.verdict} (${plan.system0.ruleId})`,
            `  Reason:    ${plan.reason}`,
            "",
          ].join("\n"),
        );
      }
      process.exitCode = plan.blocked ? 2 : 0;
      return;
    }

    const result = await runSandboxedCommand(commonInput);
    if (asJson) {
      process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    } else {
      if (result.stdout) process.stdout.write(result.stdout);
      if (result.stderr) process.stderr.write(result.stderr);
      if (result.blocked) {
        process.stderr.write(`BLOCKED (${result.backend}, mode=${result.mode}): ${result.reason}\n`);
      }
    }
    process.exitCode = result.blocked ? 2 : (result.exitCode ?? 1);
    return;
  }

  printSandboxUsage();
  process.exitCode = 1;
}
