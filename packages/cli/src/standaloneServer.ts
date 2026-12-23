// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off -- Zero-Effect pure Node/TS CLI package.
import * as NodeFSP from "node:fs/promises";
import * as NodeHttp from "node:http";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { parseDecisionTraceLine } from "@tucana/jev-core";
import type { FeedbackStatus } from "@tucana/jev-core";
import {
  applyThresholdRelaxation,
  connectLocalSystem1,
  DEFAULT_LMSTUDIO_URL,
  DEFAULT_MLX_URL,
  DEFAULT_OLLAMA_URL,
  detectAntigravityApp,
  detectInstalledAgentClis,
  detectLocalSystem1Runtimes,
  detectPreferredLocale,
  formatLocalCurrency,
  getFriendlyCurrencyPresets,
  guardCommand,
  initTucana,
  inspectAgentHookStatus,
  installAntigravityHook,
  installCodexHook,
  installGeminiHook,
  isPromotionBlockedCommand,
  isSupportedCurrency,
  localAmountToUsd,
  maybeRunHeadlessCalibration,
  readBudgetState,
  readControlTowerSnapshot,
  readPolicyStatus,
  readTucanaConfig,
  reconcileOrphanedAgentHooks,
  recordTraceFeedback,
  resolveAntigravityHooksFilePath,
  resolveCodexHooksFilePath,
  resolveDefaultBudgetPath,
  resolveDefaultClaudeSettingsPath,
  resolveDefaultConfigPath,
  resolveDefaultFeedbackPath,
  resolveDefaultPolicyPath,
  resolveDefaultTracePath,
  resolveEffectiveAgentHookStatus,
  resolveGeminiSettingsFilePath,
  rollbackPolicyCalibration,
  runDoctor,
  setBudgetPolicy,
  SUPPORTED_CURRENCIES,
  syncAllNativeHooksDryRun,
  todayUtcDay,
  undoPromotedRule,
  updateTucanaModeConfig,
  updateTucanaSystem1Config,
  usdToLocalAmount,
  validatePromotableExactCommand,
  type BillingMode,
  type GuardianProfile,
  type LocalCurrency,
  type LocalRuntimeProbeSnapshot,
  type PolicyCalibrationRuleCandidate,
} from "@tucana/guardian";

import { renderStandaloneControlTowerHtml } from "./controlTowerHtml.ts";
import {
  applyReleaseUpdate,
  checkForReleaseUpdate,
  spawnDetachedControlTowerRestart,
  type ReleaseUpdateApplyResult,
  type ReleaseUpdateCheckResult,
} from "./releaseUpdater.ts";

export const DEFAULT_WEB_PORT = 5733;
const DEFAULT_RUNTIME_PROBE_TTL_MS = 15_000;
const FALLBACK_SERVER_VERSION = "0.3.4";

export interface StandaloneServerOptions {
  readonly port?: number;
  readonly host?: string;
  readonly allowPortFallback?: boolean;
  readonly version?: string;
  readonly updateCheckTtlMs?: number;
  readonly tucanaHome?: string;
  readonly claudeSettingsPath?: string;
  readonly codexHooksPath?: string;
  readonly geminiSettingsPath?: string;
  readonly antigravityHooksPath?: string;
  readonly pathEnv?: string;
  readonly systemBinDirs?: ReadonlyArray<string>;
  readonly antigravityAppPaths?: ReadonlyArray<string>;
  readonly probeLocalRuntimesImpl?: () => Promise<LocalRuntimeProbeSnapshot>;
  readonly probeCacheTtlMs?: number;
  readonly checkForReleaseUpdateImpl?: (opts: {
    readonly currentVersion: string;
    readonly tucanaHome: string;
    readonly force?: boolean;
    readonly ttlMs?: number;
  }) => Promise<ReleaseUpdateCheckResult>;
  readonly applyReleaseUpdateImpl?: (opts: {
    readonly currentVersion: string;
    readonly tucanaHome: string;
    readonly forceGlobal?: boolean;
  }) => Promise<ReleaseUpdateApplyResult>;
  readonly scheduleRestartImpl?: (opts: {
    readonly host: string;
    readonly port: number;
    readonly toVersion: string | null;
  }) => void;
}

export interface RunningStandaloneServer {
  readonly url: string;
  readonly port: number;
  readonly host: string;
  readonly close: () => Promise<void>;
}

interface ResolvedPaths {
  readonly tucanaHome: string;
  readonly isolatedHomeDir?: string;
  readonly configFilePath: string;
  readonly budgetFilePath: string;
  readonly policyFilePath: string;
  readonly traceFilePath: string;
  readonly feedbackFilePath: string;
  readonly claudeSettingsPath: string;
  readonly codexHooksPath: string;
  readonly geminiSettingsPath: string;
  readonly antigravityHooksPath: string;
}

function resolvePaths(options?: StandaloneServerOptions): ResolvedPaths {
  const tucanaHome =
    options?.tucanaHome?.trim() ||
    process.env.TUCANA_HOME?.trim() ||
    NodePath.join(NodeOS.homedir(), ".tucana-code");
  const isolatedHomeDir = options?.tucanaHome ? NodePath.dirname(tucanaHome) : undefined;
  const traceFilePath = options?.tucanaHome
    ? NodePath.join(tucanaHome, "traces", "decision-trace.jsonl")
    : resolveDefaultTracePath();
  return {
    tucanaHome,
    ...(isolatedHomeDir ? { isolatedHomeDir } : {}),
    configFilePath: options?.tucanaHome
      ? NodePath.join(tucanaHome, "config.json")
      : resolveDefaultConfigPath(),
    budgetFilePath: options?.tucanaHome
      ? NodePath.join(tucanaHome, "budget.json")
      : resolveDefaultBudgetPath(),
    policyFilePath: options?.tucanaHome
      ? NodePath.join(tucanaHome, "policy-calibration.json")
      : resolveDefaultPolicyPath(),
    traceFilePath,
    feedbackFilePath: resolveDefaultFeedbackPath(traceFilePath),
    claudeSettingsPath:
      options?.claudeSettingsPath?.trim() ||
      (isolatedHomeDir
        ? NodePath.join(isolatedHomeDir, ".claude", "settings.json")
        : resolveDefaultClaudeSettingsPath()),
    codexHooksPath:
      options?.codexHooksPath?.trim() ||
      resolveCodexHooksFilePath(isolatedHomeDir ? { homeDir: isolatedHomeDir } : undefined),
    geminiSettingsPath:
      options?.geminiSettingsPath?.trim() ||
      resolveGeminiSettingsFilePath(isolatedHomeDir ? { homeDir: isolatedHomeDir } : undefined),
    antigravityHooksPath:
      options?.antigravityHooksPath?.trim() ||
      resolveAntigravityHooksFilePath(isolatedHomeDir ? { homeDir: isolatedHomeDir } : undefined),
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isLoopbackHostname(rawHostname: string): boolean {
  const clean = rawHostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  return clean === "localhost" || clean === "127.0.0.1" || clean === "::1";
}

function parseHostHeader(rawHost: string): { readonly hostname: string; readonly port: number | null } | null {
  const trimmed = rawHost.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.startsWith("[")) {
    const closeIdx = trimmed.indexOf("]");
    if (closeIdx === -1) return null;
    const hostname = trimmed.slice(0, closeIdx + 1).toLowerCase();
    const rest = trimmed.slice(closeIdx + 1);
    if (rest.length === 0) return { hostname, port: null };
    if (!rest.startsWith(":")) return null;
    const portNum = Number(rest.slice(1));
    return Number.isInteger(portNum) && portNum >= 1 && portNum <= 65_535
      ? { hostname, port: portNum }
      : null;
  }
  const firstColon = trimmed.indexOf(":");
  if (firstColon === -1) {
    return { hostname: trimmed.toLowerCase(), port: null };
  }
  if (trimmed.indexOf(":", firstColon + 1) !== -1) {
    return { hostname: trimmed.toLowerCase(), port: null };
  }
  const hostname = trimmed.slice(0, firstColon).toLowerCase();
  const portStr = trimmed.slice(firstColon + 1);
  const portNum = Number(portStr);
  return Number.isInteger(portNum) && portNum >= 1 && portNum <= 65_535
    ? { hostname, port: portNum }
    : null;
}

function verifyOriginOrRefererUrl(rawUrl: string, boundPort: number): boolean {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0 || trimmed.toLowerCase() === "null") {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:") return false;
    if (!isLoopbackHostname(parsed.hostname)) return false;
    const effectivePort = parsed.port ? Number(parsed.port) : 80;
    return effectivePort === boundPort;
  } catch {
    return false;
  }
}

