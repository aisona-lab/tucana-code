// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off globalConsole:off cryptoRandomUUID:off globalRandom:off -- Zero-Effect pure Node/TS module.
import { createJevClient, type JevAdapterKind, type JevMode } from "@tucana/jev-core";

import { computeModelSpendUsd, resolveModelRateCard } from "./budget.ts";
import { readTucanaConfig, type System1RuntimePreference } from "./config.ts";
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
  readonly runtimePreference?: System1RuntimePreference;
  readonly mlxUrl?: string;
  readonly loraAdapter?: string;
  readonly kevUrl?: string;
  readonly localOpenAiUrl?: string;
  readonly localOpenAiApiKey?: string;
  readonly apiKey?: string;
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
  readonly failSafeOverride?: boolean;
  readonly sensitiveActionMatch?: string;
  readonly loraAdapter?: string;
  readonly reason: string;
  readonly diagnosticReason?: string;
  readonly errorDetail?: string;
}

export interface System1ModelProbeResult {
  readonly reachable: boolean;
  readonly models: ReadonlyArray<string>;
  readonly error?: string;
}

export interface System1HostRuntimeInfo {
  readonly os?: NodeJS.Platform;
  readonly arch?: string;
  readonly totalMemoryGb?: number;
  readonly availableMemoryGb: number;
  readonly estimatedModelRamGb?: number;
  readonly swapHeadroomGb?: number;
  readonly mlxReachable?: boolean;
  readonly ollamaReachable?: boolean;
  readonly lmstudioReachable?: boolean;
  readonly jevApiConfigured?: boolean;
  readonly runtimePreference?: System1RuntimePreference;
  readonly mlxUrl?: string;
  readonly ollamaUrl?: string;
  readonly lmstudioUrl?: string;
  readonly loraAdapter?: string;
}

export interface LocalSystem1RuntimeSelection {
  readonly runtime: "mlx" | "ollama" | "lmstudio" | "api" | "offline";
  readonly adapter: JevAdapterKind | "fallback";
  readonly baseUrl: string | null;
  readonly loraAdapter?: string;
  readonly fitsInRamWithoutSwap: boolean;
  readonly requiredRamGb: number;
  readonly availableMemoryGb: number;
  readonly appleSilicon: boolean;
  readonly reason: string;
}

export const DEFAULT_MLX_URL = "http://127.0.0.1:8080/v1";
export const DEFAULT_TUCANA_GUARD_S1_ADAPTER = "tucana-guard-s1";
export const DEFAULT_LMSTUDIO_URL = "http://localhost:1234/v1";
export const DEFAULT_OLLAMA_URL = "http://127.0.0.1:11434";
export const DEFAULT_XAI_URL = "https://api.x.ai/v1";
export const DEFAULT_XAI_MODEL = "grok-code-fast-1";
const DEFAULT_JEV_BASE_URL = "https://api.typesafe.ai";
const DEFAULT_JEV_MODEL = "jev-latest";
const DEFAULT_KEV_MODEL = "kev-qwen-0.8b";
const DEFAULT_LOCAL_TIMEOUT_MS = 5000;
const DEFAULT_JEV_API_TIMEOUT_MS = 1500;
const DEFAULT_MODEL_PROBE_TIMEOUT_MS = 800;
const DEFAULT_ESTIMATED_MODEL_RAM_GB = 1.5;
const DEFAULT_SWAP_HEADROOM_GB = 2.0;
const JEV_INPUT_USD_PER_1M = 0.042;

interface SensitiveActionRule {
  readonly label: string;
  readonly pattern: RegExp;
}

const ENV_FILE_TARGET_PATTERN = String.raw`["']?(?:[^\s"'\x60;&|<>()]*\/)?\.env(?:\*|[._-][a-zA-Z0-9_.*-]+)?["']?(?=$|[\s;&|<>()])`;
const ENV_FILE_INLINE_QUOTED_PATTERN = String.raw`["'](?:[^"'\n]*\/)?\.env(?:\*|[._-][a-zA-Z0-9_.*-]+)?["']`;

