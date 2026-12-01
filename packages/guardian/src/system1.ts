import {
  createJevClient,
  type JevAdapterKind,
  type JevMode,
} from "@tucana/jev-core";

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
}

const DEFAULT_JEV_BASE_URL = "https://api.typesafe.ai";
const DEFAULT_JEV_MODEL = "jev-latest";
const DEFAULT_KEV_MODEL = "kev-qwen-0.8b";
const DEFAULT_LOCAL_TIMEOUT_MS = 3000;
const DEFAULT_JEV_API_TIMEOUT_MS = 1500;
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

function isOpenAiCompatUrl(rawUrl: string): boolean {
  const normalized = rawUrl.trim().replace(/\/+$/, "").toLowerCase();
  return normalized.endsWith("/v1") || normalized.endsWith("/v1/chat/completions");
}

interface System1Candidate {
  readonly adapter: JevAdapterKind;
  readonly baseUrl: string;
  readonly model: string;
  readonly timeoutMs: number;
  readonly apiKey?: string;
}

function buildCandidates(cfg: System1Config): ReadonlyArray<System1Candidate> {
  const candidates: System1Candidate[] = [];
  const localOpenAiUrl = (cfg.localOpenAiUrl ?? process.env.TUCANA_LOCAL_OPENAI_URL)?.trim();
  const kevUrl = (cfg.kevUrl ?? process.env.TUCANA_KEV_URL ?? process.env.OLLAMA_HOST)?.trim();
  const jevApiKey = (cfg.jevApiKey ?? process.env.JEV_API_KEY)?.trim();
  const jevBaseUrl = (
    cfg.jevBaseUrl ??
    process.env.JEV_BASE_URL ??
    DEFAULT_JEV_BASE_URL
  )
    .trim()
    .replace(/\/+$/, "");

  const localModel =
    cfg.kevModel ??
    process.env.TUCANA_LOCAL_OPENAI_MODEL ??
    process.env.TUCANA_KEV_MODEL ??
    DEFAULT_KEV_MODEL;
  const jevModel = cfg.jevModel ?? process.env.TUCANA_JEV_MODEL ?? DEFAULT_JEV_MODEL;

  const localTimeoutMs =
    cfg.timeoutMs !== undefined && Number.isFinite(cfg.timeoutMs) && cfg.timeoutMs > 0
      ? cfg.timeoutMs
      : DEFAULT_LOCAL_TIMEOUT_MS;
  const apiTimeoutMs =
    cfg.timeoutMs !== undefined && Number.isFinite(cfg.timeoutMs) && cfg.timeoutMs > 0
      ? cfg.timeoutMs
      : DEFAULT_JEV_API_TIMEOUT_MS;

  if (cfg.adapter === "local-openai-compat") {
    const url = localOpenAiUrl || kevUrl;
    if (url) {
      candidates.push({
        adapter: "local-openai-compat",
        baseUrl: url,
        model: localModel,
        timeoutMs: localTimeoutMs,
      });
    }
    return candidates;
  }

  if (cfg.adapter === "local-ollama") {
    if (kevUrl) {
      candidates.push({
        adapter: "local-ollama",
        baseUrl: kevUrl,
        model: localModel,
        timeoutMs: localTimeoutMs,
      });
    }
    return candidates;
  }

  if (cfg.adapter === "jev-api") {
    if (jevApiKey) {
      candidates.push({
        adapter: "jev-api",
        baseUrl: jevBaseUrl,
        model: jevModel,
        timeoutMs: apiTimeoutMs,
        apiKey: jevApiKey,
      });
    }
    return candidates;
  }

  if (localOpenAiUrl) {
    candidates.push({
      adapter: "local-openai-compat",
      baseUrl: localOpenAiUrl,
      model: localModel,
      timeoutMs: localTimeoutMs,
    });
  }

  if (kevUrl) {
    candidates.push({
      adapter: isOpenAiCompatUrl(kevUrl) ? "local-openai-compat" : "local-ollama",
      baseUrl: kevUrl,
      model: localModel,
      timeoutMs: localTimeoutMs,
    });
  }

  if (jevApiKey) {
    candidates.push({
      adapter: "jev-api",
      baseUrl: jevBaseUrl,
      model: jevModel,
      timeoutMs: apiTimeoutMs,
      apiKey: jevApiKey,
    });
  }

  return candidates;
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
  const candidates = buildCandidates(cfg);

  let hadError = false;

  if (typeof fetchImpl === "function") {
    for (const candidate of candidates) {
      try {
        const client = createJevClient({
          adapter: candidate.adapter,
          mode: candidate.adapter === "jev-api" ? "api" : "local",
          model: candidate.model,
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
        if (!Number.isFinite(result.probability)) {
          hadError = true;
          continue;
        }
        const pSafe = clamp01(result.probability);
        const verdict = resolveVerdictFromProbability(
          pSafe,
          autoApproveThreshold,
          hardBlockThreshold,
        );
        const confidence =
          verdict === "block"
            ? Number((1 - pSafe).toFixed(4))
            : Number(pSafe.toFixed(4));
        const costUsd =
          candidate.adapter === "jev-api"
            ? Number(((inputTokens / 1_000_000) * JEV_INPUT_USD_PER_1M).toFixed(6))
            : 0;
        const label = candidate.adapter === "jev-api" ? "Hosted System 1" : "Local System 1";
        return {
          verdict,
          adapter: candidate.adapter,
          model: candidate.model,
          modelMode: candidate.adapter === "jev-api" ? "api" : "local",
          pSafe: Number(pSafe.toFixed(4)),
          confidence,
          latencyMs: Number((performance.now() - start).toFixed(2)),
          costUsd,
          fallback: false,
          reason: `${label} (${candidate.model}, ${candidate.adapter}) scored p_safe=${pSafe.toFixed(3)}`,
        };
      } catch {
        hadError = true;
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
