// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off
import type {
  BoundingBox,
  BoxResult,
  ChoiceResult,
  JevAdapterKind,
  JevClient,
  JevClientConfig,
  JevMode,
  JevPrimitive,
  NoulResult,
  ResolvedJevClientConfig,
  ScoreResult,
} from "./types.ts";

const DEFAULT_JEV_BASE_URL = "https://api.typesafe.ai";
const DEFAULT_LOCAL_BASE_URL = "http://127.0.0.1:11434";
const DEFAULT_LOCAL_TIMEOUT_MS = 3000;
const DEFAULT_JEV_API_TIMEOUT_MS = 1500;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUnitInterval(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

function stripReasoningBlocks(raw: string): string {
  return raw.replace(/<think>[\s\S]*?<\/think>/giu, "").trim();
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("```")) return trimmed;
  const lines = trimmed.split(/\r?\n/);
  if (lines.length < 2) return trimmed;
  const first = lines[0]?.trim() ?? "";
  const last = lines[lines.length - 1]?.trim() ?? "";
  if (first.startsWith("```") && last === "```") {
    return lines.slice(1, -1).join("\n").trim();
  }
  return trimmed;
}

function extractFirstJsonObject(raw: string): string | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/iu.exec(raw);
  if (fenced?.[1]) {
    return fenced[1].trim();
  }
  const start = raw.indexOf("{");
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < raw.length; i += 1) {
    const ch = raw[i]!;
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return raw.slice(start, i + 1);
      }
    }
  }
  return null;
}