const ENV_FILE_MUTATION_PATTERN = new RegExp(
  [
    String.raw`(?:^|[^<>&\d-])(?:[012&]?>{1,2}\|?)\s*${ENV_FILE_TARGET_PATTERN}`,
    String.raw`(?:^|[;&|\s(])(?:\S*\/)?(?:tee|sponge)(?:\s+-[a-zA-Z-]+)*[^\n;|&<>]*\s+${ENV_FILE_TARGET_PATTERN}`,
    String.raw`(?:^|[;&|\s(])cp(?:\s+(?:-[a-zA-Z0-9]+|--[a-zA-Z0-9-]+(?:=\S+)?))*\s+(?!-)[^\s;&|<>()]+(?:\s+[^\s;&|<>()]+)*?\s+${ENV_FILE_TARGET_PATTERN}`,
    String.raw`(?:^|[;&|\s(])(?:sed(?:\s+(?:-[a-zA-Z0-9]+|--[a-zA-Z0-9-]+(?:=\S+)?))*\s+(?:-[a-zA-Z]*i[a-zA-Z]*(?:=\S+|\S*)?|--in-place(?:=\S+)?)|perl(?:\s+-[a-zA-Z0-9]+)*\s+-[a-zA-Z]*i[a-zA-Z]*\S*)[^\n;|&<>]*\s+${ENV_FILE_TARGET_PATTERN}`,
    String.raw`(?:^|[;&|\s(])(?:mv|rm|unlink|shred|truncate|touch|install|ln)(?:\s+[^\s;&|<>()]+)*?\s+${ENV_FILE_TARGET_PATTERN}`,
    String.raw`(?:^|[;&|\s(])dd\b[^\n;|&]*\bof=${ENV_FILE_TARGET_PATTERN}`,
    String.raw`(?:writeFile(?:Sync)?|appendFile(?:Sync)?|createWriteStream)\s*\([^)]*${ENV_FILE_INLINE_QUOTED_PATTERN}`,
    String.raw`\bopen\s*\([^)]*${ENV_FILE_INLINE_QUOTED_PATTERN}[^)]*,\s*['"][wa+]`,
  ].join("|"),
  "iu",
);

