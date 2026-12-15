import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("~/hooks/useSettings", () => ({
  getClientSettings: () => ({ language: "en" }),
  subscribeClientSettings: () => () => undefined,
  updateClientSettings: vi.fn(async () => undefined),
}));

vi.mock("~/onboarding/firstRun", () => ({
  completeOnboarding: vi.fn(async () => undefined),
}));

vi.mock("~/state/tucanaOnboardingStore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/state/tucanaOnboardingStore")>();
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

import { useTucanaOnboardingStore } from "~/state/tucanaOnboardingStore";
import {
  AUTOPILOT_PHRASES,
  AUTOPILOT_ROTATION_INTERVAL_MS,
  hashAutopilotSeed,
  resolveAutopilotPhrase,
} from "./autopilotPhrases";
import { AutopilotPhraseLine } from "./AutopilotPhraseLine";

const EXPECTED_ES_PHRASES = [
  "Rumbo fijado. System 0 vigilando el perímetro.",
  "Suelta el volante. Tus límites están armados.",
  "¿Qué vamos a construir hoy en piloto automático?",
  "Cero ruido, límites claros. Listo para despegar.",
  "Tus agentes corren; tú mantienes el control.",
] as const;

const EXPECTED_EN_PHRASES = [
  "Course locked. System 0 watching the perimeter.",
  "Let go of the wheel. Your hard limits are armed.",
  "What are we building on autopilot today?",
  "Zero noise, clear boundaries. Ready for takeoff.",
  "Your agents run; you stay in control.",
] as const;

