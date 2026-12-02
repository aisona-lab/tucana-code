// @effect-diagnostics nodeBuiltinImport:off -- scans settings component source files in unit test
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { sourceControlClients } from "@tucana/client-runtime/source-control-clients";

import {
  isTucanaSupportedProviderDriver,
  isTucanaSupportedSourceControlHost,
  TUCANA_SUPPORTED_PROVIDER_DRIVERS,
  TUCANA_SUPPORTED_SOURCE_CONTROL_HOSTS,
  tucanaSupportedProviderDefinitions,
} from "./providerDriverMeta";
import { SETTINGS_SEARCH_ITEMS, sourceControlHostSearchItems } from "./settingsSearch";

const PRUNED_PROVIDERS = ["cursor", "fx", "grok", "kiro", "muse", "pi"] as const;
const PRUNED_HOSTS = ["gitlab", "bitbucket"] as const;
const PRUNED_INTEGRATIONS = ["jira", "linear", "1password"] as const;

describe("Tucana Settings provider, host, and copy audit", () => {
  it("allows only Claude Code, Codex, and OpenCode provider drivers", () => {
    expect([...TUCANA_SUPPORTED_PROVIDER_DRIVERS].toSorted()).toEqual([
      "claudeAgent",
      "codex",
      "opencode",
    ]);

    for (const allowed of ["claudeAgent", "codex", "opencode"]) {
      expect(isTucanaSupportedProviderDriver(allowed)).toBe(true);
    }
    for (const pruned of PRUNED_PROVIDERS) {
      expect(isTucanaSupportedProviderDriver(pruned)).toBe(false);
    }

    const exposedDrivers = tucanaSupportedProviderDefinitions
      .map((definition) => definition.driverKind)
      .toSorted();
    expect(exposedDrivers).toEqual(["claudeAgent", "codex", "opencode"]);
  });

  it("allows only GitHub as a source control host in Settings", () => {
    expect([...TUCANA_SUPPORTED_SOURCE_CONTROL_HOSTS]).toEqual(["github"]);
    expect(isTucanaSupportedSourceControlHost("github")).toBe(true);

    for (const pruned of PRUNED_HOSTS) {
      expect(isTucanaSupportedSourceControlHost(pruned)).toBe(false);
    }

    const hostSearchItems = sourceControlHostSearchItems(sourceControlClients.definitions);
    const serialized = JSON.stringify(hostSearchItems).toLowerCase();
    expect(serialized).toContain("github");
    for (const pruned of PRUNED_HOSTS) {
      expect(serialized).not.toContain(pruned);
    }
  });

  it("excludes pruned providers and third-party integrations from Settings search", () => {
    const serialized = JSON.stringify(SETTINGS_SEARCH_ITEMS).toLowerCase();
    for (const term of ["cursor", "grok", "kiro", ...PRUNED_HOSTS, ...PRUNED_INTEGRATIONS]) {
      expect(serialized).not.toContain(term);
    }
  });

  it("contains no dead pingdotgg/t3code links in settings components", () => {
    const settingsDir = NodePath.dirname(new URL(import.meta.url).pathname);
    const entries = NodeFS.readdirSync(settingsDir).filter(
      (name) => (name.endsWith(".ts") || name.endsWith(".tsx")) && !name.includes(".test."),
    );

    expect(entries.length).toBeGreaterThan(0);
    for (const file of entries) {
      const content = NodeFS.readFileSync(NodePath.join(settingsDir, file), "utf8");
      expect(content, `Unexpected pingdotgg/t3code link in ${file}`).not.toContain(
        "pingdotgg/t3code",
      );
    }
  });
});