function parseJsonString(raw: string, context: string): unknown {
  const withoutThinking = stripReasoningBlocks(raw);
  const cleaned = stripJsonCodeFences(withoutThinking);
  try {
    return JSON.parse(cleaned);
  } catch (error) {
    const extracted = extractFirstJsonObject(cleaned);
    if (extracted !== null && extracted !== cleaned) {
      try {
        return JSON.parse(extracted);
      } catch {
        // Fall through to original parse error
      }
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Invalid JSON in ${context}: ${message}`);
  }
}

function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return trimmed;
  }
  return `http://${trimmed}`;
}

function resolveAdapter(config: JevClientConfig): JevAdapterKind {
  if (config.adapter !== undefined) return config.adapter;
  return config.mode === "api" ? "jev-api" : "local-ollama";
}

function resolveMode(adapter: JevAdapterKind, explicitMode?: JevMode): JevMode {
  return explicitMode ?? (adapter === "jev-api" ? "api" : "local");
}

function resolveBaseUrl(adapter: JevAdapterKind, explicitBaseUrl?: string): string {
  if (explicitBaseUrl !== undefined && explicitBaseUrl.trim().length > 0) {
    return normalizeBaseUrl(explicitBaseUrl);
  }
  return adapter === "jev-api" ? DEFAULT_JEV_BASE_URL : DEFAULT_LOCAL_BASE_URL;
}

function resolveTimeoutMs(adapter: JevAdapterKind, explicitTimeoutMs?: number): number {
  if (explicitTimeoutMs !== undefined) {
    if (!Number.isFinite(explicitTimeoutMs) || explicitTimeoutMs <= 0) {
      throw new Error(`Invalid JevClient timeoutMs: ${String(explicitTimeoutMs)}`);
    }
    return explicitTimeoutMs;
  }
  return adapter === "jev-api" ? DEFAULT_JEV_API_TIMEOUT_MS : DEFAULT_LOCAL_TIMEOUT_MS;
}

function resolveEndpointUrl(
  adapter: JevAdapterKind,
  baseUrl: string,
  primitive: JevPrimitive,
): string {
  if (adapter === "local-ollama") {
    return baseUrl.endsWith("/api/generate") ? baseUrl : `${baseUrl}/api/generate`;
  }
  if (adapter === "local-openai-compat") {
    if (baseUrl.endsWith("/chat/completions")) return baseUrl;
    return baseUrl.endsWith("/v1")
      ? `${baseUrl}/chat/completions`
      : `${baseUrl}/v1/chat/completions`;
  }
  return baseUrl.endsWith("/v1") ? `${baseUrl}/${primitive}` : `${baseUrl}/v1/${primitive}`;
}

function unwrapAdapterPayload(adapter: JevAdapterKind, rawPayload: unknown): unknown {
  if (!isPlainObject(rawPayload)) {
    throw new Error(`Expected JSON object response from ${adapter}`);
  }
  if (adapter === "local-ollama") {
    if (typeof rawPayload.response !== "string") {
      throw new Error("Invalid local-ollama response: missing string 'response' field");
    }
    return parseJsonString(rawPayload.response, "local-ollama response");
  }
  if (adapter === "local-openai-compat") {
    const choices = rawPayload.choices;
    if (!Array.isArray(choices) || choices.length === 0) {
      throw new Error("Invalid local-openai-compat response: missing non-empty 'choices' array");
    }
    const first = choices[0];
    if (!isPlainObject(first) || !isPlainObject(first.message)) {
      throw new Error("Invalid local-openai-compat response: missing choices[0].message");
    }
    const content = first.message.content;
    if (typeof content === "string" && content.trim().length > 0) {
      return parseJsonString(content, "local-openai-compat message.content");
    }
    if (Array.isArray(content)) {
      const text = content
        .map((part) => (isPlainObject(part) && typeof part.text === "string" ? part.text : ""))
        .join("");
      if (text.trim().length > 0) {
        return parseJsonString(text, "local-openai-compat message.content[]");
      }
    }
    const reasoning = first.message.reasoning_content;
    if (typeof reasoning === "string" && reasoning.trim().length > 0) {
      return parseJsonString(reasoning, "local-openai-compat message.reasoning_content");
    }
    throw new Error("Invalid local-openai-compat response: missing message content string");
  }
  return rawPayload;
}

function validateProbabilitiesRecord(raw: unknown, context: string): Record<string, number> {
  if (!isPlainObject(raw)) {
    throw new Error(`Invalid ${context}: 'probabilities' must be an object`);
  }
  const result: Record<string, number> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (!isUnitInterval(val)) {
      throw new Error(
        `Invalid ${context}: probability for '${key}' must be a finite number in [0, 1]`,
      );
    }
    result[key] = val;
  }
  return result;
}

function parseNoulResult(payload: unknown): NoulResult {
  if (!isPlainObject(payload)) {
    throw new Error("Invalid noul response: expected JSON object");
  }

  let probability: number | undefined;
  let probabilityFromGenericField = false;
  if (payload.probability !== undefined) {
    if (!isUnitInterval(payload.probability)) {
      throw new Error("Invalid noul response: 'probability' must be in [0, 1]");
    }
    probability = payload.probability;
    probabilityFromGenericField = true;
  } else if (payload.p_safe !== undefined) {
    if (!isUnitInterval(payload.p_safe)) {
      throw new Error("Invalid noul response: 'p_safe' must be in [0, 1]");
    }
    probability = payload.p_safe;
  } else if (payload.probabilities !== undefined) {
    if (isUnitInterval(payload.probabilities)) {
      probability = payload.probabilities;
    } else if (isPlainObject(payload.probabilities)) {
      const probs = validateProbabilitiesRecord(payload.probabilities, "noul response");
      if (probs.true !== undefined) {
        probability = probs.true;
      } else if (probs.safe !== undefined) {
        probability = probs.safe;
      } else if (probs.false !== undefined) {
        probability = 1 - probs.false;
      }
    } else {
      throw new Error("Invalid noul response: 'probabilities' must be a number or object");
    }
  } else if (typeof payload.value === "boolean" && isUnitInterval(payload.confidence)) {
    probability = payload.value ? payload.confidence : 1 - payload.confidence;
  }

  if (probability === undefined) {
    throw new Error("Invalid noul response: missing probability in [0, 1]");
  }

  let value: boolean;
  if (payload.value !== undefined) {
    if (typeof payload.value !== "boolean") {
      throw new Error("Invalid noul response: 'value' must be a boolean");
    }
    value = payload.value;
  } else {
    value = probability >= 0.5;
  }

  // Defensive fail-safe: local LLMs sometimes interpret `probability` as certainty in `value`
  // (e.g. `{"value": false, "probability": 0.95}`). Never promote `value === true` upward,
  // but invert high-confidence `value === false` scores so unsafe commands are never auto-allowed.
  if (probabilityFromGenericField && payload.value === false && probability > 0.5) {
    probability = Number((1 - probability).toFixed(6));
  }

  let confidence: number;
  if (payload.confidence !== undefined) {
    if (!isUnitInterval(payload.confidence)) {
      throw new Error("Invalid noul response: 'confidence' must be in [0, 1]");
    }
    confidence = payload.confidence;
  } else {
    confidence = Math.max(probability, 1 - probability);
  }

  return {
    primitive: "noul",
    value,
    probability,
    confidence,
  };
}

function parseChoiceResult<TLabel extends string>(
  payload: unknown,
  options: ReadonlyArray<TLabel>,
): ChoiceResult<TLabel> {
  if (options.length === 0) {
    throw new Error("choice() requires at least one option");
  }
  if (!isPlainObject(payload)) {
    throw new Error("Invalid choice response: expected JSON object");
  }

  const rawProbs = validateProbabilitiesRecord(payload.probabilities, "choice response");
  const normalizedProbs = {} as Record<TLabel, number>;
  let matchedOptions = 0;
  for (const option of options) {
    const score = rawProbs[option];
    if (score !== undefined) {
      normalizedProbs[option] = score;
      matchedOptions += 1;
    } else {
      normalizedProbs[option] = 0;
    }
  }
  if (matchedOptions === 0) {
    throw new Error(
      "Invalid choice response: 'probabilities' contains none of the provided options",
    );
  }

  let value: TLabel;
  if (payload.value !== undefined) {
    if (typeof payload.value !== "string" || !options.includes(payload.value as TLabel)) {
      throw new Error(
        `Invalid choice response: 'value' (${String(payload.value)}) is not in options`,
      );
    }
    value = payload.value as TLabel;
  } else {
    let bestOption = options[0] as TLabel;
    let bestScore = -1;
    for (const option of options) {
      if (normalizedProbs[option] > bestScore) {
        bestScore = normalizedProbs[option];
        bestOption = option;
      }
    }
    value = bestOption;
  }

  let confidence: number;
  if (payload.confidence !== undefined) {
    if (!isUnitInterval(payload.confidence)) {
      throw new Error("Invalid choice response: 'confidence' must be in [0, 1]");
    }
    confidence = payload.confidence;
  } else {
    confidence = normalizedProbs[value];
  }

  return {
    primitive: "choice",
    value,
    probabilities: normalizedProbs,
    confidence,
  };
}

function parseScoreResult(payload: unknown, min: number, max: number): ScoreResult {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) {
    throw new Error(`Invalid score() bounds: min=${String(min)}, max=${String(max)}`);
  }
  if (!isPlainObject(payload)) {
    throw new Error("Invalid score response: expected JSON object");
  }
  if (typeof payload.value !== "number" || !Number.isFinite(payload.value)) {
    throw new Error("Invalid score response: 'value' must be a finite number");
  }
  if (payload.value < min || payload.value > max) {
    throw new Error(`Invalid score response: 'value' (${payload.value}) outside [${min}, ${max}]`);
  }

  let probabilities: Readonly<Record<string, number>> | number;
  if (payload.probabilities !== undefined) {
    if (isUnitInterval(payload.probabilities)) {
      probabilities = payload.probabilities;
    } else {
      probabilities = validateProbabilitiesRecord(payload.probabilities, "score response");
    }
  } else {
    probabilities = max === min ? 1 : (payload.value - min) / (max - min);
  }

  if (payload.confidence !== undefined) {
    if (!isUnitInterval(payload.confidence)) {
      throw new Error("Invalid score response: 'confidence' must be in [0, 1]");
    }
    return {
      primitive: "score",
      value: payload.value,
      probabilities,
      confidence: payload.confidence,
    };
  }

  return {
    primitive: "score",
    value: payload.value,
    probabilities,
  };
}

