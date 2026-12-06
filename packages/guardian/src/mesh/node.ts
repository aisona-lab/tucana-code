// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off globalConsole:off cryptoRandomUUID:off globalRandom:off -- Zero-Effect pure Node/TS module.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";

import { detectHostSandbox, type DetectHostSandboxOptions } from "../isolation/sandbox.ts";
import { discoverSystem1Models } from "../system1.ts";
import {
  ensureMeshToken,
  isPrivateMeshHost,
  isPrivateMeshUrl,
  signMeshRequest,
  type MeshNodeCapabilities,
  type MeshNodeRecord,
  type MeshRuntimeKind,
} from "./protocol.ts";

export interface ProbeNodeCapabilitiesOptions {
  readonly platform?: NodeJS.Platform;
  readonly arch?: string;
  readonly totalMemBytes?: number;
  readonly availableMemBytes?: number;
  readonly probeRuntimes?: boolean;
  readonly knownRuntimes?: ReadonlyArray<MeshRuntimeKind>;
  readonly mlxUrl?: string;
  readonly ollamaUrl?: string;
  readonly lmstudioUrl?: string;
  readonly probeTimeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
  readonly sandboxDetectOptions?: DetectHostSandboxOptions;
}

export interface TucanaNodeAgentOptions {
  readonly hubUrl: string;
  readonly nodeId?: string;
  readonly name?: string;
  readonly host?: string;
  readonly port?: number;
  readonly token?: string;
  readonly meshFilePath?: string;
  readonly heartbeatIntervalMs?: number;
  readonly fetchImpl?: typeof fetch;
  readonly probeOptions?: ProbeNodeCapabilitiesOptions;
}

const DEFAULT_MLX_PROBE_URL = "http://127.0.0.1:8080/v1";
const DEFAULT_OLLAMA_PROBE_URL = "http://127.0.0.1:11434";
const DEFAULT_LMSTUDIO_PROBE_URL = "http://127.0.0.1:1234/v1";
const DEFAULT_RUNTIME_PROBE_TIMEOUT_MS = 300;
const DEFAULT_HEARTBEAT_INTERVAL_MS = 15_000;

async function readLinuxMemAvailableBytes(): Promise<number | null> {
  try {
    const raw = await NodeFSP.readFile("/proc/meminfo", "utf8");
    const match = /^MemAvailable:\s+(\d+)\s+kB/mu.exec(raw);
    if (!match?.[1]) return null;
    const kb = Number.parseInt(match[1], 10);
    return Number.isFinite(kb) && kb >= 0 ? kb * 1024 : null;
  } catch {
    return null;
  }
}

function bytesToGb(bytes: number): number {
  return Number(Math.max(0, bytes / 1024 ** 3).toFixed(2));
}

/**
 * Probes host hardware (`os`, `arch`, `totalMemoryGb`, `availableMemoryGb`,
 * `appleSilicon`), native OS sandbox backend, and local loopback LLM runtimes.
 */
export async function probeNodeCapabilities(
  options: ProbeNodeCapabilitiesOptions = {},
): Promise<MeshNodeCapabilities> {
  // oxlint-disable-next-line tucana/no-global-process-runtime -- Zero-Effect pure Node/TS module.
  const os = options.platform ?? process.platform;
  // oxlint-disable-next-line tucana/no-global-process-runtime -- Zero-Effect pure Node/TS module.
  const arch = options.arch ?? process.arch;
  const appleSilicon = os === "darwin" && arch === "arm64";

  const totalMemBytes = options.totalMemBytes ?? NodeOS.totalmem();
  let availableMemBytes = options.availableMemBytes;
  if (availableMemBytes === undefined) {
    if (os === "linux") {
      availableMemBytes = (await readLinuxMemAvailableBytes()) ?? NodeOS.freemem();
    } else {
      availableMemBytes = NodeOS.freemem();
    }
  }
  const clampedAvailableBytes = Math.min(totalMemBytes, Math.max(0, availableMemBytes));

  const sandboxDetection = await detectHostSandbox(
    options.sandboxDetectOptions ?? (options.platform ? { platform: options.platform } : {}),
  );

  const runtimes = new Set<MeshRuntimeKind>(options.knownRuntimes ?? []);
  const models: string[] = [];

  if (options.probeRuntimes !== false) {
    const timeoutMs = options.probeTimeoutMs ?? DEFAULT_RUNTIME_PROBE_TIMEOUT_MS;
    const mlxUrl = options.mlxUrl ?? DEFAULT_MLX_PROBE_URL;
    const ollamaUrl = options.ollamaUrl ?? DEFAULT_OLLAMA_PROBE_URL;
    const lmstudioUrl = options.lmstudioUrl ?? DEFAULT_LMSTUDIO_PROBE_URL;

    const [mlxProbe, ollamaProbe, lmstudioProbe] = await Promise.all([
      isPrivateMeshUrl(mlxUrl)
        ? discoverSystem1Models({
            adapter: "local-openai-compat",
            baseUrl: mlxUrl,
            timeoutMs,
            ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
          })
        : Promise.resolve({ reachable: false, models: [] as string[] }),
      isPrivateMeshUrl(ollamaUrl)
        ? discoverSystem1Models({
            adapter: "local-ollama",
            baseUrl: ollamaUrl,
            timeoutMs,
            ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
          })
        : Promise.resolve({ reachable: false, models: [] as string[] }),
      isPrivateMeshUrl(lmstudioUrl)
        ? discoverSystem1Models({
            adapter: "local-openai-compat",
            baseUrl: lmstudioUrl,
            timeoutMs,
            ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
          })
        : Promise.resolve({ reachable: false, models: [] as string[] }),
    ]);

    if (mlxProbe.reachable) {
      runtimes.add("mlx");
      models.push(...mlxProbe.models);
    }
    if (ollamaProbe.reachable) {
      runtimes.add("ollama");
      models.push(...ollamaProbe.models);
    }
    if (lmstudioProbe.reachable) {
      runtimes.add("lmstudio");
      models.push(...lmstudioProbe.models);
    }
  }

  const dedupedModels = Array.from(new Set(models));

  return {
    os,
    arch,
    totalMemoryGb: bytesToGb(totalMemBytes),
    availableMemoryGb: bytesToGb(clampedAvailableBytes),
    appleSilicon,
    runtimes: Array.from(runtimes),
    sandboxBackend: sandboxDetection.backend,
    ...(dedupedModels.length > 0 ? { models: dedupedModels } : {}),
  };
}

