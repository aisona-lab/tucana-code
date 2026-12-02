// @effect-diagnostics nodeBuiltinImport:off -- reads Editorial Rail layout files in unit test
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import * as Schema from "effect/Schema";

vi.mock("gt-react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("gt-react")>();
  return {
    ...actual,
    T: ({ children }: { children?: ReactNode }) => children ?? null,
    useGT: () => (text: string) => text,
  };
});

vi.mock("./SidebarProviderUpdatePill", () => ({
  SidebarProviderUpdatePill: () => null,
}));

vi.mock("./SidebarThreadUndoNotice", () => ({
  SidebarThreadUndoNotice: () => null,
}));

vi.mock("./SidebarUpdatePill", () => ({
  SidebarUpdateArchitectureWarning: () => null,
  SidebarUpdatePill: () => null,
}));

import {
  getLocalStorageItem,
  writeLocalStorageValue,
} from "../../hooks/useLocalStorage";
import {
  resolveInitialThreadSidebarWidth,
  THREAD_SIDEBAR_COLLAPSED_WIDTH,
  THREAD_SIDEBAR_DEFAULT_WIDTH,
} from "../threadSidebarWidth";
import { SidebarProvider } from "../ui/sidebar";
import { SidebarChromeFooter } from "./SidebarChrome";

function installMockLocalStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  const localStorageMock = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
    get length() {
      return store.size;
    },
    key: (index: number) => Array.from(store.keys())[index] ?? null,
  };

  vi.stubGlobal("localStorage", localStorageMock);
  vi.stubGlobal("window", {
    localStorage: localStorageMock,
    matchMedia: () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
    dispatchEvent: () => true,
  });

  return store;
}

describe("Editorial Rail collapse/expand (232px <-> 52px) & minimalist footer", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defines 232px expanded default width and 52px collapsed icon width", () => {
    expect(THREAD_SIDEBAR_DEFAULT_WIDTH).toBe(232);
    expect(THREAD_SIDEBAR_COLLAPSED_WIDTH).toBe(52);
    expect(resolveInitialThreadSidebarWidth(null)).toBe(232);
  });

  it("persists collapsed and expanded rail state across simulated reloads in localStorage", () => {
    const STORAGE_KEY = "chat_thread_sidebar_open";
    const backingStore = installMockLocalStorage();

    // Default clean start: expanded (232px)
    let html = renderToStaticMarkup(
      <SidebarProvider defaultOpen storageKey={STORAGE_KEY}>
        <SidebarChromeFooter onNewSession={() => {}} />
      </SidebarProvider>,
    );
    expect(html).toContain('data-sidebar-state="expanded"');
    expect(html).toContain("--sidebar-width:232px");
    expect(html).toContain("--sidebar-width-icon:52px");
    expect(html).toContain('data-slot="editorial-rail-footer"');
    expect(html).toContain('data-slot="editorial-new-session"');
    expect(html).toContain("New Session");
    expect(html).toContain('data-slot="editorial-rail-toggle"');
    expect(html).toContain('aria-label="Collapse session rail"');
    expect(html).toContain('aria-expanded="true"');

    // Legacy T3 clutter removed from sidebar footer (moved to Top Telemetry Ribbon)
    expect(html).not.toContain("TucanaStatusStrip");
    expect(html).not.toContain('data-slot="tucana-status-strip"');
    expect(html).not.toContain("Light");
    expect(html).not.toContain("Space");

    // Persist collapse (open = false) and simulate reload
    writeLocalStorageValue(STORAGE_KEY, false, true, Schema.Boolean);
    expect(backingStore.get(STORAGE_KEY)).toBe("false");
    expect(getLocalStorageItem(STORAGE_KEY, Schema.Boolean)).toBe(false);

    html = renderToStaticMarkup(
      <SidebarProvider defaultOpen storageKey={STORAGE_KEY}>
        <SidebarChromeFooter onNewSession={() => {}} />
      </SidebarProvider>,
    );
    expect(html).toContain('data-sidebar-state="collapsed"');
    expect(html).toContain('data-slot="editorial-rail-toggle"');
    expect(html).toContain('aria-label="Expand session rail"');
    expect(html).toContain('aria-expanded="false"');

    // Persist re-expand (open = true) and simulate reload
    writeLocalStorageValue(STORAGE_KEY, true, true, Schema.Boolean);
    html = renderToStaticMarkup(
      <SidebarProvider defaultOpen storageKey={STORAGE_KEY}>
        <SidebarChromeFooter onNewSession={() => {}} />
      </SidebarProvider>,
    );
    expect(html).toContain('data-sidebar-state="expanded"');
    expect(html).toContain('aria-label="Collapse session rail"');
    expect(html).toContain('aria-expanded="true"');
  });

  it("wires icon-mode collapsing, Top Telemetry Ribbon, and numbered tabular-nums session index", () => {
    const sidebarDir = NodePath.dirname(new URL(import.meta.url).pathname);
    const componentsDir = NodePath.resolve(sidebarDir, "..");

    const appLayout = NodeFS.readFileSync(
      NodePath.join(componentsDir, "AppSidebarLayout.tsx"),
      "utf8",
    );
    expect(appLayout).toContain('<TucanaTopRibbon showSidebarToggle={showSidebar} />');
    expect(appLayout).toContain("<TucanaOfflineBanner />");
    expect(appLayout).toContain('collapsible="icon"');
    expect(appLayout).toContain('storageKey="chat_thread_sidebar_open"');
    expect(appLayout).toContain('"--tucana-ribbon-height": "44px"');

    const threadRow = NodeFS.readFileSync(
      NodePath.join(sidebarDir, "SidebarThreadRow.tsx"),
      "utf8",
    );
    expect(threadRow).toContain('data-slot="session-index"');
    expect(threadRow).toContain("tabular-nums");

    const sidebar = NodeFS.readFileSync(NodePath.join(componentsDir, "Sidebar.tsx"), "utf8");
    expect(sidebar).toContain('data-slot="editorial-rail-collapsed"');
  });
});