function parseBoxResult(payload: unknown): BoxResult {
  if (!isPlainObject(payload)) {
    throw new Error("Invalid box response: expected JSON object");
  }
  if (!Array.isArray(payload.value)) {
    throw new Error("Invalid box response: 'value' must be an array of bounding boxes");
  }

  const boxes: BoundingBox[] = payload.value.map((item, idx) => {
    if (!isPlainObject(item)) {
      throw new Error(`Invalid box response: value[${idx}] must be an object`);
    }
    const { x, y, width, height, label } = item;
    if (
      typeof x !== "number" ||
      !Number.isFinite(x) ||
      typeof y !== "number" ||
      !Number.isFinite(y) ||
      typeof width !== "number" ||
      !Number.isFinite(width) ||
      width < 0 ||
      typeof height !== "number" ||
      !Number.isFinite(height) ||
      height < 0
    ) {
      throw new Error(
        `Invalid box response: value[${idx}] requires finite x, y, width >= 0, height >= 0`,
      );
    }
    if (label !== undefined && typeof label !== "string") {
      throw new Error(`Invalid box response: value[${idx}].label must be a string`);
    }
    return label !== undefined ? { x, y, width, height, label } : { x, y, width, height };
  });

  let confidence: number | undefined;
  if (payload.confidence !== undefined) {
    if (!isUnitInterval(payload.confidence)) {
      throw new Error("Invalid box response: 'confidence' must be in [0, 1]");
    }
    confidence = payload.confidence;
  }

  let probabilities: Readonly<Record<string, number>> | number;
  if (payload.probabilities !== undefined) {
    if (isUnitInterval(payload.probabilities)) {
      probabilities = payload.probabilities;
    } else {
      probabilities = validateProbabilitiesRecord(payload.probabilities, "box response");
    }
  } else if (confidence !== undefined) {
    probabilities = confidence;
  } else {
    probabilities = {};
  }

  return confidence !== undefined
    ? { primitive: "box", value: boxes, probabilities, confidence }
    : { primitive: "box", value: boxes, probabilities };
}

