import { msg } from "gt-react";
import { useEffect } from "react";
import { create } from "zustand";

import { readDesktopPrimaryBearerToken } from "../environments/primary/desktopAuth";
import { resolvePrimaryEnvironmentHttpUrl } from "../environments/primary/target";
import { m } from "../i18n/messages";

export type LocalCurrency = "USD" | "MXN" | "COP" | "ARS" | "BRL" | "CLP" | "PEN" | "EUR";
export type TucanaSystem0Mode = "active" | "dry-run";
export type TucanaGuardianProfile = "balanced" | "strict";

export const TUCANA_SUPPORTED_CURRENCIES: readonly LocalCurrency[] = [
  "USD",
  "MXN",
  "COP",
  "ARS",
  "BRL",
  "CLP",
  "PEN",
  "EUR",
] as const;

export const DEFAULT_TUCANA_LAB_URL = "http://127.0.0.1:3774";
const TUCANA_STATUS_POLL_INTERVAL_MS = 60_000;

export interface TucanaBudgetStatus {
  readonly currency: LocalCurrency;
  readonly todaySpendUsd: number;
  readonly dailyLimitUsd: number | null;
  readonly threadLimitUsd: number | null;
  readonly formattedDailySpend: string;
  readonly formattedDailyLimit: string | null;
  readonly formattedThreadLimit: string | null;
  readonly summary: string;
}

export interface TucanaStatus {
  readonly system0: TucanaSystem0Mode;
  readonly profile: TucanaGuardianProfile;
  readonly budget: TucanaBudgetStatus | null;
  readonly recentTraceCount: number;
  readonly labUrl: string;
  readonly labReachable: boolean;
}

export interface TucanaBudgetUpdateRequest {
  readonly currency: LocalCurrency;
  readonly threadLimitUsd: number | null;
  readonly dailyLimitUsd: number | null;
}

export interface TucanaModeUpdateRequest {
  readonly system0?: TucanaSystem0Mode;
  readonly profile?: TucanaGuardianProfile;
}

export interface TucanaErrorResponse {
  readonly error: string;
}

export type TucanaMutationResult =
  | { readonly ok: true; readonly status: TucanaStatus }
  | { readonly ok: false; readonly error: string };

export type TucanaFeedbackStatus = "approved" | "overridden" | "corrected_label";
export type TucanaPromptCacheSource = "actual" | "estimated" | "mixed" | "none";

export interface TucanaControlTowerRecentTrace {
  readonly traceId: string;
  readonly timestamp: string;
  readonly schemaName: string;
  readonly primitive: string;
  readonly engine: string;
  readonly verdict: string;
  readonly summary: string;
  readonly latencyMs: number;
  readonly costUsd: number;
}

export interface TucanaControlTowerSnapshot {
  readonly currency: LocalCurrency;
  readonly traceFile: string;
  readonly traces: {
    readonly total: number;
    readonly autoApproved: number;
    readonly blocked: number;
    readonly escalated: number;
    readonly killSwitchStops: number;
    readonly totalCostUsd: number;
    readonly formattedTotalCost: string;
  };
  readonly promptCache: {
    readonly evaluations: number;
    readonly hits: number;
    readonly misses: number;
    readonly hitRate: number;
    readonly cachedTokensTotal: number;
    readonly uncachedTokensTotal: number;
    readonly source: TucanaPromptCacheSource;
  };
  readonly diffCompaction: {
    readonly evaluations: number;
    readonly compactionsTriggered: number;
    readonly tokensSavedEstimate: number;
  };
  readonly loopBreaker: {
    readonly evaluations: number;
    readonly reorientations: number;
    readonly halts: number;
    readonly loopsCaught: number;
  };
  readonly router: {
    readonly total: number;
    readonly local: number;
    readonly economy: number;
    readonly frontier: number;
    readonly singleAgentCount: number;
    readonly orchestratorWorkerCount: number;
  };
  readonly verifiers: {
    readonly total: number;
    readonly passed: number;
    readonly failed: number;
    readonly skippedMissingTool: number;
    readonly blockedSystem0: number;
  };
  readonly system1: {
    readonly evaluations: number;
    readonly fallbacks: number;
    readonly failSafeOverrides: number;
  };
  readonly sandbox: {
    readonly evaluations: number;
    readonly sandboxedRuns: number;
    readonly blockedRuns: number;
  };
  readonly feedback: {
    readonly file: string;
    readonly total: number;
    readonly approved: number;
    readonly overridden: number;
    readonly correctedLabel: number;
  };
  readonly feedbackByTraceId: Readonly<Record<string, TucanaFeedbackStatus>>;
  readonly recentTraces: readonly TucanaControlTowerRecentTrace[];
}

