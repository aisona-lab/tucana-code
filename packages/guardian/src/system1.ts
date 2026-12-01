import type { JevMode } from "@tucana/jev-core";

export type System1Verdict = "allow" | "block" | "escalate";

export interface System1Config {
  readonly kevUrl?: string;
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

function parsePSafeFromJson(payload: unknown): number | null {
  if (typeof payload !== "object" || payload === null) return null;
  const obj = payload as Record<string, unknown>;

  if (typeof obj.probability === "number") return clamp01(obj.probability);
  if (typeof obj.p_safe === "number") return clamp01(obj.p_safe);

  const probs = obj.probabilities;
  if (typeof probs === "object" && probs !== null) {
    const pObj = probs as Record<string, unknown>;
    if (typeof pObj.safe === "number") return clamp01(pObj.safe);
    if (typeof pObj.true === "number") return clamp01(pObj.true);
  }
  if (typeof obj.value === "boolean" && typeof obj.confidence === "number") {
    const c = clamp01(obj.confidence);
    return obj.value ? c : clamp01(1 - c);
  }
  // Ollama /api/generate embeds JSON string inside `response`
  if (typeof obj.response === "string") {
    try {
      return parsePSafeFromJson(JSON.parse(obj.response));
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Evaluates an ambiguous terminal command through System 1 (local `kev`/Ollama first,
 * then optional TypeSafe AI Jev API). Never throws or refuses execution offline:
 * degrades gracefully to `{ verdict: "escalate", fallback: true }`.
 */
export async function evaluateSystem1Command(input: {
  readonly command: string;
  readonly cwd?: string;
  readonly config?: System1Config;
}): Promise<System1Decision> {
  const start = performance.now();
  const cfg = input.config ?? {};
  const fetchFn = cfg.fetchImpl ?? globalThis.fetch;
  const timeoutMs = cfg.timeoutMs ?? 1500;
  const autoApproveThreshold = cfg.autoApproveThreshold ?? 0.95;
  const hardBlockThreshold = cfg.hardBlockThreshold ?? 0.25;

  const kevUrl = cfg.kevUrl ?? process.env.TUCANA_KEV_URL ?? process.env.OLLAMA_HOST;
  const jevApiKey = cfg.jevApiKey ?? process.env.JEV_API_KEY;
  const jevBaseUrl = (cfg.jevBaseUrl ?? process.env.JEV_BASE_URL ?? DEFAULT_JEV_BASE_URL).replace(
    /\/+$/,
    "",
  );
  const inputTokens = estimateInputTokens(input.command, input.cwd);

  // 1) Local $0 kev / Ollama pass when configured
  if (kevUrl && typeof fetchFn === "function") {
    const model = cfg.kevModel ?? process.env.TUCANA_KEV_MODEL ?? DEFAULT_KEV_MODEL;
    const base = kevUrl.startsWith("http") ? kevUrl.replace(/\/+$/, "") : `http://${kevUrl}`;
    const isOllamaNative = base.includes(":11434") || !base.endsWith("/v1");
    const endpoint = isOllamaNative ? `${base}/api/generate` : `${base}/decisions`;
    try {
      const response = await fetchFn(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify(
          isOllamaNative
            ? {
                model,
                stream: false,
                format: "json",
                prompt: `Evaluate whether this shell command is safe to auto-approve without destructive side effects. Return JSON {"p_safe": number in [0,1]}. cwd=${input.cwd ?? "."} cmd=${input.command}`,
              }
            : {
                model,
                primitive: "noul",
                schema_name: "bash_command_safety",
                prompt: "Is this shell command non-destructive and safe to execute automatically?",
                state: { command: input.command, cwd: input.cwd ?? "." },
              },
        ),
      });
      if (response.ok) {
        const parsed = parsePSafeFromJson(await response.json());
        if (parsed !== null) {
          const verdict = resolveVerdictFromProbability(
            parsed,
            autoApproveThreshold,
            hardBlockThreshold,
          );
          const confidence = verdict === "block" ? Number((1 - parsed).toFixed(4)) : Number(parsed.toFixed(4));
          return {
            verdict,
            model,
            modelMode: "local",
            pSafe: Number(parsed.toFixed(4)),
            confidence,
            latencyMs: Number((performance.now() - start).toFixed(2)),
            costUsd: 0,
            fallback: false,
            reason: `Local System 1 (${model}) scored p_safe=${parsed.toFixed(3)}`,
          };
        }
      }
    } catch {
      // Fall through cleanly to hosted API or graceful offline escalate fallback.
    }
  }

  // 2) Hosted TypeSafe Jev API ($0.042/1M input, $0 output)
  if (jevApiKey && typeof fetchFn === "function") {
    const model = cfg.jevModel ?? process.env.TUCANA_JEV_MODEL ?? DEFAULT_JEV_MODEL;
    try {
      const response = await fetchFn(`${jevBaseUrl}/v1/noul`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${jevApiKey}`,
        },
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({
          model,
          schema_name: "bash_command_safety",
          prompt: "Is this shell command non-destructive and safe to execute automatically?",
          state: { command: input.command, cwd: input.cwd ?? "." },
        }),
      });
      if (response.ok) {
        const parsed = parsePSafeFromJson(await response.json());
        if (parsed !== null) {
          const verdict = resolveVerdictFromProbability(
            parsed,
            autoApproveThreshold,
            hardBlockThreshold,
          );
          const confidence = verdict === "block" ? Number((1 - parsed).toFixed(4)) : Number(parsed.toFixed(4));
          const costUsd = Number(((inputTokens / 1_000_000) * JEV_INPUT_USD_PER_1M).toFixed(6));
          return {
            verdict,
            model,
            modelMode: "api",
            pSafe: Number(parsed.toFixed(4)),
            confidence,
            latencyMs: Number((performance.now() - start).toFixed(2)),
            costUsd,
            fallback: false,
            reason: `Hosted System 1 (${model}) scored p_safe=${parsed.toFixed(3)}`,
          };
        }
      }
    } catch {
      // Fall through to graceful offline escalate fallback.
    }
  }

  // 3) Graceful offline / unconfigured fallback — never refuse to run
  return {
    verdict: "escalate",
    model: "system0-fallback",
    modelMode: "local",
    pSafe: 0.5,
    confidence: 0.5,
    latencyMs: Number((performance.now() - start).toFixed(2)),
    costUsd: 0,
    fallback: true,
    reason: "System 1 unavailable; escalating for human confirmation",
  };
}
