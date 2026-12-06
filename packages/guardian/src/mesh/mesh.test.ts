// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off globalConsole:off cryptoRandomUUID:off globalRandom:off -- Zero-Effect pure Node/TS module.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { parseDecisionTraceLine } from "@tucana/jev-core";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import {
  TucanaMeshHub,
  TucanaNodeAgent,
  detectPrivateTransport,
  isPrivateMeshHost,
  isPrivateMeshUrl,
  probeNodeCapabilities,
  runMeshCli,
  signMeshRequest,
  verifyMeshRequest,
  type MeshDispatchDecision,
} from "./index.ts";

const ISOLATED_ENV_KEYS = [
  "TUCANA_HOME",
  "TUCANA_MESH_TOKEN",
  "TUCANA_MESH_FILE",
  "TUCANA_TSNET_SOCKET",
  "TUCANA_HEADSCALE_URL",
] as const;

const savedEnv = new Map<string, string | undefined>();
const tempDirs: string[] = [];
const activeHubs: TucanaMeshHub[] = [];
const activeNodes: TucanaNodeAgent[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "tucana-mesh-test-"));
  tempDirs.push(dir);
  process.env.TUCANA_HOME = dir;
  return dir;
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
  while (activeNodes.length > 0) {
    const node = activeNodes.pop();
    if (node) await node.stop();
  }
  while (activeHubs.length > 0) {
    const hub = activeHubs.pop();
    if (hub) await hub.stop();
  }
  for (const [key, value] of savedEnv.entries()) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  savedEnv.clear();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await NodeFSP.rm(dir, { recursive: true, force: true });
  }
});

describe("Private mesh host validation & transport detection", () => {
  it("allows loopback, Tailscale CGNAT 100.64/10, Tailscale ULA, and RFC1918; strictly rejects 0.0.0.0, ::, and public IPs", () => {
    for (const valid of [
      "127.0.0.1",
      "127.0.1.1",
      "::1",
      "[::1]",
      "localhost",
      "100.64.0.1",
      "100.100.50.10",
      "100.127.255.254",
      "fd7a:115c:a1e0::1",
      "fd7a:115c:a1e0:ab12::34",
      "10.0.0.5",
      "172.16.0.1",
      "172.31.255.254",
      "192.168.1.42",
    ]) {
      expect(isPrivateMeshHost(valid)).toBe(true);
    }

    for (const invalid of [
      "",
      "0.0.0.0",
      "::",
      "[::]",
      "0:0:0:0:0:0:0:0",
      "0.10.0.1",
      "8.8.8.8",
      "1.1.1.1",
      "100.63.255.255",
      "100.128.0.1",
      "172.15.255.255",
      "172.32.0.1",
      "192.169.1.1",
      "2001:4860:4860::8888",
      "fe80::1",
      "evil.example.com",
    ]) {
      expect(isPrivateMeshHost(invalid)).toBe(false);
    }

    expect(isPrivateMeshUrl("http://127.0.0.1:5740")).toBe(true);
    expect(isPrivateMeshUrl("http://100.64.1.2:5740")).toBe(true);
    expect(isPrivateMeshUrl("http://0.0.0.0:5740")).toBe(false);
    expect(isPrivateMeshUrl("https://8.8.8.8:5740")).toBe(false);
  });

  it("detects tsnet socket, headscale URL, tailnet interface, or loopback fallback offline", () => {
    const tsnet = detectPrivateTransport({
      env: { TUCANA_TSNET_SOCKET: "/var/run/tucana/tsnet.sock" },
      networkInterfaces: {},
    });
    expect(tsnet.kind).toBe("tsnet_socket");
    expect(tsnet.privateOnly).toBe(true);

    const headscale = detectPrivateTransport({
      env: { TUCANA_HEADSCALE_URL: "https://100.64.0.10:8080" },
      networkInterfaces: {},
    });
    expect(headscale.kind).toBe("headscale");
    expect(headscale.headscalePrivateHost).toBe(true);

    const tailnet = detectPrivateTransport({
      env: {},
      networkInterfaces: {
        tailscale0: [
          {
            address: "100.64.12.34",
            netmask: "255.192.0.0",
            family: "IPv4",
            mac: "00:00:00:00:00:00",
            internal: false,
            cidr: "100.64.12.34/10",
          },
        ],
      },
    });
    expect(tailnet.kind).toBe("tailnet_interface");
    expect(tailnet.recommendedBindHost).toBe("100.64.12.34");

    const loopback = detectPrivateTransport({ env: {}, networkInterfaces: {} });
    expect(loopback.kind).toBe("loopback");
    expect(loopback.recommendedBindHost).toBe("127.0.0.1");
  });
});