export interface TucanaFeedbackSubmitRequest {
  readonly traceId: string;
  readonly status: TucanaFeedbackStatus;
  readonly correctedLabel?: unknown;
  readonly notes?: string;
}

export type TucanaFeedbackSubmitResult =
  | { readonly ok: true; readonly telemetry: TucanaControlTowerSnapshot }
  | { readonly ok: false; readonly error: string };

const SUPPORTED_CURRENCY_SET = new Set<string>(TUCANA_SUPPORTED_CURRENCIES);

function isLocalCurrency(value: unknown): value is LocalCurrency {
  return typeof value === "string" && SUPPORTED_CURRENCY_SET.has(value);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readFiniteNonNegative(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function isFeedbackStatus(value: unknown): value is TucanaFeedbackStatus {
  return value === "approved" || value === "overridden" || value === "corrected_label";
}

function isTucanaBudgetStatus(value: unknown): value is TucanaBudgetStatus {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    isLocalCurrency(candidate.currency) &&
    typeof candidate.todaySpendUsd === "number" &&
    (candidate.dailyLimitUsd === null || typeof candidate.dailyLimitUsd === "number") &&
    (candidate.threadLimitUsd === null || typeof candidate.threadLimitUsd === "number") &&
    typeof candidate.formattedDailySpend === "string" &&
    (candidate.formattedDailyLimit === null || typeof candidate.formattedDailyLimit === "string") &&
    (candidate.formattedThreadLimit === null ||
      typeof candidate.formattedThreadLimit === "string") &&
    typeof candidate.summary === "string"
  );
}

export function parseTucanaStatus(value: unknown): TucanaStatus | null {
  if (typeof value !== "object" || value === null) return null;
  const candidate = value as Record<string, unknown>;
  if (candidate.system0 !== "active" && candidate.system0 !== "dry-run") {
    return null;
  }
  const profile: TucanaGuardianProfile = candidate.profile === "strict" ? "strict" : "balanced";
  const budget =
    candidate.budget === null
      ? null
      : isTucanaBudgetStatus(candidate.budget)
        ? candidate.budget
        : null;
  const recentTraceCount =
    typeof candidate.recentTraceCount === "number" &&
    Number.isFinite(candidate.recentTraceCount) &&
    candidate.recentTraceCount >= 0
      ? Math.floor(candidate.recentTraceCount)
      : 0;
  const labUrl =
    typeof candidate.labUrl === "string" && candidate.labUrl.length > 0
      ? candidate.labUrl
      : DEFAULT_TUCANA_LAB_URL;
  const labReachable = typeof candidate.labReachable === "boolean" ? candidate.labReachable : false;

  return {
    system0: candidate.system0,
    profile,
    budget,
    recentTraceCount,
    labUrl,
    labReachable,
  };
}

export function parseTucanaControlTowerSnapshot(
  value: unknown,
): TucanaControlTowerSnapshot | null {
  if (!isPlainRecord(value)) return null;
  if (!isPlainRecord(value.traces) || !isPlainRecord(value.feedback)) {
    return null;
  }

  const currency: LocalCurrency = isLocalCurrency(value.currency) ? value.currency : "USD";
  const traceFile = typeof value.traceFile === "string" ? value.traceFile : "";

  const tracesObj = value.traces;
  const pcObj = isPlainRecord(value.promptCache) ? value.promptCache : {};
  const dcObj = isPlainRecord(value.diffCompaction) ? value.diffCompaction : {};
  const lbObj = isPlainRecord(value.loopBreaker) ? value.loopBreaker : {};
  const rtObj = isPlainRecord(value.router) ? value.router : {};
  const vfObj = isPlainRecord(value.verifiers) ? value.verifiers : {};
  const s1Obj = isPlainRecord(value.system1) ? value.system1 : {};
  const sbObj = isPlainRecord(value.sandbox) ? value.sandbox : {};
  const fbObj = value.feedback;

  const rawSource = pcObj.source;
  const source: TucanaPromptCacheSource =
    rawSource === "actual" ||
    rawSource === "estimated" ||
    rawSource === "mixed" ||
    rawSource === "none"
      ? rawSource
      : "none";

  const feedbackByTraceId: Record<string, TucanaFeedbackStatus> = {};
  if (isPlainRecord(value.feedbackByTraceId)) {
    for (const [traceId, status] of Object.entries(value.feedbackByTraceId)) {
      if (isFeedbackStatus(status)) {
        feedbackByTraceId[traceId] = status;
      }
    }
  }

  const recentTraces: TucanaControlTowerRecentTrace[] = [];
  if (Array.isArray(value.recentTraces)) {
    for (const item of value.recentTraces) {
      if (!isPlainRecord(item) || typeof item.traceId !== "string") continue;
      recentTraces.push({
        traceId: item.traceId,
        timestamp: typeof item.timestamp === "string" ? item.timestamp : "",
        schemaName: typeof item.schemaName === "string" ? item.schemaName : "",
        primitive: typeof item.primitive === "string" ? item.primitive : "noul",
        engine: typeof item.engine === "string" ? item.engine : "",
        verdict: typeof item.verdict === "string" ? item.verdict : "",
        summary: typeof item.summary === "string" ? item.summary : "",
        latencyMs: readFiniteNonNegative(item.latencyMs),
        costUsd: readFiniteNonNegative(item.costUsd),
      });
    }
  }

  return {
    currency,
    traceFile,
    traces: {
      total: readFiniteNonNegative(tracesObj.total),
      autoApproved: readFiniteNonNegative(tracesObj.autoApproved),
      blocked: readFiniteNonNegative(tracesObj.blocked),
      escalated: readFiniteNonNegative(tracesObj.escalated),
      killSwitchStops: readFiniteNonNegative(tracesObj.killSwitchStops),
      totalCostUsd: readFiniteNonNegative(tracesObj.totalCostUsd),
      formattedTotalCost:
        typeof tracesObj.formattedTotalCost === "string" ? tracesObj.formattedTotalCost : "$0.00",
    },
    promptCache: {
      evaluations: readFiniteNonNegative(pcObj.evaluations),
      hits: readFiniteNonNegative(pcObj.hits),
      misses: readFiniteNonNegative(pcObj.misses),
      hitRate: readFiniteNonNegative(pcObj.hitRate),
      cachedTokensTotal: readFiniteNonNegative(pcObj.cachedTokensTotal),
      uncachedTokensTotal: readFiniteNonNegative(pcObj.uncachedTokensTotal),
      source,
    },
    diffCompaction: {
      evaluations: readFiniteNonNegative(dcObj.evaluations),
      compactionsTriggered: readFiniteNonNegative(dcObj.compactionsTriggered),
      tokensSavedEstimate: readFiniteNonNegative(dcObj.tokensSavedEstimate),
    },
    loopBreaker: {
      evaluations: readFiniteNonNegative(lbObj.evaluations),
      reorientations: readFiniteNonNegative(lbObj.reorientations),
      halts: readFiniteNonNegative(lbObj.halts),
      loopsCaught: readFiniteNonNegative(lbObj.loopsCaught),
    },
    router: {
      total: readFiniteNonNegative(rtObj.total),
      local: readFiniteNonNegative(rtObj.local),
      economy: readFiniteNonNegative(rtObj.economy),
      frontier: readFiniteNonNegative(rtObj.frontier),
      singleAgentCount: readFiniteNonNegative(rtObj.singleAgentCount),
      orchestratorWorkerCount: readFiniteNonNegative(rtObj.orchestratorWorkerCount),
    },
    verifiers: {
      total: readFiniteNonNegative(vfObj.total),
      passed: readFiniteNonNegative(vfObj.passed),
      failed: readFiniteNonNegative(vfObj.failed),
      skippedMissingTool: readFiniteNonNegative(vfObj.skippedMissingTool),
      blockedSystem0: readFiniteNonNegative(vfObj.blockedSystem0),
    },
    system1: {
      evaluations: readFiniteNonNegative(s1Obj.evaluations),
      fallbacks: readFiniteNonNegative(s1Obj.fallbacks),
      failSafeOverrides: readFiniteNonNegative(s1Obj.failSafeOverrides),
    },
    sandbox: {
      evaluations: readFiniteNonNegative(sbObj.evaluations),
      sandboxedRuns: readFiniteNonNegative(sbObj.sandboxedRuns),
      blockedRuns: readFiniteNonNegative(sbObj.blockedRuns),
    },
    feedback: {
      file: typeof fbObj.file === "string" ? fbObj.file : "",
      total: readFiniteNonNegative(fbObj.total),
      approved: readFiniteNonNegative(fbObj.approved),
      overridden: readFiniteNonNegative(fbObj.overridden),
      correctedLabel: readFiniteNonNegative(fbObj.correctedLabel),
    },
    feedbackByTraceId,
    recentTraces,
  };
}

async function resolveTucanaRequestInit(
  path: string,
  init: { method: "GET" | "POST"; body?: string; signal?: AbortSignal },
): Promise<{ url: string; requestInit: RequestInit }> {
  const url = resolvePrimaryEnvironmentHttpUrl(path);
  let isSameOrigin = false;
  try {
    isSameOrigin =
      typeof window !== "undefined" &&
      window.desktopBridge === undefined &&
      window.location.origin.startsWith("http") &&
      new URL(url).origin === window.location.origin;
  } catch {
    isSameOrigin = false;
  }

  const headers: Record<string, string> = { Accept: "application/json" };
  if (init.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (!isSameOrigin) {
    const bearerToken = await readDesktopPrimaryBearerToken().catch(() => null);
    if (bearerToken) {
      headers.Authorization = `Bearer ${bearerToken}`;
    }
  }

  return {
    url,
    requestInit: {
      method: init.method,
      headers,
      credentials: isSameOrigin ? "include" : "omit",
      ...(init.body !== undefined ? { body: init.body } : {}),
      ...(init.signal !== undefined ? { signal: init.signal } : {}),
    },
  };
}

async function readErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const payload = (await response.json()) as Partial<TucanaErrorResponse>;
    if (typeof payload.error === "string" && payload.error.trim().length > 0) {
      return payload.error.trim();
    }
  } catch {
    // Ignore non-JSON error responses.
  }
  return fallback;
}

