// @effect-diagnostics nodeBuiltinImport:off -- audits CSS variables and AppSidebarLayout mounting in unit test
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { ProviderDriverKind, ProviderInstanceId, type ServerProvider } from "@tucana/contracts";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const storageBacking = new Map<string, string>();
const mockStorage: Storage = {
  get length() {
    return storageBacking.size;
  },
  clear() {
    storageBacking.clear();
  },
  getItem(key: string) {
    return storageBacking.get(key) ?? null;
  },
  key(index: number) {
    return [...storageBacking.keys()][index] ?? null;
  },
  removeItem(key: string) {
    storageBacking.delete(key);
  },
  setItem(key: string, value: string) {
    storageBacking.set(key, String(value));
  },
};

Object.defineProperty(globalThis, "localStorage", {
  value: mockStorage,
  configurable: true,
});
Object.defineProperty(globalThis, "window", {
  value: {
    localStorage: mockStorage,
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
  },
  configurable: true,
});

const mockState = vi.hoisted(() => ({
  providers: [] as ServerProvider[],
  theme: "light" as "light" | "dark",
  pathname: "/",
  navigate: vi.fn(async () => undefined),
  clientLanguage: "en" as string | undefined,
  updateClientSettings: vi.fn(async (patch: { language?: string }) => {
    if (patch.language) {
      mockState.clientLanguage = patch.language;
    }
  }),
  completeOnboarding: vi.fn(async () => undefined),
}));

vi.mock("gt-react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("gt-react")>();
  return {
    ...actual,
    T: ({ children }: { children?: ReactNode }) => children ?? null,
    useGT: () => (text: string) => text,
  };
});

vi.mock("@effect/atom-react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@effect/atom-react")>();
  return {
    ...actual,
    useAtomValue: () => mockState.providers,
  };
});

vi.mock("@tanstack/react-router", () => ({
  useLocation: ({ select }: { select?: (loc: { pathname: string }) => unknown }) =>
    select ? select({ pathname: mockState.pathname }) : { pathname: mockState.pathname },
  useNavigate: () => mockState.navigate,
}));

vi.mock("../../hooks/useTheme", () => ({
  useTheme: () => ({
    theme: mockState.theme,
    resolvedTheme: mockState.theme,
    setAppearanceMode: vi.fn((next: "light" | "dark") => {
      mockState.theme = next;
    }),
    setTheme: vi.fn((next: "light" | "dark") => {
      mockState.theme = next;
    }),
  }),
}));

vi.mock("../../state/server", () => ({
  primaryServerProvidersAtom: {},
}));

vi.mock("../../environments/primary/target", () => ({
  resolvePrimaryEnvironmentHttpUrl: (path: string) => `http://localhost:5733${path}`,
}));

vi.mock("../../environments/primary/desktopAuth", () => ({
  readDesktopPrimaryBearerToken: async () => null,
}));

vi.mock("~/hooks/useSettings", () => ({
  getClientSettings: () => ({ language: mockState.clientLanguage }),
  subscribeClientSettings: () => () => undefined,
  updateClientSettings: mockState.updateClientSettings,
}));

vi.mock("~/onboarding/firstRun", () => ({
  completeOnboarding: mockState.completeOnboarding,
}));

vi.mock("../../state/tucanaStatusStore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../state/tucanaStatusStore")>();
  const realStore = actual.useTucanaStatusStore;
  const ssrAwareStore = Object.assign(
    ((selector?: (state: ReturnType<typeof realStore.getState>) => unknown) =>
      selector ? selector(realStore.getState()) : realStore.getState()) as typeof realStore,
    realStore,
  );
  return {
    ...actual,
    useTucanaStatusStore: ssrAwareStore,
  };
});

vi.mock("../../state/tucanaOnboardingStore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../state/tucanaOnboardingStore")>();
  const realStore = actual.useTucanaOnboardingStore;
  const ssrAwareStore = Object.assign(
    ((selector?: (state: ReturnType<typeof realStore.getState>) => unknown) =>
      selector ? selector(realStore.getState()) : realStore.getState()) as typeof realStore,
    realStore,
  );
  return {
    ...actual,
    useTucanaOnboardingStore: ssrAwareStore,
  };
});