function buildInstructionPrompt(
  primitive: JevPrimitive,
  input: {
    readonly schemaName: string;
    readonly prompt: string;
    readonly state: Readonly<Record<string, unknown>>;
    readonly options?: ReadonlyArray<string>;
    readonly min?: number;
    readonly max?: number;
  },
): string {
  const stateJson = JSON.stringify(input.state);
  if (primitive === "noul") {
    return [
      `Primitive: noul`,
      `Schema: ${input.schemaName}`,
      `Prompt: ${input.prompt}`,
      `State: ${stateJson}`,
      `Respond with strict JSON only: {"value": boolean, "probability": number in [0,1] (P(value is true): near 1.0 when value=true, near 0.0 when value=false), "confidence": number in [0,1] (certainty in your answer)}.`,
    ].join("\n");
  }
  if (primitive === "choice") {
    const opts = (input.options ?? []).join(", ");
    return [
      `Primitive: choice`,
      `Schema: ${input.schemaName}`,
      `Options: [${opts}]`,
      `Prompt: ${input.prompt}`,
      `State: ${stateJson}`,
      `Respond with strict JSON only: {"value": one of [${opts}], "probabilities": {<option>: number in [0,1]}, "confidence": number in [0,1]}.`,
    ].join("\n");
  }
  if (primitive === "score") {
    return [
      `Primitive: score`,
      `Schema: ${input.schemaName}`,
      `Range: [${String(input.min)}, ${String(input.max)}]`,
      `Prompt: ${input.prompt}`,
      `State: ${stateJson}`,
      `Respond with strict JSON only: {"value": number in [${String(input.min)}, ${String(input.max)}], "confidence": number in [0,1]}.`,
    ].join("\n");
  }
  return [
    `Primitive: box`,
    `Schema: ${input.schemaName}`,
    `Prompt: ${input.prompt}`,
    `State: ${stateJson}`,
    `Respond with strict JSON only: {"value": [{"x": number, "y": number, "width": number, "height": number, "label"?: string}], "confidence": number in [0,1]}.`,
  ].join("\n");
}

