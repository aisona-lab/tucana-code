// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off globalConsole:off cryptoRandomUUID:off globalRandom:off -- Zero-Effect pure Node/TS module.
import * as NodeCrypto from "node:crypto";
import * as NodeHttp from "node:http";
import { DECISION_TRACE_SCHEMA_VERSION, type DecisionTraceRecord } from "@tucana/jev-core";
import { appendDecisionTraceJsonl } from "@tucana/jev-core/jsonl";

import { resolveDefaultTracePath } from "../budget.ts";
import {
  ensureMeshToken,
  formatMeshUrl,
  isPrivateMeshHost,
  verifyMeshRequest,
  type MeshDispatchRequest,
  type MeshDispatchRequirements,
  type MeshNodeCapabilities,
  type MeshNodeHeartbeatInput,
  type MeshNodeRecord,
  type MeshNodeRegistrationInput,
} from "./protocol.ts";

export interface MeshDispatchScoreEntry {
  readonly nodeId: string;
  readonly score: number;
  readonly probability: number;
}

export interface MeshDispatchDecision {
  readonly dispatched: boolean;
  readonly selectedNode: MeshNodeRecord | null;
  readonly candidatesCount: number;
  readonly eligibleCount: number;
  readonly scores: ReadonlyArray<MeshDispatchScoreEntry>;
  readonly reason: string;
  readonly traceId: string;
  readonly traceRecord: DecisionTraceRecord;
}

export interface TucanaMeshHubOptions {
  readonly host?: string;
  readonly port?: number;
  readonly token?: string;
  readonly meshFilePath?: string;
  readonly traceFilePath?: string;
  readonly writeTrace?: boolean;
  readonly heartbeatTimeoutMs?: number;
  readonly maxSkewMs?: number;
}

export interface MeshHubAddress {
  readonly host: string;
  readonly port: number;
  readonly url: string;
}

const DEFAULT_HEARTBEAT_TIMEOUT_MS = 60_000;
const MAX_BODY_BYTES = 1024 * 1024;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidCapabilities(raw: unknown): raw is MeshNodeCapabilities {
  if (!isPlainObject(raw)) return false;
  return (
    typeof raw.os === "string" &&
    typeof raw.arch === "string" &&
    typeof raw.totalMemoryGb === "number" &&
    Number.isFinite(raw.totalMemoryGb) &&
    typeof raw.availableMemoryGb === "number" &&
    Number.isFinite(raw.availableMemoryGb) &&
    typeof raw.appleSilicon === "boolean" &&
    Array.isArray(raw.runtimes) &&
    (raw.sandboxBackend === "seatbelt" ||
      raw.sandboxBackend === "bubblewrap" ||
      raw.sandboxBackend === "none")
  );
}

function nodeSatisfiesRequirements(
  node: MeshNodeRecord,
  req: MeshDispatchRequirements | undefined,
): boolean {
  if (!req) return true;
  const caps = node.capabilities;
  if (req.mlx === true && !caps.runtimes.includes("mlx")) return false;
  if (req.ollama === true && !caps.runtimes.includes("ollama")) return false;
  if (req.lmstudio === true && !caps.runtimes.includes("lmstudio")) return false;
  if (req.runtime && !caps.runtimes.includes(req.runtime)) return false;
  if (req.seatbelt === true && caps.sandboxBackend !== "seatbelt") return false;
  if (req.bubblewrap === true && caps.sandboxBackend !== "bubblewrap") return false;
  if (req.sandboxBackend && caps.sandboxBackend !== req.sandboxBackend) return false;
  if (req.appleSilicon === true && !caps.appleSilicon) return false;
  if (
    req.minAvailableMemoryGb !== undefined &&
    Number.isFinite(req.minAvailableMemoryGb) &&
    caps.availableMemoryGb < req.minAvailableMemoryGb
  ) {
    return false;
  }
  return true;
}

function scoreCapableNode(node: MeshNodeRecord, request: MeshDispatchRequest): number {
  const caps = node.capabilities;
  let score = Math.min(Math.max(caps.availableMemoryGb, 0), 256) * 2;
  if (caps.appleSilicon && caps.runtimes.includes("mlx")) {
    score += request.requirements?.mlx || request.requirements?.runtime === "mlx" ? 45 : 25;
  }
  if (caps.sandboxBackend !== "none") {
    score += 15;
  }
  score += caps.runtimes.length * 4;
  if (request.preferredNodeId && request.preferredNodeId === node.nodeId) {
    score += 25;
  }
  score -= Math.max(0, node.activeTasks) * 12;
  return Number(Math.max(0.1, score).toFixed(4));
}

