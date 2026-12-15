// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect local-only usage log parser (0 network calls).
import * as NodeFSP from "node:fs/promises";

import {
  computeModelSpendUsd,
  DEFAULT_FALLBACK_MODEL_RATE,
  recordUsageEntries,
  resolveModelRateCard,
  type BudgetState,
  type KillSwitchUsageSource,
  type UsageEntry,
  type UsageSource,
} from "./budget.ts";

export interface SessionUsageSummary {
  readonly filePath?: string;
  readonly totalCostUsd: number;
  readonly actualCostUsd: number;
  readonly estimatedCostUsd: number;
  readonly recordCount: number;
  readonly actualCount: number;
  readonly estimatedCount: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly source: KillSwitchUsageSource;
  readonly entries: ReadonlyArray<UsageEntry>;
}

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return value;
  }
  return undefined;
}

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.length > 0) return trimmed;
  }
  return undefined;
}

function normalizeTimestamp(raw: unknown, fallbackNow: Date): string {
  if (typeof raw === "string") {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) {
      return new Date(parsed).toISOString();
    }
  }
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    // Support both Unix seconds and Unix milliseconds.
    const ms = raw < 10_000_000_000 ? raw * 1000 : raw;
    return new Date(ms).toISOString();
  }
  return fallbackNow.toISOString();
}

function inferProvider(raw: JsonRecord, model: string, explicitProvider?: string): string | undefined {
  if (explicitProvider) return explicitProvider;
  const declared = nonEmptyString(raw.provider) ?? nonEmptyString(raw.provider_name);
  if (declared) return declared.toLowerCase();

  const lowerModel = model.toLowerCase();
  if (lowerModel.startsWith("anthropic/")) return "anthropic";
  if (lowerModel.startsWith("openai/")) return "openai";
  if (lowerModel.startsWith("deepseek/")) return "deepseek";
  if (lowerModel.startsWith("openrouter/")) return "openrouter";

  const id = nonEmptyString(raw.id);
  if (id?.startsWith("gen-") || finiteNumber(raw.total_cost) !== undefined) {
    return "openrouter";
  }
  if (isRecord(raw.message) || finiteNumber(raw.costUSD) !== undefined) {
    return "claude-code";
  }
  if (lowerModel.includes("claude")) return "anthropic";
  if (lowerModel.includes("gemini")) return "google";
  if (lowerModel.includes("grok")) return "xai";
  if (lowerModel.includes("deepseek")) return "deepseek";
  if (lowerModel.includes("gpt") || lowerModel.startsWith("o3") || lowerModel.startsWith("o4")) {
    return "openai";
  }
  return undefined;
}

interface ExtractedTokens {
  readonly uncachedInputTokens: number;
  readonly cachedInputTokens: number;
  readonly outputTokens: number;
  readonly exact: boolean;
}

function hasTopLevelUsageFields(raw: JsonRecord): boolean {
  return (
    finiteNumber(raw.input_tokens) !== undefined ||
    finiteNumber(raw.prompt_tokens) !== undefined ||
    finiteNumber(raw.output_tokens) !== undefined ||
    finiteNumber(raw.completion_tokens) !== undefined ||
    finiteNumber(raw.cache_read_input_tokens) !== undefined ||
    finiteNumber(raw.cache_read_tokens) !== undefined ||
    finiteNumber(raw.cached_tokens) !== undefined ||
    finiteNumber(raw.cached_input_tokens) !== undefined ||
    finiteNumber(raw.promptTokenCount) !== undefined ||
    finiteNumber(raw.prompt_token_count) !== undefined ||
    finiteNumber(raw.candidatesTokenCount) !== undefined ||
    finiteNumber(raw.candidates_token_count) !== undefined ||
    finiteNumber(raw.cachedContentTokenCount) !== undefined ||
    finiteNumber(raw.cached_content_token_count) !== undefined
  );
}

