import { create, type StoreApi, type UseBoundStore } from "zustand";

import {
  getClientSettings,
  subscribeClientSettings,
  updateClientSettings,
} from "~/hooks/useSettings";
import { completeOnboarding } from "~/onboarding/firstRun";

export const TUCANA_ONBOARDING_COMPLETED_KEY = "tucana_onboarding_completed";
export const TUCANA_ONBOARDING_LANGUAGE_KEY = "tucana_onboarding_language";
export const TUCANA_ONBOARDING_AGENT_PREFS_KEY = "tucana_onboarding_agent_prefs";

export type OnboardingLanguage = "es" | "en";
export type AgentConnectionMode = "cli" | "api-key" | "local";
export type ApiKeyProvider = "anthropic" | "openai" | "gemini" | "openrouter";
export type LocalModelRuntime = "ollama" | "lmstudio";

export interface OnboardingAgentPrefs {
  readonly mode: AgentConnectionMode;
  readonly apiProvider: ApiKeyProvider;
  readonly apiKey: string;
  readonly localRuntime: LocalModelRuntime;
  readonly localEndpoint: string;
}

export interface TucanaOnboardingState {
  open: boolean;
  step: 1 | 2 | 3 | 4;
  language: OnboardingLanguage;
  agentPrefs: OnboardingAgentPrefs;
  setStep: (step: 1 | 2 | 3 | 4) => void;
  setLanguage: (language: OnboardingLanguage) => void;
  setAgentPrefs: (patch: Partial<OnboardingAgentPrefs>) => void;
  completeWizard: () => void;
  reopenWizard: () => void;
  syncFromStorage: () => void;
}

const DEFAULT_AGENT_PREFS: OnboardingAgentPrefs = {
  mode: "cli",
  apiProvider: "anthropic",
  apiKey: "",
  localRuntime: "ollama",
  localEndpoint: "http://localhost:11434",
};

const VALID_MODES = new Set<AgentConnectionMode>(["cli", "api-key", "local"]);
const VALID_API_PROVIDERS = new Set<ApiKeyProvider>([
  "anthropic",
  "openai",
  "gemini",
  "openrouter",
]);
const VALID_LOCAL_RUNTIMES = new Set<LocalModelRuntime>(["ollama", "lmstudio"]);

export function resolveOnboardingLanguage(locale?: string | null): OnboardingLanguage {
  if (typeof locale === "string" && locale.trim().toLowerCase().startsWith("es")) {
    return "es";
  }
  return "en";
}

function getSafeLocalStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
    if (
      typeof globalThis !== "undefined" &&
      "localStorage" in globalThis &&
      globalThis.localStorage
    ) {
      return globalThis.localStorage;
    }
  } catch {
    // Ignore restricted storage access.
  }
  return null;
}

function readStorageItem(key: string): string | null {
  const storage = getSafeLocalStorage();
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorageItem(key: string, value: string): void {
  const storage = getSafeLocalStorage();
  if (!storage) return;
  try {
    storage.setItem(key, value);
  } catch {
    // Ignore storage write errors (e.g. private mode / quota).
  }
}

function removeStorageItem(key: string): void {
  const storage = getSafeLocalStorage();
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Ignore storage removal errors.
  }
}

function readInitialOpen(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  try {
    return window.localStorage.getItem(TUCANA_ONBOARDING_COMPLETED_KEY) !== "true";
  } catch {
    return true;
  }
}

function safeGetClientLanguage(): string | undefined {
  try {
    return getClientSettings().language;
  } catch {
    return undefined;
  }
}

function readInitialLanguage(): OnboardingLanguage {
  const stored = readStorageItem(TUCANA_ONBOARDING_LANGUAGE_KEY);
  if (stored === "es" || stored === "en") {
    return stored;
  }
  const clientLang = safeGetClientLanguage();
  const navLang = typeof navigator !== "undefined" ? navigator.language : undefined;
  const candidate = clientLang && clientLang !== "system" ? clientLang : navLang;
  return resolveOnboardingLanguage(candidate);
}