describe("autopilotPhrases & AutopilotPhraseLine", () => {
  beforeEach(() => {
    useTucanaOnboardingStore.setState({ language: "en" });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    useTucanaOnboardingStore.setState({ language: "en" });
  });

  it("defines the exact ES and EN autopilot phrases", () => {
    expect(AUTOPILOT_PHRASES.es).toEqual(EXPECTED_ES_PHRASES);
    expect(AUTOPILOT_PHRASES.en).toEqual(EXPECTED_EN_PHRASES);
  });

  it("computes deterministic varied initial phrase indices from sessionSeed", () => {
    expect(hashAutopilotSeed("session-alpha", 5)).toBe(hashAutopilotSeed("session-alpha", 5));

    const indices = new Set(
      [
        "default",
        "draft-1",
        "draft-2",
        "draft-3",
        "tucana-code",
        "project-a",
        "project-b",
        "session-42",
        "session-99",
        "alpha",
        "beta",
      ].map((seed) => hashAutopilotSeed(seed, AUTOPILOT_PHRASES.en.length)),
    );
    expect(indices.size).toBeGreaterThanOrEqual(4);
  });

  it("renders exact phrase and switches reactively when onboarding language toggles", () => {
    const seed = "draft-language-toggle";
    const expectedEn = resolveAutopilotPhrase("en", seed, 0).text;
    const expectedEs = resolveAutopilotPhrase("es", seed, 0).text;

    useTucanaOnboardingStore.getState().setLanguage("en");
    const enHtml = renderToStaticMarkup(<AutopilotPhraseLine sessionSeed={seed} />);
    expect(enHtml).toContain('data-slot="tucana-autopilot-phrase"');
    expect(enHtml).toContain('data-phrase-locale="en"');
    expect(enHtml).toContain("text-muted-foreground");
    expect(enHtml).toContain("text-xs text-center tracking-normal");
    expect(enHtml).toContain("transition-opacity duration-500");
    expect(enHtml).toContain(expectedEn);

    useTucanaOnboardingStore.getState().setLanguage("es");
    const esHtml = renderToStaticMarkup(<AutopilotPhraseLine sessionSeed={seed} />);
    expect(esHtml).toContain('data-phrase-locale="es"');
    expect(esHtml).toContain(expectedEs);
  });

  it("rotates phrases every 7500ms and pauses when prefers-reduced-motion is reduce", async () => {
    vi.useFakeTimers();
    vi.resetModules();

    let reducedMotion = false;
    const mediaListeners = new Set<() => void>();
    vi.stubGlobal("window", {
      matchMedia: () => ({
        get matches() {
          return reducedMotion;
        },
        addEventListener: (_event: string, listener: () => void) => {
          mediaListeners.add(listener);
        },
        removeEventListener: (_event: string, listener: () => void) => {
          mediaListeners.delete(listener);
        },
      }),
    });

    // Minimal deterministic React hook harness to drive useEffect/useState/useSyncExternalStore in Node
    const stateSlots: unknown[] = [];
    const cleanups = new Map<number, (() => void) | void>();
    const prevDeps = new Map<number, readonly unknown[] | undefined>();
    const pendingEffects: Array<() => void> = [];
    let hookIndex = 0;

    vi.doMock("react", async (importOriginal) => {
      const actual = await importOriginal<typeof import("react")>();
      return {
        ...actual,
        useState: <T,>(initial: T | (() => T)) => {
          const idx = hookIndex++;
          if (!(idx in stateSlots)) {
            stateSlots[idx] = typeof initial === "function" ? (initial as () => T)() : initial;
          }
          const setState = (next: T | ((prev: T) => T)) => {
            stateSlots[idx] =
              typeof next === "function" ? (next as (prev: T) => T)(stateSlots[idx] as T) : next;
          };
          return [stateSlots[idx] as T, setState] as const;
        },
        useEffect: (effect: () => (() => void) | void, deps?: readonly unknown[]) => {
          const idx = hookIndex++;
          const lastDeps = prevDeps.get(idx);
          const changed =
            !lastDeps ||
            !deps ||
            deps.length !== lastDeps.length ||
            deps.some((dep, i) => !Object.is(dep, lastDeps[i]));
          if (changed) {
            prevDeps.set(idx, deps);
            pendingEffects.push(() => {
              const prevCleanup = cleanups.get(idx);
              if (typeof prevCleanup === "function") prevCleanup();
              cleanups.set(idx, effect());
            });
          }
        },
        useSyncExternalStore: <T,>(
          subscribe: (onChange: () => void) => () => void,
          getSnapshot: () => T,
        ) => {
          const idx = hookIndex++;
          if (!(idx in stateSlots)) {
            const unsub = subscribe(() => undefined);
            cleanups.set(idx, unsub);
            stateSlots[idx] = true;
          }
          return getSnapshot();
        },
      };
    });

    const { AutopilotPhraseLine: HookedPhraseLine } = await import("./AutopilotPhraseLine");
    const { useTucanaOnboardingStore: hookedStore } = await import("~/state/tucanaOnboardingStore");

    const renderComponent = (seed: string) => {
      hookIndex = 0;
      const element = HookedPhraseLine({ sessionSeed: seed }) as unknown as {
        props: {
          "data-phrase-locale": string;
          className: string;
          children: string;
        };
      };
      while (pendingEffects.length > 0) {
        const run = pendingEffects.shift();
        run?.();
      }
      return element.props;
    };

    try {
      const seed = "rotation-test-seed";
      hookedStore.getState().setLanguage("en");

      let props = renderComponent(seed);
      expect(props["data-phrase-locale"]).toBe("en");
      expect(props.children).toBe(resolveAutopilotPhrase("en", seed, 0).text);
      expect(props.className).toContain("opacity-100");

      // Just before 7500ms, the fade-out begins
      vi.advanceTimersByTime(AUTOPILOT_ROTATION_INTERVAL_MS - 100);
      props = renderComponent(seed);
      expect(props.className).toContain("opacity-0");

      // At 7500ms, phrase advances to index + 1 and fades back in
      vi.advanceTimersByTime(100);
      props = renderComponent(seed);
      expect(props.children).toBe(resolveAutopilotPhrase("en", seed, 1).text);
      expect(props.className).toContain("opacity-100");

      // Another 7500ms advances to index + 2
      vi.advanceTimersByTime(AUTOPILOT_ROTATION_INTERVAL_MS);
      props = renderComponent(seed);
      expect(props.children).toBe(resolveAutopilotPhrase("en", seed, 2).text);

      // Toggling language switches phrase reactively while keeping rotation step
      hookedStore.getState().setLanguage("es");
      props = renderComponent(seed);
      expect(props["data-phrase-locale"]).toBe("es");
      expect(props.children).toBe(resolveAutopilotPhrase("es", seed, 2).text);

      // Enabling prefers-reduced-motion pauses automatic rotation
      reducedMotion = true;
      for (const listener of mediaListeners) listener();
      props = renderComponent(seed);
      expect(props.children).toBe(resolveAutopilotPhrase("es", seed, 2).text);

      vi.advanceTimersByTime(AUTOPILOT_ROTATION_INTERVAL_MS * 4);
      props = renderComponent(seed);
      expect(props.children).toBe(resolveAutopilotPhrase("es", seed, 2).text);
    } finally {
      for (const cleanup of cleanups.values()) {
        if (typeof cleanup === "function") cleanup();
      }
      vi.doUnmock("react");
      vi.resetModules();
    }
  });
});
