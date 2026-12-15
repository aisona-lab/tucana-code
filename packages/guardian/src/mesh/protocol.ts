// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off globalConsole:off cryptoRandomUUID:off globalRandom:off -- Zero-Effect pure Node/TS module.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { resolveTucanaHome } from "../budget.ts";
import type { SandboxBackend } from "../isolation/sandbox.ts";

export type MeshRuntimeKind = "mlx" | "ollama" | "lmstudio";

export interface MeshNodeCapabilities {
  readonly os: NodeJS.Platform;
  readonly arch: string;
  readonly totalMemoryGb: number;
  readonly availableMemoryGb: number;
  readonly appleSilicon: boolean;
  readonly runtimes: ReadonlyArray<MeshRuntimeKind>;
  readonly sandboxBackend: SandboxBackend;
  readonly models?: ReadonlyArray<string>;
}

export interface MeshNodeRecord {
  readonly nodeId: string;
  readonly name?: string;
  readonly host: string;
  readonly port?: number;
  readonly capabilities: MeshNodeCapabilities;
  readonly status: "online" | "stale";
  readonly registeredAt: string;
  readonly lastHeartbeatAt: string;
  readonly activeTasks: number;
}

export interface MeshNodeRegistrationInput {
  readonly nodeId: string;
  readonly name?: string;
  readonly host: string;
  readonly port?: number;
  readonly capabilities: MeshNodeCapabilities;
  readonly activeTasks?: number;
}

export interface MeshNodeHeartbeatInput {
  readonly nodeId: string;
  readonly capabilities?: MeshNodeCapabilities;
  readonly activeTasks?: number;
}

export interface MeshDispatchRequirements {
  readonly mlx?: boolean;
  readonly ollama?: boolean;
  readonly lmstudio?: boolean;
  readonly seatbelt?: boolean;
  readonly bubblewrap?: boolean;
  readonly minAvailableMemoryGb?: number;
  readonly appleSilicon?: boolean;
  readonly runtime?: MeshRuntimeKind;
  readonly sandboxBackend?: Exclude<SandboxBackend, "none">;
}

export interface MeshDispatchRequest {
  readonly taskId?: string;
  readonly command?: string;
  readonly prompt?: string;
  readonly requirements?: MeshDispatchRequirements;
  readonly preferredNodeId?: string;
  readonly threadId?: string;
}

export type PrivateTransportKind =
  | "tsnet_socket"
  | "headscale"
  | "tailnet_interface"
  | "loopback";

export interface PrivateTransportInfo {
  readonly kind: PrivateTransportKind;
  readonly available: boolean;
  readonly privateOnly: true;
  readonly recommendedBindHost: string;
  readonly tsnetSocket?: string;
  readonly headscaleUrl?: string;
  readonly headscalePrivateHost?: boolean;
  readonly tailnetAddresses: ReadonlyArray<string>;
  readonly privateAddresses: ReadonlyArray<string>;
  readonly reason: string;
}

export interface MeshConfigFile {
  readonly schemaVersion: "0.1.0";
  readonly token: string;
  readonly hubUrl?: string;
  readonly bindHost?: string;
  readonly nodeId?: string;
  readonly createdAt: string;
}

export const MESH_TIMESTAMP_HEADER = "x-tucana-mesh-timestamp";
export const MESH_NONCE_HEADER = "x-tucana-mesh-nonce";
export const MESH_SIGNATURE_HEADER = "x-tucana-mesh-signature";
export const MESH_NODE_ID_HEADER = "x-tucana-mesh-node-id";

const DEFAULT_MAX_SKEW_MS = 5 * 60_000;

function stripBracketsAndTrailingDot(host: string): string {
  let normalized = host.trim().toLowerCase();
  if (normalized.startsWith("[") && normalized.endsWith("]")) {
    normalized = normalized.slice(1, -1);
  }
  if (normalized.endsWith(".") && !normalized.endsWith("..")) {
    normalized = normalized.slice(0, -1);
  }
  return normalized;
}

function parseIpv4Octets(host: string): readonly [number, number, number, number] | null {
  if (!/^\d{1,3}(?:\.\d{1,3}){3}$/u.test(host)) return null;
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (part.length > 1 && part.startsWith("0")) return null;
    const n = Number.parseInt(part, 10);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    octets.push(n);
  }
  if (
    octets[0] === undefined ||
    octets[1] === undefined ||
    octets[2] === undefined ||
    octets[3] === undefined
  ) {
    return null;
  }
  return [octets[0], octets[1], octets[2], octets[3]];
}