function normalizeProbabilities(
  entries: ReadonlyArray<{ readonly nodeId: string; readonly score: number }>,
): Record<string, number> {
  if (entries.length === 0) {
    return { none: 1 };
  }
  const total = entries.reduce((sum, item) => sum + item.score, 0);
  const probs: Record<string, number> = {};
  for (const entry of entries) {
    probs[entry.nodeId] = total > 0 ? Number((entry.score / total).toFixed(4)) : 0;
  }
  return probs;
}

async function readRequestBody(req: NodeHttp.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new Error("Mesh request body exceeds maximum allowed size");
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function sendJson(res: NodeHttp.ServerResponse, statusCode: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(body);
}

/**
 * Private P2P Mesh Hub HTTP server. Strictly binds ONLY to private/loopback/tailnet
 * hosts, authenticates every route with HMAC-SHA256, tracks registered nodes, and
 * performs capability-based task dispatch emitting `mesh_dispatch` Choice traces.
 */
export class TucanaMeshHub {
  private readonly host: string;
  private readonly requestedPort: number;
  private readonly explicitToken: string | undefined;
  private readonly meshFilePath: string | undefined;
  private readonly traceFilePath: string | undefined;
  private readonly writeTrace: boolean;
  private readonly heartbeatTimeoutMs: number;
  private readonly maxSkewMs: number | undefined;

  private readonly nodes = new Map<string, MeshNodeRecord>();
  private server: NodeHttp.Server | null = null;
  private activeToken: string | null = null;
  private boundAddress: MeshHubAddress | null = null;

  constructor(options: TucanaMeshHubOptions = {}) {
    const host = (options.host ?? "127.0.0.1").trim();
    if (!isPrivateMeshHost(host)) {
      throw new Error(
        `Refusing to configure TucanaMeshHub on non-private host "${host}". Only loopback, Tailscale/Headscale CGNAT (100.64.0.0/10), ULA (fd7a:115c:a1e0::/48), and RFC1918 private IPs are permitted.`,
      );
    }
    this.host = host;
    this.requestedPort = options.port ?? 0;
    this.explicitToken = options.token;
    this.meshFilePath = options.meshFilePath;
    this.traceFilePath = options.traceFilePath;
    this.writeTrace = options.writeTrace === true || options.traceFilePath !== undefined;
    this.heartbeatTimeoutMs = options.heartbeatTimeoutMs ?? DEFAULT_HEARTBEAT_TIMEOUT_MS;
    this.maxSkewMs = options.maxSkewMs;
  }

  getAddress(): MeshHubAddress | null {
    return this.boundAddress;
  }

  getToken(): string | null {
    return this.activeToken;
  }

  registerNode(input: MeshNodeRegistrationInput): MeshNodeRecord {
    if (!isPrivateMeshHost(input.host)) {
      throw new Error(`Refusing node "${input.nodeId}" with non-private host "${input.host}"`);
    }
    const now = new Date().toISOString();
    const existing = this.nodes.get(input.nodeId);
    const record: MeshNodeRecord = {
      nodeId: input.nodeId,
      ...(input.name ? { name: input.name } : {}),
      host: input.host,
      ...(input.port !== undefined ? { port: input.port } : {}),
      capabilities: input.capabilities,
      status: "online",
      registeredAt: existing?.registeredAt ?? now,
      lastHeartbeatAt: now,
      activeTasks: input.activeTasks ?? 0,
    };
    this.nodes.set(input.nodeId, record);
    return record;
  }

  heartbeatNode(input: MeshNodeHeartbeatInput): MeshNodeRecord | null {
    const existing = this.nodes.get(input.nodeId);
    if (!existing) return null;
    const updated: MeshNodeRecord = {
      ...existing,
      status: "online",
      lastHeartbeatAt: new Date().toISOString(),
      ...(input.capabilities ? { capabilities: input.capabilities } : {}),
      ...(input.activeTasks !== undefined ? { activeTasks: input.activeTasks } : {}),
    };
    this.nodes.set(input.nodeId, updated);
    return updated;
  }

  listNodes(nowMs: number = Date.now()): ReadonlyArray<MeshNodeRecord> {
    const list: MeshNodeRecord[] = [];
    for (const [nodeId, node] of this.nodes.entries()) {
      const lastMs = Date.parse(node.lastHeartbeatAt);
      const isStale = !Number.isFinite(lastMs) || nowMs - lastMs > this.heartbeatTimeoutMs;
      const nextStatus: "online" | "stale" = isStale ? "stale" : "online";
      const updated = nextStatus === node.status ? node : { ...node, status: nextStatus };
      if (updated !== node) {
        this.nodes.set(nodeId, updated);
      }
      list.push(updated);
    }
    return list;
  }

  async dispatch(request: MeshDispatchRequest): Promise<MeshDispatchDecision> {
    const start = performance.now();
    const allNodes = this.listNodes();
    const onlineNodes = allNodes.filter((n) => n.status === "online");
    const eligible = onlineNodes.filter((n) => nodeSatisfiesRequirements(n, request.requirements));

    const scored = eligible
      .map((node) => ({
        node,
        score: scoreCapableNode(node, request),
      }))
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        if (b.node.capabilities.availableMemoryGb !== a.node.capabilities.availableMemoryGb) {
          return b.node.capabilities.availableMemoryGb - a.node.capabilities.availableMemoryGb;
        }
        return a.node.nodeId.localeCompare(b.node.nodeId);
      });

    const probs = normalizeProbabilities(
      scored.map((s) => ({ nodeId: s.node.nodeId, score: s.score })),
    );
    const scores: MeshDispatchScoreEntry[] = scored.map((s) => ({
      nodeId: s.node.nodeId,
      score: s.score,
      probability: probs[s.node.nodeId] ?? 0,
    }));

    const selectedNode = scored[0]?.node ?? null;
    const dispatched = selectedNode !== null;
    const confidence = selectedNode ? (probs[selectedNode.nodeId] ?? 1) : 1;
    const traceId = `tucana-mesh-${NodeCrypto.randomUUID()}`;
    const latencyMs = Number((performance.now() - start).toFixed(3));

    const reason = selectedNode
      ? `Selected node "${selectedNode.nodeId}" (${selectedNode.capabilities.os}/${selectedNode.capabilities.arch}, ${selectedNode.capabilities.availableMemoryGb}GB avail, sandbox=${selectedNode.capabilities.sandboxBackend})`
      : onlineNodes.length === 0
        ? "No online mesh nodes registered"
        : "No online mesh node matched dispatch capability requirements";

    const traceRecord: DecisionTraceRecord = {
      schema_version: DECISION_TRACE_SCHEMA_VERSION,
      trace_id: traceId,
      timestamp: new Date().toISOString(),
      source: "tucana-code",
      model: "mesh-choice-scheduler",
      model_mode: "local",
      latency_ms: latencyMs,
      cost_usd: 0,
      primitive: "choice",
      schema_name: "mesh_dispatch",
      input_state: {
        ...(request.taskId ? { task_id: request.taskId } : {}),
        ...(request.command ? { command: request.command } : {}),
        requirements: request.requirements ?? {},
        candidates_count: onlineNodes.length,
        eligible_count: eligible.length,
      },
      prediction: {
        value: selectedNode ? selectedNode.nodeId : "none",
        probabilities: probs,
        confidence,
      },
      human_feedback: null,
      metadata: {
        ...(request.threadId ? { thread_id: request.threadId } : {}),
        tags: [
          "mesh_dispatch",
          dispatched ? "dispatched" : "no_capable_node",
          ...(selectedNode
            ? [
                `node:${selectedNode.nodeId}`,
                `sandbox:${selectedNode.capabilities.sandboxBackend}`,
              ]
            : []),
        ],
      },
    };

    if (this.writeTrace) {
      await appendDecisionTraceJsonl(
        this.traceFilePath ?? resolveDefaultTracePath(),
        traceRecord,
      );
    }

    return {
      dispatched,
      selectedNode,
      candidatesCount: onlineNodes.length,
      eligibleCount: eligible.length,
      scores,
      reason,
      traceId,
      traceRecord,
    };
  }

  async start(): Promise<MeshHubAddress> {
    if (this.boundAddress) {
      return this.boundAddress;
    }
    if (!isPrivateMeshHost(this.host)) {
      throw new Error(`Refusing non-private mesh bind host "${this.host}"`);
    }

    const tokenState = await ensureMeshToken({
      ...(this.explicitToken ? { token: this.explicitToken } : {}),
      ...(this.meshFilePath ? { meshFilePath: this.meshFilePath } : {}),
    });
    this.activeToken = tokenState.token;

    const server = NodeHttp.createServer((req, res) => {
      void this.handleHttpRequest(req, res);
    });
    this.server = server;

    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(this.requestedPort, this.host, () => {
        server.removeListener("error", reject);
        resolve();
      });
    });

    const addr = server.address();
    if (!addr || typeof addr === "string") {
      await this.stop();
      throw new Error("Failed to resolve bound mesh hub socket address");
    }

    this.boundAddress = {
      host: this.host,
      port: addr.port,
      url: formatMeshUrl(this.host, addr.port),
    };
    return this.boundAddress;
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    this.boundAddress = null;
    if (!server) return;
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }

  private async handleHttpRequest(
    req: NodeHttp.IncomingMessage,
    res: NodeHttp.ServerResponse,
  ): Promise<void> {
    const method = (req.method ?? "GET").toUpperCase();
    const rawUrl = req.url ?? "/";
    const parsedUrl = new URL(rawUrl, "http://127.0.0.1");
    const pathname = parsedUrl.pathname;
    const pathWithQuery = `${pathname}${parsedUrl.search}`;

    let body = "";
    try {
      body = await readRequestBody(req);
    } catch (error) {
      sendJson(res, 413, { error: error instanceof Error ? error.message : String(error) });
      return;
    }

    const auth = verifyMeshRequest({
      method,
      path: pathWithQuery,
      body,
      headers: req.headers,
      token: this.activeToken ?? "",
      ...(this.maxSkewMs !== undefined ? { maxSkewMs: this.maxSkewMs } : {}),
    });
    if (!auth.ok) {
      sendJson(res, 401, { error: auth.reason ?? "Unauthorized" });
      return;
    }

    if (method === "GET" && pathname === "/mesh/nodes") {
      const nodes = this.listNodes();
      sendJson(res, 200, {
        nodes,
        onlineCount: nodes.filter((n) => n.status === "online").length,
      });
      return;
    }

    let jsonBody: unknown = {};
    if (body.trim().length > 0) {
      try {
        jsonBody = JSON.parse(body);
      } catch {
        sendJson(res, 400, { error: "Invalid JSON payload" });
        return;
      }
    }

    if (method === "POST" && pathname === "/mesh/register") {
      if (!isPlainObject(jsonBody)) {
        sendJson(res, 400, { error: "Expected JSON object" });
        return;
      }
      if (typeof jsonBody.nodeId !== "string" || jsonBody.nodeId.trim().length === 0) {
        sendJson(res, 400, { error: "Missing non-empty 'nodeId'" });
        return;
      }
      if (typeof jsonBody.host !== "string" || !isPrivateMeshHost(jsonBody.host)) {
        sendJson(res, 400, { error: "Node 'host' must be a valid private/loopback/tailnet host" });
        return;
      }
      if (!isValidCapabilities(jsonBody.capabilities)) {
        sendJson(res, 400, { error: "Invalid or missing node 'capabilities'" });
        return;
      }
      const node = this.registerNode({
        nodeId: jsonBody.nodeId.trim(),
        ...(typeof jsonBody.name === "string" && jsonBody.name.trim().length > 0
          ? { name: jsonBody.name.trim() }
          : {}),
        host: jsonBody.host.trim(),
        ...(typeof jsonBody.port === "number" && Number.isInteger(jsonBody.port)
          ? { port: jsonBody.port }
          : {}),
        capabilities: jsonBody.capabilities,
        ...(typeof jsonBody.activeTasks === "number" && Number.isFinite(jsonBody.activeTasks)
          ? { activeTasks: jsonBody.activeTasks }
          : {}),
      });
      sendJson(res, 200, { ok: true, node });
      return;
    }

    if (method === "POST" && pathname === "/mesh/heartbeat") {
      if (!isPlainObject(jsonBody)) {
        sendJson(res, 400, { error: "Expected JSON object" });
        return;
      }
      if (typeof jsonBody.nodeId !== "string" || jsonBody.nodeId.trim().length === 0) {
        sendJson(res, 400, { error: "Missing non-empty 'nodeId'" });
        return;
      }
      const caps = jsonBody.capabilities !== undefined ? jsonBody.capabilities : undefined;
      if (caps !== undefined && !isValidCapabilities(caps)) {
        sendJson(res, 400, { error: "Invalid 'capabilities'" });
        return;
      }
      const updated = this.heartbeatNode({
        nodeId: jsonBody.nodeId.trim(),
        ...(caps ? { capabilities: caps } : {}),
        ...(typeof jsonBody.activeTasks === "number" && Number.isFinite(jsonBody.activeTasks)
          ? { activeTasks: jsonBody.activeTasks }
          : {}),
      });
      if (!updated) {
        sendJson(res, 404, { error: `Node "${jsonBody.nodeId}" is not registered` });
        return;
      }
      sendJson(res, 200, { ok: true, node: updated });
      return;
    }

    if (method === "POST" && pathname === "/mesh/dispatch") {
      if (!isPlainObject(jsonBody)) {
        sendJson(res, 400, { error: "Expected JSON object" });
        return;
      }
      const decision = await this.dispatch(jsonBody as MeshDispatchRequest);
      sendJson(res, 200, decision);
      return;
    }

    sendJson(res, 404, { error: `Unknown mesh endpoint: ${method} ${pathname}` });
  }
}
