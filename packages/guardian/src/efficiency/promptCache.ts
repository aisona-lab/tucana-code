// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off globalConsole:off cryptoRandomUUID:off globalRandom:off -- Zero-Effect pure Node/TS module.
import * as NodeCrypto from "node:crypto";
import {
  DECISION_TRACE_SCHEMA_VERSION,
  type DecisionTraceRecord,
} from "@tucana/jev-core";

import { resolveDefaultTracePath } from "../budget.ts";
import { appendChainedDecisionTraceJsonl } from "../traceLedger.ts";

export type TokenAccountingSource = "actual" | "estimated";
export type TrackerTokenSource = TokenAccountingSource | "mixed" | "none";

export interface CanonicalPromptContextInput {
  readonly systemPrompt?: string;
  readonly staticPrefix?: string;
  readonly staticInstructions?: ReadonlyArray<string>;
  readonly toolDefinitions?: ReadonlyArray<string | Readonly<Record<string, unknown>>>;
  readonly repoPolicy?: string;
  readonly semiStaticBlock?: string;
  readonly semiStaticContext?: string | Readonly<Record<string, unknown>>;
  readonly pinnedFiles?: ReadonlyArray<{
    readonly path: string;
    readonly contentHash?: string;
    readonly summary?: string;
  }>;
  readonly dynamicTail?: string;
  readonly turnMessages?: ReadonlyArray<string>;
  readonly currentTurnInput?: string;
  readonly volatileMetadata?: Readonly<Record<string, unknown>>;
  readonly stripKeys?: ReadonlyArray<string>;
}

export interface CanonicalPromptContext {
  readonly staticPrefix: string;
  readonly semiStaticBlock: string;
  readonly dynamicTail: string;
  readonly fullPrompt: string;
  readonly prefixHash: string;
  readonly semiStaticHash: string;
  readonly combinedPrefixHash: string;
  readonly tailHash: string;
  readonly staticTokensEstimate: number;
  readonly semiStaticTokensEstimate: number;
  readonly dynamicTokensEstimate: number;
  readonly totalTokensEstimate: number;
  readonly strippedVolatileFields: ReadonlyArray<string>;
}

export interface ActualPromptTokenUsage {
  readonly cachedInputTokens?: number;
  readonly uncachedInputTokens?: number;
  readonly outputTokens?: number;
}

export interface PromptCacheTrackerOptions {
  readonly threadId?: string;
  readonly model?: string;
  readonly traceFilePath?: string;
  readonly skipTraceWrite?: boolean;
}

export interface PromptCacheTurnInput {
  readonly context?: CanonicalPromptContextInput | CanonicalPromptContext;
  readonly rawStaticPrefix?: string;
  readonly rawSemiStaticBlock?: string;
  readonly rawDynamicTail?: string;
  readonly actualUsage?: ActualPromptTokenUsage;
  readonly model?: string;
  readonly threadId?: string;
  readonly traceFilePath?: string;
  readonly skipTraceWrite?: boolean;
}

export interface PromptCacheTurnResult {
  readonly turnIndex: number;
  readonly context: CanonicalPromptContext;
  readonly cacheHit: boolean;
  readonly staticPrefixHit: boolean;
  readonly semiStaticHit: boolean;
  readonly prefixBreak: boolean;
  readonly semiStaticBreak: boolean;
  readonly breakReason: string | null;
  readonly providerCacheMiss: boolean;
  readonly missReason: string | null;
  readonly cachedTokens: number;
  readonly uncachedTokens: number;
  readonly source: TokenAccountingSource;
  readonly prefixPreservationScore: number;
  readonly hitRate: number;
  readonly traceId?: string;
}

export interface PromptCacheStats {
  readonly turns: number;
  readonly hits: number;
  readonly misses: number;
  readonly prefixBreaks: number;
  readonly providerCacheMisses: number;
  readonly hitRate: number;
  readonly warmHitRate: number;
  readonly cachedTokensTotal: number;
  readonly uncachedTokensTotal: number;
  readonly source: TrackerTokenSource;
  readonly lastPrefixHash: string | null;
  readonly lastSemiStaticHash: string | null;
}

