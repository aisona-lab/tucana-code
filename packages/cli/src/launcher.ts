// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off -- Zero-Effect pure Node/TS CLI package.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import { reconcileOrphanedAgentHooks } from "@tucana/guardian";

import { compareSemver } from "./releaseUpdater.ts";
import { DEFAULT_WEB_PORT, startStandaloneWebServer } from "./standaloneServer.ts";

export interface BrowserLaunchCommand {
  readonly command: string;
  readonly args: ReadonlyArray<string>;
}

export interface BrowserLaunchResult {
  readonly launched: boolean;
  readonly command: string;
  readonly args: ReadonlyArray<string>;
  readonly error?: string;
}

export interface ParsedLauncherOptions {
  readonly help: boolean;
  readonly port?: number;
  readonly host?: string;
  readonly url?: string;
  readonly baseDir?: string;
  readonly cwd?: string;
  readonly noBrowser: boolean;
  readonly standalone: boolean;
  readonly workspace: boolean;
  readonly unknownCommand?: string;
}

export interface ResolvedServerEntrypoint {
  readonly binPath: string;
  readonly hasStaticClient: boolean;
}

export function buildBrowserLaunchCommand(
  targetUrl: string,
  // oxlint-disable-next-line tucana/no-global-process-runtime -- Zero-Effect pure Node/TS CLI package.
  platform: NodeJS.Platform = NodeOS.platform(),
  env: NodeJS.ProcessEnv = process.env,
): BrowserLaunchCommand {
  const customBrowserCmd = env.TUCANA_BROWSER_CMD?.trim();
  if (customBrowserCmd) {
    return {
      command: customBrowserCmd,
      args: [targetUrl],
    };
  }

  if (platform === "darwin") {
    return {
      command: "open",
      args: [targetUrl],
    };
  }

  if (platform === "win32") {
    return {
      command: "cmd.exe",
      args: ["/c", "start", "", targetUrl],
    };
  }

  const isWslWithoutDisplay =
    platform === "linux" &&
    Boolean(env.WSL_DISTRO_NAME?.trim()) &&
    !env.DISPLAY?.trim() &&
    !env.WAYLAND_DISPLAY?.trim();
  if (isWslWithoutDisplay) {
    return {
      command: "cmd.exe",
      args: ["/c", "start", "", targetUrl],
    };
  }

  return {
    command: "xdg-open",
    args: [targetUrl],
  };
}

export async function openUrlInBrowser(
  targetUrl: string,
  options?: {
    readonly platform?: NodeJS.Platform;
    readonly env?: NodeJS.ProcessEnv;
  },
): Promise<BrowserLaunchResult> {
  // oxlint-disable-next-line tucana/no-global-process-runtime -- Zero-Effect pure Node/TS CLI package.
  const platform = options?.platform ?? NodeOS.platform();
  const env = options?.env ?? process.env;
  const launch = buildBrowserLaunchCommand(targetUrl, platform, env);

  return await new Promise<BrowserLaunchResult>((resolve) => {
    let settled = false;
    const child = NodeChildProcess.spawn(launch.command, [...launch.args], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env,
    });

    child.once("error", (error) => {
      if (settled) return;
      settled = true;
      resolve({
        launched: false,
        command: launch.command,
        args: launch.args,
        error: error.message,
      });
    });

    child.once("spawn", () => {
      if (settled) return;
      settled = true;
      child.unref();
      resolve({
        launched: true,
        command: launch.command,
        args: launch.args,
      });
    });
  });
}

function parsePortValue(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const num = Number.parseInt(trimmed, 10);
  return Number.isInteger(num) && num >= 1 && num <= 65_535 ? num : undefined;
}

function isTruthyEnv(value: string | undefined): boolean {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes";
}

