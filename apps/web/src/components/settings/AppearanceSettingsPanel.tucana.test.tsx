// @effect-diagnostics nodeBuiltinImport:off -- reads AppearanceSettingsPanel source in unit test
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";
import { DEFAULT_UNIFIED_SETTINGS } from "@tucana/contracts/settings";

let mockResolvedTheme: "light" | "dark" = "light";
const mockSetAppearanceMode = vi.fn();
const mockSetTheme = vi.fn();

vi.mock("gt-react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("gt-react")>();
  return {
    ...actual,
    T: ({ children }: { children?: ReactNode }) => children ?? null,
    useGT: () => (text: string) => text,
    useMessages: () => (text: string) => text,
  };
});

vi.mock("@tanstack/react-router", () => ({
  useLocation: (opts?: { select?: (loc: { hash: string; state: Record<string, unknown> }) => unknown }) => {
    const loc = { hash: "", state: {} };
    return opts?.select ? opts.select(loc) : loc;
  },
  useMatches: (opts?: { select?: (matches: Array<{ pathname: string }>) => unknown }) => {
    const matches = [{ pathname: "/settings/appearance" }];
    return opts?.select ? opts.select(matches) : matches;
  },
  useNavigate: () => vi.fn(),
}));

vi.mock("../../hooks/useTheme", () => ({
  useTheme: () => ({
    theme: mockResolvedTheme,
    resolvedTheme: mockResolvedTheme,
    appearanceMode: mockResolvedTheme,
    setTheme: mockSetTheme,
    setAppearanceMode: mockSetAppearanceMode,
  }),
}));

vi.mock("../../hooks/useSettings", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../hooks/useSettings")>();
  return {
    ...actual,
    useEnvironmentIdentificationMode: () => "artwork",
    usePrimarySettingsAvailable: () => true,
  };
});

vi.mock("./useScopedSettings", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./useScopedSettings")>();
  return {
    ...actual,
    useScopedSettings: () => DEFAULT_UNIFIED_SETTINGS,
    useUpdateScopedSettings: () => vi.fn(),
  };
});

vi.mock("./settingsSearch", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./settingsSearch")>();
  return {
    ...actual,
    useSearchableSetting: () => (id: string) => ({ id, title: id }),
  };
});

vi.mock("../SidebarStageBackdrop", () => ({
  resolveSidebarStageBackdropVariant: () => null,
  useEnvironmentStageLabel: () => null,
}));

vi.mock("./AdvancedSettings", () => ({
  AdvancedSettings: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

vi.mock("./PanelAnimationsPreview", () => ({
  PanelAnimationsPreview: () => <div data-testid="panel-animations-preview" />,
}));

vi.mock("./TypographySettings", () => ({
  TypographySection: () => <section data-testid="typography-section" />,
}));

vi.mock("./ThreadDetailsItemsRow", () => ({
  ThreadDetailsItemsRow: () => <div data-testid="thread-details-items-row" />,
}));

import { AppearanceSettingsPanel } from "./AppearanceSettingsPanel";

const FORBIDDEN_T3_THEME_LABELS = [
  "T3 Chat",
  "Grove",
  "Ocean",
  "Ember",
  "Iris",
  "Create theme",
  "Add theme",
  "ThemeLibrary",
] as const;

describe("Settings -> Appearance (Tucana Light & Tucana Space only)", () => {
  it("renders exclusively 2 theme cards: Tucana Light (Paper — Default) and Tucana Space (Dark)", () => {
    mockResolvedTheme = "light";
    const html = renderToStaticMarkup(<AppearanceSettingsPanel />);

    const cardMatches = html.match(/data-tucana-theme-card="/g) ?? [];
    expect(cardMatches).toHaveLength(2);
    expect(html).toContain('data-tucana-theme-card="light"');
    expect(html).toContain('data-tucana-theme-card="dark"');
    expect(html).toContain("Tucana Light");
    expect(html).toContain("Paper — Default");
    expect(html).toContain("Tucana Space");
    expect(html).toContain("Dark");

    // Tucana Light and Space exact preview swatches
    expect(html.toLowerCase()).toContain("#f4eee3");
    expect(html.toLowerCase()).toContain("#faf6ee");
    expect(html.toLowerCase()).toContain("#0b101b");
    expect(html.toLowerCase()).toContain("#131b2b");

    // Selected radio state matches resolvedTheme === "light"
    expect(html).toMatch(/aria-checked="true"[^>]*data-tucana-theme-card="light"/);
    expect(html).toMatch(/aria-checked="false"[^>]*data-tucana-theme-card="dark"/);

    // Zero inherited T3 themes or theme creation controls
    for (const forbidden of FORBIDDEN_T3_THEME_LABELS) {
      expect(html).not.toContain(forbidden);
    }
  });

  it("reflects Tucana Space selection when resolvedTheme is dark", () => {
    mockResolvedTheme = "dark";
    const html = renderToStaticMarkup(<AppearanceSettingsPanel />);

    expect(html).toMatch(/aria-checked="false"[^>]*data-tucana-theme-card="light"/);
    expect(html).toMatch(/aria-checked="true"[^>]*data-tucana-theme-card="dark"/);
  });

  it("does not import or reference legacy ThemeLibrary or T3 theme names in AppearanceSettingsPanel.tsx", () => {
    const filePath = NodePath.join(
      NodePath.dirname(new URL(import.meta.url).pathname),
      "AppearanceSettingsPanel.tsx",
    );
    const source = NodeFS.readFileSync(filePath, "utf8");

    for (const forbidden of FORBIDDEN_T3_THEME_LABELS) {
      expect(source, `Found forbidden T3 theme token "${forbidden}"`).not.toContain(forbidden);
    }
  });
});
