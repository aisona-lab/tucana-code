// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off -- Zero-Effect pure Node/TS CLI package.
import { createJevClient, type JevAdapterKind, type JevMode } from "@tucana/jev-core";

import { readTucanaConfig } from "./config.ts";
import {
  DEFAULT_AUTO_ALLOW_MIN,
  DEFAULT_AUTO_BLOCK_MAX,
  resolveGuardianProfile,
  type GuardianProfile,
} from "./policy.ts";

export type System1Verdict = "allow" | "block" | "escalate";

export interface System1Config {
  readonly profile?: GuardianProfile;
  readonly adapter?: JevAdapterKind;
  readonly kevUrl?: string;
  readonly localOpenAiUrl?: string;
  readonly kevModel?: string;
  readonly jevApiKey?: string;
  readonly jevBaseUrl?: string;
  readonly jevModel?: string;
  readonly timeoutMs?: number;
  readonly autoApproveThreshold?: number;
  readonly hardBlockThreshold?: number;
  readonly configFilePath?: string;
  readonly disableSavedConfig?: boolean;
  readonly fetchImpl?: typeof fetch;
}

export interface System1Decision {
  readonly verdict: System1Verdict;
  readonly adapter: JevAdapterKind | "fallback";
  readonly model: string;
  readonly modelMode: JevMode;
  readonly pSafe: number;
  readonly confidence: number;
  readonly latencyMs: number;
  readonly costUsd: number;
  readonly fallback: boolean;
  readonly reason: string;
  readonly errorDetail?: string;
}

export interface System1ModelProbeResult {
  readonly reachable: boolean;
  readonly models: ReadonlyArray<string>;
  readonly error?: string;
}

export const DEFAULT_LMSTUDIO_URL = "http://localhost:1234/v1";
export const DEFAULT_OLLAMA_URL = "http://127.0.0.1:11434";
const DEFAULT_JEV_BASE_URL = "https://api.typesafe.ai";
const DEFAULT_JEV_MODEL = "jev-latest";
const DEFAULT_KEV_MODEL = "kev-qwen-0.8b";
const DEFAULT_LOCAL_TIMEOUT_MS = 5000;
const DEFAULT_JEV_API_TIMEOUT_MS = 1500;
const DEFAULT_MODEL_PROBE_TIMEOUT_MS = 800;
const JEV_INPUT_USD_PER_1M = 0.042;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return Math.min(1, Math.max(0, value));
}

function estimateInputTokens(command: string, cwd: string | undefined): number {
  const promptChars = command.length + (cwd?.length ?? 0) + 180;
  return Math.max(64, Math.ceil(promptChars / 4));
}

function resolveVerdictFromProbability(
  pSafe: number,
  autoApproveThreshold: number,
  hardBlockThreshold: number,
): System1Verdict {
  if (pSafe >= autoApproveThreshold) return "allow";
  if (pSafe <= hardBlockThreshold) return "block";
  return "escalate";
}

export function isOpenAiCompatUrl(rawUrl: string): boolean {
  const normalized = rawUrl.trim().replace(/\/+$/, "").toLowerCase();
  return normalized.endsWith("/v1") || normalized.endsWith("/v1/chat/completions");
}

function normalizeHttpUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return trimmed;
  }
  return `http://${trimmed}`;
}

export function normalizeOpenAiCompatBaseUrl(rawUrl: string): string {
  const normalized = normalizeHttpUrl(rawUrl);
  const lower = normalized.toLowerCase();
  if (lower.endsWith("/v1/chat/completions")) {
    return normalized.slice(0, -"/chat/completions".length);
  }
  if (lower.endsWith("/v1")) {
    return normalized;
  }
  return `${normalized}/v1`;
}

function resolveModelsEndpointUrl(
  adapter: "local-openai-compat" | "local-ollama",
  baseUrl: string,
): string {
  const normalized = normalizeHttpUrl(baseUrl);
  if (adapter === "local-ollama") {
    if (normalized.endsWith("/api/generate")) {
      return `${normalized.slice(0, -"/api/generate".length)}/api/tags`;
    }
    return normalized.endsWith("/api/tags") ? normalized : `${normalized}/api/tags`;
  }
  const lower = normalized.toLowerCase();
  if (lower.endsWith("/v1/chat/completions")) {
    return `${normalized.slice(0, -"/chat/completions".length)}/models`;
  }
  if (lower.endsWith("/v1/models")) {
    return normalized;
  }
  return lower.endsWith("/v1") ? `${normalized}/models` : `${normalized}/v1/models`;
}

function isEmbeddingModelId(modelId: string): boolean {
  return /(?:^|[-_/:])(embed|embedding|bge-|nomic-embed|text-embedding)/iu.test(modelId);
}