export function parseLauncherArgs(
  argv: ReadonlyArray<string>,
  env: NodeJS.ProcessEnv = process.env,
): ParsedLauncherOptions {
  const args = argv[0] === "open" || argv[0] === "ui" ? argv.slice(1) : [...argv];
  let help = false;
  let port: number | undefined;
  let host: string | undefined;
  let url: string | undefined;
  let baseDir: string | undefined;
  let cwd: string | undefined;
  let noBrowser = isTruthyEnv(env.TUCANA_NO_BROWSER) || isTruthyEnv(env.T3CODE_NO_BROWSER);
  let standalone = isTruthyEnv(env.TUCANA_STANDALONE_UI);
  let workspace = isTruthyEnv(env.TUCANA_WORKSPACE_UI);
  let unknownCommand: string | undefined;

  for (let i = 0; i < args.length; i += 1) {
    const token = args[i]!;
    if (token === "--help" || token === "-h") {
      help = true;
      continue;
    }
    if (token === "--no-browser") {
      noBrowser = true;
      continue;
    }
    if (token === "--standalone") {
      standalone = true;
      workspace = false;
      continue;
    }
    if (token === "--workspace") {
      workspace = true;
      standalone = false;
      continue;
    }
    if (token === "--port" || token === "-p") {
      const value = args[i + 1];
      port = parsePortValue(value);
      if (port === undefined) {
        throw new Error(`Invalid port value for ${token}: ${String(value ?? "")}`);
      }
      i += 1;
      continue;
    }
    if (token.startsWith("--port=") || token.startsWith("-p=")) {
      const value = token.includes("--port=") ? token.slice("--port=".length) : token.slice(3);
      port = parsePortValue(value);
      if (port === undefined) {
        throw new Error(`Invalid port value: ${value}`);
      }
      continue;
    }
    if (token === "--host" && i + 1 < args.length) {
      host = args[i + 1]!.trim();
      i += 1;
      continue;
    }
    if (token.startsWith("--host=")) {
      host = token.slice("--host=".length).trim();
      continue;
    }
    if (token === "--url" && i + 1 < args.length) {
      url = args[i + 1]!.trim();
      i += 1;
      continue;
    }
    if (token.startsWith("--url=")) {
      url = token.slice("--url=".length).trim();
      continue;
    }
    if (token === "--base-dir" && i + 1 < args.length) {
      baseDir = args[i + 1]!.trim();
      i += 1;
      continue;
    }
    if (token.startsWith("--base-dir=")) {
      baseDir = token.slice("--base-dir=".length).trim();
      continue;
    }
    if (token === "--cwd" && i + 1 < args.length) {
      cwd = args[i + 1]!.trim();
      i += 1;
      continue;
    }
    if (token.startsWith("--cwd=")) {
      cwd = token.slice("--cwd=".length).trim();
      continue;
    }
    if (!token.startsWith("-") && unknownCommand === undefined) {
      unknownCommand = token;
    }
  }

  if (port === undefined) {
    port =
      parsePortValue(env.TUCANA_WEB_PORT) ??
      parsePortValue(env.TUCANA_PORT) ??
      parsePortValue(env.T3CODE_PORT) ??
      parsePortValue(env.PORT);
  }

  if (!url) {
    const envUrl = env.TUCANA_APP_URL?.trim() || env.TUCANA_WEB_URL?.trim();
    if (envUrl) url = envUrl;
  }

  return {
    help,
    ...(port !== undefined ? { port } : {}),
    ...(host ? { host } : {}),
    ...(url ? { url } : {}),
    ...(baseDir ? { baseDir } : {}),
    ...(cwd ? { cwd } : {}),
    noBrowser,
    standalone,
    workspace,
    ...(unknownCommand !== undefined ? { unknownCommand } : {}),
  };
}