function extractUsageObject(raw: JsonRecord): JsonRecord | undefined {
  if (isRecord(raw.message)) {
    if (isRecord(raw.message.usage)) return raw.message.usage;
    if (isRecord(raw.message.usageMetadata)) return raw.message.usageMetadata;
    if (isRecord(raw.message.usage_metadata)) return raw.message.usage_metadata;
  }
  if (isRecord(raw.response)) {
    if (isRecord(raw.response.usage)) return raw.response.usage;
    if (isRecord(raw.response.usageMetadata)) return raw.response.usageMetadata;
    if (isRecord(raw.response.usage_metadata)) return raw.response.usage_metadata;
  }
  if (isRecord(raw.payload)) {
    if (isRecord(raw.payload.info) && isRecord(raw.payload.info.last_token_usage)) {
      return raw.payload.info.last_token_usage;
    }
    if (isRecord(raw.payload.usage)) return raw.payload.usage;
    if (isRecord(raw.payload.token_usage)) return raw.payload.token_usage;
    if (isRecord(raw.payload.usageMetadata)) return raw.payload.usageMetadata;
    if (isRecord(raw.payload.usage_metadata)) return raw.payload.usage_metadata;
  }
  if (isRecord(raw.info) && isRecord(raw.info.last_token_usage)) {
    return raw.info.last_token_usage;
  }
  if (isRecord(raw.usage)) {
    return raw.usage;
  }
  if (isRecord(raw.token_usage)) {
    return raw.token_usage;
  }
  if (isRecord(raw.tokenUsage)) {
    return raw.tokenUsage;
  }
  if (isRecord(raw.usageMetadata)) {
    return raw.usageMetadata;
  }
  if (isRecord(raw.usage_metadata)) {
    return raw.usage_metadata;
  }
  if (hasTopLevelUsageFields(raw)) {
    return raw;
  }
  return undefined;
}

function extractModelName(raw: JsonRecord): string {
  return (
    (isRecord(raw.message) ? nonEmptyString(raw.message.model) : undefined) ??
    (isRecord(raw.response)
      ? nonEmptyString(raw.response.modelVersion) ?? nonEmptyString(raw.response.model)
      : undefined) ??
    (isRecord(raw.payload)
      ? nonEmptyString(raw.payload.model) ??
        (isRecord(raw.payload.info) ? nonEmptyString(raw.payload.info.model) : undefined)
      : undefined) ??
    nonEmptyString(raw.model) ??
    nonEmptyString(raw.model_id) ??
    nonEmptyString(raw.modelName) ??
    nonEmptyString(raw.modelVersion) ??
    "unknown"
  );
}

