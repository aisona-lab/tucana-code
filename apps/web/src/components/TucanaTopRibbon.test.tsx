import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("gt-react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("gt-react")>();
  return {
    ...actual,
    T: ({ children }: { children?: ReactNode }) => children ?? null,
    useGT: () => (text: string, vars?: Record<string, string>) => {
      if (!vars) return text;
      return text.replace(/\{(\w+)\}/g, (_match, key: string) => vars[key] ?? `{${key}}`);
    },
  };
});

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    ...props
  }: {
    children?: ReactNode;
    to?: string;
    [key: string]: unknown;
  }) => (
    <a href={to ?? "/"} {...props}>
      {children}
    </a>
  ),
  useLocation: () => "/",
  useNavigate: () => vi.fn(),
}));

vi.mock("../hooks/useShownThreadRouteTarget", () => ({
  useShownThreadRouteTarget: () => ({ shownTarget: null }),
}));

vi.mock("../state/entities", () => ({
  useProject: () => null,
  useProjects: () => [],
  useQuietThreadShell: () => null,
}));

vi.mock("../state/query", () => ({
  useEnvironmentQuery: () => ({ data: null }),
}));

vi.mock("../environments/primary/target", () => ({
  resolvePrimaryEnvironmentHttpUrl: (path: string) => `http://localhost:5733${path}`,
}));

vi.mock("../environments/primary/desktopAuth", () => ({
  readDesktopPrimaryBearerToken: async () => null,
}));

vi.mock("../state/tucanaStatusStore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../state/tucanaStatusStore")>();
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

import {
  budgetUtilizationRatio,
  deriveTucanaSecurityModeKey,
  TUCANA_SUPPORTED_CURRENCIES,
  useTucanaStatusStore,
  type LocalCurrency,
  type TucanaBudgetUpdateRequest,
  type TucanaModeUpdateRequest,
  type TucanaStatus,
} from "../state/tucanaStatusStore";
import { TucanaTopRibbon } from "./TucanaTopRibbon";

const FX_RATES: Record<LocalCurrency, { symbol: string; rate: number }> = {
  USD: { symbol: "$", rate: 1 },
  MXN: { symbol: "MX$", rate: 20.1 },
  COP: { symbol: "COP$", rate: 4100 },
  ARS: { symbol: "ARS$", rate: 1050 },
  BRL: { symbol: "R$", rate: 5.8 },
  CLP: { symbol: "CLP$", rate: 950 },
  PEN: { symbol: "S/", rate: 3.75 },
  EUR: { symbol: "€", rate: 0.92 },
};

function formatLocal(usd: number, currency: LocalCurrency): string {
  const { symbol, rate } = FX_RATES[currency];
  return `${symbol}${(usd * rate).toFixed(2)}`;
}