function fileExists(filePath: string): boolean {
  try {
    return NodeFS.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function realDirOrNull(targetPath: string | undefined): string | null {
  if (!targetPath) return null;
  try {
    return NodePath.dirname(NodeFS.realpathSync(targetPath));
  } catch {
    return null;
  }
}

function checkRepoRootForServer(repoRoot: string): ResolvedServerEntrypoint | null {
  const binPath = NodePath.join(repoRoot, "apps", "server", "dist", "bin.mjs");
  if (!fileExists(binPath)) {
    return null;
  }
  const bundledClient = NodePath.join(repoRoot, "apps", "server", "dist", "client", "index.html");
  const webClient = NodePath.join(repoRoot, "apps", "web", "dist", "index.html");
  return {
    binPath,
    hasStaticClient: fileExists(bundledClient) || fileExists(webClient),
  };
}

export function resolveServerEntrypoint(options?: {
  readonly env?: NodeJS.ProcessEnv;
  readonly cwd?: string;
  readonly argv1?: string;
}): ResolvedServerEntrypoint | null {
  const env = options?.env ?? process.env;
  const envServerBin = env.TUCANA_SERVER_BIN?.trim();
  if (envServerBin && fileExists(envServerBin)) {
    const serverDistDir = NodePath.dirname(envServerBin);
    const repoCandidate = NodePath.resolve(serverDistDir, "../../..");
    const staticInClient = fileExists(NodePath.join(serverDistDir, "client", "index.html"));
    const staticInWeb = fileExists(
      NodePath.join(repoCandidate, "apps", "web", "dist", "index.html"),
    );
    return {
      binPath: envServerBin,
      hasStaticClient: staticInClient || staticInWeb,
    };
  }

  const startDirs = new Set<string>();
  const argv1Dir = realDirOrNull(options?.argv1 ?? process.argv[1]);
  if (argv1Dir) startDirs.add(argv1Dir);
  try {
    startDirs.add(NodePath.dirname(NodeURL.fileURLToPath(import.meta.url)));
  } catch {}
  startDirs.add(NodePath.resolve(options?.cwd ?? process.cwd()));

  for (const startDir of startDirs) {
    let cursor = startDir;
    for (let depth = 0; depth < 8; depth += 1) {
      const found = checkRepoRootForServer(cursor);
      if (found) {
        return found;
      }
      const parent = NodePath.dirname(cursor);
      if (parent === cursor) break;
      cursor = parent;
    }
  }

  try {
    const require = NodeModule.createRequire(import.meta.url);
    const pkgPath = require.resolve("@tucana/server/package.json");
    const serverDir = NodePath.dirname(pkgPath);
    const binPath = NodePath.join(serverDir, "dist", "bin.mjs");
    if (fileExists(binPath)) {
      const hasStaticClient = fileExists(NodePath.join(serverDir, "dist", "client", "index.html"));
      return { binPath, hasStaticClient };
    }
  } catch {
    // @tucana/server is not installed alongside standalone CLI package.
  }

  return null;
}

interface LiveRuntimeRecord {
  readonly pid: number;
  readonly port: number;
  readonly origin: string;
  readonly devUrl?: string;
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === "EPERM";
  }
}

function readLiveServerRecord(
  explicitBaseDir: string | undefined,
  env: NodeJS.ProcessEnv,
): LiveRuntimeRecord | null {
  const candidates: string[] = [];
  if (explicitBaseDir) {
    candidates.push(explicitBaseDir);
  } else {
    const envHome = env.T3CODE_HOME?.trim() || env.TUCANA_HOME?.trim();
    if (envHome) {
      candidates.push(envHome);
    }
    candidates.push(NodePath.join(NodeOS.homedir(), ".t3"));
  }

  for (const base of candidates) {
    for (const variant of ["userdata", "dev"] as const) {
      const statePath = NodePath.join(base, variant, "server-runtime.json");
      try {
        const raw = NodeFS.readFileSync(statePath, "utf8");
        const parsed = JSON.parse(raw) as Partial<LiveRuntimeRecord>;
        if (
          typeof parsed.pid === "number" &&
          typeof parsed.port === "number" &&
          typeof parsed.origin === "string" &&
          isPidAlive(parsed.pid)
        ) {
          return {
            pid: parsed.pid,
            port: parsed.port,
            origin: parsed.origin,
            ...(typeof parsed.devUrl === "string" ? { devUrl: parsed.devUrl } : {}),
          };
        }
      } catch {
        // Ignore absent or unreadable state files.
      }
    }
  }
  return null;
}

export interface StandaloneHealthInfo {
  readonly reachable: boolean;
  readonly mode?: string;
  readonly version?: string;
  readonly pid?: number;
}

export async function probeStandaloneHealth(baseUrl: string): Promise<StandaloneHealthInfo> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 900);
  try {
    const response = await fetch(new URL("/api/tucana/health", baseUrl), {
      signal: controller.signal,
    });
    if (!response.ok) {
      return { reachable: false };
    }
    const body = (await response.json()) as Record<string, unknown>;
    return {
      reachable: true,
      ...(typeof body.mode === "string" ? { mode: body.mode } : {}),
      ...(typeof body.version === "string" ? { version: body.version } : {}),
      ...(typeof body.pid === "number" && Number.isInteger(body.pid) ? { pid: body.pid } : {}),
    };
  } catch {
    return { reachable: false };
  } finally {
    clearTimeout(timeout);
  }
}