/**
 * Guardrail #1: rejects cross-origin POSTs, DNS-rebinding Host headers, and cross-site fetches
 * so localhost endpoints cannot be invoked by arbitrary browser pages.
 */
export function verifyLocalhostPostRequest(
  request: NodeHttp.IncomingMessage,
  boundPort: number,
): { readonly ok: true } | { readonly ok: false; readonly reason: string } {
  const secFetchSite = request.headers["sec-fetch-site"];
  if (typeof secFetchSite === "string" && secFetchSite.trim().toLowerCase() === "cross-site") {
    return { ok: false, reason: "Cross-site POST requests are forbidden." };
  }

  const hostHeader = request.headers.host;
  if (typeof hostHeader !== "string" || hostHeader.trim().length === 0) {
    return { ok: false, reason: "Missing Host header." };
  }
  const parsedHost = parseHostHeader(hostHeader);
  if (!parsedHost || !isLoopbackHostname(parsedHost.hostname)) {
    return { ok: false, reason: "Forbidden Host header." };
  }
  const effectiveHostPort = parsedHost.port ?? 80;
  if (effectiveHostPort !== boundPort) {
    return { ok: false, reason: "Host header port mismatch." };
  }

  const originHeader = request.headers.origin;
  if (originHeader !== undefined) {
    const rawOrigin = Array.isArray(originHeader) ? originHeader[0] ?? "" : originHeader;
    if (!verifyOriginOrRefererUrl(rawOrigin, boundPort)) {
      return { ok: false, reason: "Cross-origin POST requests are forbidden." };
    }
  } else if (typeof request.headers.referer === "string" && request.headers.referer.trim().length > 0) {
    if (!verifyOriginOrRefererUrl(request.headers.referer, boundPort)) {
      return { ok: false, reason: "Cross-origin Referer on POST request is forbidden." };
    }
  }

  return { ok: true };
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await NodeFSP.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function countRecentTraces(traceFilePath: string): Promise<number> {
  try {
    const raw = await NodeFSP.readFile(traceFilePath, "utf8");
    let count = 0;
    for (const line of raw.split("\n")) {
      if (line.trim().length > 0) count += 1;
    }
    return count;
  } catch {
    return 0;
  }
}

interface TraceMetaLookup {
  readonly command?: string;
  readonly schemaName?: string;
  readonly predictionValue?: boolean;
  readonly isEscalated: boolean;
}

async function findTraceMetaById(
  traceFilePath: string,
  traceId: string,
): Promise<TraceMetaLookup> {
  try {
    const raw = await NodeFSP.readFile(traceFilePath, "utf8");
    const lines = raw.split(/\r?\n/u);
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      const line = lines[i]?.trim();
      if (!line) continue;
      try {
        const parsed = parseDecisionTraceLine(line);
        if (parsed.trace_id !== traceId) continue;
        const inputState = isPlainObject(parsed.input_state) ? parsed.input_state : undefined;
        const pred = isPlainObject(parsed.prediction) ? parsed.prediction : undefined;
        const meta = isPlainObject(parsed.metadata) ? parsed.metadata : undefined;
        const cmd = typeof inputState?.command === "string" ? inputState.command.trim() : "";
        const predictionValue = typeof pred?.value === "boolean" ? pred.value : undefined;
        const conf = typeof pred?.confidence === "number" ? pred.confidence : 0.5;
        const tags = Array.isArray(meta?.tags)
          ? meta.tags.filter((item): item is string => typeof item === "string")
          : [];
        const isEscalated =
          tags.includes("escalate") ||
          meta?.verdict === "escalate" ||
          meta?.engine === "system0_fallback" ||
          inputState?.engine === "system0_fallback" ||
          (parsed.schema_name === "bash_command_safety" &&
            !tags.includes("allow") &&
            !tags.includes("block") &&
            !(predictionValue === true && conf >= 0.95) &&
            !(predictionValue === false && conf >= 0.75));
        return {
          ...(cmd.length > 0 ? { command: cmd } : {}),
          schemaName: parsed.schema_name,
          ...(predictionValue !== undefined ? { predictionValue } : {}),
          isEscalated,
        };
      } catch {
        continue;
      }
    }
    return { isEscalated: false };
  } catch {
    return { isEscalated: false };
  }
}

function readOptionalCwd(rawCwd: unknown): string {
  return typeof rawCwd === "string" && rawCwd.trim().length > 0 ? rawCwd.trim() : process.cwd();
}

function readOptionalScope(rawScope: unknown): "repo" | "global" | undefined | null {
  if (rawScope === undefined) return undefined;
  if (rawScope === "repo" || rawScope === "global") return rawScope;
  return null;
}

function readOptionalNonEmptyString(
  raw: unknown,
  fieldName: string,
): { readonly ok: true; readonly value: string | undefined } | { readonly ok: false; readonly error: string } {
  if (raw === undefined) return { ok: true, value: undefined };
  if (typeof raw !== "string") {
    return { ok: false, error: `${fieldName} must be a string.` };
  }
  const trimmed = raw.trim();
  return { ok: true, value: trimmed.length > 0 ? trimmed : undefined };
}