const DEFAULT_VOLATILE_KEYS: ReadonlyArray<string> = [
  "timestamp",
  "current_time",
  "currentTime",
  "current_date",
  "currentDate",
  "now",
  "date",
  "generated_at",
  "generatedAt",
  "created_at",
  "createdAt",
  "nonce",
  "request_id",
  "requestId",
  "x_request_id",
  "x-request-id",
  "trace_id",
  "traceId",
  "invocation_id",
  "invocationId",
  "run_id",
  "runId",
  "session_nonce",
  "sessionNonce",
  "ephemeral_id",
  "ephemeralId",
  "turn",
  "turn_id",
  "turnId",
  "turn_index",
  "turnIndex",
  "turn_number",
  "turnNumber",
  "turn_count",
  "turnCount",
  "turn_counter",
  "turnCounter",
  "step",
  "step_number",
  "stepNumber",
  "step_index",
  "stepIndex",
  "iteration",
  "attempt",
  "counter",
];

const ISO_TIMESTAMP_RE =
  /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:?\d{2})\b/gu;

export function estimateTextTokens(text: string): number {
  if (text.length === 0) return 0;
  return Math.ceil(text.length / 4);
}

export function sha256Hex(value: string): string {
  return NodeCrypto.createHash("sha256").update(value, "utf8").digest("hex");
}

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function canonicalizeValue(
  value: unknown,
  volatileKeySet: ReadonlySet<string>,
  stripped: Set<string>,
): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeValue(item, volatileKeySet, stripped));
  }
  if (!isPlainRecord(value)) {
    if (typeof value === "string" && ISO_TIMESTAMP_RE.test(value)) {
      ISO_TIMESTAMP_RE.lastIndex = 0;
      const cleaned = value.replace(ISO_TIMESTAMP_RE, "").trim();
      stripped.add("iso_timestamp");
      return cleaned;
    }
    return value;
  }
  const out: Record<string, unknown> = {};
  const sortedKeys = Object.keys(value).sort();
  for (const key of sortedKeys) {
    const lowerKey = key.toLowerCase();
    if (volatileKeySet.has(lowerKey)) {
      stripped.add(key);
      continue;
    }
    out[key] = canonicalizeValue(value[key], volatileKeySet, stripped);
  }
  return out;
}

function canonicalJsonStringify(
  value: unknown,
  volatileKeySet: ReadonlySet<string>,
  stripped: Set<string>,
): string {
  return JSON.stringify(canonicalizeValue(value, volatileKeySet, stripped));
}