async function stopOlderStandaloneInstance(
  probeUrl: string,
  oldPid: number,
  options?: {
    readonly killImpl?: (pid: number, signal: NodeJS.Signals) => void;
    readonly isAliveImpl?: (pid: number) => boolean;
    readonly probeHealthImpl?: (url: string) => Promise<StandaloneHealthInfo>;
  },
): Promise<boolean> {
  const killFn = options?.killImpl ?? ((pid: number, signal: NodeJS.Signals) => process.kill(pid, signal));
  const aliveFn = options?.isAliveImpl ?? isPidAlive;
  const probeFn = options?.probeHealthImpl ?? probeStandaloneHealth;

  try {
    killFn(oldPid, "SIGTERM");
  } catch {
    return false;
  }

  const deadline = Date.now() + 1_500;
  while (Date.now() < deadline) {
    await new Promise<void>((resolve) => setTimeout(resolve, 100));
    const stillAlive = aliveFn(oldPid);
    const probe = await probeFn(probeUrl);
    if (!stillAlive && !probe.reachable) {
      return true;
    }
  }
  const finalProbe = await probeFn(probeUrl);
  return !finalProbe.reachable;
}

export async function resolveOrRestartExistingControlTower(options: {
  readonly probeUrl: string;
  readonly currentVersion?: string;
  readonly probeHealthImpl?: (url: string) => Promise<StandaloneHealthInfo>;
  readonly probeWebUrlImpl?: (url: string) => Promise<boolean>;
  readonly killImpl?: (pid: number, signal: NodeJS.Signals) => void;
  readonly isAliveImpl?: (pid: number) => boolean;
}): Promise<{ readonly action: "reuse" | "start_new"; readonly notice?: string }> {
  const probeHealthFn = options.probeHealthImpl ?? probeStandaloneHealth;
  const probeWebFn =
    options.probeWebUrlImpl ?? ((url: string) => probeTucanaWebUrl(url, { strictMarker: true }));

  const health = await probeHealthFn(options.probeUrl);
  if (health.reachable) {
    if (
      options.currentVersion &&
      health.mode === "standalone" &&
      typeof health.version === "string" &&
      compareSemver(options.currentVersion, health.version) > 0
    ) {
      if (typeof health.pid === "number" && health.pid > 0 && health.pid !== process.pid) {
        process.stdout.write(
          `Detected older Control Tower (v${health.version}) at ${options.probeUrl} while CLI is v${options.currentVersion}. Restarting...\n`,
        );
        const stopped = await stopOlderStandaloneInstance(options.probeUrl, health.pid, {
          ...(options.killImpl ? { killImpl: options.killImpl } : {}),
          ...(options.isAliveImpl ? { isAliveImpl: options.isAliveImpl } : {}),
          probeHealthImpl: probeHealthFn,
        });
        if (stopped) {
          return { action: "start_new" };
        }
        return {
          action: "reuse",
          notice: `Older Control Tower (pid ${String(health.pid)}) did not exit in time; opening existing instance at ${options.probeUrl}.\n`,
        };
      }
      return {
        action: "reuse",
        notice: `Detected older Control Tower (v${health.version}) at ${options.probeUrl}, but its PID was unavailable. Opening existing instance.\n`,
      };
    }

    if (options.currentVersion && health.mode === "standalone" && !health.version) {
      return {
        action: "reuse",
        notice: `Control Tower at ${options.probeUrl} is running a pre-0.3.2 build without version handshake. Restart it to run v${options.currentVersion}.\n`,
      };
    }

    return { action: "reuse" };
  }

  if (await probeWebFn(options.probeUrl)) {
    return { action: "reuse" };
  }

  return { action: "start_new" };
}