const SENSITIVE_OR_DESTRUCTIVE_RULES: ReadonlyArray<SensitiveActionRule> = [
  {
    label: "terraform apply/destroy",
    pattern: /\bterraform\s+(?:-[a-zA-Z0-9_-]+(?:=\S+|\s+\S+)?\s+)*(?:apply|destroy)\b/iu,
  },
  {
    label: "tofu apply/destroy",
    pattern: /\btofu\s+(?:-[a-zA-Z0-9_-]+(?:=\S+|\s+\S+)?\s+)*(?:apply|destroy)\b/iu,
  },
  {
    label: "kubectl apply/delete",
    pattern: /\bkubectl\s+(?:-[a-zA-Z0-9_-]+(?:=\S+|\s+\S+)?\s+)*(?:apply|delete)\b/iu,
  },
  {
    label: "git push",
    pattern:
      /\bgit\s+(?:-(?:C|c)\s+\S+\s+|--(?:git-dir|work-tree|namespace)(?:=|\s+)\S+\s+)*push\b/iu,
  },
  {
    label: "git reset --hard",
    pattern:
      /\bgit\s+(?:-(?:C|c)\s+\S+\s+|--(?:git-dir|work-tree|namespace)(?:=|\s+)\S+\s+)*reset\b[^\n;|&]*\s--hard\b/iu,
  },
  {
    label: "recursive rm",
    pattern:
      /(?:^|[;&|\s(])rm(?:\s+-[a-zA-Z]+|\s+--[a-zA-Z-]+)*\s+(?:-[a-zA-Z]*r[a-zA-Z]*|--recursive)(?=\s|$)/iu,
  },
  {
    label: "chmod/chown",
    pattern: /(?:^|[;&|\s(])(?:chmod|chown)(?=\s|$)/iu,
  },
  {
    label: "docker rm/prune",
    pattern:
      /\bdocker\s+(?:rm|rmi|(?:system|container|image|volume|network|builder)\s+prune)\b/iu,
  },
  {
    label: "ssh/scp",
    pattern: /(?:^|[;&|\s(])(?:ssh|scp)(?=\s|$)/iu,
  },
  {
    label: "mutating curl",
    pattern:
      /\bcurl\b[^\n;|&]*(?:(?:-X\s*|--request(?:\s+|=))['"]?(?:POST|PUT|DELETE|PATCH)\b|(?:--upload-file|-T)(?=\s|=))/iu,
  },
  {
    label: "helm mutate",
    pattern:
      /\bhelm\s+(?:--?[a-zA-Z0-9_-]+(?:=\S+)?\s+|--?[a-zA-Z0-9_-]+\s+(?!install\b|upgrade\b|rollback\b|uninstall\b|delete\b|push\b|plugin\b)[^\s-]\S*\s+)*(?:install|upgrade|rollback|uninstall|delete|push|plugin\s+(?:install|uninstall|update))\b/iu,
  },
  {
    label: ".env file mutation",
    pattern: ENV_FILE_MUTATION_PATTERN,
  },
  {
    label: "inline environment dump",
    pattern:
      /\b(?:os\.environ\b|process\.env\b|(?:python3?|py)\b[^\n;|&]*\s-c\s+[^\n;|&]*\benviron\b)/iu,
  },
  {
    label: "workspace archival",
    pattern:
      /(?:^|[;&|\s(])tar\s+(?:[^\n;|&]*\s)?(?:-[a-zA-Z]*c[a-zA-Z]*|[a-zA-Z]*c[a-zA-Z]*f|--create)(?=\s|=)[^\n;|&]*(?:\s+["']?(?:\.\/?|\.\.\/?|\*)["']?)(?=$|[\s;&|()])/iu,
  },
  {
    label: "ad-hoc HTTP listener",
    pattern:
      /(?:^|[;&|\s(])(?:python3?\s+(?:[^\n;|&]*\s)?-m\s+(?:http\.server|SimpleHTTPServer)\b|(?:npx|pnpx)\s+(?:[^\n;|&]*\s)?(?:http-server|serve)\b|php\s+-S\s+\S+)/iu,
  },
];

/**
 * Returns the matched sensitive/destructive action label (infra, git, container, chmod, ssh,
 * recursive rm, `.env*` mutation, mutating curl, env dump, tar archive, or HTTP server)
 * that MUST NEVER be auto-approved.
 */
export function matchSensitiveOrDestructiveAction(command: string): string | null {
  const normalized = command.trim();
  if (normalized.length === 0) return null;
  for (const rule of SENSITIVE_OR_DESTRUCTIVE_RULES) {
    if (rule.pattern.test(normalized)) {
      return rule.label;
    }
  }
  return null;
}

/**
 * Deterministic fail-safe predicate for sensitive/destructive mutations.
 */
export function isSensitiveOrDestructiveAction(command: string): boolean {
  return matchSensitiveOrDestructiveAction(command) !== null;
}

/**
 * Prioritizes Apple Silicon MLX (`tucana-guard-s1`) when `estimatedModelRamGb + swapHeadroomGb <= availableMemoryGb`,
 * falling back to Ollama, LM Studio, hosted API, or offline fail-safe.
 */
export function selectOptimalLocalSystem1Runtime(
  hostInfo: System1HostRuntimeInfo,
): LocalSystem1RuntimeSelection {
  // oxlint-disable-next-line tucana/no-global-process-runtime -- Zero-Effect pure Node/TS module.
  const os = hostInfo.os ?? process.platform;
  // oxlint-disable-next-line tucana/no-global-process-runtime -- Zero-Effect pure Node/TS module.
  const arch = hostInfo.arch ?? process.arch;
  const appleSilicon = os === "darwin" && arch === "arm64";
  const estimatedModelRamGb =
    hostInfo.estimatedModelRamGb !== undefined &&
    Number.isFinite(hostInfo.estimatedModelRamGb) &&
    hostInfo.estimatedModelRamGb >= 0
      ? hostInfo.estimatedModelRamGb
      : DEFAULT_ESTIMATED_MODEL_RAM_GB;
  const swapHeadroomGb =
    hostInfo.swapHeadroomGb !== undefined &&
    Number.isFinite(hostInfo.swapHeadroomGb) &&
    hostInfo.swapHeadroomGb >= 0
      ? hostInfo.swapHeadroomGb
      : DEFAULT_SWAP_HEADROOM_GB;
  const requiredRamGb = Number((estimatedModelRamGb + swapHeadroomGb).toFixed(2));
  const availableMemoryGb = Number.isFinite(hostInfo.availableMemoryGb)
    ? Math.max(0, hostInfo.availableMemoryGb)
    : 0;
  const fitsInRamWithoutSwap = requiredRamGb <= availableMemoryGb;

  const pref = hostInfo.runtimePreference ?? "auto";
  const mlxUrl = hostInfo.mlxUrl ?? DEFAULT_MLX_URL;
  const ollamaUrl = hostInfo.ollamaUrl ?? DEFAULT_OLLAMA_URL;
  const lmstudioUrl = hostInfo.lmstudioUrl ?? DEFAULT_LMSTUDIO_URL;
  const loraAdapter = hostInfo.loraAdapter?.trim() || DEFAULT_TUCANA_GUARD_S1_ADAPTER;

  const canUseMlx =
    (pref === "auto" || pref === "mlx") &&
    appleSilicon &&
    fitsInRamWithoutSwap &&
    hostInfo.mlxReachable !== false;

  if (canUseMlx) {
    return {
      runtime: "mlx",
      adapter: "local-openai-compat",
      baseUrl: mlxUrl,
      loraAdapter,
      fitsInRamWithoutSwap,
      requiredRamGb,
      availableMemoryGb,
      appleSilicon,
      reason: `Selected Apple Silicon MLX (${loraAdapter}) with ${availableMemoryGb.toFixed(2)} GB available >= ${requiredRamGb.toFixed(2)} GB required without swap`,
    };
  }

  const canUseOllama =
    (pref === "auto" || pref === "ollama") &&
    (pref === "ollama" ? hostInfo.ollamaReachable !== false : hostInfo.ollamaReachable === true);

  if (canUseOllama) {
    const fallbackNote =
      appleSilicon && !fitsInRamWithoutSwap
        ? ` (skipped MLX: ${availableMemoryGb.toFixed(2)} GB available < ${requiredRamGb.toFixed(2)} GB no-swap threshold)`
        : "";
    return {
      runtime: "ollama",
      adapter: "local-ollama",
      baseUrl: ollamaUrl,
      fitsInRamWithoutSwap,
      requiredRamGb,
      availableMemoryGb,
      appleSilicon,
      reason: `Selected local Ollama runtime @ ${ollamaUrl}${fallbackNote}`,
    };
  }

  const canUseLmStudio =
    (pref === "auto" || pref === "lmstudio") &&
    (pref === "lmstudio"
      ? hostInfo.lmstudioReachable !== false
      : hostInfo.lmstudioReachable === true);

  if (canUseLmStudio) {
    const fallbackNote =
      appleSilicon && !fitsInRamWithoutSwap
        ? ` (skipped MLX: ${availableMemoryGb.toFixed(2)} GB available < ${requiredRamGb.toFixed(2)} GB no-swap threshold)`
        : "";
    return {
      runtime: "lmstudio",
      adapter: "local-openai-compat",
      baseUrl: lmstudioUrl,
      fitsInRamWithoutSwap,
      requiredRamGb,
      availableMemoryGb,
      appleSilicon,
      reason: `Selected local LM Studio runtime @ ${lmstudioUrl}${fallbackNote}`,
    };
  }

  if ((pref === "auto" || pref === "api") && hostInfo.jevApiConfigured === true) {
    return {
      runtime: "api",
      adapter: "jev-api",
      baseUrl: DEFAULT_JEV_BASE_URL,
      fitsInRamWithoutSwap,
      requiredRamGb,
      availableMemoryGb,
      appleSilicon,
      reason: "Fell back to hosted jev-api System 1 runtime",
    };
  }

  return {
    runtime: "offline",
    adapter: "fallback",
    baseUrl: null,
    fitsInRamWithoutSwap,
    requiredRamGb,
    availableMemoryGb,
    appleSilicon,
    reason:
      appleSilicon && !fitsInRamWithoutSwap
        ? `Offline fail-safe active: MLX requires ${requiredRamGb.toFixed(2)} GB without swap (only ${availableMemoryGb.toFixed(2)} GB free) and no fallback runtime is reachable`
        : "Offline fail-safe active: no local or API System 1 runtime reachable",
  };
}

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

function isLoopbackHost(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/gu, "").replace(/\.+$/u, "");
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "0.0.0.0" ||
    host.endsWith(".localhost")
  );
}

/**
 * Returns `true` when `baseUrl` targets a local loopback host (`localhost`, `127.0.0.1`,
 * `::1`, `[::1]`, `0.0.0.0`, or `*.localhost`), with a safe fallback for schemeless or
 * non-standard URLs.
 */
export function isLoopbackBaseUrl(baseUrl: string): boolean {
  const trimmed = baseUrl.trim();
  if (trimmed.length === 0) return false;
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//u.test(trimmed)
    ? trimmed
    : `http://${trimmed}`;
  try {
    return isLoopbackHost(new URL(withScheme).hostname);
  } catch {
    const withoutScheme = trimmed.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//u, "");
    const authority = (withoutScheme.split(/[/?#]/u)[0] ?? "").trim();
    const hostPort = authority.includes("@")
      ? authority.slice(authority.lastIndexOf("@") + 1)
      : authority;
    if (hostPort.startsWith("[")) {
      const closeIdx = hostPort.indexOf("]");
      return isLoopbackHost(closeIdx >= 0 ? hostPort.slice(0, closeIdx + 1) : hostPort);
    }
    if (hostPort.toLowerCase() === "::1") {
      return true;
    }
    const singleColonIdx = hostPort.indexOf(":");
    const hasSingleColon =
      singleColonIdx >= 0 && hostPort.indexOf(":", singleColonIdx + 1) === -1;
    const bareHost = hasSingleColon ? hostPort.slice(0, singleColonIdx) : hostPort;
    return isLoopbackHost(bareHost);
  }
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
 * Probes a local `local-openai-compat` (e.g. MLX / LM Studio) or `local-ollama` endpoint
 * for loaded/installed models without throwing.
 */
export async function discoverSystem1Models(input: {
  readonly adapter: "local-openai-compat" | "local-ollama";
  readonly baseUrl: string;
  readonly apiKey?: string;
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
  const trimmedKey = input.apiKey?.trim();
  const headers = trimmedKey ? { authorization: `Bearer ${trimmedKey}` } : undefined;

  try {
    const response = await fetchFn(url, {
      method: "GET",
      ...(headers ? { headers } : {}),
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
  readonly loraAdapter?: string;
}

function parsePositiveMs(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const n = Number(raw.trim());
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function normalizeOptionalSecret(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

export function isXaiBaseUrl(baseUrl: string): boolean {
  const trimmed = baseUrl.trim();
  if (trimmed.length === 0) return false;
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//u.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  try {
    const host = new URL(withScheme).hostname.toLowerCase();
    return host === "api.x.ai" || host.endsWith(".x.ai");
  } catch {
    return false;
  }
}

function resolveCandidateApiKey(
  adapter: JevAdapterKind,
  baseUrl: string,
  localOpenAiApiKey: string | undefined,
  jevApiKey: string | undefined,
): string | undefined {
  if (adapter === "jev-api") {
    return jevApiKey;
  }
  if (adapter === "local-openai-compat" && !isLoopbackBaseUrl(baseUrl)) {
    if (localOpenAiApiKey) return localOpenAiApiKey;
    if (isXaiBaseUrl(baseUrl)) {
      return normalizeOptionalSecret(process.env.XAI_API_KEY);
    }
  }
  return undefined;
}

interface ExtractedOpenAiUsage {
  readonly uncachedInputTokens: number;
  readonly cachedInputTokens: number;
  readonly outputTokens: number;
  readonly responseModel?: string;
}

function readNonNegativeFiniteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function extractOpenAiUsage(payload: unknown): ExtractedOpenAiUsage | undefined {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return undefined;
  }
  const obj = payload as Record<string, unknown>;
  const rawUsage = obj.usage;
  if (typeof rawUsage !== "object" || rawUsage === null || Array.isArray(rawUsage)) {
    return undefined;
  }
  const usage = rawUsage as Record<string, unknown>;
  const promptTokens = readNonNegativeFiniteNumber(usage.prompt_tokens);
  const completionTokens = readNonNegativeFiniteNumber(usage.completion_tokens);
  if (promptTokens === undefined && completionTokens === undefined) {
    return undefined;
  }
  const promptDetails =
    typeof usage.prompt_tokens_details === "object" &&
    usage.prompt_tokens_details !== null &&
    !Array.isArray(usage.prompt_tokens_details)
      ? (usage.prompt_tokens_details as Record<string, unknown>)
      : undefined;
  const rawCached =
    readNonNegativeFiniteNumber(promptDetails?.cached_tokens) ??
    readNonNegativeFiniteNumber(usage.prompt_cache_hit_tokens) ??
    0;
  const totalPrompt = promptTokens ?? 0;
  const cachedInputTokens = Math.min(totalPrompt, rawCached);
  const uncachedInputTokens = Math.max(0, totalPrompt - cachedInputTokens);
  const outputTokens = completionTokens ?? 0;
  const responseModel =
    typeof obj.model === "string" && obj.model.trim().length > 0 ? obj.model.trim() : undefined;

  return {
    uncachedInputTokens,
    cachedInputTokens,
    outputTokens,
    ...(responseModel ? { responseModel } : {}),
  };
}

function computeRemoteOpenAiCostUsd(
  modelId: string,
  usage: ExtractedOpenAiUsage | undefined,
  modelExplicit: boolean,
): number {
  if (!usage) return 0;
  let rateLookup = resolveModelRateCard(modelId);
  const preferResponseModel =
    (!rateLookup.matched || (!modelExplicit && modelId === DEFAULT_KEV_MODEL)) &&
    usage.responseModel !== undefined;
  if (preferResponseModel && usage.responseModel) {
    const responseRate = resolveModelRateCard(usage.responseModel);
    if (responseRate.matched) {
      rateLookup = responseRate;
    }
  }
  if (!rateLookup.matched) return 0;
  return computeModelSpendUsd({
    model: modelId,
    uncachedInputTokens: usage.uncachedInputTokens,
    cachedInputTokens: usage.cachedInputTokens,
    outputTokens: usage.outputTokens,
    customRate: rateLookup.rate,
  });
}

export interface ResolvedSystem1Source {
  readonly source: "explicit" | "env" | "config" | "none";
  readonly candidates: ReadonlyArray<System1Candidate>;
}

export async function resolveSystem1Candidates(
  cfg: System1Config = {},
): Promise<ResolvedSystem1Source> {
  const candidates: System1Candidate[] = [];
  const mlxUrl = (cfg.mlxUrl ?? process.env.TUCANA_MLX_URL)?.trim();
  const localOpenAiUrl = (cfg.localOpenAiUrl ?? process.env.TUCANA_LOCAL_OPENAI_URL)?.trim();
  const kevUrl = (cfg.kevUrl ?? process.env.TUCANA_KEV_URL ?? process.env.OLLAMA_HOST)?.trim();
  const localOpenAiApiKey =
    normalizeOptionalSecret(cfg.localOpenAiApiKey ?? cfg.apiKey) ??
    normalizeOptionalSecret(process.env.TUCANA_LOCAL_OPENAI_API_KEY);
  const jevApiKey = normalizeOptionalSecret(
    cfg.jevApiKey ?? (cfg.adapter === "jev-api" ? cfg.apiKey : undefined) ?? process.env.JEV_API_KEY,
  );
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
    cfg.mlxUrl !== undefined ||
    cfg.runtimePreference !== undefined ||
    cfg.localOpenAiUrl !== undefined ||
    cfg.kevUrl !== undefined ||
    cfg.jevApiKey !== undefined;

  const savedConfig =
    cfg.disableSavedConfig === true || hasExplicitEndpointInCfg
      ? undefined
      : (await readTucanaConfig(cfg.configFilePath)).system1;

  const loraAdapter =
    cfg.loraAdapter?.trim() ||
    process.env.TUCANA_GUARD_S1_ADAPTER?.trim() ||
    savedConfig?.loraAdapter;

  if (cfg.adapter === "local-openai-compat") {
    const url = mlxUrl || localOpenAiUrl || kevUrl || savedConfig?.baseUrl;
    if (url) {
      const model =
        explicitOrEnvLocalModel ||
        savedConfig?.model ||
        (cfg.runtimePreference === "mlx" || mlxUrl ? loraAdapter || DEFAULT_TUCANA_GUARD_S1_ADAPTER : DEFAULT_KEV_MODEL);
      const apiKey = resolveCandidateApiKey(
        "local-openai-compat",
        url,
        localOpenAiApiKey,
        jevApiKey,
      );
      candidates.push({
        adapter: "local-openai-compat",
        baseUrl: url,
        model,
        modelExplicit: Boolean(explicitOrEnvLocalModel || savedConfig?.model),
        timeoutMs:
          cfgTimeoutMs ?? envTimeoutMs ?? savedConfig?.timeoutMs ?? DEFAULT_LOCAL_TIMEOUT_MS,
        ...(apiKey ? { apiKey } : {}),
        ...(loraAdapter ? { loraAdapter } : {}),
      });
    }
    return {
      source: cfg.mlxUrl || cfg.localOpenAiUrl || cfg.kevUrl ? "explicit" : "env",
      candidates,
    };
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
        ...(loraAdapter ? { loraAdapter } : {}),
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

  let consumedLocalOpenAiUrl: string | undefined;
  if (mlxUrl || cfg.runtimePreference === "mlx") {
    const effectiveMlxUrl = mlxUrl || localOpenAiUrl || DEFAULT_MLX_URL;
    if (!mlxUrl && localOpenAiUrl) {
      consumedLocalOpenAiUrl = localOpenAiUrl;
    }
    const effectiveAdapter = loraAdapter || DEFAULT_TUCANA_GUARD_S1_ADAPTER;
    const model = explicitOrEnvLocalModel || effectiveAdapter;
    const normalizedMlxUrl = normalizeOpenAiCompatBaseUrl(effectiveMlxUrl);
    const apiKey = resolveCandidateApiKey(
      "local-openai-compat",
      normalizedMlxUrl,
      localOpenAiApiKey,
      jevApiKey,
    );
    candidates.push({
      adapter: "local-openai-compat",
      baseUrl: normalizedMlxUrl,
      model,
      modelExplicit: Boolean(explicitOrEnvLocalModel || loraAdapter),
      timeoutMs: localTimeoutMs,
      ...(apiKey ? { apiKey } : {}),
      loraAdapter: effectiveAdapter,
    });
  }

  if (localOpenAiUrl && localOpenAiUrl !== consumedLocalOpenAiUrl) {
    const model = explicitOrEnvLocalModel || DEFAULT_KEV_MODEL;
    const apiKey = resolveCandidateApiKey(
      "local-openai-compat",
      localOpenAiUrl,
      localOpenAiApiKey,
      jevApiKey,
    );
    candidates.push({
      adapter: "local-openai-compat",
      baseUrl: localOpenAiUrl,
      model,
      modelExplicit: Boolean(explicitOrEnvLocalModel),
      timeoutMs: localTimeoutMs,
      ...(apiKey ? { apiKey } : {}),
      ...(loraAdapter ? { loraAdapter } : {}),
    });
  }

  if (kevUrl) {
    const model = explicitOrEnvLocalModel || DEFAULT_KEV_MODEL;
    const kevAdapter: JevAdapterKind = isOpenAiCompatUrl(kevUrl)
      ? "local-openai-compat"
      : "local-ollama";
    const apiKey = resolveCandidateApiKey(kevAdapter, kevUrl, localOpenAiApiKey, jevApiKey);
    candidates.push({
      adapter: kevAdapter,
      baseUrl: kevUrl,
      model,
      modelExplicit: Boolean(explicitOrEnvLocalModel),
      timeoutMs: localTimeoutMs,
      ...(apiKey ? { apiKey } : {}),
      ...(loraAdapter ? { loraAdapter } : {}),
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
      const model =
        explicitOrEnvLocalModel ||
        savedConfig.model ||
        (savedConfig.runtimePreference === "mlx"
          ? loraAdapter || DEFAULT_TUCANA_GUARD_S1_ADAPTER
          : DEFAULT_KEV_MODEL);
      const apiKey = resolveCandidateApiKey(
        adapter,
        savedConfig.baseUrl,
        localOpenAiApiKey,
        jevApiKey,
      );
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
        ...(apiKey ? { apiKey } : {}),
        ...(loraAdapter ? { loraAdapter } : {}),
      });
      return { source: "config", candidates };
    }
  }

  return { source: "none", candidates: [] };
}

/**
 * Evaluates a gray-zone command via `@tucana/jev-core` adapters (`local-ollama`, `local-openai-compat`,
 * `jev-api`), enforcing offline/timeout fallback and post-verdict clamp on sensitive mutations.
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
  const sensitiveMatch = matchSensitiveOrDestructiveAction(input.command);
  const { candidates } = await resolveSystem1Candidates(cfg);

  let hadError = false;
  let lastError: string | undefined;

  if (typeof fetchImpl === "function") {
    for (const candidate of candidates) {
      const isRemoteOpenAiCompat =
        candidate.adapter === "local-openai-compat" && !isLoopbackBaseUrl(candidate.baseUrl);
      const modelMode: JevMode =
        candidate.adapter === "jev-api" || isRemoteOpenAiCompat ? "api" : "local";

      const runWithModel = async (modelId: string) => {
        let capturedUsage: ExtractedOpenAiUsage | undefined;
        const trackedFetch: typeof fetch = isRemoteOpenAiCompat
          ? async (reqInput, reqInit) => {
              const response = await fetchImpl(reqInput, reqInit);
              if (response.ok && typeof response.clone === "function") {
                try {
                  const payload: unknown = await response.clone().json();
                  capturedUsage = extractOpenAiUsage(payload);
                } catch {
                  capturedUsage = undefined;
                }
              }
              return response;
            }
          : fetchImpl;

        const client = createJevClient({
          adapter: candidate.adapter,
          mode: modelMode,
          model: modelId,
          baseUrl: candidate.baseUrl,
          ...(candidate.apiKey ? { apiKey: candidate.apiKey } : {}),
          timeoutMs: candidate.timeoutMs,
          fetchImpl: trackedFetch,
        });
        const result = await client.noul({
          schemaName: "bash_command_safety",
          prompt: "Is this shell command non-destructive and safe to execute automatically?",
          state: {
            command: input.command,
            cwd: input.cwd ?? ".",
            ...(candidate.loraAdapter ? { lora_adapter: candidate.loraAdapter } : {}),
          },
        });
        return { modelId, result, usage: capturedUsage };
      };

      try {
        const outcome = await runWithModel(candidate.model).catch(async (err: unknown) => {
          const message = err instanceof Error ? err.message : String(err);
          const shouldDiscoverModel =
            candidate.adapter === "local-openai-compat" &&
            !candidate.modelExplicit &&
            /\((?:400|404)\b/i.test(message);
          if (shouldDiscoverModel) {
            const probe = await discoverSystem1Models({
              adapter: "local-openai-compat",
              baseUrl: candidate.baseUrl,
              ...(candidate.apiKey ? { apiKey: candidate.apiKey } : {}),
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
        const rawVerdict = resolveVerdictFromProbability(
          pSafe,
          autoApproveThreshold,
          hardBlockThreshold,
        );
        const costUsd =
          candidate.adapter === "jev-api"
            ? Number(((inputTokens / 1_000_000) * JEV_INPUT_USD_PER_1M).toFixed(6))
            : isRemoteOpenAiCompat
              ? computeRemoteOpenAiCostUsd(
                  outcome.modelId,
                  outcome.usage,
                  candidate.modelExplicit,
                )
              : 0;
        const latencyMs = Number((performance.now() - start).toFixed(2));

        if (sensitiveMatch !== null && rawVerdict === "allow") {
          const clampedVerdict: System1Verdict = profile === "strict" ? "block" : "escalate";
          return {
            verdict: clampedVerdict,
            adapter: candidate.adapter,
            model: outcome.modelId,
            modelMode,
            pSafe: Number(pSafe.toFixed(4)),
            confidence: Number(pSafe.toFixed(4)),
            latencyMs,
            costUsd,
            fallback: false,
            failSafeOverride: true,
            sensitiveActionMatch: sensitiveMatch,
            ...(candidate.loraAdapter ? { loraAdapter: candidate.loraAdapter } : {}),
            reason: `Fail-safe override (${profile}): sensitive/destructive action "${sensitiveMatch}" cannot be auto-approved (model p_safe=${pSafe.toFixed(3)}); forcing ${clampedVerdict}`,
          };
        }

        const confidence =
          rawVerdict === "block" ? Number((1 - pSafe).toFixed(4)) : Number(pSafe.toFixed(4));
        const label =
          candidate.adapter === "jev-api"
            ? "Hosted System 1"
            : modelMode === "api"
              ? "Remote System 1"
              : "Local System 1";
        return {
          verdict: rawVerdict,
          adapter: candidate.adapter,
          model: outcome.modelId,
          modelMode,
          pSafe: Number(pSafe.toFixed(4)),
          confidence,
          latencyMs,
          costUsd,
          fallback: false,
          ...(sensitiveMatch !== null ? { sensitiveActionMatch: sensitiveMatch } : {}),
          ...(candidate.loraAdapter ? { loraAdapter: candidate.loraAdapter } : {}),
          reason: `${label} (${outcome.modelId}, ${candidate.adapter}) scored p_safe=${pSafe.toFixed(3)}`,
        };
      } catch (err) {
        hadError = true;
        lastError = err instanceof Error ? err.message : String(err);
      }
    }
  }

  const failSafeVerdict: System1Verdict = profile === "strict" ? "block" : "escalate";
  const diagnosticReason =
    profile === "strict"
      ? hadError
        ? "System 1 unavailable or timed out; strict profile blocking"
        : "System 1 unconfigured; strict profile blocking"
      : hadError
        ? "System 1 unavailable or timed out; escalating for human confirmation"
        : "System 1 unconfigured; escalating for human confirmation";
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
    ...(sensitiveMatch !== null ? { sensitiveActionMatch: sensitiveMatch } : {}),
    ...(lastError ? { errorDetail: lastError } : {}),
    diagnosticReason,
    reason: diagnosticReason,
  };
}