function parseIpv4MappedIpv6(host: string): readonly [number, number, number, number] | null {
  if (!host.startsWith("::ffff:")) return null;
  const suffix = host.slice("::ffff:".length);
  const dotted = parseIpv4Octets(suffix);
  if (dotted) return dotted;
  const hextets = suffix.split(":");
  if (hextets.length !== 2) return null;
  const h0 = hextets[0];
  const h1 = hextets[1];
  if (!h0 || !h1 || !/^[\da-f]{1,4}$/u.test(h0) || !/^[\da-f]{1,4}$/u.test(h1)) return null;
  const high = Number.parseInt(h0, 16);
  const low = Number.parseInt(h1, 16);
  return [(high >>> 8) & 0xff, high & 0xff, (low >>> 8) & 0xff, low & 0xff];
}

function parseIpv6Hextets(host: string): ReadonlyArray<number> | null {
  if (!host.includes(":")) return null;
  const zoneIdx = host.indexOf("%");
  const clean = zoneIdx >= 0 ? host.slice(0, zoneIdx) : host;
  const halves = clean.split("::");
  if (halves.length > 2) return null;
  const leftRaw = halves[0] ?? "";
  const rightRaw = halves[1] ?? "";
  const left = leftRaw.length > 0 ? leftRaw.split(":") : [];
  const right = rightRaw.length > 0 ? rightRaw.split(":") : [];
  for (const h of [...left, ...right]) {
    if (!/^[\da-f]{1,4}$/u.test(h)) return null;
  }
  const missing = 8 - left.length - right.length;
  if (halves.length === 1 && missing !== 0) return null;
  if (halves.length === 2 && missing < 1) return null;
  const expanded = [
    ...left.map((h) => Number.parseInt(h, 16)),
    ...Array.from({ length: missing }, () => 0),
    ...right.map((h) => Number.parseInt(h, 16)),
  ];
  return expanded.length === 8 ? expanded : null;
}

function isAllowedPrivateIpv4(octets: readonly [number, number, number, number]): boolean {
  const [a, b] = octets;
  // Strictly reject 0.0.0.0/8 wildcard/unspecified network
  if (a === 0) return false;
  // Loopback 127.0.0.0/8
  if (a === 127) return true;
  // Tailscale / Headscale CGNAT 100.64.0.0/10
  if (a === 100 && b >= 64 && b <= 127) return true;
  // RFC1918 private ranges: 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function isTailscaleCgnatIpv4(octets: readonly [number, number, number, number]): boolean {
  return octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127;
}

function isTailscaleUlaIpv6(hextets: ReadonlyArray<number>): boolean {
  return hextets[0] === 0xfd7a && hextets[1] === 0x115c && hextets[2] === 0xa1e0;
}

function isLoopbackIpv6(hextets: ReadonlyArray<number>): boolean {
  return (
    hextets[0] === 0 &&
    hextets[1] === 0 &&
    hextets[2] === 0 &&
    hextets[3] === 0 &&
    hextets[4] === 0 &&
    hextets[5] === 0 &&
    hextets[6] === 0 &&
    hextets[7] === 1
  );
}

/**
 * Allows ONLY loopback (`127.0.0.0/8`, `::1`, `localhost`), Tailscale/Headscale
 * CGNAT (`100.64.0.0/10`), ULA (`fd7a:115c:a1e0::/48`), and RFC1918 private IPs;
 * strictly rejects `0.0.0.0`, `::`, public IPs, and external hostnames.
 */
export function isPrivateMeshHost(host: string): boolean {
  const normalized = stripBracketsAndTrailingDot(host);
  if (!normalized || normalized.includes("..")) return false;
  if (normalized === "0.0.0.0" || normalized === "::") return false;
  if (normalized === "localhost") return true;

  const ipv4 = parseIpv4Octets(normalized) ?? parseIpv4MappedIpv6(normalized);
  if (ipv4) {
    return isAllowedPrivateIpv4(ipv4);
  }

  const ipv6 = parseIpv6Hextets(normalized);
  if (ipv6) {
    if (isLoopbackIpv6(ipv6)) return true;
    if (isTailscaleUlaIpv6(ipv6)) return true;
    return false;
  }

  return false;
}