describe("Mesh HMAC-SHA256 request signing & verification", () => {
  it("verifies valid signed requests and rejects tampered body, wrong token, or stale timestamp", () => {
    const token = "super-secret-mesh-token-0123456789abcdef";
    const now = 1_750_000_000_000;
    const body = JSON.stringify({ nodeId: "mac-studio-1" });
    const headers = signMeshRequest({
      method: "POST",
      path: "/mesh/register",
      body,
      token,
      timestamp: String(now),
      nonce: "nonce-123",
      nodeId: "mac-studio-1",
    });

    const ok = verifyMeshRequest({
      method: "POST",
      path: "/mesh/register",
      body,
      headers,
      token,
      nowMs: now + 500,
    });
    expect(ok.ok).toBe(true);
    expect(ok.nodeId).toBe("mac-studio-1");

    const tamperedBody = verifyMeshRequest({
      method: "POST",
      path: "/mesh/register",
      body: JSON.stringify({ nodeId: "attacker" }),
      headers,
      token,
      nowMs: now + 500,
    });
    expect(tamperedBody.ok).toBe(false);

    const wrongToken = verifyMeshRequest({
      method: "POST",
      path: "/mesh/register",
      body,
      headers,
      token: "wrong-token",
      nowMs: now + 500,
    });
    expect(wrongToken.ok).toBe(false);

    const expired = verifyMeshRequest({
      method: "POST",
      path: "/mesh/register",
      body,
      headers,
      token,
      nowMs: now + 10 * 60_000,
    });
    expect(expired.ok).toBe(false);
  });
});