function readInitialAgentPrefs(): OnboardingAgentPrefs {
  const raw = readStorageItem(TUCANA_ONBOARDING_AGENT_PREFS_KEY);
  if (!raw) return { ...DEFAULT_AGENT_PREFS };
  try {
    const parsed = JSON.parse(raw) as Partial<Record<keyof OnboardingAgentPrefs, unknown>>;
    if (!parsed || typeof parsed !== "object") {
      return { ...DEFAULT_AGENT_PREFS };
    }
    const mode =
      typeof parsed.mode === "string" && VALID_MODES.has(parsed.mode as AgentConnectionMode)
        ? (parsed.mode as AgentConnectionMode)
        : DEFAULT_AGENT_PREFS.mode;
    const apiProvider =
      typeof parsed.apiProvider === "string" &&
      VALID_API_PROVIDERS.has(parsed.apiProvider as ApiKeyProvider)
        ? (parsed.apiProvider as ApiKeyProvider)
        : DEFAULT_AGENT_PREFS.apiProvider;
    const apiKey = typeof parsed.apiKey === "string" ? parsed.apiKey : DEFAULT_AGENT_PREFS.apiKey;
    const localRuntime =
      typeof parsed.localRuntime === "string" &&
      VALID_LOCAL_RUNTIMES.has(parsed.localRuntime as LocalModelRuntime)
        ? (parsed.localRuntime as LocalModelRuntime)
        : DEFAULT_AGENT_PREFS.localRuntime;
    const localEndpoint =
      typeof parsed.localEndpoint === "string"
        ? parsed.localEndpoint
        : DEFAULT_AGENT_PREFS.localEndpoint;
    return {
      mode,
      apiProvider,
      apiKey,
      localRuntime,
      localEndpoint,
    };
  } catch {
    return { ...DEFAULT_AGENT_PREFS };
  }
}

export const useTucanaOnboardingStore: UseBoundStore<StoreApi<TucanaOnboardingState>> =
  create<TucanaOnboardingState>((set, get) => ({
    open: readInitialOpen(),
    step: 1,
    language: readInitialLanguage(),
    agentPrefs: readInitialAgentPrefs(),

    setStep: (step) => {
      set({ step });
    },

    setLanguage: (language) => {
      writeStorageItem(TUCANA_ONBOARDING_LANGUAGE_KEY, language);
      set({ language });
      void Promise.resolve(updateClientSettings({ language })).catch(() => undefined);
    },

    setAgentPrefs: (patch) => {
      set((state) => {
        const nextPrefs: OnboardingAgentPrefs = {
          ...state.agentPrefs,
          ...patch,
        };
        writeStorageItem(TUCANA_ONBOARDING_AGENT_PREFS_KEY, JSON.stringify(nextPrefs));
        return { agentPrefs: nextPrefs };
      });
    },

    completeWizard: () => {
      const { language, agentPrefs } = get();
      writeStorageItem(TUCANA_ONBOARDING_COMPLETED_KEY, "true");
      writeStorageItem(TUCANA_ONBOARDING_LANGUAGE_KEY, language);
      writeStorageItem(TUCANA_ONBOARDING_AGENT_PREFS_KEY, JSON.stringify(agentPrefs));
      set({ open: false, step: 1 });
      void Promise.resolve(completeOnboarding()).catch(() => undefined);
    },

    reopenWizard: () => {
      removeStorageItem(TUCANA_ONBOARDING_COMPLETED_KEY);
      set({ open: true, step: 1 });
    },

    syncFromStorage: () => {
      set({
        open: readInitialOpen(),
        language: readInitialLanguage(),
        agentPrefs: readInitialAgentPrefs(),
      });
    },
  }));

if (typeof window !== "undefined") {
  try {
    subscribeClientSettings(() => {
      const next = safeGetClientLanguage();
      if (next === "es" || next === "en") {
        const current = useTucanaOnboardingStore.getState().language;
        if (next !== current) {
          writeStorageItem(TUCANA_ONBOARDING_LANGUAGE_KEY, next);
          useTucanaOnboardingStore.setState({ language: next });
        }
      }
    });
  } catch {
    // Ignore client settings subscription errors in restricted environments.
  }
}
