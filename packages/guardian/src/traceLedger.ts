// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalTimers:off globalRandom:off cryptoRandomUUID:off -- Zero-Effect pure Node/TS CLI package.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import type { DecisionTraceMetadata, DecisionTraceRecord } from "@tucana/jev-core";
import { appendDecisionTraceJsonl } from "@tucana/jev-core/jsonl";

export const TRACE_CHAIN_GENESIS = "GENESIS" as const;

const SHA256_HEX_RE = /^[0-9a-f]{64}$/u;
const DEFAULT_LOCK_TIMEOUT_MS = 3_000;
const DEFAULT_STALE_LOCK_MS = 10_000;
const LOCK_RETRY_MIN_MS = 5;
const LOCK_RETRY_MAX_MS = 25;
const TAIL_READ_INITIAL_BYTES = 65_536;

export interface ChainedDecisionTraceMetadata extends DecisionTraceMetadata {
  readonly prev_sha256: string;
  readonly entry_sha256: string;
}

export type ChainedDecisionTraceRecord = DecisionTraceRecord & {
  readonly metadata: ChainedDecisionTraceMetadata;
};

export interface AppendChainedTraceOptions {
  readonly lockTimeoutMs?: number;
  readonly staleLockMs?: number;
}

export interface TraceChainVerificationError {
  readonly line: number;
  readonly reason: string;
}

export interface TraceChainVerificationResult {
  readonly file: string;
  readonly exists: boolean;
  readonly valid: boolean;
  readonly totalLines: number;
  readonly legacyLines: number;
  readonly chainedLines: number;
  readonly chainStartLine: number | null;
  readonly headSha256: string | null;
  readonly tailSha256: string | null;
  readonly firstError?: TraceChainVerificationError;
}

interface ParsedLockMetadata {
  readonly pid?: number;
  readonly createdAtMs?: number;
  readonly token?: string;
}

interface AcquiredLock {
  readonly lockPath: string;
  readonly token: string;
}

interface TailChainInfo {
  readonly prevSha256: string;
  readonly needsLeadingNewline: boolean;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function serializeCanonicalValue(value: unknown): string | undefined {
  let current: unknown = value;
  if (
    current !== null &&
    (typeof current === "object" || typeof current === "function") &&
    "toJSON" in (current as Record<string, unknown>) &&
    typeof (current as { toJSON?: unknown }).toJSON === "function"
  ) {
    current = (current as { toJSON: () => unknown }).toJSON();
  }

  if (current === null) return "null";
  if (typeof current === "boolean") return current ? "true" : "false";
  if (typeof current === "number") {
    return Number.isFinite(current) ? JSON.stringify(current) : "null";
  }
  if (typeof current === "string") return JSON.stringify(current);
  if (
    typeof current === "undefined" ||
    typeof current === "function" ||
    typeof current === "symbol"
  ) {
    return undefined;
  }
  if (typeof current === "bigint") {
    throw new TypeError("Cannot serialize BigInt in canonical trace JSON");
  }
  if (Array.isArray(current)) {
    const items: string[] = [];
    for (let i = 0; i < current.length; i += 1) {
      const serialized = serializeCanonicalValue(current[i]);
      items.push(serialized === undefined ? "null" : serialized);
    }
    return `[${items.join(",")}]`;
  }

  const obj = current as Record<string, unknown>;
  const keys = Object.keys(obj).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const pairs: string[] = [];
  for (const key of keys) {
    const serialized = serializeCanonicalValue(obj[key]);
    if (serialized !== undefined) {
      pairs.push(`${JSON.stringify(key)}:${serialized}`);
    }
  }
  return `{${pairs.join(",")}}`;
}

/**
 * Deterministically serializes any JSON-compatible value with recursively sorted object keys.
 * Stable across property insertion order and locale settings.
 */
export function canonicalJsonStringify(value: unknown): string {
  const serialized = serializeCanonicalValue(value);
  return serialized === undefined ? "null" : serialized;
}

function buildMetadataWithoutEntryHash(
  metadata: DecisionTraceMetadata | Record<string, unknown> | undefined,
  prevSha256: string,
): Record<string, unknown> {
  const next: Record<string, unknown> = {};
  if (metadata && isPlainRecord(metadata)) {
    for (const [key, val] of Object.entries(metadata)) {
      if (key === "entry_sha256" || key === "prev_sha256") continue;
      if (val !== undefined) {
        next[key] = val;
      }
    }
  }
  next.prev_sha256 = prevSha256;
  return next;
}

/**
 * Computes the SHA-256 hex digest over the canonical JSON representation of a trace record
 * with `metadata.prev_sha256` set and `metadata.entry_sha256` omitted.
 */
export function computeTraceEntrySha256(
  record: Readonly<Record<string, unknown>>,
  prevSha256: string,
): string {
  const existingMeta = isPlainRecord(record.metadata) ? record.metadata : undefined;
  const payload: Record<string, unknown> = {
    ...record,
    metadata: buildMetadataWithoutEntryHash(existingMeta, prevSha256),
  };
  const canonical = canonicalJsonStringify(payload);
  return NodeCrypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

function parseTimestampMs(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.length > 0) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return undefined;
}

function parseLockMetadata(raw: string): ParsedLockMetadata | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!isPlainRecord(parsed)) return null;
    const pid =
      typeof parsed.pid === "number" && Number.isInteger(parsed.pid) && parsed.pid > 0
        ? parsed.pid
        : undefined;
    const createdAtMs =
      parseTimestampMs(parsed.createdAtMs) ??
      parseTimestampMs(parsed.timestamp) ??
      parseTimestampMs(parsed.createdAt);
    const token =
      typeof parsed.token === "string" && parsed.token.length > 0 ? parsed.token : undefined;
    if (pid === undefined && createdAtMs === undefined && token === undefined) {
      return null;
    }
    return {
      ...(pid !== undefined ? { pid } : {}),
      ...(createdAtMs !== undefined ? { createdAtMs } : {}),
      ...(token !== undefined ? { token } : {}),
    };
  } catch {
    return null;
  }
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  if (pid === process.pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return code === "EPERM";
  }
}