export interface TucanaStatusStoreState {
  status: TucanaStatus | null;
  telemetry: TucanaControlTowerSnapshot | null;
  loading: boolean;
  loadingTelemetry: boolean;
  savingBudget: boolean;
  savingMode: boolean;
  submittingFeedbackTraceId: string | null;
  error: string | null;
  budgetError: string | null;
  modeError: string | null;
  telemetryError: string | null;
  feedbackError: string | null;
  budgetPopoverOpen: boolean;
  controlTowerPopoverOpen: boolean;
  setBudgetPopoverOpen: (open: boolean) => void;
  setControlTowerPopoverOpen: (open: boolean) => void;
  setStatus: (status: TucanaStatus | null) => void;
  clearErrors: () => void;
  refreshStatus: (signal?: AbortSignal) => Promise<TucanaStatus | null>;
  refreshTelemetry: (signal?: AbortSignal) => Promise<TucanaControlTowerSnapshot | null>;
  updateBudget: (request: TucanaBudgetUpdateRequest) => Promise<TucanaMutationResult>;
  updateMode: (request: TucanaModeUpdateRequest) => Promise<TucanaMutationResult>;
  submitFeedback: (request: TucanaFeedbackSubmitRequest) => Promise<TucanaFeedbackSubmitResult>;
  reset: () => void;
}