function extractTokens(
  raw: JsonRecord,
  usageObj: JsonRecord | undefined,
  options?: { readonly allowHeuristic?: boolean },
): ExtractedTokens | undefined {
  if (usageObj) {
    // Gemini usageMetadata / usage_metadata shape
    const geminiPrompt =
      finiteNumber(usageObj.promptTokenCount) ?? finiteNumber(usageObj.prompt_token_count);
    const geminiCached =
      finiteNumber(usageObj.cachedContentTokenCount) ??
      finiteNumber(usageObj.cached_content_token_count);
    const geminiCandidates =
      finiteNumber(usageObj.candidatesTokenCount) ?? finiteNumber(usageObj.candidates_token_count);
    const geminiThoughts =
      finiteNumber(usageObj.thoughtsTokenCount) ?? finiteNumber(usageObj.thoughts_token_count);
    if (
      geminiPrompt !== undefined ||
      geminiCached !== undefined ||
      geminiCandidates !== undefined ||
      geminiThoughts !== undefined
    ) {
      const cached = geminiCached ?? 0;
      const promptTotal = geminiPrompt ?? 0;
      const uncached = promptTotal >= cached ? Math.max(0, promptTotal - cached) : promptTotal;
      return {
        uncachedInputTokens: uncached,
        cachedInputTokens: cached,
        outputTokens: (geminiCandidates ?? 0) + (geminiThoughts ?? 0),
        exact: true,
      };
    }

    const promptTokens =
      finiteNumber(usageObj.input_tokens) ?? finiteNumber(usageObj.prompt_tokens);
    const completionTokens =
      finiteNumber(usageObj.output_tokens) ?? finiteNumber(usageObj.completion_tokens);

    const promptDetails = isRecord(usageObj.prompt_tokens_details)
      ? usageObj.prompt_tokens_details
      : isRecord(usageObj.input_tokens_details)
        ? usageObj.input_tokens_details
        : undefined;
    const cacheRead =
      finiteNumber(usageObj.cache_read_input_tokens) ??
      finiteNumber(usageObj.cache_read_tokens) ??
      finiteNumber(usageObj.cached_input_tokens) ??
      finiteNumber(usageObj.cachedInputTokens) ??
      finiteNumber(promptDetails?.cached_tokens) ??
      finiteNumber(usageObj.cached_tokens) ??
      0;
    const cacheCreate =
      finiteNumber(usageObj.cache_creation_input_tokens) ??
      finiteNumber(usageObj.cache_creation_tokens) ??
      0;

    if (
      promptTokens !== undefined ||
      completionTokens !== undefined ||
      cacheRead > 0 ||
      cacheCreate > 0
    ) {
      const hasAnthropicCacheKeys =
        finiteNumber(usageObj.cache_read_input_tokens) !== undefined ||
        finiteNumber(usageObj.cache_creation_input_tokens) !== undefined ||
        finiteNumber(usageObj.cache_read_tokens) !== undefined ||
        finiteNumber(usageObj.cache_creation_tokens) !== undefined;
      // OpenAI/OpenRouter/Grok prompt_tokens & OpenAI Responses/Codex input_tokens include cached tokens;
      // Anthropic/Antigravity input_tokens excludes cache_read.
      const isInclusiveInputShape =
        finiteNumber(usageObj.prompt_tokens) !== undefined ||
        (!hasAnthropicCacheKeys &&
          (isRecord(usageObj.input_tokens_details) ||
            finiteNumber(usageObj.cached_input_tokens) !== undefined ||
            finiteNumber(usageObj.cachedInputTokens) !== undefined ||
            finiteNumber(usageObj.cached_tokens) !== undefined));
      const baseInput = promptTokens ?? 0;
      const uncached = isInclusiveInputShape
        ? cacheRead <= baseInput
          ? Math.max(0, baseInput - cacheRead)
          : baseInput
        : baseInput + cacheCreate;

      return {
        uncachedInputTokens: uncached,
        cachedInputTokens: cacheRead,
        outputTokens: completionTokens ?? 0,
        exact: true,
      };
    }
  }

  // OpenRouter generation/activity top-level token fields
  const nativePrompt =
    finiteNumber(raw.native_tokens_prompt) ?? finiteNumber(raw.tokens_prompt);
  const nativeCompletion =
    finiteNumber(raw.native_tokens_completion) ?? finiteNumber(raw.tokens_completion);
  if (nativePrompt !== undefined || nativeCompletion !== undefined) {
    const nativeCached = finiteNumber(raw.native_tokens_cached) ?? 0;
    return {
      uncachedInputTokens: Math.max(0, (nativePrompt ?? 0) - nativeCached),
      cachedInputTokens: nativeCached,
      outputTokens: nativeCompletion ?? 0,
      exact: true,
    };
  }

  if (options?.allowHeuristic === false) {
    return undefined;
  }

  // Heuristic fallback fields (character/estimated token records)
  const estInput =
    finiteNumber(raw.estimated_input_tokens) ?? finiteNumber(raw.estimatedInputTokens);
  const estOutput =
    finiteNumber(raw.estimated_output_tokens) ?? finiteNumber(raw.estimatedOutputTokens);
  if (estInput !== undefined || estOutput !== undefined) {
    return {
      uncachedInputTokens: estInput ?? 0,
      cachedInputTokens: 0,
      outputTokens: estOutput ?? 0,
      exact: false,
    };
  }

  const promptText =
    nonEmptyString(raw.prompt) ?? nonEmptyString(raw.input) ?? nonEmptyString(raw.text);
  const outputText =
    nonEmptyString(raw.completion) ?? nonEmptyString(raw.output) ?? nonEmptyString(raw.response);
  if (promptText || outputText) {
    return {
      uncachedInputTokens: promptText ? Math.ceil(promptText.length / 4) : 0,
      cachedInputTokens: 0,
      outputTokens: outputText ? Math.ceil(outputText.length / 4) : 0,
      exact: false,
    };
  }

  return undefined;
}

function extractReportedCost(raw: JsonRecord, usageObj: JsonRecord | undefined): number | undefined {
  return (
    finiteNumber(raw.costUSD) ??
    finiteNumber(raw.cost_usd) ??
    finiteNumber(raw.total_cost) ??
    finiteNumber(raw.cost) ??
    (usageObj && usageObj !== raw
      ? finiteNumber(usageObj.total_cost) ??
        finiteNumber(usageObj.costUSD) ??
        finiteNumber(usageObj.cost_usd) ??
        finiteNumber(usageObj.cost)
      : undefined)
  );
}