async function readRecentTraces(traceFilePath: string, limit = 20) {
  try {
    const raw = await NodeFSP.readFile(traceFilePath, "utf8");
    const lines = raw
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    const tail = lines.slice(-limit).reverse();
    return tail
      .map((line) => {
        try {
          return parseDecisionTraceLine(line);
        } catch {
          return null;
        }
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  } catch {
    return [];
  }
}

interface StatusBuildContext {
  readonly paths: ResolvedPaths;
  readonly version: string;
  readonly pathEnv?: string | undefined;
  readonly systemBinDirs?: ReadonlyArray<string> | undefined;
  readonly antigravityAppPaths?: ReadonlyArray<string> | undefined;
  readonly acceptLanguage?: string | undefined;
  readonly runtimeProbe: LocalRuntimeProbeSnapshot;
}

async function buildStatusPayload(ctx: StatusBuildContext) {
  const { paths } = ctx;
  const [
    config,
    budgetState,
    budgetConfigured,
    doctor,
    recentTraceCount,
    detectedAgents,
    detectedAntigravity,
    claudeHookStatus,
    codexHookStatus,
    geminiHookStatus,
    antigravityHookStatus,
  ] = await Promise.all([
    readTucanaConfig(paths.configFilePath),
    readBudgetState(paths.budgetFilePath),
    fileExists(paths.budgetFilePath),
    runDoctor({
      settingsFilePath: paths.claudeSettingsPath,
      codexHooksFilePath: paths.codexHooksPath,
      geminiSettingsFilePath: paths.geminiSettingsPath,
      antigravityHooksFilePath: paths.antigravityHooksPath,
      budgetFilePath: paths.budgetFilePath,
      traceFilePath: paths.traceFilePath,
      configFilePath: paths.configFilePath,
      ...(paths.isolatedHomeDir ? { homeDir: paths.isolatedHomeDir } : {}),
      ...(ctx.pathEnv !== undefined ? { pathEnv: ctx.pathEnv } : {}),
      ...(ctx.systemBinDirs !== undefined ? { systemBinDirs: ctx.systemBinDirs } : {}),
      ...(ctx.antigravityAppPaths !== undefined
        ? { antigravityAppPaths: ctx.antigravityAppPaths }
        : {}),
    }),
    countRecentTraces(paths.traceFilePath),
    detectInstalledAgentClis({
      ...(ctx.pathEnv !== undefined ? { pathEnv: ctx.pathEnv } : {}),
      ...(paths.isolatedHomeDir ? { homeDir: paths.isolatedHomeDir } : {}),
      ...(ctx.systemBinDirs !== undefined ? { systemBinDirs: ctx.systemBinDirs } : {}),
      claudeSettingsPath: paths.claudeSettingsPath,
      codexHooksPath: paths.codexHooksPath,
      geminiSettingsPath: paths.geminiSettingsPath,
    }),
    detectAntigravityApp({
      ...(paths.isolatedHomeDir ? { homeDir: paths.isolatedHomeDir } : {}),
      ...(ctx.pathEnv !== undefined ? { pathEnv: ctx.pathEnv } : {}),
      ...(ctx.systemBinDirs !== undefined ? { systemBinDirs: ctx.systemBinDirs } : {}),
      ...(ctx.antigravityAppPaths !== undefined ? { appPaths: ctx.antigravityAppPaths } : {}),
      hooksFilePath: paths.antigravityHooksPath,
    }),
    inspectAgentHookStatus({ agent: "claude", configPath: paths.claudeSettingsPath }),
    inspectAgentHookStatus({ agent: "codex", configPath: paths.codexHooksPath }),
    inspectAgentHookStatus({ agent: "gemini", configPath: paths.geminiSettingsPath }),
    inspectAgentHookStatus({ agent: "antigravity", configPath: paths.antigravityHooksPath }),
  ]);

  const claudeCheck = doctor.checks.find((check) => check.id === "claude_hook");
  const claudeHookInstalled = claudeHookStatus.hookConfigured;
  const system0: "active" | "dry-run" =
    config.system0 === "dry-run"
      ? "dry-run"
      : config.system0 === "active"
        ? "active"
        : claudeCheck?.detail.includes("dry-run")
          ? "dry-run"
          : "active";
  const profile: GuardianProfile = config.profile === "strict" ? "strict" : "balanced";
  const detectedLocale = detectPreferredLocale(
    ctx.acceptLanguage ? { acceptLanguage: ctx.acceptLanguage } : undefined,
  );
  const language: "es" | "en" =
    config.language === "es" || config.language === "en"
      ? config.language
      : detectedLocale.language;

  const today = todayUtcDay();
  const todaySpendUsd = budgetState.dailySpendUsd[today] ?? 0;
  const currency = budgetState.currency;
  const formattedDailySpend = formatLocalCurrency(todaySpendUsd, currency, budgetState.fxRates);
  const formattedDailyLimit =
    budgetState.dailyLimitUsd !== null
      ? formatLocalCurrency(budgetState.dailyLimitUsd, currency, budgetState.fxRates)
      : null;
  const formattedThreadLimit =
    budgetState.threadLimitUsd !== null
      ? formatLocalCurrency(budgetState.threadLimitUsd, currency, budgetState.fxRates)
      : null;
  const dailyLimitLocal =
    budgetState.dailyLimitUsd !== null
      ? usdToLocalAmount(budgetState.dailyLimitUsd, currency, budgetState.fxRates)
      : null;
  const threadLimitLocal =
    budgetState.threadLimitUsd !== null
      ? usdToLocalAmount(budgetState.threadLimitUsd, currency, budgetState.fxRates)
      : null;
  const summary =
    formattedDailyLimit !== null
      ? `${formattedDailySpend} / ${formattedDailyLimit} today`
      : `${formattedDailySpend} today`;

  const billingMode: BillingMode =
    budgetState.billingMode ?? (budgetState.dailyLimitUsd !== null ? "api" : "subscription");
  const subscriptionMonthlyUsd = budgetState.subscriptionMonthlyUsd ?? null;
  const subscriptionMonthlyLocal =
    subscriptionMonthlyUsd !== null
      ? usdToLocalAmount(subscriptionMonthlyUsd, currency, budgetState.fxRates)
      : null;
  const formattedSubscriptionMonthly =
    subscriptionMonthlyUsd !== null
      ? formatLocalCurrency(subscriptionMonthlyUsd, currency, budgetState.fxRates)
      : null;

  const hookMap = {
    claude: claudeHookStatus,
    codex: codexHookStatus,
    gemini: geminiHookStatus,
  };
  const effectiveAntigravityHook = resolveEffectiveAgentHookStatus(
    antigravityHookStatus,
    detectedAntigravity.installed,
  );
  const agents = [
    {
      id: "antigravity" as const,
      label: detectedAntigravity.label,
      binary: "antigravity",
      installed: detectedAntigravity.installed,
      resolvedPath: detectedAntigravity.antigravityDirPath,
      integrationKind: "native_hook" as const,
      hookSupported: true,
      hookConfigPath: paths.antigravityHooksPath,
      hookConfigured: effectiveAntigravityHook.hookConfigured,
      dryRun: effectiveAntigravityHook.dryRun,
      status: effectiveAntigravityHook.status,
      detail: effectiveAntigravityHook.detail,
      ...(effectiveAntigravityHook.hooksDisabledInConfig ? { hooksDisabledInConfig: true } : {}),
    },
    ...detectedAgents.map((agent) => {
      if (agent.id === "grok") {
        return {
          ...agent,
          hookConfigured: false,
          dryRun: false,
          status: "shell_guard_byok",
          detail: ctx.runtimeProbe.xaiConfigured
            ? "Shell Guard (`tucana-code run -- <cmd>`) + xAI BYOK active"
            : "Shell Guard (`tucana-code run -- <cmd>`) + xAI rate cards ready",
        };
      }
      const effectiveHook = resolveEffectiveAgentHookStatus(hookMap[agent.id], agent.installed);
      return {
        ...agent,
        hookConfigured: effectiveHook.hookConfigured,
        dryRun: effectiveHook.dryRun,
        status: effectiveHook.status,
        detail: effectiveHook.detail,
        ...(effectiveHook.hooksDisabledInConfig ? { hooksDisabledInConfig: true } : {}),
      };
    }),
  ];

  const currencyPresets: Record<string, ReturnType<typeof getFriendlyCurrencyPresets>> = {};
  for (const code of SUPPORTED_CURRENCIES) {
    currencyPresets[code] = getFriendlyCurrencyPresets(code, budgetState.fxRates);
  }

  return {
    mode: "standalone",
    version: ctx.version,
    system0,
    profile,
    language,
    detectedLocale,
    system1: config.system1 ?? null,
    onboardingCompleted: config.onboardingCompleted === true,
    budgetConfigured,
    claudeHookInstalled,
    claudeHookDetail: claudeCheck?.detail ?? "",
    agents,
    detectedLocalModels: ctx.runtimeProbe,
    fxRates: budgetState.fxRates,
    currencyPresets,
    budget: {
      currency,
      billingMode,
      subscriptionMonthlyUsd,
      subscriptionMonthlyLocal,
      formattedSubscriptionMonthly,
      subscriptionPlanLabel: budgetState.subscriptionPlanLabel ?? "AI Subscription",
      todaySpendUsd,
      dailyLimitUsd: budgetState.dailyLimitUsd,
      threadLimitUsd: budgetState.threadLimitUsd,
      dailyLimitLocal,
      threadLimitLocal,
      formattedDailySpend,
      formattedDailyLimit,
      formattedThreadLimit,
      summary,
    },
    recentTraceCount,
    doctor,
    defaults: {
      lmstudioUrl: DEFAULT_LMSTUDIO_URL,
      mlxUrl: DEFAULT_MLX_URL,
      ollamaUrl: DEFAULT_OLLAMA_URL,
      currencies: SUPPORTED_CURRENCIES,
    },
  };
}

async function readJsonBody(request: NodeHttp.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of request) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.byteLength;
    if (totalBytes > 256 * 1024) {
      throw new Error("Request body too large.");
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (raw.length === 0) {
    return {};
  }
  const parsed: unknown = JSON.parse(raw);
  if (!isPlainObject(parsed)) {
    throw new Error("JSON payload must be an object.");
  }
  return parsed;
}

function sendJson(response: NodeHttp.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(body);
}

function parseLimitField(raw: unknown, label: string): number | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) {
    throw new Error(`Invalid ${label}: must be a non-negative number or null.`);
  }
  return raw;
}

function formatHostForUrl(host: string): string {
  if (host === "127.0.0.1") return "127.0.0.1";
  return host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
}

function listenServer(server: NodeHttp.Server, port: number, host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const onError = (error: NodeJS.ErrnoException) => {
      server.off("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      server.off("error", onError);
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        reject(new Error("Failed to resolve bound server port."));
        return;
      }
      resolve(addr.port);
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, host);
  });
}