function makeServerHarness(initial?: {
  currency?: LocalCurrency;
  todaySpendUsd?: number;
  dailyLimitUsd?: number | null;
  threadLimitUsd?: number | null;
  system0?: "active" | "dry-run";
  profile?: "balanced" | "strict";
}) {
  let state = {
    currency: initial?.currency ?? ("MXN" as LocalCurrency),
    todaySpendUsd: initial?.todaySpendUsd ?? 1.25,
    dailyLimitUsd: initial?.dailyLimitUsd !== undefined ? initial.dailyLimitUsd : 10,
    threadLimitUsd: initial?.threadLimitUsd !== undefined ? initial.threadLimitUsd : 2.5,
    system0: initial?.system0 ?? ("dry-run" as "active" | "dry-run"),
    profile: initial?.profile ?? ("balanced" as "balanced" | "strict"),
  };

  const buildStatus = (): TucanaStatus => {
    const formattedDailySpend = formatLocal(state.todaySpendUsd, state.currency);
    const formattedDailyLimit =
      state.dailyLimitUsd === null ? null : formatLocal(state.dailyLimitUsd, state.currency);
    const formattedThreadLimit =
      state.threadLimitUsd === null ? null : formatLocal(state.threadLimitUsd, state.currency);
    return {
      system0: state.system0,
      profile: state.profile,
      budget: {
        currency: state.currency,
        todaySpendUsd: state.todaySpendUsd,
        dailyLimitUsd: state.dailyLimitUsd,
        threadLimitUsd: state.threadLimitUsd,
        formattedDailySpend,
        formattedDailyLimit,
        formattedThreadLimit,
        summary: formattedDailyLimit
          ? `${formattedDailySpend} / ${formattedDailyLimit}`
          : formattedDailySpend,
      },
      recentTraceCount: 14,
      labUrl: "http://127.0.0.1:3774",
      labReachable: true,
    };
  };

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
      const body = JSON.parse(String(init?.body ?? "{}")) as Partial<TucanaBudgetUpdateRequest>;
      if (
        !body.currency ||
        !TUCANA_SUPPORTED_CURRENCIES.includes(body.currency) ||
        (body.dailyLimitUsd !== null &&
          body.dailyLimitUsd !== undefined &&
          (!Number.isFinite(body.dailyLimitUsd) || body.dailyLimitUsd < 0)) ||
        (body.threadLimitUsd !== null &&
          body.threadLimitUsd !== undefined &&
          (!Number.isFinite(body.threadLimitUsd) || body.threadLimitUsd < 0))
      ) {
        return new Response(JSON.stringify({ error: "Invalid budget payload" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }
      state = {
        ...state,
        currency: body.currency,
        dailyLimitUsd: body.dailyLimitUsd ?? null,
        threadLimitUsd: body.threadLimitUsd ?? null,
      };
      return new Response(JSON.stringify(buildStatus()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (pathname === "/api/tucana/mode" && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}")) as Partial<TucanaModeUpdateRequest>;
      if (
        (body.system0 !== undefined && body.system0 !== "active" && body.system0 !== "dry-run") ||
        (body.profile !== undefined && body.profile !== "balanced" && body.profile !== "strict")
      ) {
        return new Response(JSON.stringify({ error: "Invalid Guardian mode" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }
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

describe("TucanaTopRibbon & interactive Tucana telemetry store", () => {
  beforeEach(() => {
    useTucanaStatusStore.getState().reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useTucanaStatusStore.getState().reset();
  });

  it("updates currency (MXN -> USD -> COP) and limits via POST /api/tucana/budget and persists across reload", async () => {
    const harness = makeServerHarness({ currency: "MXN", dailyLimitUsd: 10, threadLimitUsd: 2.5 });
    vi.spyOn(globalThis, "fetch").mockImplementation(harness.fetchMock as typeof fetch);

    // Initial hydrate (MXN)
    const initial = await useTucanaStatusStore.getState().refreshStatus();
    expect(initial?.budget?.currency).toBe("MXN");

    let html = renderToStaticMarkup(
      <TucanaTopRibbon projectNameOverride="tucana-code" branchNameOverride="main" />,
    );
    expect(html).toContain('data-slot="tucana-top-ribbon"');
    expect(html).toContain("h-11 min-h-11");
    expect(html).toContain("Tucana Code");
    expect(html).toContain("tucana-code");
    expect(html).toContain("main");
    expect(html).toContain('data-budget-currency="MXN"');
    expect(html).toContain("MXN MX$25.13 / MX$201.00");
    expect(html).toContain("tabular-nums");

    // Switch MXN -> USD and update daily/thread limits
    const usdResult = await useTucanaStatusStore.getState().updateBudget({
      currency: "USD",
      dailyLimitUsd: 25,
      threadLimitUsd: 5,
    });
    expect(usdResult.ok).toBe(true);
    expect(useTucanaStatusStore.getState().status?.budget?.currency).toBe("USD");
    expect(useTucanaStatusStore.getState().status?.budget?.dailyLimitUsd).toBe(25);
    expect(useTucanaStatusStore.getState().status?.budget?.threadLimitUsd).toBe(5);

    html = renderToStaticMarkup(
      <TucanaTopRibbon projectNameOverride="tucana-code" branchNameOverride="main" />,
    );
    expect(html).toContain('data-budget-currency="USD"');
    expect(html).toContain("USD $1.25 / $25.00");

    // Switch USD -> COP
    const copResult = await useTucanaStatusStore.getState().updateBudget({
      currency: "COP",
      dailyLimitUsd: 15,
      threadLimitUsd: 3,
    });
    expect(copResult.ok).toBe(true);
    expect(useTucanaStatusStore.getState().status?.budget?.currency).toBe("COP");

    // Simulate full page reload: clear client store and re-hydrate from backend
    useTucanaStatusStore.getState().reset();
    expect(useTucanaStatusStore.getState().status).toBeNull();
    const reloaded = await useTucanaStatusStore.getState().refreshStatus();
    expect(reloaded?.budget?.currency).toBe("COP");
    expect(reloaded?.budget?.dailyLimitUsd).toBe(15);
    expect(reloaded?.budget?.threadLimitUsd).toBe(3);

    html = renderToStaticMarkup(
      <TucanaTopRibbon projectNameOverride="tucana-code" branchNameOverride="main" />,
    );
    expect(html).toContain('data-budget-currency="COP"');
    expect(html).toContain("COP COP$5125.00 / COP$61500.00");
  });

  it("surfaces backend HTTP 400 validation errors without corrupting existing budget status", async () => {
    const harness = makeServerHarness({ currency: "MXN", dailyLimitUsd: 10, threadLimitUsd: 2 });
    vi.spyOn(globalThis, "fetch").mockImplementation(harness.fetchMock as typeof fetch);

    await useTucanaStatusStore.getState().refreshStatus();
    const badResult = await useTucanaStatusStore.getState().updateBudget({
      currency: "MXN",
      dailyLimitUsd: -5,
      threadLimitUsd: 2,
    });
    expect(badResult.ok).toBe(false);
    if (!badResult.ok) {
      expect(badResult.error).toContain("Invalid budget payload");
    }
    expect(useTucanaStatusStore.getState().budgetError).toContain("Invalid budget payload");
    expect(useTucanaStatusStore.getState().status?.budget?.dailyLimitUsd).toBe(10);
  });

  it("toggles Guardian mode Dry-run <-> Active <-> Strict via POST /api/tucana/mode and persists across reload", async () => {
    const harness = makeServerHarness({ system0: "dry-run", profile: "balanced" });
    vi.spyOn(globalThis, "fetch").mockImplementation(harness.fetchMock as typeof fetch);

    await useTucanaStatusStore.getState().refreshStatus();
    expect(deriveTucanaSecurityModeKey(useTucanaStatusStore.getState().status)).toBe("dry-run");

    let html = renderToStaticMarkup(<TucanaTopRibbon />);
    expect(html).toContain('data-slot="tucana-mode-selector"');
    expect(html).toContain('data-system0-state="dry-run"');
    expect(html).toContain('data-mode-key="dry-run"');
    expect(html).toContain("System 0 · Dry-run");

    // Dry-run -> Active (balanced)
    const activeResult = await useTucanaStatusStore.getState().updateMode({
      system0: "active",
      profile: "balanced",
    });
    expect(activeResult.ok).toBe(true);
    expect(deriveTucanaSecurityModeKey(useTucanaStatusStore.getState().status)).toBe("active");

    html = renderToStaticMarkup(<TucanaTopRibbon />);
    expect(html).toContain('data-system0-state="active"');
    expect(html).toContain('data-guardian-profile="balanced"');
    expect(html).toContain('data-mode-key="active"');
    expect(html).toContain("System 0 · Active");

    // Active -> Strict
    const strictResult = await useTucanaStatusStore.getState().updateMode({
      system0: "active",
      profile: "strict",
    });
    expect(strictResult.ok).toBe(true);
    expect(deriveTucanaSecurityModeKey(useTucanaStatusStore.getState().status)).toBe("strict");

    // Simulate reload and confirm Active + Strict persisted
    useTucanaStatusStore.getState().reset();
    const reloaded = await useTucanaStatusStore.getState().refreshStatus();
    expect(reloaded?.system0).toBe("active");
    expect(reloaded?.profile).toBe("strict");

    html = renderToStaticMarkup(<TucanaTopRibbon />);
    expect(html).toContain('data-system0-state="active"');
    expect(html).toContain('data-guardian-profile="strict"');
    expect(html).toContain('data-mode-key="strict"');
    expect(html).toContain("System 0 · Strict");

    // Strict -> Dry-run
    const dryRunResult = await useTucanaStatusStore.getState().updateMode({
      system0: "dry-run",
    });
    expect(dryRunResult.ok).toBe(true);
    expect(deriveTucanaSecurityModeKey(useTucanaStatusStore.getState().status)).toBe("dry-run");
  });

  it("renders Tucana Lab link, ThemeSegmentedControl, Settings button, and clamped utilization ratio", async () => {
    const harness = makeServerHarness({ todaySpendUsd: 7.5, dailyLimitUsd: 10 });
    vi.spyOn(globalThis, "fetch").mockImplementation(harness.fetchMock as typeof fetch);

    const status = await useTucanaStatusStore.getState().refreshStatus();
    expect(budgetUtilizationRatio(status?.budget ?? null)).toBeCloseTo(0.75);
    expect(budgetUtilizationRatio(null)).toBe(0);

    const html = renderToStaticMarkup(<TucanaTopRibbon />);
    expect(html).toContain('data-slot="tucana-lab-link"');
    expect(html).toContain('href="http://127.0.0.1:3774"');
    expect(html).toContain("Tucana Lab");
    expect(html).toContain('data-slot="tucana-ribbon-settings"');
    expect(html).toContain("Light");
    expect(html).toContain("Space");
  });
});