function parseSingleUsageObject(
  raw: JsonRecord,
  options: {
    readonly threadId?: string;
    readonly provider?: string;
    readonly now: Date;
  },
): UsageEntry | undefined {
  const usageObj = extractUsageObject(raw);
  const reportedCost = extractReportedCost(raw, usageObj);

  const tokens = extractTokens(raw, usageObj);

  // Skip non-usage log events (e.g., Claude Code user/system/snapshot lines)
  if (reportedCost === undefined && !tokens) {
    return undefined;
  }

  const model = extractModelName(raw);

  const explicitSource =
    raw.source === "actual" || raw.source === "estimated"
      ? raw.source
      : raw.estimated === true || raw.is_estimated === true
        ? "estimated"
        : undefined;

  let costUsd: number;
  let source: UsageSource;

  if (reportedCost !== undefined) {
    costUsd = Number(reportedCost.toFixed(8));
    source = explicitSource ?? "actual";
  } else if (tokens) {
    const resolved = resolveModelRateCard(model);
    if (resolved.matched) {
      costUsd = computeModelSpendUsd({
        model,
        uncachedInputTokens: tokens.uncachedInputTokens,
        cachedInputTokens: tokens.cachedInputTokens,
        outputTokens: tokens.outputTokens,
        customRate: resolved.rate,
      });
      source = explicitSource ?? (tokens.exact ? "actual" : "estimated");
    } else {
      costUsd = computeModelSpendUsd({
        model,
        uncachedInputTokens: tokens.uncachedInputTokens,
        cachedInputTokens: tokens.cachedInputTokens,
        outputTokens: tokens.outputTokens,
        customRate: DEFAULT_FALLBACK_MODEL_RATE,
      });
      source = explicitSource ?? "estimated";
    }
  } else {
    return undefined;
  }

  const threadId =
    options.threadId ??
    nonEmptyString(raw.threadId) ??
    nonEmptyString(raw.thread_id) ??
    nonEmptyString(raw.sessionId) ??
    nonEmptyString(raw.session_id);

  const provider = inferProvider(raw, model, options.provider);
  const timestamp = normalizeTimestamp(
    raw.timestamp ?? raw.created_at ?? raw.created,
    options.now,
  );
  const totalInputTokens = tokens
    ? tokens.uncachedInputTokens + tokens.cachedInputTokens
    : undefined;

  return {
    timestamp,
    model,
    costUsd,
    source,
    ...(threadId ? { threadId } : {}),
    ...(totalInputTokens !== undefined ? { inputTokens: totalInputTokens } : {}),
    ...(tokens ? { outputTokens: tokens.outputTokens } : {}),
    ...(provider ? { provider } : {}),
  };
}

function extractCandidateObjects(content: string): JsonRecord[] {
  const trimmed = content.trim();
  if (!trimmed) return [];

  // Try whole-document JSON first (object, array, or { data/records/entries: [...] })
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.filter(isRecord);
      }
      if (isRecord(parsed)) {
        const list =
          (Array.isArray(parsed.data) && parsed.data) ||
          (Array.isArray(parsed.records) && parsed.records) ||
          (Array.isArray(parsed.entries) && parsed.entries) ||
          (Array.isArray(parsed.generations) && parsed.generations) ||
          (Array.isArray(parsed.usages) && parsed.usages);
        if (list) {
          return list.filter(isRecord);
        }
        return [parsed];
      }
    } catch {
      // Fall through to JSONL parsing (multi-line JSON objects)
    }
  }

  const lines = trimmed
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const records: JsonRecord[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(`Invalid JSON/JSONL usage log at line ${i + 1}: ${detail}`, { cause: err });
    }
    if (isRecord(parsed)) {
      records.push(parsed);
    }
  }
  return records;
}