function randomRetryDelayMs(): number {
  return (
    LOCK_RETRY_MIN_MS + Math.floor(Math.random() * (LOCK_RETRY_MAX_MS - LOCK_RETRY_MIN_MS + 1))
  );
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function tryRecoverStaleLock(lockPath: string, staleLockMs: number): Promise<boolean> {
  let statBefore: Awaited<ReturnType<typeof NodeFSP.stat>>;
  try {
    statBefore = await NodeFSP.stat(lockPath);
  } catch {
    return false;
  }

  let raw = "";
  try {
    raw = await NodeFSP.readFile(lockPath, "utf8");
  } catch {
    return false;
  }

  const now = Date.now();
  const mtimeAgeMs = now - statBefore.mtimeMs;
  const parsed = parseLockMetadata(raw);

  let isStale = false;
  if (parsed !== null) {
    const payloadAgeMs = parsed.createdAtMs !== undefined ? now - parsed.createdAtMs : undefined;
    if ((payloadAgeMs !== undefined && payloadAgeMs > staleLockMs) || mtimeAgeMs > staleLockMs) {
      isStale = true;
    } else if (parsed.pid !== undefined && !isPidAlive(parsed.pid)) {
      isStale = true;
    }
  } else if (mtimeAgeMs > staleLockMs) {
    // Only treat an empty/unparseable lockfile as stale once mtime exceeds staleLockMs
    // so we never steal a lockfile from a concurrent holder that just finished O_CREAT|O_EXCL.
    isStale = true;
  }

  if (!isStale) {
    return false;
  }

  try {
    const statCheck = await NodeFSP.stat(lockPath);
    if (statCheck.ino !== statBefore.ino || statCheck.mtimeMs !== statBefore.mtimeMs) {
      return false;
    }
    await NodeFSP.unlink(lockPath);
    return true;
  } catch {
    return false;
  }
}

async function acquireAdvisoryLock(
  lockPath: string,
  options?: AppendChainedTraceOptions,
): Promise<AcquiredLock> {
  const lockTimeoutMs =
    options?.lockTimeoutMs !== undefined &&
    Number.isFinite(options.lockTimeoutMs) &&
    options.lockTimeoutMs > 0
      ? options.lockTimeoutMs
      : DEFAULT_LOCK_TIMEOUT_MS;
  const staleLockMs =
    options?.staleLockMs !== undefined &&
    Number.isFinite(options.staleLockMs) &&
    options.staleLockMs >= 0
      ? options.staleLockMs
      : DEFAULT_STALE_LOCK_MS;

  const deadline = Date.now() + lockTimeoutMs;
  const token = NodeCrypto.randomUUID();

  while (true) {
    try {
      const handle = await NodeFSP.open(lockPath, "wx", 0o600);
      const payload =
        JSON.stringify({
          pid: process.pid,
          createdAtMs: Date.now(),
          token,
        }) + "\n";
      try {
        await handle.writeFile(payload, "utf8");
      } catch (writeErr) {
        await handle.close().catch(() => {});
        await NodeFSP.unlink(lockPath).catch(() => {});
        throw writeErr;
      }
      await handle.close();
      return { lockPath, token };
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== "EEXIST") {
        throw err;
      }

      const recovered = await tryRecoverStaleLock(lockPath, staleLockMs);
      if (recovered) {
        continue;
      }

      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new Error(
          `Timed out after ${lockTimeoutMs}ms waiting for trace ledger lock: ${lockPath}`,
          { cause: err },
        );
      }

      await sleepMs(Math.min(remaining, randomRetryDelayMs()));
    }
  }
}