/**
 * Private P2P Mesh worker agent (`tucana-node`). Probes host hardware/runtimes,
 * authenticates via HMAC-SHA256, and registers/heartbeats strictly over private
 * mesh addresses.
 */
export class TucanaNodeAgent {
  private readonly hubUrl: string;
  private readonly nodeId: string;
  private readonly name: string;
  private readonly host: string;
  private readonly port: number | undefined;
  private readonly explicitToken: string | undefined;
  private readonly meshFilePath: string | undefined;
  private readonly heartbeatIntervalMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly probeOptions: ProbeNodeCapabilitiesOptions;

  private activeTasks = 0;
  private lastCapabilities: MeshNodeCapabilities | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: TucanaNodeAgentOptions) {
    const hubUrl = options.hubUrl.trim().replace(/\/+$/, "");
    if (!isPrivateMeshUrl(hubUrl)) {
      throw new Error(
        `Refusing non-private mesh Hub URL "${hubUrl}". Only loopback, Tailscale/Headscale CGNAT (100.64.0.0/10), ULA (fd7a:115c:a1e0::/48), and RFC1918 private hosts are allowed.`,
      );
    }
    const host = (options.host ?? "127.0.0.1").trim();
    if (!isPrivateMeshHost(host)) {
      throw new Error(`Refusing non-private node advertise host "${host}".`);
    }

    this.hubUrl = hubUrl;
    this.host = host;
    this.port = options.port;
    this.name = options.name?.trim() || NodeOS.hostname();
    this.nodeId =
      options.nodeId?.trim() ||
      `${this.name.replace(/[^a-zA-Z0-9_-]/g, "-")}-${NodeCrypto.randomUUID().slice(0, 6)}`;
    this.explicitToken = options.token;
    this.meshFilePath = options.meshFilePath;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.probeOptions = options.probeOptions ?? {};
  }

  getNodeId(): string {
    return this.nodeId;
  }

  getLastCapabilities(): MeshNodeCapabilities | null {
    return this.lastCapabilities;
  }

  setActiveTasks(count: number): void {
    this.activeTasks = Math.max(0, Math.round(count));
  }

  async probe(): Promise<MeshNodeCapabilities> {
    const caps = await probeNodeCapabilities(this.probeOptions);
    this.lastCapabilities = caps;
    return caps;
  }

  private async postSignedJson<T>(pathname: string, payload: unknown): Promise<T> {
    const { token } = await ensureMeshToken({
      ...(this.explicitToken ? { token: this.explicitToken } : {}),
      ...(this.meshFilePath ? { meshFilePath: this.meshFilePath } : {}),
    });
    const body = JSON.stringify(payload);
    const headers = signMeshRequest({
      method: "POST",
      path: pathname,
      body,
      token,
      nodeId: this.nodeId,
    });
    const response = await this.fetchImpl(`${this.hubUrl}${pathname}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...headers,
      },
      body,
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      const errText = (await response.text().catch(() => "")).trim();
      throw new Error(
        `Mesh hub request ${pathname} failed (${response.status}): ${errText || response.statusText}`,
      );
    }
    return (await response.json()) as T;
  }

  async register(): Promise<MeshNodeRecord> {
    const capabilities = await this.probe();
    const res = await this.postSignedJson<{ readonly ok: boolean; readonly node: MeshNodeRecord }>(
      "/mesh/register",
      {
        nodeId: this.nodeId,
        name: this.name,
        host: this.host,
        ...(this.port !== undefined ? { port: this.port } : {}),
        capabilities,
        activeTasks: this.activeTasks,
      },
    );
    return res.node;
  }

  async heartbeat(): Promise<MeshNodeRecord> {
    const capabilities = await this.probe();
    const res = await this.postSignedJson<{ readonly ok: boolean; readonly node: MeshNodeRecord }>(
      "/mesh/heartbeat",
      {
        nodeId: this.nodeId,
        capabilities,
        activeTasks: this.activeTasks,
      },
    );
    return res.node;
  }

  async start(): Promise<MeshNodeRecord> {
    const record = await this.register();
    if (!this.heartbeatTimer) {
      const timer = setInterval(() => {
        void this.heartbeat().catch(() => {
          // Heartbeat errors are non-fatal; next tick retries.
        });
      }, this.heartbeatIntervalMs);
      timer.unref();
      this.heartbeatTimer = timer;
    }
    return record;
  }

  async stop(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }
}
