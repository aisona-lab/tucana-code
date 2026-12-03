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

const SUPPORTED_CURRENCY_SET = new Set<string>(TUCANA_SUPPORTED_CURRENCIES);

function isLocalCurrency(value: unknown): value is LocalCurrency {
  return typeof value === "string" && SUPPORTED_CURRENCY_SET.has(value);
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
  loading: boolean;
  savingBudget: boolean;
  savingMode: boolean;
  error: string | null;
  budgetError: string | null;
  modeError: string | null;
  budgetPopoverOpen: boolean;
  setBudgetPopoverOpen: (open: boolean) => void;
  setStatus: (status: TucanaStatus | null) => void;
  clearErrors: () => void;
  refreshStatus: (signal?: AbortSignal) => Promise<TucanaStatus | null>;
  updateBudget: (request: TucanaBudgetUpdateRequest) => Promise<TucanaMutationResult>;
  updateMode: (request: TucanaModeUpdateRequest) => Promise<TucanaMutationResult>;
  reset: () => void;
}

const INITIAL_STATE = {
  status: null as TucanaStatus | null,
  loading: false,
  savingBudget: false,
  savingMode: false,
  error: null as string | null,
  budgetError: null as string | null,
  modeError: null as string | null,
  budgetPopoverOpen: false,
};

let activeRefreshController: AbortController | null = null;
let pollSubscriberCount = 0;
let pollIntervalId: number | null = null;

export const useTucanaStatusStore = create<TucanaStatusStoreState>((set) => ({
  ...INITIAL_STATE,

  setBudgetPopoverOpen: (open) => {
    set({ budgetPopoverOpen: open, ...(open ? { budgetError: null } : {}) });
  },

  setStatus: (status) => {
    set({ status });
  },

  clearErrors: () => {
    set({ error: null, budgetError: null, modeError: null });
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
          : "Unable to reach Tucana local engine.";
      set({ loading: false, error: message });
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