async function releaseAdvisoryLock(lock: AcquiredLock): Promise<void> {
  try {
    const raw = await NodeFSP.readFile(lock.lockPath, "utf8");
    const parsed = parseLockMetadata(raw);
    if (parsed?.token === lock.token) {
      await NodeFSP.unlink(lock.lockPath);
    }
  } catch {
    // Already removed or unreadable; never mask the caller's result or error.
  }
}

function extractEntryHashFromLine(line: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(line);
    if (!isPlainRecord(parsed)) return undefined;
    const meta = parsed.metadata;
    if (!isPlainRecord(meta)) return undefined;
    if (typeof meta.entry_sha256 === "string" && meta.entry_sha256.length > 0) {
      return meta.entry_sha256;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

async function readTailChainInfo(filePath: string): Promise<TailChainInfo> {
  let handle: NodeFSP.FileHandle;
  try {
    handle = await NodeFSP.open(filePath, "r");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      return { prevSha256: TRACE_CHAIN_GENESIS, needsLeadingNewline: false };
    }
    throw err;
  }

  try {
    const stat = await handle.stat();
    const size = stat.size;
    if (size === 0) {
      return { prevSha256: TRACE_CHAIN_GENESIS, needsLeadingNewline: false };
    }

    let chunkSize = Math.min(size, TAIL_READ_INITIAL_BYTES);
    let lastByteChecked = false;
    let needsLeadingNewline = false;

    while (true) {
      const offset = Math.max(0, size - chunkSize);
      const length = size - offset;
      const buffer = Buffer.allocUnsafe(length);
      const { bytesRead } = await handle.read(buffer, 0, length, offset);
      const slice = buffer.subarray(0, bytesRead);

      if (!lastByteChecked && bytesRead > 0) {
        needsLeadingNewline = slice[bytesRead - 1] !== 0x0a;
        lastByteChecked = true;
      }

      const text = slice.toString("utf8");
      const trimmedEnd = text.trimEnd();
      if (trimmedEnd.length === 0) {
        if (offset === 0) {
          return { prevSha256: TRACE_CHAIN_GENESIS, needsLeadingNewline };
        }
        chunkSize = Math.min(size, chunkSize * 2);
        continue;
      }

      const lastNewlineIdx = trimmedEnd.lastIndexOf("\n");
      if (lastNewlineIdx === -1 && offset > 0) {
        chunkSize = Math.min(size, chunkSize * 2);
        continue;
      }

      const lastLine =
        lastNewlineIdx === -1 ? trimmedEnd.trim() : trimmedEnd.slice(lastNewlineIdx + 1).trim();
      const lastEntryHash = extractEntryHashFromLine(lastLine);
      return {
        prevSha256: lastEntryHash ?? TRACE_CHAIN_GENESIS,
        needsLeadingNewline,
      };
    }
  } finally {
    await handle.close();
  }
}

/**
 * Appends a DecisionTraceRecord to a local JSONL file with tamper-evident SHA-256 hash chaining
 * (`metadata.prev_sha256` and `metadata.entry_sha256`), guarding the tail-read + hash + `O_APPEND`
 * critical section with an atomic `O_CREAT | O_EXCL` advisory lockfile (`${filePath}.lock`).
 */
export async function appendChainedDecisionTraceJsonl(
  filePath: string,
  record: DecisionTraceRecord,
  options?: AppendChainedTraceOptions,
): Promise<ChainedDecisionTraceRecord> {
  await NodeFSP.mkdir(NodePath.dirname(filePath), { recursive: true });
  const lockPath = `${filePath}.lock`;
  const lock = await acquireAdvisoryLock(lockPath, options);

  try {
    const tail = await readTailChainInfo(filePath);
    if (tail.needsLeadingNewline) {
      await NodeFSP.appendFile(filePath, "\n", { encoding: "utf8", flag: "a" });
    }
    const baseMetadata = buildMetadataWithoutEntryHash(record.metadata, tail.prevSha256);
    const entrySha256 = computeTraceEntrySha256(
      record as unknown as Record<string, unknown>,
      tail.prevSha256,
    );
    const chainedRecord: ChainedDecisionTraceRecord = {
      ...record,
      metadata: {
        ...baseMetadata,
        prev_sha256: tail.prevSha256,
        entry_sha256: entrySha256,
      } as ChainedDecisionTraceMetadata,
    };
    await appendDecisionTraceJsonl(filePath, chainedRecord);
    return chainedRecord;
  } finally {
    await releaseAdvisoryLock(lock);
  }
}

/**
 * Verifies the SHA-256 hash chain of a local `decision-trace.jsonl` file completely offline.
 * Gracefully tolerates legacy pre-chain prefix records lacking `metadata.entry_sha256`, then
 * strictly requires `"GENESIS"` at chain start and unbroken `prev_sha256` + `entry_sha256`
 * integrity across every subsequent entry.
 */
export async function verifyDecisionTraceChain(
  filePath: string,
): Promise<TraceChainVerificationResult> {
  let content: string;
  try {
    content = await NodeFSP.readFile(filePath, "utf8");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      return {
        file: filePath,
        exists: false,
        valid: true,
        totalLines: 0,
        legacyLines: 0,
        chainedLines: 0,
        chainStartLine: null,
        headSha256: null,
        tailSha256: null,
      };
    }
    return {
      file: filePath,
      exists: true,
      valid: false,
      totalLines: 0,
      legacyLines: 0,
      chainedLines: 0,
      chainStartLine: null,
      headSha256: null,
      tailSha256: null,
      firstError: {
        line: 0,
        reason: `Unable to read trace file: ${err instanceof Error ? err.message : String(err)}`,
      },
    };
  }

  const rawLines = content.split(/\r?\n/u);
  const nonEmptyEntries: Array<{ readonly line: number; readonly raw: string }> = [];
  for (let i = 0; i < rawLines.length; i += 1) {
    const trimmed = rawLines[i]!.trim();
    if (trimmed.length > 0) {
      nonEmptyEntries.push({ line: i + 1, raw: trimmed });
    }
  }

  const totalLines = nonEmptyEntries.length;
  if (totalLines === 0) {
    return {
      file: filePath,
      exists: true,
      valid: true,
      totalLines: 0,
      legacyLines: 0,
      chainedLines: 0,
      chainStartLine: null,
      headSha256: null,
      tailSha256: null,
    };
  }

  let legacyLines = 0;
  let chainedLines = 0;
  let chainStartLine: number | null = null;
  let headSha256: string | null = null;
  let tailSha256: string | null = null;

  const fail = (line: number, reason: string): TraceChainVerificationResult => ({
    file: filePath,
    exists: true,
    valid: false,
    totalLines,
    legacyLines,
    chainedLines,
    chainStartLine,
    headSha256,
    tailSha256,
    firstError: { line, reason },
  });

  for (const entry of nonEmptyEntries) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(entry.raw);
    } catch (err) {
      return fail(
        entry.line,
        `Malformed JSON: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    if (!isPlainRecord(parsed)) {
      return fail(entry.line, "Trace entry must be a JSON object");
    }

    const rawMetadata = parsed.metadata;
    if (rawMetadata !== undefined && !isPlainRecord(rawMetadata)) {
      return fail(entry.line, "Invalid metadata field: expected a JSON object");
    }

    const metadata = rawMetadata;
    const hasEntryHash =
      metadata !== undefined && Object.prototype.hasOwnProperty.call(metadata, "entry_sha256");
    const hasPrevHash =
      metadata !== undefined && Object.prototype.hasOwnProperty.call(metadata, "prev_sha256");
    const entrySha256 = hasEntryHash ? metadata.entry_sha256 : undefined;
    const prevSha256 = hasPrevHash ? metadata.prev_sha256 : undefined;

    if (chainStartLine === null) {
      if (!hasEntryHash && !hasPrevHash) {
        legacyLines += 1;
        continue;
      }
      if (!hasEntryHash) {
        return fail(entry.line, "Found metadata.prev_sha256 without metadata.entry_sha256");
      }
      if (typeof entrySha256 !== "string" || !SHA256_HEX_RE.test(entrySha256)) {
        return fail(
          entry.line,
          "Invalid metadata.entry_sha256: expected 64-character lowercase hex SHA-256",
        );
      }
      if (prevSha256 !== TRACE_CHAIN_GENESIS) {
        return fail(
          entry.line,
          `First chained entry must have metadata.prev_sha256="${TRACE_CHAIN_GENESIS}", found ${JSON.stringify(prevSha256)}`,
        );
      }
      const recomputed = computeTraceEntrySha256(parsed, TRACE_CHAIN_GENESIS);
      if (recomputed !== entrySha256) {
        return fail(
          entry.line,
          `metadata.entry_sha256 mismatch (expected ${recomputed}, found ${entrySha256})`,
        );
      }
      chainStartLine = entry.line;
      headSha256 = entrySha256;
      tailSha256 = entrySha256;
      chainedLines += 1;
      continue;
    }

    if (!hasEntryHash) {
      return fail(entry.line, "Missing metadata.entry_sha256 after hash chain started");
    }
    if (typeof entrySha256 !== "string" || !SHA256_HEX_RE.test(entrySha256)) {
      return fail(
        entry.line,
        "Invalid metadata.entry_sha256: expected 64-character lowercase hex SHA-256",
      );
    }
    if (typeof prevSha256 !== "string" || prevSha256.length === 0) {
      return fail(entry.line, "Missing or invalid metadata.prev_sha256 after hash chain started");
    }
    if (prevSha256 !== tailSha256) {
      return fail(
        entry.line,
        `Chain link mismatch: metadata.prev_sha256=${prevSha256} does not match previous entry_sha256=${tailSha256}`,
      );
    }
    const recomputed = computeTraceEntrySha256(parsed, prevSha256);
    if (recomputed !== entrySha256) {
      return fail(
        entry.line,
        `metadata.entry_sha256 mismatch (expected ${recomputed}, found ${entrySha256})`,
      );
    }
    tailSha256 = entrySha256;
    chainedLines += 1;
  }

  return {
    file: filePath,
    exists: true,
    valid: true,
    totalLines,
    legacyLines,
    chainedLines,
    chainStartLine,
    headSha256,
    tailSha256,
  };
}

export function formatTraceChainVerification(result: TraceChainVerificationResult): string {
  if (!result.valid) {
    const location =
      result.firstError && result.firstError.line > 0 ? `line ${result.firstError.line}` : "file";
    return `[FAIL] Trace chain verification failed at ${location}: ${result.firstError?.reason ?? "unknown error"} (${result.file})\n`;
  }
  if (!result.exists) {
    return `[OK] Trace file does not exist yet (0 lines): ${result.file}\n`;
  }
  if (result.totalLines === 0) {
    return `[OK] Trace file is empty (0 lines): ${result.file}\n`;
  }
  if (result.chainedLines === 0) {
    return `[OK] Trace file valid (${result.totalLines} lines, ${result.legacyLines} legacy unchained, 0 chained): ${result.file}\n`;
  }
  return `[OK] Trace chain verified (${result.chainedLines} chained, ${result.legacyLines} legacy, ${result.totalLines} total, start=L${result.chainStartLine}, head=${result.headSha256?.slice(0, 12)}, tail=${result.tailSha256?.slice(0, 12)}): ${result.file}\n`;
}