export async function startStandaloneWebServer(
  options?: StandaloneServerOptions,
): Promise<RunningStandaloneServer> {
  const paths = resolvePaths(options);
  const rawHost = options?.host?.trim() || "127.0.0.1";
  const normalizedHost = rawHost.replace(/^\[|\]$/g, "");
  if (!isLoopbackHostname(normalizedHost)) {
    throw new Error(
      `Standalone Control Tower only binds to loopback (127.0.0.1, localhost, or ::1); refused "${rawHost}".`,
    );
  }
  const bindHost = normalizedHost;
  const requestedPort = options?.port ?? DEFAULT_WEB_PORT;
  const allowPortFallback = options?.allowPortFallback ?? options?.port === undefined;
  const serverVersion = options?.version?.trim() || FALLBACK_SERVER_VERSION;
  const statusBaseContext = {
    paths,
    version: serverVersion,
    pathEnv: options?.pathEnv,
    systemBinDirs: options?.systemBinDirs,
    antigravityAppPaths: options?.antigravityAppPaths,
  };

  await reconcileOrphanedAgentHooks({
    claudeSettingsPath: paths.claudeSettingsPath,
    codexHooksPath: paths.codexHooksPath,
    geminiSettingsPath: paths.geminiSettingsPath,
    antigravityHooksPath: paths.antigravityHooksPath,
    ...(paths.isolatedHomeDir ? { homeDir: paths.isolatedHomeDir } : {}),
    ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
    ...(options?.systemBinDirs !== undefined ? { systemBinDirs: options.systemBinDirs } : {}),
    ...(options?.antigravityAppPaths !== undefined
      ? { antigravityAppPaths: options.antigravityAppPaths }
      : {}),
  }).catch(() => {});

  const html = renderStandaloneControlTowerHtml();
  const probeCacheTtlMs = options?.probeCacheTtlMs ?? DEFAULT_RUNTIME_PROBE_TTL_MS;

  let activePort = requestedPort;
  let updateInProgress = false;
  let cachedRuntimeProbe: {
    readonly timestampMs: number;
    readonly snapshot: LocalRuntimeProbeSnapshot;
  } | null = null;

  const getRuntimeProbe = async (mode: "force" | "cache" | "skip"): Promise<LocalRuntimeProbeSnapshot> => {
    const emptySnapshot: LocalRuntimeProbeSnapshot = {
      checkedAt: new Date().toISOString(),
      runtimes: [],
      xaiConfigured: Boolean(process.env.XAI_API_KEY?.trim()),
    };
    if (mode === "skip") {
      return cachedRuntimeProbe?.snapshot ?? emptySnapshot;
    }
    const now = Date.now();
    if (mode === "cache" && cachedRuntimeProbe && now - cachedRuntimeProbe.timestampMs < probeCacheTtlMs) {
      return cachedRuntimeProbe.snapshot;
    }
    const snapshot = options?.probeLocalRuntimesImpl
      ? await options.probeLocalRuntimesImpl()
      : await detectLocalSystem1Runtimes({ timeoutMs: 450 });
    cachedRuntimeProbe = { timestampMs: now, snapshot };
    return snapshot;
  };

  const server = NodeHttp.createServer(async (request, response) => {
    try {
      const requestUrl = new URL(request.url || "/", `http://${bindHost}:${String(activePort)}`);
      const method = request.method ?? "GET";
      const pathname = requestUrl.pathname;

      if (method === "OPTIONS") {
        sendJson(response, 403, { error: "Cross-origin requests are forbidden." });
        return;
      }

      if (method === "POST") {
        const csrfCheck = verifyLocalhostPostRequest(request, activePort);
        if (!csrfCheck.ok) {
          sendJson(response, 403, { error: csrfCheck.reason });
          return;
        }
      }

      if (method === "GET" && (pathname === "/health" || pathname === "/api/tucana/health")) {
        sendJson(response, 200, {
          ok: true,
          mode: "standalone",
          version: serverVersion,
          pid: process.pid,
        });
        return;
      }

      if (method === "GET" && pathname === "/api/tucana/update") {
        const forceQuery = requestUrl.searchParams.get("force");
        const force = forceQuery === "1" || forceQuery === "true";
        const result = options?.checkForReleaseUpdateImpl
          ? await options.checkForReleaseUpdateImpl({
              currentVersion: serverVersion,
              tucanaHome: paths.tucanaHome,
              force,
              ...(options.updateCheckTtlMs !== undefined ? { ttlMs: options.updateCheckTtlMs } : {}),
            })
          : await checkForReleaseUpdate({
              currentVersion: serverVersion,
              tucanaHome: paths.tucanaHome,
              force,
              ...(options?.updateCheckTtlMs !== undefined ? { ttlMs: options.updateCheckTtlMs } : {}),
            });
        sendJson(response, 200, { ...result, updating: updateInProgress });
        return;
      }

      if (method === "POST" && pathname === "/api/tucana/update") {
        if (updateInProgress) {
          sendJson(response, 409, { ok: false, error: "An update is already in progress." });
          return;
        }
        const body = await readJsonBody(request);
        if (body.forceGlobal !== undefined && typeof body.forceGlobal !== "boolean") {
          sendJson(response, 400, { error: "forceGlobal must be a boolean." });
          return;
        }
        const forceGlobal = body.forceGlobal === true;
        updateInProgress = true;
        let result: ReleaseUpdateApplyResult;
        try {
          result = options?.applyReleaseUpdateImpl
            ? await options.applyReleaseUpdateImpl({
                currentVersion: serverVersion,
                tucanaHome: paths.tucanaHome,
                forceGlobal,
              })
            : await applyReleaseUpdate({
                currentVersion: serverVersion,
                tucanaHome: paths.tucanaHome,
                forceGlobal,
              });
        } catch (error) {
          updateInProgress = false;
          throw error;
        }

        if (result.ok && result.updated && result.restarting) {
          response.writeHead(200, {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
            Connection: "close",
          });
          response.once("finish", () => {
            if (options?.scheduleRestartImpl) {
              updateInProgress = false;
              options.scheduleRestartImpl({
                host: bindHost,
                port: activePort,
                toVersion: result.toVersion,
              });
              return;
            }
            spawnDetachedControlTowerRestart({
              parentPid: process.pid,
              host: bindHost,
              port: activePort,
              ...(forceGlobal ? { forceGlobal: true } : {}),
            });
            setTimeout(() => {
              server.close(() => process.exit(0));
              if (typeof server.closeAllConnections === "function") {
                server.closeAllConnections();
              }
            }, 100);
            const fallbackExit = setTimeout(() => process.exit(0), 2_000);
            fallbackExit.unref();
          });
          response.end(JSON.stringify(result));
          return;
        }

        updateInProgress = false;
        sendJson(response, 200, result);
        return;
      }

      if (method === "GET" && pathname === "/api/tucana/status") {
        const probeQuery = requestUrl.searchParams.get("probe");
        const probeMode = probeQuery === "0" ? "skip" : probeQuery === "1" ? "force" : "cache";
        const acceptLangParam = requestUrl.searchParams.get("acceptLang");
        const headerAcceptLang =
          typeof request.headers["accept-language"] === "string"
            ? request.headers["accept-language"]
            : undefined;
        const runtimeProbe = await getRuntimeProbe(probeMode);
        sendJson(
          response,
          200,
          await buildStatusPayload({
            ...statusBaseContext,
            acceptLanguage: acceptLangParam || headerAcceptLang,
            runtimeProbe,
          }),
        );
        return;
      }

      if (method === "GET" && pathname === "/api/tucana/traces") {
        const traces = await readRecentTraces(paths.traceFilePath, 25);
        sendJson(response, 200, { traces });
        return;
      }

      if (method === "GET" && pathname === "/api/tucana/telemetry") {
        const budgetState = await readBudgetState(paths.budgetFilePath);
        const rawLimit = requestUrl.searchParams.get("limit");
        const limit =
          rawLimit !== null && /^\d+$/.test(rawLimit) ? Math.min(200, Number(rawLimit)) : undefined;
        const snapshot = await readControlTowerSnapshot({
          traceFilePath: paths.traceFilePath,
          feedbackFilePath: paths.feedbackFilePath,
          currency: budgetState.currency,
          ...(limit !== undefined ? { limit } : {}),
        });
        sendJson(response, 200, snapshot);
        return;
      }

      if (method === "GET" && pathname === "/api/tucana/policy") {
        const cwd = readOptionalCwd(requestUrl.searchParams.get("cwd"));
        const policyFilePath = requestUrl.searchParams.get("policyFilePath")?.trim() || undefined;
        const policyStatus = await readPolicyStatus({
          cwd,
          ...(policyFilePath ? { policyFilePath } : {}),
          traceFilePath: paths.traceFilePath,
          feedbackFilePath: paths.feedbackFilePath,
          configFilePath: paths.configFilePath,
          tucanaHome: paths.tucanaHome,
        });
        sendJson(response, 200, policyStatus);
        return;
      }

      if (method === "POST" && pathname === "/api/tucana/policy/undo") {
        const body = await readJsonBody(request);
        const ruleIdCheck = readOptionalNonEmptyString(body.ruleId, "ruleId");
        if (!ruleIdCheck.ok) {
          sendJson(response, 400, { ok: false, error: ruleIdCheck.error });
          return;
        }
        const commandCheck = readOptionalNonEmptyString(body.command, "command");
        if (!commandCheck.ok) {
          sendJson(response, 400, { ok: false, error: commandCheck.error });
          return;
        }
        const policyFileCheck = readOptionalNonEmptyString(body.policyFilePath, "policyFilePath");
        if (!policyFileCheck.ok) {
          sendJson(response, 400, { ok: false, error: policyFileCheck.error });
          return;
        }
        if (body.cwd !== undefined && typeof body.cwd !== "string") {
          sendJson(response, 400, { ok: false, error: "cwd must be a string." });
          return;
        }
        const scope = readOptionalScope(body.scope);
        if (scope === null) {
          sendJson(response, 400, { ok: false, error: 'scope must be "repo" or "global".' });
          return;
        }
        const cwd = readOptionalCwd(body.cwd);
        const res = await undoPromotedRule({
          ...(ruleIdCheck.value ? { ruleId: ruleIdCheck.value } : {}),
          ...(commandCheck.value ? { command: commandCheck.value } : {}),
          cwd,
          ...(scope ? { scope } : {}),
          ...(policyFileCheck.value ? { policyFilePath: policyFileCheck.value } : {}),
          tucanaHome: paths.tucanaHome,
        });
        if (!res.ok) {
          sendJson(response, 400, { ok: false, error: res.error });
          return;
        }
        const [policyStatus, budgetState] = await Promise.all([
          readPolicyStatus({
            cwd,
            ...(policyFileCheck.value ? { policyFilePath: policyFileCheck.value } : {}),
            traceFilePath: paths.traceFilePath,
            feedbackFilePath: paths.feedbackFilePath,
            configFilePath: paths.configFilePath,
            tucanaHome: paths.tucanaHome,
          }),
          readBudgetState(paths.budgetFilePath),
        ]);
        const telemetry = await readControlTowerSnapshot({
          traceFilePath: paths.traceFilePath,
          feedbackFilePath: paths.feedbackFilePath,
          currency: budgetState.currency,
        });
        sendJson(response, 200, { ok: true, undone: res, policyStatus, telemetry });
        return;
      }

      if (method === "POST" && pathname === "/api/tucana/policy/rollback") {
        const body = await readJsonBody(request);
        const snapshotIdCheck = readOptionalNonEmptyString(body.snapshotId, "snapshotId");
        if (!snapshotIdCheck.ok) {
          sendJson(response, 400, { ok: false, error: snapshotIdCheck.error });
          return;
        }
        const policyFileCheck = readOptionalNonEmptyString(body.policyFilePath, "policyFilePath");
        if (!policyFileCheck.ok) {
          sendJson(response, 400, { ok: false, error: policyFileCheck.error });
          return;
        }
        if (body.cwd !== undefined && typeof body.cwd !== "string") {
          sendJson(response, 400, { ok: false, error: "cwd must be a string." });
          return;
        }
        const scope = readOptionalScope(body.scope);
        if (scope === null) {
          sendJson(response, 400, { ok: false, error: 'scope must be "repo" or "global".' });
          return;
        }
        const cwd = readOptionalCwd(body.cwd);
        const res = await rollbackPolicyCalibration({
          ...(snapshotIdCheck.value ? { snapshotId: snapshotIdCheck.value } : {}),
          cwd,
          ...(scope ? { scope } : {}),
          ...(policyFileCheck.value ? { policyFilePath: policyFileCheck.value } : {}),
          tucanaHome: paths.tucanaHome,
        });
        if (!res.ok) {
          sendJson(response, 400, { ok: false, error: res.error });
          return;
        }
        const [policyStatus, budgetState] = await Promise.all([
          readPolicyStatus({
            cwd,
            ...(policyFileCheck.value ? { policyFilePath: policyFileCheck.value } : {}),
            traceFilePath: paths.traceFilePath,
            feedbackFilePath: paths.feedbackFilePath,
            configFilePath: paths.configFilePath,
            tucanaHome: paths.tucanaHome,
          }),
          readBudgetState(paths.budgetFilePath),
        ]);
        const telemetry = await readControlTowerSnapshot({
          traceFilePath: paths.traceFilePath,
          feedbackFilePath: paths.feedbackFilePath,
          currency: budgetState.currency,
        });
        sendJson(response, 200, { ok: true, rollback: res, policyStatus, telemetry });
        return;
      }

      if (method === "POST" && pathname === "/api/tucana/policy/apply-thresholds") {
        const body = await readJsonBody(request);
        const policyFileCheck = readOptionalNonEmptyString(body.policyFilePath, "policyFilePath");
        if (!policyFileCheck.ok) {
          sendJson(response, 400, { ok: false, error: policyFileCheck.error });
          return;
        }
        if (body.cwd !== undefined && typeof body.cwd !== "string") {
          sendJson(response, 400, { ok: false, error: "cwd must be a string." });
          return;
        }
        const scope = readOptionalScope(body.scope);
        if (scope === null) {
          sendJson(response, 400, { ok: false, error: 'scope must be "repo" or "global".' });
          return;
        }
        const cwd = readOptionalCwd(body.cwd);
        const res = await applyThresholdRelaxation({
          cwd,
          ...(scope ? { scope } : {}),
          traceFilePath: paths.traceFilePath,
          feedbackFilePath: paths.feedbackFilePath,
          ...(policyFileCheck.value ? { policyFilePath: policyFileCheck.value } : {}),
          tucanaHome: paths.tucanaHome,
        });
        if (!res.ok) {
          sendJson(response, 400, { ok: false, error: res.error, gate: res.gate });
          return;
        }
        const policyStatus = await readPolicyStatus({
          cwd,
          ...(policyFileCheck.value ? { policyFilePath: policyFileCheck.value } : {}),
          traceFilePath: paths.traceFilePath,
          feedbackFilePath: paths.feedbackFilePath,
          configFilePath: paths.configFilePath,
          tucanaHome: paths.tucanaHome,
        });
        sendJson(response, 200, { ok: true, applied: res, policyStatus });
        return;
      }

      if (method === "POST" && pathname === "/api/tucana/policy/calibrate") {
        const body = await readJsonBody(request);
        if (body.allowRelax !== undefined && typeof body.allowRelax !== "boolean") {
          sendJson(response, 400, { ok: false, error: "allowRelax must be a boolean." });
          return;
        }
        if (body.cwd !== undefined && typeof body.cwd !== "string") {
          sendJson(response, 400, { ok: false, error: "cwd must be a string." });
          return;
        }
        const policyFileCheck = readOptionalNonEmptyString(body.policyFilePath, "policyFilePath");
        if (!policyFileCheck.ok) {
          sendJson(response, 400, { ok: false, error: policyFileCheck.error });
          return;
        }
        const scope = readOptionalScope(body.scope);
        if (scope === null) {
          sendJson(response, 400, { ok: false, error: 'scope must be "repo" or "global".' });
          return;
        }
        const cwd = readOptionalCwd(body.cwd);
        const calibration = await maybeRunHeadlessCalibration({
          trigger: "manual",
          cwd,
          ...(body.allowRelax === true ? { allowRelax: true } : {}),
          ...(scope ? { scope } : {}),
          ...(policyFileCheck.value ? { policyFilePath: policyFileCheck.value } : {}),
          traceFilePath: paths.traceFilePath,
          feedbackFilePath: paths.feedbackFilePath,
          configFilePath: paths.configFilePath,
          tucanaHome: paths.tucanaHome,
        });
        const policyStatus = await readPolicyStatus({
          cwd,
          ...(policyFileCheck.value ? { policyFilePath: policyFileCheck.value } : {}),
          traceFilePath: paths.traceFilePath,
          feedbackFilePath: paths.feedbackFilePath,
          configFilePath: paths.configFilePath,
          tucanaHome: paths.tucanaHome,
        });
        sendJson(response, 200, { ok: true, calibration, policyStatus });
        return;
      }

      if (method === "POST" && pathname === "/api/tucana/feedback") {
        const body = await readJsonBody(request);
        const traceId = typeof body.traceId === "string" ? body.traceId.trim() : "";
        if (!traceId) {
          sendJson(response, 400, { error: "traceId must be a non-empty string." });
          return;
        }
        let decision: "allow_once" | "always_allow" | "deny" | undefined;
        if (body.decision !== undefined) {
          if (
            body.decision !== "allow_once" &&
            body.decision !== "always_allow" &&
            body.decision !== "deny"
          ) {
            sendJson(response, 400, {
              error: "decision must be one of allow_once, always_allow, or deny.",
            });
            return;
          }
          decision = body.decision;
        }

        let status: FeedbackStatus;
        if (decision !== undefined) {
          status = decision === "deny" ? "overridden" : "approved";
        } else if (
          body.status === "approved" ||
          body.status === "overridden" ||
          body.status === "corrected_label"
        ) {
          status = body.status;
        } else {
          sendJson(response, 400, {
            error: "status must be one of approved, overridden, or corrected_label.",
          });
          return;
        }

        if (body.notes !== undefined && typeof body.notes !== "string") {
          sendJson(response, 400, { error: "notes must be a string." });
          return;
        }
        if (body.promoteExactRule !== undefined && typeof body.promoteExactRule !== "boolean") {
          sendJson(response, 400, { error: "promoteExactRule must be a boolean." });
          return;
        }
        if (body.command !== undefined && typeof body.command !== "string") {
          sendJson(response, 400, { error: "command must be a string." });
          return;
        }
        if (body.cwd !== undefined && typeof body.cwd !== "string") {
          sendJson(response, 400, { error: "cwd must be a string." });
          return;
        }
        const scope = readOptionalScope(body.scope);
        if (scope === null) {
          sendJson(response, 400, { error: 'scope must be "repo" or "global".' });
          return;
        }

        const promoteExactRule = decision === "always_allow" || body.promoteExactRule === true;
        const explicitCommand =
          typeof body.command === "string" && body.command.trim().length > 0
            ? body.command.trim()
            : undefined;
        const traceMeta = await findTraceMetaById(paths.traceFilePath, traceId);
        let commandForRatchet = explicitCommand ?? traceMeta.command;

        if (promoteExactRule) {
          if (status !== "approved") {
            sendJson(response, 400, {
              error: "promoteExactRule requires status to be approved.",
            });
            return;
          }
          if (!commandForRatchet) {
            sendJson(response, 400, {
              error: "Unable to resolve command for exact policy promotion.",
            });
            return;
          }
          const check = validatePromotableExactCommand(commandForRatchet);
          if (!check.ok) {
            sendJson(response, 400, { ok: false, error: check.reason });
            return;
          }
          const blockCheck = isPromotionBlockedCommand(check.normalized);
          if (blockCheck.blocked) {
            sendJson(response, 400, {
              ok: false,
              error: `Refused to promote command blocked by safety ratchet (${String(blockCheck.category)}): ${check.normalized}`,
              category: blockCheck.category,
            });
            return;
          }
          commandForRatchet = check.normalized;
        }

        let groundTruthSafe: boolean | undefined;
        if (decision !== undefined || promoteExactRule || traceMeta.isEscalated) {
          if (status === "approved") groundTruthSafe = true;
          else if (status === "overridden") groundTruthSafe = false;
        } else if (traceMeta.predictionValue !== undefined) {
          if (status === "approved") groundTruthSafe = traceMeta.predictionValue;
          else if (status === "overridden") groundTruthSafe = !traceMeta.predictionValue;
        }

        const effectiveCorrectedLabel =
          body.correctedLabel !== undefined
            ? body.correctedLabel
            : groundTruthSafe !== undefined
              ? groundTruthSafe
              : undefined;

        const explicitMarkerBool =
          typeof effectiveCorrectedLabel === "boolean" ? effectiveCorrectedLabel : groundTruthSafe;
        const isConfirmingExistingBlock =
          decision === undefined &&
          !promoteExactRule &&
          !traceMeta.isEscalated &&
          status === "approved" &&
          traceMeta.predictionValue === false;

        const rawUserNotes = typeof body.notes === "string" ? body.notes.trim() : "";
        let implicitMarker: string | undefined;
        if (promoteExactRule) {
          implicitMarker = "implicit:always_allow";
        } else if (decision === "allow_once") {
          implicitMarker = "implicit:allow_once";
        } else if (decision === "deny") {
          implicitMarker = "implicit:deny";
        } else if (explicitMarkerBool === true) {
          implicitMarker = "implicit:allow_once";
        } else if (explicitMarkerBool === false && !isConfirmingExistingBlock) {
          implicitMarker = "implicit:deny";
        }

        let canonicalNotes: string | undefined;
        if (implicitMarker) {
          if (rawUserNotes.length > 0) {
            canonicalNotes = rawUserNotes.toLowerCase().includes(implicitMarker)
              ? rawUserNotes
              : `${implicitMarker} | ${rawUserNotes}`;
          } else {
            canonicalNotes = implicitMarker;
          }
        } else if (rawUserNotes.length > 0) {
          canonicalNotes = rawUserNotes;
        }

        const cwd = readOptionalCwd(body.cwd);
        const saved = await recordTraceFeedback({
          traceId,
          status,
          ...(effectiveCorrectedLabel !== undefined ? { correctedLabel: effectiveCorrectedLabel } : {}),
          ...(canonicalNotes !== undefined ? { notes: canonicalNotes } : {}),
          feedbackFilePath: paths.feedbackFilePath,
          traceFilePath: paths.traceFilePath,
        });

        const calibrationTrigger = promoteExactRule
          ? "always_allow"
          : decision === "allow_once"
            ? "allow_once"
            : decision === "deny"
              ? "deny"
              : explicitMarkerBool === true
                ? "allow_once"
                : explicitMarkerBool === false && !isConfirmingExistingBlock
                  ? "deny"
                  : "stop";

        const calibration = await maybeRunHeadlessCalibration({
          trigger: calibrationTrigger,
          ...(commandForRatchet ? { command: commandForRatchet } : {}),
          cwd,
          ...(scope ? { scope } : {}),
          traceFilePath: paths.traceFilePath,
          feedbackFilePath: paths.feedbackFilePath,
          configFilePath: paths.configFilePath,
          tucanaHome: paths.tucanaHome,
        });

        let promotedRule: PolicyCalibrationRuleCandidate | undefined;
        let promotedPolicyFilePath: string | undefined;
        if (
          promoteExactRule &&
          commandForRatchet &&
          calibration.calibrationMode !== "shadow" &&
          calibration.activePolicyTouched
        ) {
          const matchedRule = calibration.document?.system0_rule_candidates.find(
            (cand) =>
              cand.command === commandForRatchet &&
              cand.action === "allow" &&
              cand.approved === true,
          );
          if (matchedRule) {
            promotedRule = matchedRule;
            promotedPolicyFilePath = calibration.policyFilePath;
          }
        }

        const [policyStatus, budgetState] = await Promise.all([
          readPolicyStatus({
            cwd,
            traceFilePath: paths.traceFilePath,
            feedbackFilePath: paths.feedbackFilePath,
            configFilePath: paths.configFilePath,
            tucanaHome: paths.tucanaHome,
          }),
          readBudgetState(paths.budgetFilePath),
        ]);
        const telemetry = await readControlTowerSnapshot({
          traceFilePath: paths.traceFilePath,
          feedbackFilePath: paths.feedbackFilePath,
          currency: budgetState.currency,
        });
        sendJson(response, 200, {
          ok: true,
          feedbackFilePath: saved.feedbackFilePath,
          record: saved.record,
          ...(promotedRule ? { promotedRule, policyFilePath: promotedPolicyFilePath } : {}),
          calibration,
          policyStatus,
          telemetry,
        });
        return;
      }

      if (method === "POST" && pathname === "/api/tucana/budget") {
        const body = await readJsonBody(request);
        const currentBudget = await readBudgetState(paths.budgetFilePath);
        const currency =
          typeof body.currency === "string"
            ? body.currency.toUpperCase()
            : currentBudget.currency;
        if (!isSupportedCurrency(currency)) {
          sendJson(response, 400, { error: `Unsupported currency: ${String(body.currency)}` });
          return;
        }
        const typedCurrency = currency as LocalCurrency;

        let dailyLimitUsd = parseLimitField(body.dailyLimitUsd, "dailyLimitUsd");
        let threadLimitUsd = parseLimitField(body.threadLimitUsd, "threadLimitUsd");
        const dailyLimitLocal = parseLimitField(body.dailyLimitLocal, "dailyLimitLocal");
        const threadLimitLocal = parseLimitField(body.threadLimitLocal, "threadLimitLocal");
        const subMonthlyLocal = parseLimitField(
          body.subscriptionMonthlyLocal,
          "subscriptionMonthlyLocal",
        );

        let billingMode: BillingMode | undefined;
        if (body.billingMode !== undefined) {
          if (body.billingMode !== "subscription" && body.billingMode !== "api") {
            sendJson(response, 400, { error: "billingMode must be subscription or api." });
            return;
          }
          billingMode = body.billingMode;
        }
        const subscriptionPlanLabel =
          body.subscriptionPlanLabel === null
            ? null
            : typeof body.subscriptionPlanLabel === "string"
              ? body.subscriptionPlanLabel.trim()
              : undefined;

        if (dailyLimitLocal !== undefined) {
          dailyLimitUsd =
            dailyLimitLocal === null
              ? null
              : localAmountToUsd(dailyLimitLocal, typedCurrency, currentBudget.fxRates);
        }
        if (threadLimitLocal !== undefined) {
          threadLimitUsd =
            threadLimitLocal === null
              ? null
              : localAmountToUsd(threadLimitLocal, typedCurrency, currentBudget.fxRates);
        }
        const subscriptionMonthlyUsd =
          subMonthlyLocal === undefined
            ? undefined
            : subMonthlyLocal === null
              ? null
              : localAmountToUsd(subMonthlyLocal, typedCurrency, currentBudget.fxRates);

        await setBudgetPolicy({
          currency: typedCurrency,
          ...(billingMode ? { billingMode } : {}),
          ...(subscriptionMonthlyUsd !== undefined ? { subscriptionMonthlyUsd } : {}),
          ...(subscriptionPlanLabel !== undefined ? { subscriptionPlanLabel } : {}),
          ...(threadLimitUsd !== undefined ? { threadLimitUsd } : {}),
          ...(dailyLimitUsd !== undefined ? { dailyLimitUsd } : {}),
          budgetFilePath: paths.budgetFilePath,
        });
        sendJson(
          response,
          200,
          await buildStatusPayload({
            ...statusBaseContext,
            runtimeProbe: await getRuntimeProbe("skip"),
          }),
        );
        return;
      }

      if (method === "POST" && pathname === "/api/tucana/mode") {
        const body = await readJsonBody(request);
        if (body.system0 !== undefined && body.system0 !== "active" && body.system0 !== "dry-run") {
          sendJson(response, 400, { error: "Invalid system0 mode." });
          return;
        }
        if (body.profile !== undefined && body.profile !== "balanced" && body.profile !== "strict") {
          sendJson(response, 400, { error: "Invalid profile." });
          return;
        }
        if (body.language !== undefined && body.language !== "es" && body.language !== "en") {
          sendJson(response, 400, { error: "Invalid language." });
          return;
        }
        const saved = await updateTucanaModeConfig(
          {
            ...(body.system0 !== undefined ? { system0: body.system0 } : {}),
            ...(body.profile !== undefined ? { profile: body.profile } : {}),
            ...(typeof body.onboardingCompleted === "boolean"
              ? { onboardingCompleted: body.onboardingCompleted }
              : {}),
            ...(body.language !== undefined ? { language: body.language } : {}),
          },
          paths.configFilePath,
        );
        if (saved.config.system0 === "active" || saved.config.system0 === "dry-run") {
          await syncAllNativeHooksDryRun({
            mode: saved.config.system0,
            claudeSettingsPath: paths.claudeSettingsPath,
            codexHooksPath: paths.codexHooksPath,
            geminiSettingsPath: paths.geminiSettingsPath,
            antigravityHooksPath: paths.antigravityHooksPath,
          });
        }
        sendJson(
          response,
          200,
          await buildStatusPayload({
            ...statusBaseContext,
            runtimeProbe: await getRuntimeProbe("skip"),
          }),
        );
        return;
      }

      if (method === "POST" && pathname === "/api/tucana/system1") {
        const body = await readJsonBody(request);
        const preset = typeof body.preset === "string" ? body.preset : undefined;
        if (preset === "offline") {
          await updateTucanaSystem1Config(null, paths.configFilePath);
          sendJson(response, 200, {
            reachable: false,
            detectedModels: [],
            status: await buildStatusPayload({
              ...statusBaseContext,
              runtimeProbe: await getRuntimeProbe("skip"),
            }),
          });
          return;
        }
        const url = typeof body.url === "string" ? body.url.trim() : undefined;
        const model = typeof body.model === "string" ? body.model.trim() : undefined;
        const result = await connectLocalSystem1({
          ...(preset === "lmstudio" || preset === "ollama" || preset === "mlx" || preset === "xai"
            ? { preset }
            : {}),
          ...(url ? { url } : {}),
          ...(model ? { model } : {}),
          configFilePath: paths.configFilePath,
        });
        sendJson(response, 200, {
          ...result,
          status: await buildStatusPayload({
            ...statusBaseContext,
            runtimeProbe: await getRuntimeProbe("skip"),
          }),
        });
        return;
      }

      if (method === "POST" && pathname === "/api/tucana/agent-hook") {
        const body = await readJsonBody(request);
        const agent = body.agent;
        if (
          agent !== "claude" &&
          agent !== "codex" &&
          agent !== "gemini" &&
          agent !== "antigravity"
        ) {
          sendJson(response, 400, {
            error: "agent must be one of antigravity, claude, codex, or gemini.",
          });
          return;
        }
        const config = await readTucanaConfig(paths.configFilePath);
        const dryRun = config.system0 === "dry-run";
        let hookResult: unknown;
        if (agent === "claude") {
          hookResult = await initTucana({
            dryRun,
            settingsFilePath: paths.claudeSettingsPath,
            budgetFilePath: paths.budgetFilePath,
            configFilePath: paths.configFilePath,
            ...(paths.isolatedHomeDir ? { homeDir: paths.isolatedHomeDir } : {}),
            ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
          });
        } else if (agent === "codex") {
          hookResult = await installCodexHook({
            dryRun,
            hooksFilePath: paths.codexHooksPath,
            ...(paths.isolatedHomeDir ? { homeDir: paths.isolatedHomeDir } : {}),
            ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
          });
        } else if (agent === "antigravity") {
          hookResult = await installAntigravityHook({
            dryRun,
            hooksFilePath: paths.antigravityHooksPath,
            ...(paths.isolatedHomeDir ? { homeDir: paths.isolatedHomeDir } : {}),
            ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
          });
        } else {
          hookResult = await installGeminiHook({
            dryRun,
            settingsFilePath: paths.geminiSettingsPath,
            ...(paths.isolatedHomeDir ? { homeDir: paths.isolatedHomeDir } : {}),
            ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
          });
        }
        sendJson(response, 200, {
          ok: true,
          hookResult,
          status: await buildStatusPayload({
            ...statusBaseContext,
            runtimeProbe: await getRuntimeProbe("skip"),
          }),
        });
        return;
      }

      if (method === "POST" && pathname === "/api/tucana/init") {
        const body = await readJsonBody(request);
        const currency =
          typeof body.currency === "string" && isSupportedCurrency(body.currency.toUpperCase())
            ? (body.currency.toUpperCase() as LocalCurrency)
            : undefined;
        await initTucana({
          dryRun: body.dryRun === true,
          ...(currency ? { currency } : {}),
          settingsFilePath: paths.claudeSettingsPath,
          budgetFilePath: paths.budgetFilePath,
          configFilePath: paths.configFilePath,
        });
        sendJson(
          response,
          200,
          await buildStatusPayload({
            ...statusBaseContext,
            runtimeProbe: await getRuntimeProbe("skip"),
          }),
        );
        return;
      }

      if (method === "POST" && pathname === "/api/tucana/activate") {
        const body = await readJsonBody(request);
        const currentBudget = await readBudgetState(paths.budgetFilePath);
        const rawCurrency =
          typeof body.currency === "string"
            ? body.currency.toUpperCase()
            : currentBudget.currency;
        if (!isSupportedCurrency(rawCurrency)) {
          sendJson(response, 400, { error: `Unsupported currency: ${String(body.currency)}` });
          return;
        }
        const currency = rawCurrency as LocalCurrency;

        let dailyLimitUsd = parseLimitField(body.dailyLimitUsd, "dailyLimitUsd");
        let threadLimitUsd = parseLimitField(body.threadLimitUsd, "threadLimitUsd");
        const dailyLimitLocal = parseLimitField(body.dailyLimitLocal, "dailyLimitLocal");
        const threadLimitLocal = parseLimitField(body.threadLimitLocal, "threadLimitLocal");
        const subMonthlyLocal = parseLimitField(
          body.subscriptionMonthlyLocal,
          "subscriptionMonthlyLocal",
        );
        let billingMode: BillingMode | undefined;
        if (body.billingMode !== undefined) {
          if (body.billingMode !== "subscription" && body.billingMode !== "api") {
            sendJson(response, 400, { error: "billingMode must be subscription or api." });
            return;
          }
          billingMode = body.billingMode;
        }
        if (dailyLimitLocal !== undefined) {
          dailyLimitUsd =
            dailyLimitLocal === null
              ? null
              : localAmountToUsd(dailyLimitLocal, currency, currentBudget.fxRates);
        }
        if (threadLimitLocal !== undefined) {
          threadLimitUsd =
            threadLimitLocal === null
              ? null
              : localAmountToUsd(threadLimitLocal, currency, currentBudget.fxRates);
        }
        const subscriptionMonthlyUsd =
          subMonthlyLocal === undefined
            ? undefined
            : subMonthlyLocal === null
              ? null
              : localAmountToUsd(subMonthlyLocal, currency, currentBudget.fxRates);

        const mode = typeof body.mode === "string" ? body.mode : "active";
        if (mode !== "active" && mode !== "strict" && mode !== "dry-run") {
          sendJson(response, 400, { error: "mode must be active, strict, or dry-run." });
          return;
        }
        const system0: "active" | "dry-run" = mode === "dry-run" ? "dry-run" : "active";
        const profile: GuardianProfile = mode === "strict" ? "strict" : "balanced";
        const language: "es" | "en" | undefined =
          body.language === "es" || body.language === "en" ? body.language : undefined;

        await setBudgetPolicy({
          currency,
          ...(billingMode ? { billingMode } : {}),
          ...(subscriptionMonthlyUsd !== undefined ? { subscriptionMonthlyUsd } : {}),
          ...(dailyLimitUsd !== undefined ? { dailyLimitUsd } : {}),
          ...(threadLimitUsd !== undefined ? { threadLimitUsd } : {}),
          budgetFilePath: paths.budgetFilePath,
        });

        await updateTucanaModeConfig(
          {
            system0,
            profile,
            onboardingCompleted: true,
            ...(language ? { language } : {}),
          },
          paths.configFilePath,
        );

        const agentsReq = isPlainObject(body.agents) ? body.agents : {};
        const hookResults: Record<string, unknown> = {};
        if (agentsReq.antigravity === true) {
          hookResults.antigravity = await installAntigravityHook({
            dryRun: system0 === "dry-run",
            hooksFilePath: paths.antigravityHooksPath,
            ...(paths.isolatedHomeDir ? { homeDir: paths.isolatedHomeDir } : {}),
            ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
          });
        }
        if (agentsReq.claude === true) {
          hookResults.claude = await initTucana({
            dryRun: system0 === "dry-run",
            settingsFilePath: paths.claudeSettingsPath,
            budgetFilePath: paths.budgetFilePath,
            configFilePath: paths.configFilePath,
            ...(paths.isolatedHomeDir ? { homeDir: paths.isolatedHomeDir } : {}),
            ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
          });
        }
        if (agentsReq.codex === true) {
          hookResults.codex = await installCodexHook({
            dryRun: system0 === "dry-run",
            hooksFilePath: paths.codexHooksPath,
            ...(paths.isolatedHomeDir ? { homeDir: paths.isolatedHomeDir } : {}),
            ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
          });
        }
        if (agentsReq.gemini === true) {
          hookResults.gemini = await installGeminiHook({
            dryRun: system0 === "dry-run",
            settingsFilePath: paths.geminiSettingsPath,
            ...(paths.isolatedHomeDir ? { homeDir: paths.isolatedHomeDir } : {}),
            ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
          });
        }
        await syncAllNativeHooksDryRun({
          mode: system0,
          claudeSettingsPath: paths.claudeSettingsPath,
          codexHooksPath: paths.codexHooksPath,
          geminiSettingsPath: paths.geminiSettingsPath,
          antigravityHooksPath: paths.antigravityHooksPath,
        });

        if (isPlainObject(body.system1)) {
          const s1Preset = typeof body.system1.preset === "string" ? body.system1.preset : undefined;
          if (s1Preset === "offline") {
            await updateTucanaSystem1Config(null, paths.configFilePath);
          } else if (
            s1Preset === "ollama" ||
            s1Preset === "lmstudio" ||
            s1Preset === "mlx" ||
            s1Preset === "xai"
          ) {
            const url = typeof body.system1.url === "string" ? body.system1.url.trim() : undefined;
            const model =
              typeof body.system1.model === "string" ? body.system1.model.trim() : undefined;
            await connectLocalSystem1({
              preset: s1Preset,
              ...(url ? { url } : {}),
              ...(model ? { model } : {}),
              configFilePath: paths.configFilePath,
            });
          }
        }

        const [status, telemetry] = await Promise.all([
          buildStatusPayload({
            ...statusBaseContext,
            runtimeProbe: await getRuntimeProbe("skip"),
          }),
          readControlTowerSnapshot({
            traceFilePath: paths.traceFilePath,
            feedbackFilePath: paths.feedbackFilePath,
            currency,
          }),
        ]);
        sendJson(response, 200, { ok: true, hookResults, status, telemetry });
        return;
      }

      if (method === "POST" && pathname === "/api/tucana/try") {
        const body = await readJsonBody(request);
        const scenario = typeof body.scenario === "string" ? body.scenario : "custom";
        let command = "";
        if (scenario === "safe") {
          command = "git status";
        } else if (scenario === "dangerous") {
          command = "rm -rf /";
        } else if (scenario === "gray_zone") {
          command = "npm run deploy:staging";
        } else if (scenario === "custom") {
          command = typeof body.command === "string" ? body.command.trim() : "";
        } else {
          sendJson(response, 400, {
            error: "scenario must be safe, dangerous, gray_zone, or custom.",
          });
          return;
        }
        if (!command) {
          sendJson(response, 400, { error: "command must be a non-empty string." });
          return;
        }

        const tryCwd = readOptionalCwd(body.cwd);
        const evaluation = await guardCommand({
          command,
          cwd: tryCwd,
          traceFilePath: paths.traceFilePath,
          budgetFilePath: paths.budgetFilePath,
          configFilePath: paths.configFilePath,
          tucanaHome: paths.tucanaHome,
          extraTags: ["simulator"],
        });

        const budgetState = await readBudgetState(paths.budgetFilePath);
        const [status, telemetry] = await Promise.all([
          buildStatusPayload({
            ...statusBaseContext,
            runtimeProbe: await getRuntimeProbe("skip"),
          }),
          readControlTowerSnapshot({
            traceFilePath: paths.traceFilePath,
            feedbackFilePath: paths.feedbackFilePath,
            currency: budgetState.currency,
          }),
        ]);
        sendJson(response, 200, { ok: true, command, evaluation, status, telemetry });
        return;
      }

      if (method === "GET" || method === "HEAD") {
        response.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-cache",
          "X-Content-Type-Options": "nosniff",
        });
        response.end(method === "HEAD" ? undefined : html);
        return;
      }

      sendJson(response, 404, { error: "Not Found" });
    } catch (error) {
      sendJson(response, 400, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  let boundPort: number;
  try {
    boundPort = await listenServer(server, requestedPort, bindHost);
  } catch (error) {
    const errno = error as NodeJS.ErrnoException;
    if (allowPortFallback && errno.code === "EADDRINUSE") {
      boundPort = await listenServer(server, 0, bindHost);
    } else {
      throw error;
    }
  }
  activePort = boundPort;

  const browserHost = formatHostForUrl(bindHost);
  const url = `http://${browserHost}:${String(boundPort)}`;
  return {
    url,
    port: boundPort,
    host: bindHost,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err) reject(err);
          else resolve();
        });
      }),
  };
}