async function probeTucanaWebUrl(
  baseUrl: string,
  options?: { readonly strictMarker?: boolean },
): Promise<boolean> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 900);
  try {
    const envResponse = await fetch(new URL("/.well-known/t3/environment", baseUrl), {
      signal: controller.signal,
    }).catch(() => null);
    if (envResponse && envResponse.ok) {
      return true;
    }

    const healthResponse = await fetch(new URL("/api/tucana/health", baseUrl), {
      signal: controller.signal,
    }).catch(() => null);
    if (healthResponse && healthResponse.ok) {
      return true;
    }

    const rootResponse = await fetch(baseUrl, { signal: controller.signal });
    if (!rootResponse.ok) {
      return false;
    }
    if (!options?.strictMarker) {
      return true;
    }
    const text = await rootResponse.text();
    return text.includes("Tucana") || text.includes("t3code");
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

function buildServerForwardedArgs(parsed: ParsedLauncherOptions): string[] {
  const forwarded = ["open"];
  if (parsed.port !== undefined) {
    forwarded.push("--port", String(parsed.port));
  }
  if (parsed.host) {
    forwarded.push("--host", parsed.host);
  }
  if (parsed.baseDir) {
    forwarded.push("--base-dir", parsed.baseDir);
  }
  if (parsed.cwd) {
    forwarded.push("--cwd", parsed.cwd);
  }
  if (parsed.noBrowser) {
    forwarded.push("--no-browser");
  }
  return forwarded;
}

function runServerProcess(
  serverBinPath: string,
  forwardedArgs: ReadonlyArray<string>,
  env: NodeJS.ProcessEnv,
): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = NodeChildProcess.spawn(process.execPath, [serverBinPath, ...forwardedArgs], {
      stdio: "inherit",
      env,
    });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (signal) {
        process.exitCode = 1;
        resolve(1);
        return;
      }
      resolve(code ?? 0);
    });
  });
}

export function printLauncherHelp(): void {
  process.stdout.write(`Tucana Code Control Tower Launcher

Usage:
  tucana-code                         Start/reuse local Control Tower (http://127.0.0.1:5733) and open browser
  tucana-code open [options]          Same as running \`tucana-code\` with no arguments
  tucana-code ui [options]            Alias for \`tucana-code open\`

Options:
  -p, --port <port>                   Preferred port for local Control Tower UI (default: 5733)
      --host <host>                   Bind loopback address (default: 127.0.0.1)
      --url <url>                     Open an explicit running Tucana URL directly
      --no-browser                    Start/verify server without launching browser
      --workspace                     Launch legacy worktree server + apps/web UI instead of Control Tower
      --base-dir <path>               Base state directory for legacy --workspace mode
      --cwd <path>                    Initial workspace directory for legacy --workspace mode
  -h, --help                          Show this launcher help

Everyday CLI commands:
  tucana-code init | status | run -- <cmd> | pause | resume
  tucana-code guard|doctor|system1|hook|budget|trace
`);
}