/**
 * Checks whether an HTTP/HTTPS URL targets a strictly private mesh host.
 */
export function isPrivateMeshUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    return isPrivateMeshHost(parsed.hostname);
  } catch {
    return false;
  }
}

export function formatMeshUrl(host: string, port: number): string {
  const clean = stripBracketsAndTrailingDot(host);
  const formattedHost = clean.includes(":") ? `[${clean}]` : clean;
  return `http://${formattedHost}:${port}`;
}

export interface DetectPrivateTransportOptions {
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly networkInterfaces?: NodeJS.Dict<NodeOS.NetworkInterfaceInfo[]>;
}

/**
 * Inspects environment (`TUCANA_TSNET_SOCKET`, `TUCANA_HEADSCALE_URL`) and local
 * network interfaces for Tailscale/Headscale or private mesh transport without
 * opening public ports or triggering cloud OAuth.
 */
export function detectPrivateTransport(
  options: DetectPrivateTransportOptions = {},
): PrivateTransportInfo {
  const env = options.env ?? process.env;
  const ifaces = options.networkInterfaces ?? NodeOS.networkInterfaces();

  const tailnetAddresses: string[] = [];
  const privateAddresses: string[] = [];

  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.internal) continue;
      const addr = entry.address;
      const normalized = stripBracketsAndTrailingDot(addr);
      const ipv4 = parseIpv4Octets(normalized);
      if (ipv4) {
        if (isTailscaleCgnatIpv4(ipv4)) {
          tailnetAddresses.push(addr);
        } else if (isAllowedPrivateIpv4(ipv4)) {
          privateAddresses.push(addr);
        }
        continue;
      }
      const ipv6 = parseIpv6Hextets(normalized);
      if (ipv6 && isTailscaleUlaIpv6(ipv6)) {
        tailnetAddresses.push(addr);
      }
    }
  }

  const tsnetSocket = env.TUCANA_TSNET_SOCKET?.trim();
  const headscaleUrl = env.TUCANA_HEADSCALE_URL?.trim();
  const recommendedBindHost = tailnetAddresses[0] ?? "127.0.0.1";

  if (tsnetSocket && tsnetSocket.length > 0) {
    return {
      kind: "tsnet_socket",
      available: true,
      privateOnly: true,
      recommendedBindHost,
      tsnetSocket,
      ...(headscaleUrl ? { headscaleUrl, headscalePrivateHost: isPrivateMeshUrl(headscaleUrl) } : {}),
      tailnetAddresses,
      privateAddresses,
      reason: `Private tsnet socket configured (${tsnetSocket})`,
    };
  }

  if (headscaleUrl && headscaleUrl.length > 0) {
    const headscalePrivateHost = isPrivateMeshUrl(headscaleUrl);
    return {
      kind: "headscale",
      available: true,
      privateOnly: true,
      recommendedBindHost,
      headscaleUrl,
      headscalePrivateHost,
      tailnetAddresses,
      privateAddresses,
      reason: `Self-hosted Headscale coordination URL configured (${headscaleUrl})`,
    };
  }

  if (tailnetAddresses.length > 0) {
    return {
      kind: "tailnet_interface",
      available: true,
      privateOnly: true,
      recommendedBindHost,
      tailnetAddresses,
      privateAddresses,
      reason: `Private tailnet interface detected (${tailnetAddresses.join(", ")})`,
    };
  }

  return {
    kind: "loopback",
    available: true,
    privateOnly: true,
    recommendedBindHost: "127.0.0.1",
    tailnetAddresses,
    privateAddresses,
    reason:
      privateAddresses.length > 0
        ? `No tailnet active; loopback private transport ready (LAN interfaces: ${privateAddresses.join(", ")})`
        : "No tailnet active; strictly local loopback transport (127.0.0.1)",
  };
}