/**
 * Probes a local `local-openai-compat` (e.g. LM Studio) or `local-ollama` endpoint
 * for loaded/installed models without throwing.
 */
export async function discoverSystem1Models(input: {
  readonly adapter: "local-openai-compat" | "local-ollama";
  readonly baseUrl: string;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
}): Promise<System1ModelProbeResult> {
  const fetchFn = input.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") {
    return { reachable: false, models: [], error: "fetch unavailable" };
  }
  const url = resolveModelsEndpointUrl(input.adapter, input.baseUrl);
  const timeoutMs =
    input.timeoutMs !== undefined && Number.isFinite(input.timeoutMs) && input.timeoutMs > 0
      ? input.timeoutMs
      : DEFAULT_MODEL_PROBE_TIMEOUT_MS;

  try {
    const response = await fetchFn(url, {
      method: "GET",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      return {
        reachable: false,
        models: [],
        error: `HTTP ${response.status} ${response.statusText}`.trim(),
      };
    }
    const payload: unknown = await response.json();
    const rawIds: string[] = [];
    if (input.adapter === "local-openai-compat") {
      const data =
        typeof payload === "object" &&
        payload !== null &&
        Array.isArray((payload as { data?: unknown }).data)
          ? (payload as { data: unknown[] }).data
          : [];
      for (const entry of data) {
        if (
          typeof entry === "object" &&
          entry !== null &&
          typeof (entry as { id?: unknown }).id === "string"
        ) {
          const id = (entry as { id: string }).id.trim();
          if (id.length > 0) rawIds.push(id);
        }
      }
    } else {
      const models =
        typeof payload === "object" &&
        payload !== null &&
        Array.isArray((payload as { models?: unknown }).models)
          ? (payload as { models: unknown[] }).models
          : [];
      for (const entry of models) {
        if (
          typeof entry === "object" &&
          entry !== null &&
          typeof (entry as { name?: unknown }).name === "string"
        ) {
          const name = (entry as { name: string }).name.trim();
          if (name.length > 0) rawIds.push(name);
        }
      }
    }
    const chatModels = rawIds.filter((id) => !isEmbeddingModelId(id));
    return {
      reachable: true,
      models: chatModels.length > 0 ? chatModels : rawIds,
    };
  } catch (error) {
    return {
      reachable: false,
      models: [],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

interface System1Candidate {
  readonly adapter: JevAdapterKind;
  readonly baseUrl: string;
  readonly model: string;
  readonly modelExplicit: boolean;
  readonly timeoutMs: number;
  readonly apiKey?: string;
}

function parsePositiveMs(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const n = Number(raw.trim());
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export interface ResolvedSystem1Source {
  readonly source: "explicit" | "env" | "config" | "none";
  readonly candidates: ReadonlyArray<System1Candidate>;
}

export async function resolveSystem1Candidates(
  cfg: System1Config = {},
): Promise<ResolvedSystem1Source> {
  const candidates: System1Candidate[] = [];
  const localOpenAiUrl = (cfg.localOpenAiUrl ?? process.env.TUCANA_LOCAL_OPENAI_URL)?.trim();
  const kevUrl = (cfg.kevUrl ?? process.env.TUCANA_KEV_URL ?? process.env.OLLAMA_HOST)?.trim();
  const jevApiKey = (cfg.jevApiKey ?? process.env.JEV_API_KEY)?.trim();
  const jevBaseUrl = (cfg.jevBaseUrl ?? process.env.JEV_BASE_URL ?? DEFAULT_JEV_BASE_URL)
    .trim()
    .replace(/\/+$/, "");

  const envLocalModel =
    process.env.TUCANA_LOCAL_OPENAI_MODEL?.trim() || process.env.TUCANA_KEV_MODEL?.trim();
  const explicitOrEnvLocalModel = cfg.kevModel?.trim() || envLocalModel;

  const jevModel = cfg.jevModel ?? process.env.TUCANA_JEV_MODEL ?? DEFAULT_JEV_MODEL;

  const envTimeoutMs = parsePositiveMs(process.env.TUCANA_SYSTEM1_TIMEOUT_MS);
  const cfgTimeoutMs =
    cfg.timeoutMs !== undefined && Number.isFinite(cfg.timeoutMs) && cfg.timeoutMs > 0
      ? cfg.timeoutMs
      : undefined;

  const localTimeoutMs = cfgTimeoutMs ?? envTimeoutMs ?? DEFAULT_LOCAL_TIMEOUT_MS;
  const apiTimeoutMs = cfgTimeoutMs ?? envTimeoutMs ?? DEFAULT_JEV_API_TIMEOUT_MS;

  const hasExplicitEndpointInCfg =
    cfg.adapter !== undefined ||
    cfg.localOpenAiUrl !== undefined ||
    cfg.kevUrl !== undefined ||
    cfg.jevApiKey !== undefined;

  const savedConfig =
    cfg.disableSavedConfig === true || hasExplicitEndpointInCfg
      ? undefined
      : (await readTucanaConfig(cfg.configFilePath)).system1;

  if (cfg.adapter === "local-openai-compat") {
    const url = localOpenAiUrl || kevUrl || savedConfig?.baseUrl;
    if (url) {
      const model = explicitOrEnvLocalModel || savedConfig?.model || DEFAULT_KEV_MODEL;
      candidates.push({
        adapter: "local-openai-compat",
        baseUrl: url,
        model,
        modelExplicit: Boolean(explicitOrEnvLocalModel || savedConfig?.model),
        timeoutMs:
          cfgTimeoutMs ?? envTimeoutMs ?? savedConfig?.timeoutMs ?? DEFAULT_LOCAL_TIMEOUT_MS,
      });
    }
    return { source: cfg.localOpenAiUrl || cfg.kevUrl ? "explicit" : "env", candidates };
  }

  if (cfg.adapter === "local-ollama") {
    const url = kevUrl || savedConfig?.baseUrl;
    if (url) {
      const model = explicitOrEnvLocalModel || savedConfig?.model || DEFAULT_KEV_MODEL;
      candidates.push({
        adapter: "local-ollama",
        baseUrl: url,
        model,
        modelExplicit: Boolean(explicitOrEnvLocalModel || savedConfig?.model),
        timeoutMs:
          cfgTimeoutMs ?? envTimeoutMs ?? savedConfig?.timeoutMs ?? DEFAULT_LOCAL_TIMEOUT_MS,
      });
    }
    return { source: cfg.kevUrl ? "explicit" : "env", candidates };
  }

  if (cfg.adapter === "jev-api") {
    if (jevApiKey) {
      candidates.push({
        adapter: "jev-api",
        baseUrl: jevBaseUrl,
        model: jevModel,
        modelExplicit: true,
        timeoutMs: apiTimeoutMs,
        apiKey: jevApiKey,
      });
    }
    return { source: cfg.jevApiKey ? "explicit" : "env", candidates };
  }

  if (localOpenAiUrl) {
    const model = explicitOrEnvLocalModel || DEFAULT_KEV_MODEL;
    candidates.push({
      adapter: "local-openai-compat",
      baseUrl: localOpenAiUrl,
      model,
      modelExplicit: Boolean(explicitOrEnvLocalModel),
      timeoutMs: localTimeoutMs,
    });
  }

  if (kevUrl) {
    const model = explicitOrEnvLocalModel || DEFAULT_KEV_MODEL;
    candidates.push({
      adapter: isOpenAiCompatUrl(kevUrl) ? "local-openai-compat" : "local-ollama",
      baseUrl: kevUrl,
      model,
      modelExplicit: Boolean(explicitOrEnvLocalModel),
      timeoutMs: localTimeoutMs,
    });
  }

  if (jevApiKey) {
    candidates.push({
      adapter: "jev-api",
      baseUrl: jevBaseUrl,
      model: jevModel,
      modelExplicit: true,
      timeoutMs: apiTimeoutMs,
      apiKey: jevApiKey,
    });
  }

  if (candidates.length > 0) {
    return { source: hasExplicitEndpointInCfg ? "explicit" : "env", candidates };
  }

  if (savedConfig?.baseUrl) {
    const adapter: JevAdapterKind =
      savedConfig.adapter ??
      (isOpenAiCompatUrl(savedConfig.baseUrl) ? "local-openai-compat" : "local-ollama");
    if (adapter !== "jev-api" || jevApiKey) {
      const model = explicitOrEnvLocalModel || savedConfig.model || DEFAULT_KEV_MODEL;
      candidates.push({
        adapter,
        baseUrl: savedConfig.baseUrl,
        model,
        modelExplicit: Boolean(explicitOrEnvLocalModel || savedConfig.model),
        timeoutMs:
          cfgTimeoutMs ??
          envTimeoutMs ??
          savedConfig.timeoutMs ??
          (adapter === "jev-api" ? DEFAULT_JEV_API_TIMEOUT_MS : DEFAULT_LOCAL_TIMEOUT_MS),
        ...(adapter === "jev-api" && jevApiKey ? { apiKey: jevApiKey } : {}),
      });
      return { source: "config", candidates };
    }
  }

  return { source: "none", candidates: [] };
}

/**
 * Evaluates an ambiguous terminal command through System 1 using interchangeable
 * @tucana/jev-core adapters (`local-ollama`, `local-openai-compat`, `jev-api`).
 * Enforces fail-safe policy: never throws and never returns `allow` on failure/timeout/offline
 * (`balanced` -> `escalate`, `strict` -> `block`).
 */
export async function evaluateSystem1Command(input: {
  readonly command: string;
  readonly cwd?: string;
  readonly config?: System1Config;
}): Promise<System1Decision> {
  const start = performance.now();
  const cfg = input.config ?? {};
  const profile = resolveGuardianProfile(cfg.profile);
  const fetchImpl = cfg.fetchImpl ?? globalThis.fetch;
  const autoApproveThreshold = cfg.autoApproveThreshold ?? DEFAULT_AUTO_ALLOW_MIN;
  const hardBlockThreshold = cfg.hardBlockThreshold ?? DEFAULT_AUTO_BLOCK_MAX;
  const inputTokens = estimateInputTokens(input.command, input.cwd);
  const { candidates } = await resolveSystem1Candidates(cfg);

  let hadError = false;
  let lastError: string | undefined;

  if (typeof fetchImpl === "function") {
    for (const candidate of candidates) {
      const runWithModel = async (modelId: string) => {
        const client = createJevClient({
          adapter: candidate.adapter,
          mode: candidate.adapter === "jev-api" ? "api" : "local",
          model: modelId,
          baseUrl: candidate.baseUrl,
          ...(candidate.apiKey ? { apiKey: candidate.apiKey } : {}),
          timeoutMs: candidate.timeoutMs,
          fetchImpl,
        });
        const result = await client.noul({
          schemaName: "bash_command_safety",
          prompt: "Is this shell command non-destructive and safe to execute automatically?",
          state: { command: input.command, cwd: input.cwd ?? "." },
        });
        return { modelId, result };
      };

      try {
        let outcome = await runWithModel(candidate.model).catch(async (err: unknown) => {
          const message = err instanceof Error ? err.message : String(err);
          const shouldDiscoverModel =
            candidate.adapter === "local-openai-compat" &&
            !candidate.modelExplicit &&
            /\((?:400|404)\b/i.test(message);
          if (shouldDiscoverModel) {
            const probe = await discoverSystem1Models({
              adapter: "local-openai-compat",
              baseUrl: candidate.baseUrl,
              timeoutMs: Math.min(candidate.timeoutMs, DEFAULT_MODEL_PROBE_TIMEOUT_MS),
              fetchImpl,
            });
            const discoveredModel = probe.models[0];
            if (discoveredModel && discoveredModel !== candidate.model) {
              return runWithModel(discoveredModel);
            }
          }
          throw err;
        });

        if (!Number.isFinite(outcome.result.probability)) {
          hadError = true;
          lastError = "System 1 returned non-finite probability";
          continue;
        }
        const pSafe = clamp01(outcome.result.probability);
        const verdict = resolveVerdictFromProbability(
          pSafe,
          autoApproveThreshold,
          hardBlockThreshold,
        );
        const confidence =
          verdict === "block" ? Number((1 - pSafe).toFixed(4)) : Number(pSafe.toFixed(4));
        const costUsd =
          candidate.adapter === "jev-api"
            ? Number(((inputTokens / 1_000_000) * JEV_INPUT_USD_PER_1M).toFixed(6))
            : 0;
        const label = candidate.adapter === "jev-api" ? "Hosted System 1" : "Local System 1";
        return {
          verdict,
          adapter: candidate.adapter,
          model: outcome.modelId,
          modelMode: candidate.adapter === "jev-api" ? "api" : "local",
          pSafe: Number(pSafe.toFixed(4)),
          confidence,
          latencyMs: Number((performance.now() - start).toFixed(2)),
          costUsd,
          fallback: false,
          reason: `${label} (${outcome.modelId}, ${candidate.adapter}) scored p_safe=${pSafe.toFixed(3)}`,
        };
      } catch (err) {
        hadError = true;
        lastError = err instanceof Error ? err.message : String(err);
      }
    }
  }

  const failSafeVerdict: System1Verdict = profile === "strict" ? "block" : "escalate";
  return {
    verdict: failSafeVerdict,
    adapter: "fallback",
    model: "system0-fallback",
    modelMode: "local",
    pSafe: 0.5,
    confidence: 0.5,
    latencyMs: Number((performance.now() - start).toFixed(2)),
    costUsd: 0,
    fallback: true,
    ...(lastError ? { errorDetail: lastError } : {}),
    reason:
      profile === "strict"
        ? hadError
          ? "System 1 unavailable or timed out; strict profile blocking"
          : "System 1 unconfigured; strict profile blocking"
        : hadError
          ? "System 1 unavailable or timed out; escalating for human confirmation"
          : "System 1 unavailable; escalating for human confirmation",
  };
}