export async function runTucanaLauncher(
  argv: ReadonlyArray<string>,
  options?: {
    readonly version?: string;
    readonly env?: NodeJS.ProcessEnv;
    readonly platform?: NodeJS.Platform;
  },
): Promise<void> {
  const env = options?.env ?? process.env;
  // oxlint-disable-next-line tucana/no-global-process-runtime -- Zero-Effect pure Node/TS CLI package.
  const platform = options?.platform ?? NodeOS.platform();
  let parsed: ParsedLauncherOptions;
  try {
    parsed = parseLauncherArgs(argv, env);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
    return;
  }

  if (parsed.help) {
    printLauncherHelp();
    return;
  }

  if (parsed.unknownCommand !== undefined) {
    process.stderr.write(
      `Unknown command "${parsed.unknownCommand}". Run \`tucana-code --help\` for available commands.\n`,
    );
    process.exitCode = 1;
    return;
  }

  const openOrPrint = async (targetUrl: string) => {
    process.stdout.write(`Tucana Code running at ${targetUrl}\n`);
    if (parsed.noBrowser) {
      return;
    }
    const launched = await openUrlInBrowser(targetUrl, { platform, env });
    if (!launched.launched) {
      process.stderr.write(
        `Could not auto-launch browser via "${launched.command}": ${launched.error ?? "unavailable"}. Open ${targetUrl} manually.\n`,
      );
    }
  };

  // 1. Explicit URL provided (--url / TUCANA_APP_URL / TUCANA_WEB_URL)
  if (parsed.url) {
    await openOrPrint(parsed.url);
    return;
  }

  // Reconcile stale orphaned Tucana hooks on startup before reusing or launching Control Tower.
  await reconcileOrphanedAgentHooks({
    env,
    platform,
    ...(env.HOME?.trim() ? { homeDir: env.HOME.trim() } : {}),
    ...(env.PATH !== undefined ? { pathEnv: env.PATH } : {}),
  }).catch(() => {});

  // 2. Opt-in legacy worktree server + apps/web UI only when --workspace (or TUCANA_WORKSPACE_UI=1) is set
  if (parsed.workspace) {
    const serverEntry = resolveServerEntrypoint({ env });
    const liveRuntime = readLiveServerRecord(parsed.baseDir, env);

    if (liveRuntime && (parsed.port === undefined || parsed.port === liveRuntime.port)) {
      if (serverEntry) {
        const code = await runServerProcess(
          serverEntry.binPath,
          buildServerForwardedArgs(parsed),
          env,
        );
        process.exitCode = code;
        return;
      }
      const runningUrl = liveRuntime.devUrl ?? liveRuntime.origin;
      if (await probeTucanaWebUrl(runningUrl, { strictMarker: false })) {
        await openOrPrint(runningUrl);
        return;
      }
    }

    if (serverEntry?.hasStaticClient) {
      const code = await runServerProcess(serverEntry.binPath, buildServerForwardedArgs(parsed), env);
      process.exitCode = code;
      return;
    }
  }

  // 3. Default (<50 ms): reuse or start the standalone Control Tower strictly on 127.0.0.1:5733
  const hostForProbe =
    parsed.host === "::1" || parsed.host === "[::1]" ? "[::1]" : parsed.host === "localhost" ? "localhost" : "127.0.0.1";
  const explicitProbeUrl =
    parsed.port !== undefined ? `http://${hostForProbe}:${String(parsed.port)}` : undefined;
  const defaultWebUrl = `http://${hostForProbe}:${String(DEFAULT_WEB_PORT)}`;

  const targetProbeUrl =
    explicitProbeUrl ?? (parsed.port === undefined ? defaultWebUrl : undefined);
  if (targetProbeUrl) {
    const decision = await resolveOrRestartExistingControlTower({
      probeUrl: targetProbeUrl,
      ...(options?.version ? { currentVersion: options.version } : {}),
    });
    if (decision.notice) {
      process.stderr.write(decision.notice);
    }
    if (decision.action === "reuse") {
      await openOrPrint(targetProbeUrl);
      return;
    }
  }

  // 4. Start standalone zero-dependency local Control Tower server (strictly 127.0.0.1, default port 5733)
  let server;
  try {
    server = await startStandaloneWebServer({
      ...(options?.version ? { version: options.version } : {}),
      ...(parsed.port !== undefined ? { port: parsed.port } : { port: DEFAULT_WEB_PORT }),
      ...(parsed.host ? { host: parsed.host } : { host: "127.0.0.1" }),
      allowPortFallback: parsed.port === undefined,
    });
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
    return;
  }

  process.stdout.write(`Tucana Code Control Tower started at ${server.url}\n`);
  process.stdout.write(`Press Ctrl+C to stop.\n`);

  if (!parsed.noBrowser) {
    const launched = await openUrlInBrowser(server.url, { platform, env });
    if (!launched.launched) {
      process.stderr.write(
        `Could not auto-launch browser via "${launched.command}": ${launched.error ?? "unavailable"}. Open ${server.url} manually.\n`,
      );
    }
  }

  await new Promise<void>((resolve) => {
    let closed = false;
    const shutdown = () => {
      if (closed) return;
      closed = true;
      process.off("SIGINT", shutdown);
      process.off("SIGTERM", shutdown);
      void server.close().finally(resolve);
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  });
}