const INITIAL_STATE = {
  status: null as TucanaStatus | null,
  telemetry: null as TucanaControlTowerSnapshot | null,
  loading: false,
  loadingTelemetry: false,
  savingBudget: false,
  savingMode: false,
  submittingFeedbackTraceId: null as string | null,
  error: null as string | null,
  budgetError: null as string | null,
  modeError: null as string | null,
  telemetryError: null as string | null,
  feedbackError: null as string | null,
  budgetPopoverOpen: false,
  controlTowerPopoverOpen: false,
};

let activeRefreshController: AbortController | null = null;
let pollSubscriberCount = 0;
let pollIntervalId: number | null = null;

export const useTucanaStatusStore = create<TucanaStatusStoreState>((set, get) => ({
  ...INITIAL_STATE,

  setBudgetPopoverOpen: (open) => {
    set({ budgetPopoverOpen: open, ...(open ? { budgetError: null } : {}) });
  },

  setControlTowerPopoverOpen: (open) => {
    set({
      controlTowerPopoverOpen: open,
      ...(open ? { telemetryError: null, feedbackError: null } : {}),
    });
  },

  setStatus: (status) => {
    set({ status });
  },

  clearErrors: () => {
    set({
      error: null,
      budgetError: null,
      modeError: null,
      telemetryError: null,
      feedbackError: null,
    });
  },

  refreshStatus: async (signal) => {
    set({ loading: true, error: null });
    try {
      const { url, requestInit } = await resolveTucanaRequestInit("/api/tucana/status", {
        method: "GET",
        ...(signal ? { signal } : {}),
      });
      const response = await fetch(url, requestInit);
      if (!response.ok) {
        const message = await readErrorMessage(
          response,
          `Failed to load Tucana status (${response.status})`,
        );
        set({ loading: false, error: message });
        return null;
      }
      const parsed = parseTucanaStatus(await response.json());
      if (parsed === null) {
        set({ loading: false, error: m(msg("Invalid Tucana status response.")) });
        return null;
      }
      set({ status: parsed, loading: false, error: null });
      return parsed;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        set({ loading: false });
        return null;
      }
      const message =
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : m(msg("Unable to reach Tucana local engine."));
      set({ loading: false, error: message });
      return null;
    }
  },

  refreshTelemetry: async (signal) => {
    set({ loadingTelemetry: true, telemetryError: null });
    try {
      const { url, requestInit } = await resolveTucanaRequestInit("/api/tucana/telemetry", {
        method: "GET",
        ...(signal ? { signal } : {}),
      });
      const response = await fetch(url, requestInit);
      if (!response.ok) {
        const message = await readErrorMessage(
          response,
          m(msg("Failed to load Control Tower telemetry.")),
        );
        set({ loadingTelemetry: false, telemetryError: message });
        return null;
      }
      const parsed = parseTucanaControlTowerSnapshot(await response.json());
      if (parsed === null) {
        set({ loadingTelemetry: false, telemetryError: m(msg("Invalid Control Tower response.")) });
        return null;
      }
      set({ telemetry: parsed, loadingTelemetry: false, telemetryError: null });
      return parsed;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        set({ loadingTelemetry: false });
        return null;
      }
      const message =
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : m(msg("Unable to reach Tucana Control Tower."));
      set({ loadingTelemetry: false, telemetryError: message });
      return null;
    }
  },

  updateBudget: async (request) => {
    set({ savingBudget: true, budgetError: null });
    try {
      const { url, requestInit } = await resolveTucanaRequestInit("/api/tucana/budget", {
        method: "POST",
        body: JSON.stringify(request),
      });
      const response = await fetch(url, requestInit);
      if (!response.ok) {
        const message = await readErrorMessage(
          response,
          `Failed to save budget (${response.status})`,
        );
        set({ savingBudget: false, budgetError: message });
        return { ok: false, error: message };
      }
      const parsed = parseTucanaStatus(await response.json());
      if (parsed === null) {
        const message = "Invalid budget update response.";
        set({ savingBudget: false, budgetError: message });
        return { ok: false, error: message };
      }
      set({ status: parsed, savingBudget: false, budgetError: null, error: null });
      return { ok: true, status: parsed };
    } catch (error) {
      const message =
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : "Unable to save budget settings.";
      set({ savingBudget: false, budgetError: message });
      return { ok: false, error: message };
    }
  },

  updateMode: async (request) => {
    set({ savingMode: true, modeError: null });
    try {
      const { url, requestInit } = await resolveTucanaRequestInit("/api/tucana/mode", {
        method: "POST",
        body: JSON.stringify(request),
      });
      const response = await fetch(url, requestInit);
      if (!response.ok) {
        const message = await readErrorMessage(
          response,
          `Failed to update Guardian mode (${response.status})`,
        );
        set({ savingMode: false, modeError: message });
        return { ok: false, error: message };
      }
      const parsed = parseTucanaStatus(await response.json());
      if (parsed === null) {
        const message = "Invalid Guardian mode response.";
        set({ savingMode: false, modeError: message });
        return { ok: false, error: message };
      }
      set({ status: parsed, savingMode: false, modeError: null, error: null });
      return { ok: true, status: parsed };
    } catch (error) {
      const message =
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : "Unable to update Guardian mode.";
      set({ savingMode: false, modeError: message });
      return { ok: false, error: message };
    }
  },

  submitFeedback: async (request) => {
    set({ submittingFeedbackTraceId: request.traceId, feedbackError: null });
    try {
      const { url, requestInit } = await resolveTucanaRequestInit("/api/tucana/feedback", {
        method: "POST",
        body: JSON.stringify(request),
      });
      const response = await fetch(url, requestInit);
      if (!response.ok) {
        const message = await readErrorMessage(response, m(msg("Failed to record trace feedback.")));
        set({ submittingFeedbackTraceId: null, feedbackError: message });
        return { ok: false, error: message };
      }
      const payload = (await response.json()) as { readonly telemetry?: unknown };
      const nextTelemetry =
        parseTucanaControlTowerSnapshot(payload.telemetry) ?? (await get().refreshTelemetry());
      if (nextTelemetry === null) {
        const message = m(msg("Invalid feedback update response."));
        set({ submittingFeedbackTraceId: null, feedbackError: message });
        return { ok: false, error: message };
      }
      set({ telemetry: nextTelemetry, submittingFeedbackTraceId: null, feedbackError: null });
      return { ok: true, telemetry: nextTelemetry };
    } catch (error) {
      const message =
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : m(msg("Unable to record trace feedback."));
      set({ submittingFeedbackTraceId: null, feedbackError: message });
      return { ok: false, error: message };
    }
  },

  reset: () => {
    activeRefreshController?.abort();
    activeRefreshController = null;
    set(INITIAL_STATE);
  },
}));