export function parseUsageLogContent(
  content: string,
  options?: {
    readonly threadId?: string;
    readonly provider?: string;
    readonly filePath?: string;
    readonly now?: Date;
  },
): SessionUsageSummary {
  const now = options?.now ?? new Date();
  const rawObjects = extractCandidateObjects(content);
  const entries: UsageEntry[] = [];

  for (const raw of rawObjects) {
    const entry = parseSingleUsageObject(raw, {
      ...(options?.threadId ? { threadId: options.threadId } : {}),
      ...(options?.provider ? { provider: options.provider } : {}),
      now,
    });
    if (entry) {
      entries.push(entry);
    }
  }

  let actualCostUsd = 0;
  let estimatedCostUsd = 0;
  let actualCount = 0;
  let estimatedCount = 0;
  let inputTokens = 0;
  let outputTokens = 0;

  for (const entry of entries) {
    if (entry.source === "actual") {
      actualCostUsd += entry.costUsd;
      actualCount += 1;
    } else {
      estimatedCostUsd += entry.costUsd;
      estimatedCount += 1;
    }
    inputTokens += entry.inputTokens ?? 0;
    outputTokens += entry.outputTokens ?? 0;
  }

  const source: KillSwitchUsageSource =
    actualCount > 0 && estimatedCount > 0
      ? "mixed"
      : actualCount > 0
        ? "actual"
        : estimatedCount > 0
          ? "estimated"
          : "none";

  return {
    ...(options?.filePath ? { filePath: options.filePath } : {}),
    totalCostUsd: Number((actualCostUsd + estimatedCostUsd).toFixed(8)),
    actualCostUsd: Number(actualCostUsd.toFixed(8)),
    estimatedCostUsd: Number(estimatedCostUsd.toFixed(8)),
    recordCount: entries.length,
    actualCount,
    estimatedCount,
    inputTokens,
    outputTokens,
    source,
    entries,
  };
}

export async function parseUsageLogFile(
  filePath: string,
  options?: {
    readonly threadId?: string;
    readonly provider?: string;
    readonly now?: Date;
  },
): Promise<SessionUsageSummary> {
  const content = await NodeFSP.readFile(filePath, "utf8");
  return parseUsageLogContent(content, {
    ...options,
    filePath,
  });
}

export async function ingestUsageLogFile(input: {
  readonly logFilePath: string;
  readonly budgetFilePath?: string;
  readonly threadId?: string;
  readonly provider?: string;
  readonly now?: Date;
}): Promise<{
  readonly parsed: SessionUsageSummary;
  readonly state: BudgetState;
}> {
  const parsed = await parseUsageLogFile(input.logFilePath, {
    ...(input.threadId ? { threadId: input.threadId } : {}),
    ...(input.provider ? { provider: input.provider } : {}),
    ...(input.now ? { now: input.now } : {}),
  });

  const state = await recordUsageEntries({
    entries: parsed.entries,
    ...(input.budgetFilePath ? { budgetFilePath: input.budgetFilePath } : {}),
  });

  return { parsed, state };
}

export interface IncrementalTranscriptUsage {
  readonly nextByteOffset: number;
  readonly inputTokens: number;
  readonly cachedInputTokens: number;
  readonly uncachedInputTokens: number;
  readonly outputTokens: number;
  readonly shadowCostUsd: number;
  readonly model: string | null;
  readonly exactRecords: number;
  readonly resetFromRotation: boolean;
}

function emptyIncrementalTranscriptUsage(
  nextByteOffset: number,
  resetFromRotation: boolean,
  fallbackModel?: string,
): IncrementalTranscriptUsage {
  const normalizedFallback = fallbackModel?.trim();
  return {
    nextByteOffset,
    inputTokens: 0,
    cachedInputTokens: 0,
    uncachedInputTokens: 0,
    outputTokens: 0,
    shadowCostUsd: 0,
    model: normalizedFallback && normalizedFallback.length > 0 ? normalizedFallback : null,
    exactRecords: 0,
    resetFromRotation,
  };
}

/**
 * Incrementally reads ONLY bytes `>= fromByteOffset` from a local JSONL transcript file
 * (resetting to 0 if the file shrunk/rotated). Supports Antigravity, Claude Code, Codex,
 * Gemini (`usageMetadata`), and Grok usage record shapes with zero network calls.
 */