export function stripVolatilePrefixFields(
  text: string,
  extraKeys?: ReadonlyArray<string>,
): {
  readonly cleaned: string;
  readonly strippedFields: ReadonlyArray<string>;
} {
  if (text.length === 0) {
    return { cleaned: "", strippedFields: [] };
  }

  const allKeys = [
    ...DEFAULT_VOLATILE_KEYS,
    ...(extraKeys ?? []).map((k) => k.trim()).filter((k) => k.length > 0),
  ];
  const volatileKeySet = new Set(allKeys.map((k) => k.toLowerCase()));
  const stripped = new Set<string>();

  const trimmed = text.trim();
  if (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  ) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      const canonical = canonicalJsonStringify(parsed, volatileKeySet, stripped);
      return {
        cleaned: canonical,
        strippedFields: Array.from(stripped),
      };
    } catch {
      // Fall through to text-level volatile stripping.
    }
  }

  const keyPattern = allKeys.map(escapeRegExp).join("|");

  // 1) Remove XML-like volatile blocks e.g. <timestamp>...</timestamp>, <nonce>...</nonce>, <turn>3</turn>
  const xmlRe = new RegExp(
    `<(${keyPattern})\\b[^>]*>[\\s\\S]*?<\\/\\1>`,
    "giu",
  );
  let working = text.replace(xmlRe, (_m, keyName: string) => {
    stripped.add(keyName);
    return "";
  });

  // 2) Remove bracketed volatile tags e.g. [timestamp: ...], [turn=3], [nonce: abc]
  const bracketRe = new RegExp(
    `\\[(${keyPattern})\\s*[:=][^\\]]*\\]`,
    "giu",
  );
  working = working.replace(bracketRe, (_m, keyName: string) => {
    stripped.add(keyName);
    return "";
  });

  // 3) Remove JSON-style key/value fields embedded in prose/prompts
  const jsonFieldRe = new RegExp(
    `"(?:${keyPattern})"\\s*:\\s*(?:"(?:[^"\\\\]|\\\\.)*"|-?\\d+(?:\\.\\d+)?|true|false|null)\\s*,?`,
    "giu",
  );
  working = working.replace(jsonFieldRe, (match) => {
    const keyMatch = /^"([^"]+)"/u.exec(match);
    if (keyMatch?.[1]) stripped.add(keyMatch[1]);
    return "";
  });

  // 4) Remove whole metadata lines like "Timestamp: 2026-..." or "- nonce = abc"
  const lineKeyRe = new RegExp(
    `^\\s*(?:[-*]\\s*)?(${keyPattern})\\s*[:=]\\s*.*$`,
    "iu",
  );
  // Also strip phrasing like "Turn 3 of 10" or "Turn #4" when on its own metadata line or prefix token
  const turnPhraseLineRe = /^\s*(?:[-*]\s*)?turn\s*(?:#\s*)?\d+(?:\s*(?:\/|of)\s*\d+)?\s*$/iu;
  const keptLines: string[] = [];
  for (const rawLine of working.split(/\r?\n/u)) {
    const lineMatch = lineKeyRe.exec(rawLine);
    if (lineMatch) {
      if (lineMatch[1]) stripped.add(lineMatch[1]);
      continue;
    }
    if (turnPhraseLineRe.test(rawLine)) {
      stripped.add("turn");
      continue;
    }

    // 5) Inline key=value / key:value tokens (e.g. "nonce=abc123", "turn=5")
    const inlineTokenRe = new RegExp(
      `(?:^|\\s)(${keyPattern})\\s*[:=]\\s*(?:"[^"]*"|'[^']*'|[^\\s,;\\])]+)`,
      "giu",
    );
    let cleanedLine = rawLine.replace(inlineTokenRe, (_m, keyName: string) => {
      stripped.add(keyName);
      return "";
    });

    // 6) Inline "Turn N" / "(turn 4)" tokens
    cleanedLine = cleanedLine.replace(
      /\(\s*turn\s*(?:#\s*)?\d+(?:\s*(?:\/|of)\s*\d+)?\s*\)/giu,
      () => {
        stripped.add("turn");
        return "";
      },
    );

    // 7) Inline ISO timestamps
    cleanedLine = cleanedLine.replace(ISO_TIMESTAMP_RE, () => {
      stripped.add("iso_timestamp");
      return "";
    });

    // Normalize JSON trailing commas if embedded JSON snippets were stripped
    cleanedLine = cleanedLine
      .replace(/,\s*([}\]])/gu, "$1")
      .replace(/([{\[])\s*,/gu, "$1")
      .replace(/[ \t]{2,}/gu, " ")
      .trimEnd();

    if (cleanedLine.trim().length > 0) {
      keptLines.push(cleanedLine);
    }
  }

  return {
    cleaned: keptLines.join("\n").trim(),
    strippedFields: Array.from(stripped),
  };
}

function isPrebuiltCanonicalContext(
  value: CanonicalPromptContextInput | CanonicalPromptContext,
): value is CanonicalPromptContext {
  return (
    typeof (value as CanonicalPromptContext).prefixHash === "string" &&
    typeof (value as CanonicalPromptContext).semiStaticHash === "string" &&
    typeof (value as CanonicalPromptContext).staticPrefix === "string"
  );
}

/**
 * Separates prompt context into deterministic `staticPrefix`, `semiStaticBlock`, and `dynamicTail`,
 * stripping volatile fields (timestamps, nonces, turn counters) from the cacheable prefix blocks so
 * SHA-256 `prefixHash` and `semiStaticHash` remain stable across turns.
 */
export function buildCanonicalPromptContext(
  input: CanonicalPromptContextInput,
): CanonicalPromptContext {
  const volatileKeys = input.stripKeys;
  const allKeys = [
    ...DEFAULT_VOLATILE_KEYS,
    ...(volatileKeys ?? []).map((k) => k.trim()).filter((k) => k.length > 0),
  ];
  const volatileKeySet = new Set(allKeys.map((k) => k.toLowerCase()));
  const stripped = new Set<string>();

  const staticParts: string[] = [];
  const pushStripped = (raw: string | undefined): void => {
    if (!raw || raw.trim().length === 0) return;
    const res = stripVolatilePrefixFields(raw, volatileKeys);
    for (const f of res.strippedFields) stripped.add(f);
    if (res.cleaned.length > 0) {
      staticParts.push(res.cleaned);
    }
  };

  pushStripped(input.staticPrefix);
  pushStripped(input.systemPrompt);
  pushStripped(input.repoPolicy);
  if (input.staticInstructions) {
    for (const instruction of input.staticInstructions) {
      pushStripped(instruction);
    }
  }
  if (input.toolDefinitions && input.toolDefinitions.length > 0) {
    const normalizedTools = input.toolDefinitions.map((tool) => {
      if (typeof tool === "string") {
        const res = stripVolatilePrefixFields(tool, volatileKeys);
        for (const f of res.strippedFields) stripped.add(f);
        return res.cleaned;
      }
      return canonicalJsonStringify(tool, volatileKeySet, stripped);
    });
    const nonEmptyTools = normalizedTools.filter((item) => item.length > 0);
    if (nonEmptyTools.length > 0) {
      staticParts.push(`[Tools]\n${nonEmptyTools.join("\n")}`);
    }
  }

  const semiStaticParts: string[] = [];
  if (input.semiStaticBlock && input.semiStaticBlock.trim().length > 0) {
    const res = stripVolatilePrefixFields(input.semiStaticBlock, volatileKeys);
    for (const f of res.strippedFields) stripped.add(f);
    if (res.cleaned.length > 0) semiStaticParts.push(res.cleaned);
  }
  if (input.semiStaticContext !== undefined) {
    if (typeof input.semiStaticContext === "string") {
      const res = stripVolatilePrefixFields(input.semiStaticContext, volatileKeys);
      for (const f of res.strippedFields) stripped.add(f);
      if (res.cleaned.length > 0) semiStaticParts.push(res.cleaned);
    } else {
      const serialized = canonicalJsonStringify(input.semiStaticContext, volatileKeySet, stripped);
      if (serialized.length > 2) semiStaticParts.push(serialized);
    }
  }
  if (input.pinnedFiles && input.pinnedFiles.length > 0) {
    const sortedPinned = [...input.pinnedFiles].sort((a, b) => a.path.localeCompare(b.path));
    const lines = sortedPinned.map((file) => {
      const hashPart = file.contentHash ? ` (${file.contentHash})` : "";
      const summaryPart = file.summary
        ? `: ${stripVolatilePrefixFields(file.summary, volatileKeys).cleaned}`
        : "";
      return `- ${file.path}${hashPart}${summaryPart}`;
    });
    semiStaticParts.push(`[Pinned Files]\n${lines.join("\n")}`);
  }

  const dynamicParts: string[] = [];
  if (input.turnMessages) {
    for (const msg of input.turnMessages) {
      if (msg.trim().length > 0) dynamicParts.push(msg.trim());
    }
  }
  if (input.dynamicTail && input.dynamicTail.trim().length > 0) {
    dynamicParts.push(input.dynamicTail.trim());
  }
  if (input.currentTurnInput && input.currentTurnInput.trim().length > 0) {
    dynamicParts.push(input.currentTurnInput.trim());
  }
  if (input.volatileMetadata && Object.keys(input.volatileMetadata).length > 0) {
    dynamicParts.push(`[Turn Metadata] ${JSON.stringify(input.volatileMetadata)}`);
  }

  const staticPrefix = staticParts.join("\n\n");
  const semiStaticBlock = semiStaticParts.join("\n\n");
  const dynamicTail = dynamicParts.join("\n\n");

  const fullPrompt = [staticPrefix, semiStaticBlock, dynamicTail]
    .filter((segment) => segment.length > 0)
    .join("\n\n");

  const prefixHash = sha256Hex(staticPrefix);
  const semiStaticHash = sha256Hex(semiStaticBlock);
  const combinedPrefixHash = sha256Hex(`${staticPrefix}\n\n${semiStaticBlock}`);
  const tailHash = sha256Hex(dynamicTail);

  const staticTokensEstimate = estimateTextTokens(staticPrefix);
  const semiStaticTokensEstimate = estimateTextTokens(semiStaticBlock);
  const dynamicTokensEstimate = estimateTextTokens(dynamicTail);
  const totalTokensEstimate = estimateTextTokens(fullPrompt);

  return {
    staticPrefix,
    semiStaticBlock,
    dynamicTail,
    fullPrompt,
    prefixHash,
    semiStaticHash,
    combinedPrefixHash,
    tailHash,
    staticTokensEstimate,
    semiStaticTokensEstimate,
    dynamicTokensEstimate,
    totalTokensEstimate,
    strippedVolatileFields: Array.from(stripped).sort(),
  };
}

function round4(value: number): number {
  return Number(value.toFixed(4));
}

function resolveTurnContext(input: PromptCacheTurnInput): CanonicalPromptContext {
  if (input.context) {
    if (isPrebuiltCanonicalContext(input.context)) {
      return input.context;
    }
    return buildCanonicalPromptContext(input.context);
  }
  return buildCanonicalPromptContext({
    ...(input.rawStaticPrefix !== undefined ? { staticPrefix: input.rawStaticPrefix } : {}),
    ...(input.rawSemiStaticBlock !== undefined
      ? { semiStaticBlock: input.rawSemiStaticBlock }
      : {}),
    ...(input.rawDynamicTail !== undefined ? { dynamicTail: input.rawDynamicTail } : {}),
  });
}

export class PromptCacheTracker {
  private readonly defaultThreadId: string | undefined;
  private readonly defaultModel: string;
  private readonly defaultTraceFilePath: string | undefined;
  private readonly defaultSkipTraceWrite: boolean;

  private turns = 0;
  private hits = 0;
  private misses = 0;
  private prefixBreaks = 0;
  private providerCacheMisses = 0;
  private warmHits = 0;
  private cachedTokensTotal = 0;
  private uncachedTokensTotal = 0;
  private seenActual = false;
  private seenEstimated = false;
  private lastPrefixHash: string | null = null;
  private lastStaticPrefix = "";
  private lastSemiStaticHash: string | null = null;
  private lastSemiStaticLength = 0;

  constructor(options: PromptCacheTrackerOptions = {}) {
    this.defaultThreadId = options.threadId;
    this.defaultModel = options.model ?? "system0-prompt-cache";
    this.defaultTraceFilePath = options.traceFilePath;
    this.defaultSkipTraceWrite = options.skipTraceWrite === true;
  }

  reset(): void {
    this.turns = 0;
    this.hits = 0;
    this.misses = 0;
    this.prefixBreaks = 0;
    this.providerCacheMisses = 0;
    this.warmHits = 0;
    this.cachedTokensTotal = 0;
    this.uncachedTokensTotal = 0;
    this.seenActual = false;
    this.seenEstimated = false;
    this.lastPrefixHash = null;
    this.lastStaticPrefix = "";
    this.lastSemiStaticHash = null;
    this.lastSemiStaticLength = 0;
  }

  evaluateTurn(input: PromptCacheTurnInput): PromptCacheTurnResult {
    const context = resolveTurnContext(input);
    this.turns += 1;
    const turnIndex = this.turns;

    const actualCached =
      typeof input.actualUsage?.cachedInputTokens === "number" &&
      Number.isFinite(input.actualUsage.cachedInputTokens)
        ? Math.max(0, Math.round(input.actualUsage.cachedInputTokens))
        : undefined;
    const actualUncached =
      typeof input.actualUsage?.uncachedInputTokens === "number" &&
      Number.isFinite(input.actualUsage.uncachedInputTokens)
        ? Math.max(0, Math.round(input.actualUsage.uncachedInputTokens))
        : undefined;

    const hasActual = actualCached !== undefined || actualUncached !== undefined;
    const source: TokenAccountingSource = hasActual ? "actual" : "estimated";
    if (hasActual) this.seenActual = true;
    else this.seenEstimated = true;

    let staticPrefixHit = false;
    let semiStaticHit = false;
    let prefixBreak = false;
    let semiStaticBreak = false;
    let breakReason: string | null = null;
    let providerCacheMiss = false;
    let missReason: string | null = null;
    let cacheHit = false;

    if (turnIndex === 1) {
      if (actualCached !== undefined && actualCached > 0) {
        cacheHit = true;
        staticPrefixHit = true;
        semiStaticHit = context.semiStaticBlock.length > 0;
      } else {
        cacheHit = false;
      }
    } else {
      const prevPrefixHash = this.lastPrefixHash;
      const prevSemiStaticHash = this.lastSemiStaticHash;

      if (context.staticPrefix.length === 0) {
        staticPrefixHit = false;
        cacheHit = false;
        if (this.lastStaticPrefix.length > 0) {
          prefixBreak = true;
          breakReason = "static_prefix_cleared";
        } else {
          breakReason = "empty_static_prefix";
        }
      } else if (context.prefixHash !== prevPrefixHash) {
        staticPrefixHit = false;
        semiStaticHit = false;
        cacheHit = false;
        prefixBreak = true;
        const lenDelta = context.staticPrefix.length - this.lastStaticPrefix.length;
        breakReason = `static_prefix_changed (len_delta=${lenDelta >= 0 ? "+" : ""}${lenDelta}, prev=${prevPrefixHash?.slice(0, 8) ?? "none"}, next=${context.prefixHash.slice(0, 8)})`;
      } else {
        staticPrefixHit = true;
        if (context.semiStaticBlock.length > 0 && this.lastSemiStaticLength > 0) {
          if (context.semiStaticHash === prevSemiStaticHash) {
            semiStaticHit = true;
          } else {
            semiStaticHit = false;
            semiStaticBreak = true;
            breakReason = `semi_static_changed (prev=${prevSemiStaticHash?.slice(0, 8) ?? "none"}, next=${context.semiStaticHash.slice(0, 8)})`;
          }
        } else if (context.semiStaticBlock.length === 0 && this.lastSemiStaticLength === 0) {
          semiStaticHit = true;
        } else {
          semiStaticHit = false;
          semiStaticBreak = true;
          breakReason = "semi_static_presence_changed";
        }

        if (hasActual && actualCached === 0 && (actualUncached ?? 0) > 0) {
          cacheHit = false;
          staticPrefixHit = false;
          semiStaticHit = false;
          providerCacheMiss = true;
          missReason = "provider_reported_zero_cached_tokens";
        } else {
          cacheHit = true;
        }
      }
    }

    let cachedTokens: number;
    let uncachedTokens: number;
    if (hasActual) {
      cachedTokens = actualCached ?? 0;
      uncachedTokens =
        actualUncached ?? Math.max(0, context.totalTokensEstimate - cachedTokens);
    } else if (cacheHit) {
      cachedTokens =
        (staticPrefixHit ? context.staticTokensEstimate : 0) +
        (semiStaticHit ? context.semiStaticTokensEstimate : 0);
      uncachedTokens = Math.max(0, context.totalTokensEstimate - cachedTokens);
    } else {
      cachedTokens = 0;
      uncachedTokens = context.totalTokensEstimate;
    }

    if (cacheHit) {
      this.hits += 1;
      if (turnIndex > 1) {
        this.warmHits += 1;
      }
    } else {
      this.misses += 1;
    }
    if (prefixBreak) {
      this.prefixBreaks += 1;
    }
    if (providerCacheMiss) {
      this.providerCacheMisses += 1;
    }

    this.cachedTokensTotal += cachedTokens;
    this.uncachedTokensTotal += uncachedTokens;
    this.lastPrefixHash = context.prefixHash;
    this.lastStaticPrefix = context.staticPrefix;
    this.lastSemiStaticHash = context.semiStaticHash;
    this.lastSemiStaticLength = context.semiStaticBlock.length;

    const totalForTurn = cachedTokens + uncachedTokens;
    const prefixPreservationScore =
      turnIndex === 1 && !cacheHit
        ? context.staticPrefix.length > 0
          ? 1
          : 0
        : totalForTurn > 0
          ? round4(cachedTokens / totalForTurn)
          : staticPrefixHit
            ? 1
            : 0;

    const hitRate = round4(this.hits / this.turns);

    return {
      turnIndex,
      context,
      cacheHit,
      staticPrefixHit,
      semiStaticHit,
      prefixBreak,
      semiStaticBreak,
      breakReason,
      providerCacheMiss,
      missReason,
      cachedTokens,
      uncachedTokens,
      source,
      prefixPreservationScore,
      hitRate,
    };
  }

  buildDecisionTrace(
    result: PromptCacheTurnResult,
    options?: {
      readonly model?: string;
      readonly threadId?: string;
      readonly latencyMs?: number;
    },
  ): DecisionTraceRecord {
    const model = options?.model ?? this.defaultModel;
    const threadId = options?.threadId ?? this.defaultThreadId;
    const score = Math.min(1, Math.max(0, result.prefixPreservationScore));
    const confidence = result.source === "actual" ? 1 : 0.85;

    return {
      schema_version: DECISION_TRACE_SCHEMA_VERSION,
      trace_id: `tucana-cache-${NodeCrypto.randomUUID()}`,
      timestamp: new Date().toISOString(),
      source: "tucana-code",
      model,
      model_mode: "local",
      latency_ms: options?.latencyMs ?? 0,
      cost_usd: 0,
      primitive: "score",
      schema_name: "prompt_cache_preservation",
      input_state: {
        turn_index: result.turnIndex,
        prefix_hash: result.context.prefixHash,
        semi_static_hash: result.context.semiStaticHash,
        static_tokens_estimate: result.context.staticTokensEstimate,
        semi_static_tokens_estimate: result.context.semiStaticTokensEstimate,
        dynamic_tokens_estimate: result.context.dynamicTokensEstimate,
        stripped_volatile_fields: result.context.strippedVolatileFields,
      },
      prediction: {
        value: score,
        probabilities: {
          cache_hit: result.cacheHit ? 1 : 0,
          cache_miss: result.cacheHit ? 0 : 1,
          preservation_ratio: score,
        },
        confidence,
      },
      human_feedback: null,
      metadata: {
        ...(threadId ? { thread_id: threadId } : {}),
        cache_hit: result.cacheHit,
        prefix_break: result.prefixBreak,
        semi_static_break: result.semiStaticBreak,
        ...(result.breakReason ? { break_reason: result.breakReason } : {}),
        provider_cache_miss: result.providerCacheMiss,
        ...(result.missReason ? { miss_reason: result.missReason } : {}),
        provider_cache_misses: this.providerCacheMisses,
        cached_tokens: result.cachedTokens,
        uncached_tokens: result.uncachedTokens,
        token_source: result.source,
        hit_rate: result.hitRate,
        tags: [
          "efficiency",
          "prompt_cache",
          result.cacheHit ? "cache_hit" : "cache_miss",
          ...(result.prefixBreak ? ["prefix_break"] : []),
          ...(result.providerCacheMiss ? ["provider_cache_miss"] : []),
          `source:${result.source}`,
        ],
      },
    };
  }

  async recordTurn(input: PromptCacheTurnInput): Promise<PromptCacheTurnResult> {
    const start = performance.now();
    const result = this.evaluateTurn(input);
    const skipTraceWrite = input.skipTraceWrite ?? this.defaultSkipTraceWrite;
    const traceFilePath = input.traceFilePath ?? this.defaultTraceFilePath;

    if (!skipTraceWrite && traceFilePath !== undefined) {
      const resolvedPath =
        traceFilePath.trim().length > 0 ? traceFilePath : resolveDefaultTracePath();
      const resolvedThreadId = input.threadId ?? this.defaultThreadId;
      const trace = this.buildDecisionTrace(result, {
        model: input.model ?? this.defaultModel,
        ...(resolvedThreadId ? { threadId: resolvedThreadId } : {}),
        latencyMs: Number((performance.now() - start).toFixed(3)),
      });
      await appendChainedDecisionTraceJsonl(resolvedPath, trace);
      return { ...result, traceId: trace.trace_id };
    }

    return result;
  }

  async trackTurn(input: PromptCacheTurnInput): Promise<PromptCacheTurnResult> {
    return this.recordTurn(input);
  }

  getStats(): PromptCacheStats {
    const source: TrackerTokenSource =
      this.seenActual && this.seenEstimated
        ? "mixed"
        : this.seenActual
          ? "actual"
          : this.seenEstimated
            ? "estimated"
            : "none";
    const warmTurns = Math.max(0, this.turns - 1);
    return {
      turns: this.turns,
      hits: this.hits,
      misses: this.misses,
      prefixBreaks: this.prefixBreaks,
      providerCacheMisses: this.providerCacheMisses,
      hitRate: this.turns > 0 ? round4(this.hits / this.turns) : 0,
      warmHitRate: warmTurns > 0 ? round4(this.warmHits / warmTurns) : 0,
      cachedTokensTotal: this.cachedTokensTotal,
      uncachedTokensTotal: this.uncachedTokensTotal,
      source,
      lastPrefixHash: this.lastPrefixHash,
      lastSemiStaticHash: this.lastSemiStaticHash,
    };
  }
}