function triggerPolledRefresh() {
  activeRefreshController?.abort();
  const controller = new AbortController();
  activeRefreshController = controller;
  void useTucanaStatusStore.getState().refreshStatus(controller.signal);
}

/**
 * Ref-counted hook that fetches `/api/tucana/status` on mount and polls cleanly
 * while any Tucana telemetry surface is mounted.
 */
export function useTucanaStatusPolling(): void {
  // oxlint-disable-next-line tucana/no-unreasoned-state-sync -- ref-counted polling subscription for /api/tucana/status
  useEffect(() => {
    pollSubscriberCount += 1;
    if (pollSubscriberCount === 1) {
      triggerPolledRefresh();
      pollIntervalId = window.setInterval(triggerPolledRefresh, TUCANA_STATUS_POLL_INTERVAL_MS);
    }
    return () => {
      pollSubscriberCount = Math.max(0, pollSubscriberCount - 1);
      if (pollSubscriberCount === 0) {
        activeRefreshController?.abort();
        activeRefreshController = null;
        if (pollIntervalId !== null) {
          window.clearInterval(pollIntervalId);
          pollIntervalId = null;
        }
      }
    };
  }, []);
}

export type TucanaSecurityModeKey = "active" | "strict" | "dry-run";

export function deriveTucanaSecurityModeKey(status: TucanaStatus | null): TucanaSecurityModeKey {
  if (!status || status.system0 === "dry-run") {
    return "dry-run";
  }
  return status.profile === "strict" ? "strict" : "active";
}

export function budgetUtilizationRatio(budget: TucanaBudgetStatus | null): number {
  if (!budget || budget.dailyLimitUsd === null || budget.dailyLimitUsd <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(1, budget.todaySpendUsd / budget.dailyLimitUsd));
}