describe("TucanaMeshHub <-> TucanaNodeAgent loopback lifecycle & capability dispatch", () => {
  it("refuses non-private bind hosts (0.0.0.0, ::, public IPs) and non-private hub URLs", () => {
    expect(() => new TucanaMeshHub({ host: "0.0.0.0" })).toThrow();
    expect(() => new TucanaMeshHub({ host: "::" })).toThrow();
    expect(() => new TucanaMeshHub({ host: "8.8.8.8" })).toThrow();
    expect(() => new TucanaNodeAgent({ hubUrl: "http://8.8.8.8:5740" })).toThrow();
    expect(() => new TucanaNodeAgent({ hubUrl: "http://0.0.0.0:5740" })).toThrow();
  });

  it("authenticates Hub endpoints via HMAC, rejects unauth requests, registers nodes, and dispatches by capability with Choice trace", async () => {
    const dir = await makeTempDir();
    const traceFilePath = NodePath.join(dir, "decision-trace.jsonl");
    const token = "mesh-test-token-abcdef";

    const hub = new TucanaMeshHub({
      host: "127.0.0.1",
      port: 0,
      token,
      traceFilePath,
    });
    activeHubs.push(hub);
    const addr = await hub.start();
    expect(addr.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);

    // 1. Unauthenticated request must fail 401
    const unauthRes = await fetch(`${addr.url}/mesh/nodes`);
    expect(unauthRes.status).toBe(401);

    // 2. Non-private node registration must be rejected 400
    const badNodeBody = JSON.stringify({
      nodeId: "bad-node",
      host: "8.8.8.8",
      capabilities: await probeNodeCapabilities({ probeRuntimes: false }),
    });
    const badHeaders = signMeshRequest({
      method: "POST",
      path: "/mesh/register",
      body: badNodeBody,
      token,
    });
    const badReg = await fetch(`${addr.url}/mesh/register`, {
      method: "POST",
      headers: { "content-type": "application/json", ...badHeaders },
      body: badNodeBody,
    });
    expect(badReg.status).toBe(400);

    // 3. Register Linux bubblewrap worker + Apple Silicon MLX worker via TucanaNodeAgent
    const linuxNode = new TucanaNodeAgent({
      hubUrl: addr.url,
      nodeId: "linux-worker-1",
      host: "127.0.0.1",
      token,
      probeOptions: {
        platform: "linux",
        arch: "x64",
        totalMemBytes: 16 * 1024 ** 3,
        availableMemBytes: 12 * 1024 ** 3,
        probeRuntimes: false,
        knownRuntimes: ["ollama"],
        sandboxDetectOptions: {
          platform: "linux",
          binaryLookup: () => "/usr/bin/bwrap",
        },
      },
    });
    activeNodes.push(linuxNode);
    const linuxRec = await linuxNode.start();
    expect(linuxRec.capabilities.sandboxBackend).toBe("bubblewrap");
    expect(linuxRec.capabilities.appleSilicon).toBe(false);

    const macNode = new TucanaNodeAgent({
      hubUrl: addr.url,
      nodeId: "mac-studio-mlx",
      host: "127.0.0.1",
      token,
      probeOptions: {
        platform: "darwin",
        arch: "arm64",
        totalMemBytes: 64 * 1024 ** 3,
        availableMemBytes: 48 * 1024 ** 3,
        probeRuntimes: false,
        knownRuntimes: ["mlx", "lmstudio"],
        sandboxDetectOptions: {
          platform: "darwin",
          binaryLookup: () => "/usr/bin/sandbox-exec",
        },
      },
    });
    activeNodes.push(macNode);
    const macRec = await macNode.start();
    expect(macRec.capabilities.appleSilicon).toBe(true);
    expect(macRec.capabilities.sandboxBackend).toBe("seatbelt");

    await macNode.heartbeat();

    // 4. Signed GET /mesh/nodes shows both nodes online
    const listHeaders = signMeshRequest({ method: "GET", path: "/mesh/nodes", body: "", token });
    const listRes = await fetch(`${addr.url}/mesh/nodes`, { headers: listHeaders });
    expect(listRes.status).toBe(200);
    const listed = (await listRes.json()) as { onlineCount: number };
    expect(listed.onlineCount).toBe(2);

    // 5. Dispatch requiring Apple Silicon + MLX + Seatbelt + >=32GB free RAM selects mac-studio-mlx
    const dispatchBody = JSON.stringify({
      taskId: "mlx-eval-1",
      requirements: {
        mlx: true,
        seatbelt: true,
        appleSilicon: true,
        minAvailableMemoryGb: 32,
      },
    });
    const dispatchHeaders = signMeshRequest({
      method: "POST",
      path: "/mesh/dispatch",
      body: dispatchBody,
      token,
    });
    const dispatchRes = await fetch(`${addr.url}/mesh/dispatch`, {
      method: "POST",
      headers: { "content-type": "application/json", ...dispatchHeaders },
      body: dispatchBody,
    });
    expect(dispatchRes.status).toBe(200);
    const decision = (await dispatchRes.json()) as MeshDispatchDecision;
    expect(decision.dispatched).toBe(true);
    expect(decision.selectedNode?.nodeId).toBe("mac-studio-mlx");

    // 6. Dispatch requiring bubblewrap + ollama selects linux-worker-1
    const linuxDispatch = await hub.dispatch({
      taskId: "bwrap-task-2",
      requirements: { bubblewrap: true, ollama: true, minAvailableMemoryGb: 8 },
    });
    expect(linuxDispatch.dispatched).toBe(true);
    expect(linuxDispatch.selectedNode?.nodeId).toBe("linux-worker-1");

    // 7. Impossible requirement returns dispatched=false
    const impossible = await hub.dispatch({
      taskId: "impossible-3",
      requirements: { minAvailableMemoryGb: 512 },
    });
    expect(impossible.dispatched).toBe(false);
    expect(impossible.selectedNode).toBeNull();

    const traceLines = (await NodeFSP.readFile(traceFilePath, "utf8")).trim().split("\n");
    expect(traceLines).toHaveLength(3);
    const parsedTrace = parseDecisionTraceLine(traceLines[0]!);
    expect(parsedTrace.schema_version).toBe("0.1.0");
    expect(parsedTrace.primitive).toBe("choice");
    expect(parsedTrace.schema_name).toBe("mesh_dispatch");
    expect(parsedTrace.prediction.value).toBe("mac-studio-mlx");
    expect(parsedTrace.human_feedback).toBeNull();
  });

  it("supports mesh status and refuses non-private host via CLI", async () => {
    await makeTempDir();
    let stdout = "";
    let stderr = "";
    const origOut = process.stdout.write.bind(process.stdout);
    const origErr = process.stderr.write.bind(process.stderr);
    const isTapLine = (text: string): boolean =>
      /^\s*(?:# |ok \d+|not ok \d+|1\.\.\d+|---|\.\.\.|duration_ms:|type:|location:|failureType:|error:|code:|name:|stack:)/u.test(
        text,
      );
    process.stdout.write = ((chunk: string | Uint8Array) => {
      const text = typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
      if (isTapLine(text)) return origOut(chunk);
      stdout += text;
      return true;
    }) as typeof process.stdout.write;
    process.stderr.write = ((chunk: string | Uint8Array) => {
      stderr += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
      return true;
    }) as typeof process.stderr.write;

    try {
      await runMeshCli("status", ["--json"]);
      const status = JSON.parse(stdout) as { privateOnly: boolean; transport: { kind: string } };
      expect(status.privateOnly).toBe(true);
      expect(typeof status.transport.kind).toBe("string");

      await runMeshCli("hub", ["--host", "0.0.0.0"]);
      expect(process.exitCode).toBe(1);
      expect(stderr).toContain("non-private");
    } finally {
      process.stdout.write = origOut;
      process.stderr.write = origErr;
    }
  });
});