function buildRequestBody(
  adapter: JevAdapterKind,
  model: string,
  primitive: JevPrimitive,
  input: {
    readonly schemaName: string;
    readonly prompt: string;
    readonly state: Readonly<Record<string, unknown>>;
    readonly options?: ReadonlyArray<string>;
    readonly min?: number;
    readonly max?: number;
  },
): Record<string, unknown> {
  if (adapter === "jev-api") {
    const base: Record<string, unknown> = {
      model,
      schema_name: input.schemaName,
      prompt: input.prompt,
      state: input.state,
    };
    if (primitive === "choice") {
      base.options = input.options ?? [];
    } else if (primitive === "score") {
      base.min = input.min;
      base.max = input.max;
    }
    return base;
  }

  const instruction = buildInstructionPrompt(primitive, input);
  if (adapter === "local-ollama") {
    return {
      model,
      stream: false,
      format: "json",
      options: { temperature: 0 },
      prompt: instruction,
    };
  }

  return {
    model,
    temperature: 0,
    response_format: buildOpenAiCompatResponseFormat(primitive, input),
    messages: [
      {
        role: "system",
        content: "You are a strict JSON decision primitive. Return valid JSON only.",
      },
      {
        role: "user",
        content: instruction,
      },
    ],
  };
}

const UNIT_INTERVAL_SCHEMA = { type: "number", minimum: 0, maximum: 1 } as const;

function buildPrimitiveJsonSchema(
  primitive: JevPrimitive,
  input: { readonly options?: ReadonlyArray<string>; readonly min?: number; readonly max?: number },
): Record<string, unknown> {
  if (primitive === "noul") {
    return {
      type: "object",
      properties: {
        value: { type: "boolean" },
        probability: UNIT_INTERVAL_SCHEMA,
        confidence: UNIT_INTERVAL_SCHEMA,
      },
      required: ["value", "probability", "confidence"],
    };
  }
  if (primitive === "choice") {
    const options = [...(input.options ?? [])];
    return {
      type: "object",
      properties: {
        value: options.length > 0 ? { type: "string", enum: options } : { type: "string" },
        probabilities: { type: "object", additionalProperties: UNIT_INTERVAL_SCHEMA },
        confidence: UNIT_INTERVAL_SCHEMA,
      },
      required: ["value", "probabilities", "confidence"],
    };
  }
  if (primitive === "score") {
    const value: Record<string, unknown> = { type: "number" };
    if (input.min !== undefined) value.minimum = input.min;
    if (input.max !== undefined) value.maximum = input.max;
    return {
      type: "object",
      properties: { value, confidence: UNIT_INTERVAL_SCHEMA },
      required: ["value", "confidence"],
    };
  }
  return {
    type: "object",
    properties: {
      value: {
        type: "array",
        items: {
          type: "object",
          properties: {
            x: { type: "number" },
            y: { type: "number" },
            width: { type: "number" },
            height: { type: "number" },
            label: { type: "string" },
          },
          required: ["x", "y", "width", "height"],
        },
      },
      confidence: UNIT_INTERVAL_SCHEMA,
    },
    required: ["value", "confidence"],
  };
}

/**
 * OpenAI-compatible structured output. Uses `json_schema` (not `json_object`) because
 * LM Studio and other local servers reject `json_object` with HTTP 400.
 */