export function resolveDefaultMeshConfigPath(explicitPath?: string): string {
  const explicit = explicitPath?.trim();
  if (explicit && explicit.length > 0) return explicit;
  const envPath = process.env.TUCANA_MESH_FILE?.trim();
  if (envPath && envPath.length > 0) return envPath;
  return NodePath.join(resolveTucanaHome(), "mesh.json");
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function readMeshConfig(meshFilePath?: string): Promise<MeshConfigFile | null> {
  const resolved = resolveDefaultMeshConfigPath(meshFilePath);
  let raw: string;
  try {
    raw = await NodeFSP.readFile(resolved, "utf8");
  } catch {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isPlainObject(parsed)) return null;
  if (typeof parsed.token !== "string" || parsed.token.trim().length === 0) {
    return null;
  }
  return {
    schemaVersion: "0.1.0",
    token: parsed.token.trim(),
    ...(typeof parsed.hubUrl === "string" && parsed.hubUrl.trim().length > 0
      ? { hubUrl: parsed.hubUrl.trim() }
      : {}),
    ...(typeof parsed.bindHost === "string" && parsed.bindHost.trim().length > 0
      ? { bindHost: parsed.bindHost.trim() }
      : {}),
    ...(typeof parsed.nodeId === "string" && parsed.nodeId.trim().length > 0
      ? { nodeId: parsed.nodeId.trim() }
      : {}),
    createdAt:
      typeof parsed.createdAt === "string" && parsed.createdAt.length > 0
        ? parsed.createdAt
        : new Date().toISOString(),
  };
}

export async function writeMeshConfig(
  config: MeshConfigFile,
  meshFilePath?: string,
): Promise<string> {
  const resolved = resolveDefaultMeshConfigPath(meshFilePath);
  await NodeFSP.mkdir(NodePath.dirname(resolved), { recursive: true });
  const rand = NodeCrypto.randomUUID().slice(0, 8);
  const tmpPath = `${resolved}.tmp-${process.pid}-${Date.now()}-${rand}`;
  await NodeFSP.writeFile(tmpPath, JSON.stringify(config, null, 2) + "\n", {
    encoding: "utf8",
    mode: 0o600,
  });
  await NodeFSP.rename(tmpPath, resolved);
  return resolved;
}

export async function resolveMeshToken(options?: {
  readonly token?: string;
  readonly meshFilePath?: string;
}): Promise<string | null> {
  const explicit = options?.token?.trim();
  if (explicit && explicit.length > 0) return explicit;
  const envToken = process.env.TUCANA_MESH_TOKEN?.trim();
  if (envToken && envToken.length > 0) return envToken;
  const cfg = await readMeshConfig(options?.meshFilePath);
  return cfg?.token ?? null;
}

export async function ensureMeshToken(options?: {
  readonly token?: string;
  readonly meshFilePath?: string;
}): Promise<{ readonly token: string; readonly meshFilePath: string; readonly generated: boolean }> {
  const filePath = resolveDefaultMeshConfigPath(options?.meshFilePath);
  const explicit = options?.token?.trim() || process.env.TUCANA_MESH_TOKEN?.trim();
  if (explicit && explicit.length > 0) {
    return { token: explicit, meshFilePath: filePath, generated: false };
  }
  const existing = await readMeshConfig(filePath);
  if (existing) {
    return { token: existing.token, meshFilePath: filePath, generated: false };
  }
  const token = NodeCrypto.randomBytes(32).toString("hex");
  await writeMeshConfig(
    {
      schemaVersion: "0.1.0",
      token,
      createdAt: new Date().toISOString(),
    },
    filePath,
  );
  return { token, meshFilePath: filePath, generated: true };
}

function sha256Hex(value: string): string {
  return NodeCrypto.createHash("sha256").update(value, "utf8").digest("hex");
}

function canonicalMeshPayload(input: {
  readonly method: string;
  readonly path: string;
  readonly timestamp: string;
  readonly nonce: string;
  readonly body: string;
}): string {
  return [
    input.method.toUpperCase(),
    input.path,
    input.timestamp,
    input.nonce,
    sha256Hex(input.body),
  ].join("\n");
}

export interface SignMeshRequestInput {
  readonly method: string;
  readonly path: string;
  readonly body?: string;
  readonly token: string;
  readonly timestamp?: string;
  readonly nonce?: string;
  readonly nodeId?: string;
}

export type SignedMeshHeaders = Record<string, string> & {
  readonly "x-tucana-mesh-timestamp": string;
  readonly "x-tucana-mesh-nonce": string;
  readonly "x-tucana-mesh-signature": string;
};

/**
 * Signs an internal mesh HTTP request using HMAC-SHA256 over method, path,
 * timestamp, nonce, and SHA-256 of the request body.
 */
export function signMeshRequest(input: SignMeshRequestInput): SignedMeshHeaders {
  if (!input.token || input.token.trim().length === 0) {
    throw new Error("signMeshRequest requires a non-empty pre-shared mesh token");
  }
  const timestamp = input.timestamp ?? String(Date.now());
  const nonce = input.nonce ?? NodeCrypto.randomBytes(12).toString("hex");
  const body = input.body ?? "";
  const canonical = canonicalMeshPayload({
    method: input.method,
    path: input.path,
    timestamp,
    nonce,
    body,
  });
  const signature = NodeCrypto.createHmac("sha256", input.token).update(canonical).digest("hex");
  const headers: Record<string, string> & {
    "x-tucana-mesh-timestamp": string;
    "x-tucana-mesh-nonce": string;
    "x-tucana-mesh-signature": string;
  } = {
    [MESH_TIMESTAMP_HEADER]: timestamp,
    [MESH_NONCE_HEADER]: nonce,
    [MESH_SIGNATURE_HEADER]: signature,
  };
  if (input.nodeId) {
    headers[MESH_NODE_ID_HEADER] = input.nodeId;
  }
  return headers;
}

export interface VerifyMeshRequestInput {
  readonly method: string;
  readonly path: string;
  readonly body?: string;
  readonly headers: Readonly<Record<string, string | ReadonlyArray<string> | undefined>>;
  readonly token: string;
  readonly nowMs?: number;
  readonly maxSkewMs?: number;
}

export interface VerifyMeshRequestResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly timestamp?: string;
  readonly nonce?: string;
  readonly nodeId?: string;
}

