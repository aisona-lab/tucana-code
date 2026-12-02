// @effect-diagnostics nodeBuiltinImport:off -- reads static CSS assets in unit test
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";
import {
  T3_CODE_DARK_THEME_COLORS,
  T3_CODE_LIGHT_THEME_COLORS,
} from "@tucana/shared/themePalettes";

import indexHtml from "../index.html?raw";
import { resolveSidebarStageBackdropVariant } from "./components/SidebarStageBackdrop";
import { TucanaLogo } from "./components/TucanaLogo";
import {
  THEME_APPEARANCE_MODE_STORAGE_KEY,
  toCanonicalThemeColor,
} from "./themePalette";

const THEME_STORAGE_KEY = "t3code:theme";
const srcDir = NodePath.dirname(new URL(import.meta.url).pathname);

const bootScript = (() => {
  const match = indexHtml.match(/<script>([\s\S]*?)<\/script>/);
  if (!match?.[1]) throw new Error("Missing boot script in index.html");
  return match[1];
})();

function runBoot(options: {
  storage?: Record<string, string>;
  storageThrows?: boolean;
  prefersDark: boolean;
}) {
  const classes = new Set<string>();
  const documentElement = {
    dataset: {} as Record<string, string | undefined>,
    classList: {
      add: (name: string) => void classes.add(name),
      remove: (name: string) => void classes.delete(name),
      toggle: (name: string, force?: boolean) => {
        const next = force ?? !classes.has(name);
        if (next) classes.add(name);
        else classes.delete(name);
        return next;
      },
    },
    style: {
      backgroundColor: "",
      setProperty: () => {},
    },
  };
  const fakeDocument = {
    documentElement,
    querySelectorAll: () => [],
  };
  const fakeWindow = {
    localStorage: {
      getItem: (key: string): string | null => {
        if (options.storageThrows) throw new Error("storage unavailable");
        return options.storage?.[key] ?? null;
      },
    },
    matchMedia: () => ({ matches: options.prefersDark }),
  };
  const fakeCss = {
    supports: (property: string, value: string) =>
      property === "color" && toCanonicalThemeColor(value) !== null,
  };

  new Function("window", "document", "CSS", bootScript)(fakeWindow, fakeDocument, fakeCss);

  return {
    isDark: classes.has("dark"),
    dataTheme: documentElement.dataset.theme,
    backgroundColor: documentElement.style.backgroundColor,
  };
}

describe("Tucana Light & Space theme contract", () => {
  it("defaults strictly to Tucana Light (Paper) when localStorage is empty even with dark OS preference", () => {
    const emptyBoot = runBoot({ storage: {}, prefersDark: true });
    expect(emptyBoot.isDark).toBe(false);
    expect(emptyBoot.dataTheme).toBe("light");
    expect(emptyBoot.backgroundColor.toLowerCase()).toBe("#f4eee3");

    const blockedStorageBoot = runBoot({ storageThrows: true, prefersDark: true });
    expect(blockedStorageBoot.isDark).toBe(false);
    expect(blockedStorageBoot.dataTheme).toBe("light");
    expect(blockedStorageBoot.backgroundColor.toLowerCase()).toBe("#f4eee3");
  });

  it("boots into Tucana Space (Dark) when explicitly persisted in localStorage", () => {
    const spaceBoot = runBoot({
      storage: {
        [THEME_STORAGE_KEY]: "dark",
        [THEME_APPEARANCE_MODE_STORAGE_KEY]: "dark",
      },
      prefersDark: false,
    });
    expect(spaceBoot.isDark).toBe(true);
    expect(spaceBoot.dataTheme).toBe("dark");
    expect(spaceBoot.backgroundColor.toLowerCase()).toBe("#0b101b");
  });

  it("aligns shared palettes and CSS tokens with Tucana Light Paper and Space Dark", () => {
    expect(T3_CODE_LIGHT_THEME_COLORS.canvas.toLowerCase()).toBe("#f4eee3");
    expect(T3_CODE_LIGHT_THEME_COLORS.chrome.toLowerCase()).toBe("#f4eee3");
    expect(T3_CODE_LIGHT_THEME_COLORS.surface.toLowerCase()).toBe("#faf6ee");
    expect(T3_CODE_LIGHT_THEME_COLORS.text.toLowerCase()).toBe("#16191f");

    expect(T3_CODE_DARK_THEME_COLORS.canvas.toLowerCase()).toBe("#0b101b");
    expect(T3_CODE_DARK_THEME_COLORS.chrome.toLowerCase()).toBe("#0b101b");
    expect(T3_CODE_DARK_THEME_COLORS.surface.toLowerCase()).toBe("#131b2b");
    expect(T3_CODE_DARK_THEME_COLORS.text.toLowerCase()).toBe("#f3ede2");

    const tucanaTokensCss = NodeFS.readFileSync(NodePath.join(srcDir, "tucana-tokens.css"), "utf8");
    const indexCss = NodeFS.readFileSync(NodePath.join(srcDir, "index.css"), "utf8");

    expect(tucanaTokensCss).toContain("--bg-canvas: #F4EEE3");
    expect(tucanaTokensCss).toContain("--bg-surface: #FAF6EE");
    expect(tucanaTokensCss).toContain("--bg-canvas: #0B101B");
    expect(tucanaTokensCss).toContain("--bg-surface: #131B2B");
    expect(indexCss).toContain('@import "./tucana-tokens.css";');
    expect(indexCss).toContain("font-variant-numeric: tabular-nums");
  });

  it("disables the legacy blue sidebar stage backdrop and renders the Tucana Constellation SVG", () => {
    expect(resolveSidebarStageBackdropVariant("dev", "artwork")).toBeNull();
    expect(resolveSidebarStageBackdropVariant("nightly", "artwork")).toBeNull();

    const markup = renderToStaticMarkup(createElement(TucanaLogo));
    expect(markup).toContain('aria-label="Tucana Constellation"');
    expect(markup.match(/<circle\b/g)?.length).toBe(6);
    expect(markup).toContain("var(--accent-constellation)");
    expect(markup).toContain("var(--accent-star)");
  });
});