import {
  TUCANA_ONBOARDING_COMPLETED_KEY,
  TUCANA_ONBOARDING_LANGUAGE_KEY,
  useTucanaOnboardingStore,
} from "../../state/tucanaOnboardingStore";
import {
  deriveTucanaSecurityModeKey,
  useTucanaStatusStore,
  type LocalCurrency,
  type TucanaBudgetUpdateRequest,
  type TucanaModeUpdateRequest,
  type TucanaStatus,
} from "../../state/tucanaStatusStore";
import { OnboardingWizard } from "./OnboardingWizard";
import {
  CLI_INSTALL_COMMAND,
  OLLAMA_PULL_COMMAND,
  WIZARD_CURRENCIES,
  formatWizardDualPreview,
  formatWizardLocalAmount,
} from "./onboardingCopy";

function makeProvider(
  driver: "claudeAgent" | "codex" | "opencode" | "gemini",
  overrides: Partial<ServerProvider> = {},
): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(driver),
    driver: ProviderDriverKind.make(driver),
    enabled: true,
    installed: true,
    version: "1.0.0",
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-12-03T08:00:00.000Z",
    models: [],
    slashCommands: [],
    skills: [],
    ...overrides,
  };
}

function makeServerHarness() {
  let state: {
    currency: LocalCurrency;
    dailyLimitUsd: number | null;
    threadLimitUsd: number | null;
    system0: "active" | "dry-run";
    profile: "balanced" | "strict";
  } = {
    currency: "USD",
    dailyLimitUsd: 5,
    threadLimitUsd: 5,
    system0: "dry-run",
    profile: "balanced",
  };

  const buildStatus = (): TucanaStatus => ({
    system0: state.system0,
    profile: state.profile,
    budget: {
      currency: state.currency,
      todaySpendUsd: 0,
      dailyLimitUsd: state.dailyLimitUsd,
      threadLimitUsd: state.threadLimitUsd,
      formattedDailySpend: formatWizardLocalAmount(0, state.currency as "USD"),
      formattedDailyLimit:
        state.dailyLimitUsd === null
          ? null
          : formatWizardLocalAmount(state.dailyLimitUsd, state.currency as "USD"),
      formattedThreadLimit:
        state.threadLimitUsd === null
          ? null
          : formatWizardLocalAmount(state.threadLimitUsd, state.currency as "USD"),
      summary: "$0.00 / $5.00",
    },
    recentTraceCount: 0,
    labUrl: "http://127.0.0.1:3774",
    labReachable: true,
  });

  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const rawUrl =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const pathname = new URL(rawUrl, "http://localhost:5733").pathname;
    const method = (init?.method ?? "GET").toUpperCase();

    if (pathname === "/api/tucana/status" && method === "GET") {
      return new Response(JSON.stringify(buildStatus()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (pathname === "/api/tucana/budget" && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}")) as TucanaBudgetUpdateRequest;
      state = {
        ...state,
        currency: body.currency,
        dailyLimitUsd: body.dailyLimitUsd,
        threadLimitUsd: body.threadLimitUsd,
      };
      return new Response(JSON.stringify(buildStatus()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (pathname === "/api/tucana/mode" && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}")) as TucanaModeUpdateRequest;
      state = {
        ...state,
        ...(body.system0 !== undefined ? { system0: body.system0 } : {}),
        ...(body.profile !== undefined ? { profile: body.profile } : {}),
      };
      return new Response(JSON.stringify(buildStatus()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Not found" }), { status: 404 });
  });

  return { fetchMock, getState: () => state };
}

describe("OnboardingWizard", () => {
  beforeEach(() => {
    storageBacking.clear();
    mockState.providers = [];
    mockState.theme = "light";
    mockState.pathname = "/";
    mockState.clientLanguage = "en";
    useTucanaStatusStore.getState().reset();
    useTucanaOnboardingStore.getState().syncFromStorage();
    useTucanaOnboardingStore.setState({ open: true, step: 1, language: "en" });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useTucanaStatusStore.getState().reset();
  });

  it("formats all 6 wizard currencies in order with backend-aligned FX rates", () => {
    expect(WIZARD_CURRENCIES).toEqual(["USD", "CLP", "MXN", "EUR", "ARS", "COP"]);
    expect(formatWizardDualPreview(5, "USD")).toBe("$5.00 USD");
    expect(formatWizardDualPreview(5, "CLP")).toBe("≈ CLP$4,875");
    expect(formatWizardDualPreview(5, "MXN")).toBe("≈ MX$100.50");
    expect(formatWizardDualPreview(5, "EUR")).toBe("≈ €4.60");
    expect(formatWizardDualPreview(5, "ARS")).toBe("≈ ARS$5,075");
    expect(formatWizardDualPreview(5, "COP")).toBe("≈ COL$21,900");
  });

  it("switches ES/EN copy immediately and persists language choice to localStorage", () => {
    let html = renderToStaticMarkup(<OnboardingWizard />);
    expect(html).toContain('data-slot="tucana-onboarding-wizard"');
    expect(html).toContain('data-wizard-step="1"');
    expect(html).toContain("Language &amp; Budget Guard");
    expect(html).toContain("Continue");
    expect(html).not.toContain('data-slot="wizard-back-button"');

    useTucanaOnboardingStore.getState().setLanguage("es");
    expect(mockStorage.getItem(TUCANA_ONBOARDING_LANGUAGE_KEY)).toBe("es");

    html = renderToStaticMarkup(<OnboardingWizard />);
    expect(html).toContain('data-wizard-language="es"');
    expect(html).toContain("Idioma y Budget Guard");
    expect(html).toContain("Continuar");
    expect(html).toContain("El kill-switch detiene la ejecución automáticamente");
  });

  it("walks through all 4 steps, syncs budget & System 0, and persists onboarding completion", async () => {
    const harness = makeServerHarness();
    vi.spyOn(globalThis, "fetch").mockImplementation(harness.fetchMock as typeof fetch);

    await useTucanaStatusStore.getState().refreshStatus();
    useTucanaOnboardingStore.getState().setLanguage("es");

    // Step 1: Save CLP currency & $10 cap via updateBudget
    const budgetResult = await useTucanaStatusStore.getState().updateBudget({
      currency: "CLP",
      threadLimitUsd: 10,
      dailyLimitUsd: 10,
    });
    expect(budgetResult.ok).toBe(true);
    expect(useTucanaStatusStore.getState().status?.budget?.currency).toBe("CLP");
    expect(useTucanaStatusStore.getState().status?.budget?.dailyLimitUsd).toBe(10);
    expect(useTucanaStatusStore.getState().status?.budget?.threadLimitUsd).toBe(10);

    const step1Html = renderToStaticMarkup(<OnboardingWizard />);
    expect(step1Html).toContain("≈ CLP$9,750");

    // Step 2: Connect agents (no CLI ready -> shows install command, plus API Key & Local Model)
    useTucanaOnboardingStore.getState().setStep(2);
    let step2Html = renderToStaticMarkup(<OnboardingWizard />);
    expect(step2Html).toContain('data-wizard-panel="2"');
    expect(step2Html).toContain(CLI_INSTALL_COMMAND.replaceAll("&", "&amp;"));
    expect(step2Html).toContain("Se guarda únicamente en local. Cero telemetría.");
    expect(step2Html).toContain(OLLAMA_PULL_COMMAND);
    expect(step2Html).toContain('type="password"');

    // Live CLI detection when providers are populated
    mockState.providers = [
      makeProvider("claudeAgent"),
      makeProvider("codex", { auth: { status: "unauthenticated" } }),
    ];
    step2Html = renderToStaticMarkup(<OnboardingWizard />);
    expect(step2Html).toContain('data-cli-provider="claudeAgent" data-cli-status="ready"');
    expect(step2Html).toContain('data-cli-provider="codex" data-cli-status="auth"');
    expect(step2Html).not.toContain('data-slot="cli-install-helper"');

    useTucanaOnboardingStore.getState().setAgentPrefs({
      mode: "api-key",
      apiProvider: "anthropic",
      apiKey: "sk-ant-local",
    });

    // Step 3: System 0 Gate syncs updateMode
    useTucanaOnboardingStore.getState().setStep(3);
    const modeResult = await useTucanaStatusStore.getState().updateMode({
      system0: "active",
      profile: "strict",
    });
    expect(modeResult.ok).toBe(true);
    expect(deriveTucanaSecurityModeKey(useTucanaStatusStore.getState().status)).toBe("strict");

    const step3Html = renderToStaticMarkup(<OnboardingWizard />);
    expect(step3Html).toContain('data-wizard-panel="3"');
    expect(step3Html).toContain('data-system0-card="strict" aria-pressed="true"');

    // Step 4: Preflight Check & Takeoff
    useTucanaOnboardingStore.getState().setStep(4);
    const step4Html = renderToStaticMarkup(<OnboardingWizard />);
    expect(step4Html).toContain('data-wizard-panel="4"');
    expect(step4Html).toContain("Motor local conectado");
    expect(step4Html).toContain("Configuración lista");
    expect(step4Html).toContain("System 0 &amp; Budget Guard armados");
    expect(step4Html).toContain("API Key directa (Anthropic)");
    expect(step4Html).toContain("CLP$9,750 (CLP)");
    expect(step4Html).toContain("System 0 · Strict");
    expect(step4Html).toContain("Activar Autopilot →");

    // Completing wizard persists completion flag and closes overlay
    useTucanaOnboardingStore.getState().completeWizard();
    expect(mockStorage.getItem(TUCANA_ONBOARDING_COMPLETED_KEY)).toBe("true");
    expect(useTucanaOnboardingStore.getState().open).toBe(false);
    expect(renderToStaticMarkup(<OnboardingWizard />)).toBe("");

    // Reopening wizard restores open state on step 1
    useTucanaOnboardingStore.getState().reopenWizard();
    expect(mockStorage.getItem(TUCANA_ONBOARDING_COMPLETED_KEY)).toBeNull();
    expect(useTucanaOnboardingStore.getState().open).toBe(true);
    expect(useTucanaOnboardingStore.getState().step).toBe(1);
  });

  it("uses Tucana Light & Space CSS variables and is mounted inside AppSidebarLayout", () => {
    const onboardingDir = NodePath.dirname(new URL(import.meta.url).pathname);
    const componentsDir = NodePath.resolve(onboardingDir, "..");
    const srcDir = NodePath.resolve(componentsDir, "..");

    const wizardSource = NodeFS.readFileSync(
      NodePath.join(onboardingDir, "OnboardingWizard.tsx"),
      "utf8",
    );
    for (const token of [
      "--bg-canvas",
      "--bg-surface",
      "--border-subtle",
      "--text-primary",
      "--text-secondary",
      "--accent-constellation",
      "--text-on-accent",
      "--status-safe",
      "--status-safe-bg",
      "--status-safe-border",
      "--accent-star",
      "--shadow-elevated",
    ]) {
      expect(wizardSource).toContain(token);
    }

    const tokensCss = NodeFS.readFileSync(NodePath.join(srcDir, "tucana-tokens.css"), "utf8");
    expect(tokensCss).toContain('[data-theme="light"]');
    expect(tokensCss).toContain('[data-theme="dark"]');

    const appLayoutSource = NodeFS.readFileSync(
      NodePath.join(componentsDir, "AppSidebarLayout.tsx"),
      "utf8",
    );
    expect(appLayoutSource).toContain("<OnboardingWizard />");
  });
});