function readHeaderCaseInsensitive(
  headers: Readonly<Record<string, string | ReadonlyArray<string> | undefined>>,
  target: string,
): string | undefined {
  const lowerTarget = target.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== lowerTarget) continue;
    if (typeof value === "string") return value;
    if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  }
  return undefined;
}

function parseTimestampMs(raw: string): number {
  if (/^\d+$/u.test(raw)) {
    return Number(raw);
  }
  return Date.parse(raw);
}

/**
 * Verifies an incoming mesh HTTP request's HMAC-SHA256 signature and timestamp window
 * using constant-time comparison.
 */
export function verifyMeshRequest(input: VerifyMeshRequestInput): VerifyMeshRequestResult {
  if (!input.token || input.token.trim().length === 0) {
    return { ok: false, reason: "Mesh server token is unconfigured" };
  }
  const timestamp = readHeaderCaseInsensitive(input.headers, MESH_TIMESTAMP_HEADER)?.trim();
  const nonce = readHeaderCaseInsensitive(input.headers, MESH_NONCE_HEADER)?.trim() ?? "";
  const signature = readHeaderCaseInsensitive(input.headers, MESH_SIGNATURE_HEADER)?.trim();
  const nodeId = readHeaderCaseInsensitive(input.headers, MESH_NODE_ID_HEADER)?.trim();

  if (!timestamp || !signature) {
    return { ok: false, reason: "Missing mesh authentication headers" };
  }

  const tsMs = parseTimestampMs(timestamp);
  if (!Number.isFinite(tsMs)) {
    return { ok: false, reason: "Invalid mesh request timestamp" };
  }
  const nowMs = input.nowMs ?? Date.now();
  const maxSkewMs = input.maxSkewMs ?? DEFAULT_MAX_SKEW_MS;
  if (Math.abs(nowMs - tsMs) > maxSkewMs) {
    return { ok: false, reason: "Mesh request timestamp outside allowed skew window" };
  }

  const expectedHex = NodeCrypto.createHmac("sha256", input.token)
    .update(
      canonicalMeshPayload({
        method: input.method,
        path: input.path,
        timestamp,
        nonce,
        body: input.body ?? "",
      }),
    )
    .digest("hex");

  const actualBuf = Buffer.from(signature, "utf8");
  const expectedBuf = Buffer.from(expectedHex, "utf8");
  if (actualBuf.length !== expectedBuf.length || !NodeCrypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return { ok: false, reason: "Invalid mesh HMAC signature" };
  }

  return {
    ok: true,
    timestamp,
    nonce,
    ...(nodeId ? { nodeId } : {}),
  };
}