function buildOpenAiCompatResponseFormat(
  primitive: JevPrimitive,
  input: {
    readonly schemaName: string;
    readonly options?: ReadonlyArray<string>;
    readonly min?: number;
    readonly max?: number;
  },
): Record<string, unknown> {
  const name = `${primitive}_${input.schemaName}`.replace(/[^a-zA-Z0-9_-]/gu, "_").slice(0, 64);
  return {
    type: "json_schema",
    json_schema: {
      name,
      strict: false,
      schema: buildPrimitiveJsonSchema(primitive, input),
    },
  };
}

/**
 * Creates a typed System 1 client supporting interchangeable `local-ollama`,
 * `local-openai-compat`, and hosted `jev-api` adapters with hard request timeouts.
 */
export function createJevClient(config: JevClientConfig): JevClient {
  if (typeof config.model !== "string" || config.model.trim().length === 0) {
    throw new Error("createJevClient requires a non-empty 'model'");
  }

  const adapter = resolveAdapter(config);
  const mode = resolveMode(adapter, config.mode);
  const baseUrl = resolveBaseUrl(adapter, config.baseUrl);
  const timeoutMs = resolveTimeoutMs(adapter, config.timeoutMs);
  const fetchFn = config.fetchImpl ?? globalThis.fetch;

  if (typeof fetchFn !== "function") {
    throw new Error("createJevClient requires a fetch implementation");
  }

  const resolvedConfig: ResolvedJevClientConfig = {
    ...config,
    mode,
    adapter,
    baseUrl,
    timeoutMs,
  };

  async function invoke(
    primitive: JevPrimitive,
    input: {
      readonly schemaName: string;
      readonly prompt: string;
      readonly state: Readonly<Record<string, unknown>>;
      readonly options?: ReadonlyArray<string>;
      readonly min?: number;
      readonly max?: number;
    },
  ): Promise<unknown> {
    const url = resolveEndpointUrl(adapter, baseUrl, primitive);
    const headers: Record<string, string> = {
      "content-type": "application/json",
    };
    if (config.apiKey !== undefined && config.apiKey.length > 0) {
      headers.authorization = `Bearer ${config.apiKey}`;
    }

    const requestBody = buildRequestBody(adapter, config.model, primitive, input);
    const send = (body: Record<string, unknown>) =>
      fetchFn(url, {
        method: "POST",
        headers,
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify(body),
      });

    let response = await send(requestBody);

    if (!response.ok) {
      let errorSnippet = (await response.text().catch(() => "")).trim();
      const shouldRetryWithoutResponseFormat =
        adapter === "local-openai-compat" &&
        response.status === 400 &&
        requestBody.response_format !== undefined &&
        !/model\b.*not found|no models? loaded/iu.test(errorSnippet);
      if (shouldRetryWithoutResponseFormat) {
        const { response_format: _omitted, ...fallbackBody } = requestBody;
        response = await send(fallbackBody);
        if (!response.ok) {
          errorSnippet = (await response.text().catch(() => "")).trim();
        }
      }
      if (!response.ok) {
        const detail = errorSnippet.length > 0 ? `: ${errorSnippet.slice(0, 240)}` : "";
        throw new Error(
          `Jev client ${adapter} request failed (${response.status} ${response.statusText}) at ${url}${detail}`,
        );
      }
    }

    const rawPayload: unknown = await response.json();
    return unwrapAdapterPayload(adapter, rawPayload);
  }

  return {
    config: resolvedConfig,
    async noul(input) {
      const payload = await invoke("noul", input);
      return parseNoulResult(payload);
    },
    async choice<TLabel extends string>(input: {
      readonly schemaName: string;
      readonly prompt: string;
      readonly options: ReadonlyArray<TLabel>;
      readonly state: Readonly<Record<string, unknown>>;
    }) {
      const payload = await invoke("choice", input);
      return parseChoiceResult(payload, input.options);
    },
    async score(input) {
      const payload = await invoke("score", input);
      return parseScoreResult(payload, input.min, input.max);
    },
    async box(input) {
      const payload = await invoke("box", input);
      return parseBoxResult(payload);
    },
  };
}