export async function readIncrementalTranscriptUsage(
  transcriptPath: string,
  fromByteOffset = 0,
  options?: {
    readonly fallbackModel?: string;
  },
): Promise<IncrementalTranscriptUsage> {
  const trimmedPath = transcriptPath.trim();
  if (!trimmedPath) {
    return emptyIncrementalTranscriptUsage(0, false, options?.fallbackModel);
  }

  let stat: { readonly size: number; isFile(): boolean };
  try {
    stat = await NodeFSP.stat(trimmedPath);
  } catch {
    return emptyIncrementalTranscriptUsage(0, false, options?.fallbackModel);
  }
  if (!stat.isFile()) {
    return emptyIncrementalTranscriptUsage(0, false, options?.fallbackModel);
  }

  const safeFrom =
    typeof fromByteOffset === "number" && Number.isFinite(fromByteOffset) && fromByteOffset > 0
      ? Math.floor(fromByteOffset)
      : 0;
  const resetFromRotation = stat.size < safeFrom;
  const effectiveStart = resetFromRotation ? 0 : safeFrom;

  if (stat.size <= effectiveStart) {
    return emptyIncrementalTranscriptUsage(effectiveStart, resetFromRotation, options?.fallbackModel);
  }

  const bytesToRead = stat.size - effectiveStart;
  const buffer = Buffer.allocUnsafe(bytesToRead);
  let bytesRead = 0;
  const handle = await NodeFSP.open(trimmedPath, "r");
  try {
    while (bytesRead < bytesToRead) {
      const res = await handle.read(
        buffer,
        bytesRead,
        bytesToRead - bytesRead,
        effectiveStart + bytesRead,
      );
      if (res.bytesRead <= 0) break;
      bytesRead += res.bytesRead;
    }
  } finally {
    await handle.close();
  }

  const slice = bytesRead === bytesToRead ? buffer : buffer.subarray(0, bytesRead);

  let inputTokens = 0;
  let cachedInputTokens = 0;
  let uncachedInputTokens = 0;
  let outputTokens = 0;
  let shadowCostUsd = 0;
  let exactRecords = 0;
  let lastModel: string | null = null;
  const fallbackModel = options?.fallbackModel?.trim() || undefined;

  const consumeRecord = (raw: JsonRecord): void => {
    const usageObj = extractUsageObject(raw);
    const reportedCost = extractReportedCost(raw, usageObj);
    const tokens = extractTokens(raw, usageObj, { allowHeuristic: false });
    if (reportedCost === undefined && !tokens) {
      return;
    }

    const extractedModel = extractModelName(raw);
    if (extractedModel !== "unknown") {
      lastModel = extractedModel;
    }
    const effectiveModel =
      extractedModel !== "unknown" ? extractedModel : (lastModel ?? fallbackModel ?? "unknown");

    let recordCostUsd = 0;
    if (reportedCost !== undefined) {
      recordCostUsd = reportedCost;
    } else if (tokens) {
      const resolved = resolveModelRateCard(effectiveModel);
      recordCostUsd = computeModelSpendUsd({
        model: effectiveModel,
        uncachedInputTokens: tokens.uncachedInputTokens,
        cachedInputTokens: tokens.cachedInputTokens,
        outputTokens: tokens.outputTokens,
        customRate: resolved.matched ? resolved.rate : DEFAULT_FALLBACK_MODEL_RATE,
      });
    }

    if (tokens) {
      uncachedInputTokens += tokens.uncachedInputTokens;
      cachedInputTokens += tokens.cachedInputTokens;
      inputTokens += tokens.uncachedInputTokens + tokens.cachedInputTokens;
      outputTokens += tokens.outputTokens;
    }
    shadowCostUsd += recordCostUsd;
    exactRecords += 1;
  };

  let cursor = 0;
  let consumedBytes = 0;

  while (cursor < slice.length) {
    const nlIdx = slice.indexOf(0x0a, cursor);
    if (nlIdx === -1) {
      // Trailing bytes without newline: parse if complete valid JSON, else leave cursor before it
      const trailingText = slice.subarray(cursor).toString("utf8").trim();
      if (trailingText.length === 0) {
        consumedBytes = slice.length;
      } else {
        try {
          const parsed: unknown = JSON.parse(trailingText);
          consumedBytes = slice.length;
          if (isRecord(parsed)) {
            consumeRecord(parsed);
          }
        } catch {
          // Incomplete trailing line mid-write: keep cursor at start of trailing line for next read
        }
      }
      break;
    }

    const lineText = slice.subarray(cursor, nlIdx).toString("utf8").trim();
    cursor = nlIdx + 1;
    consumedBytes = cursor;
    if (lineText.length === 0) continue;
    try {
      const parsed: unknown = JSON.parse(lineText);
      if (isRecord(parsed)) {
        consumeRecord(parsed);
      }
    } catch {
      // Ignore corrupt/non-JSON transcript lines while advancing cursor cleanly
    }
  }

  return {
    nextByteOffset: effectiveStart + consumedBytes,
    inputTokens,
    cachedInputTokens,
    uncachedInputTokens,
    outputTokens,
    shadowCostUsd: Number(shadowCostUsd.toFixed(8)),
    model: lastModel ?? fallbackModel ?? null,
    exactRecords,
    resetFromRotation,
  };
}
