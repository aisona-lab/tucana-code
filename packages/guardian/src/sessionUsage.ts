// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect local-only usage log parser (0 network calls).
import * as NodeFS from "node:fs/promises";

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

function extractUsageObject(raw: JsonRecord): JsonRecord | undefined {
  if (isRecord(raw.message) && isRecord(raw.message.usage)) {
    return raw.message.usage;
  }
  if (isRecord(raw.usage)) {
    return raw.usage;
  }
  if (isRecord(raw.token_usage)) {
    return raw.token_usage;
  }
  return undefined;
}

function extractTokens(raw: JsonRecord, usageObj: JsonRecord | undefined): ExtractedTokens | undefined {
  if (usageObj) {
    const promptTokens =
      finiteNumber(usageObj.input_tokens) ??
      finiteNumber(usageObj.prompt_tokens);
    const completionTokens =
      finiteNumber(usageObj.output_tokens) ??
      finiteNumber(usageObj.completion_tokens);

    if (promptTokens !== undefined || completionTokens !== undefined) {
      const promptDetails = isRecord(usageObj.prompt_tokens_details)
        ? usageObj.prompt_tokens_details
        : isRecord(usageObj.input_tokens_details)
          ? usageObj.input_tokens_details
          : undefined;
      const cacheRead =
        finiteNumber(usageObj.cache_read_input_tokens) ??
        finiteNumber(promptDetails?.cached_tokens) ??
        0;
      const cacheCreate = finiteNumber(usageObj.cache_creation_input_tokens) ?? 0;

      // OpenAI/OpenRouter prompt_tokens includes cached_tokens; Anthropic input_tokens excludes cache_read.
      const isOpenAiShape = finiteNumber(usageObj.prompt_tokens) !== undefined;
      const baseInput = promptTokens ?? 0;
      const uncached = isOpenAiShape
        ? Math.max(0, baseInput - cacheRead)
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

function parseSingleUsageObject(
  raw: JsonRecord,
  options: {
    readonly threadId?: string;
    readonly provider?: string;
    readonly now: Date;
  },
): UsageEntry | undefined {
  const usageObj = extractUsageObject(raw);
  const reportedCost =
    finiteNumber(raw.costUSD) ??
    finiteNumber(raw.cost_usd) ??
    finiteNumber(raw.total_cost) ??
    finiteNumber(raw.cost) ??
    (usageObj
      ? finiteNumber(usageObj.total_cost) ??
        finiteNumber(usageObj.costUSD) ??
        finiteNumber(usageObj.cost_usd) ??
        finiteNumber(usageObj.cost)
      : undefined);

  const tokens = extractTokens(raw, usageObj);

  // Skip non-usage log events (e.g., Claude Code user/system/snapshot lines)
  if (reportedCost === undefined && !tokens) {
    return undefined;
  }

  const model =
    (isRecord(raw.message) ? nonEmptyString(raw.message.model) : undefined) ??
    nonEmptyString(raw.model) ??
    nonEmptyString(raw.model_id) ??
    "unknown";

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
      throw new Error(`Invalid JSON/JSONL usage log at line ${i + 1}: ${detail}`);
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
  const content = await NodeFS.readFile(filePath, "utf8");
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
