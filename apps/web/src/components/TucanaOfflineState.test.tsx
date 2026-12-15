// @effect-diagnostics nodeBuiltinImport:off -- audits offline/disconnect files in unit test
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";

let mockPrimaryEnvironment: {
  environmentId: string;
  connection: { phase: "connected" | "reconnecting" | "offline" | "error" };
} | null = {
  environmentId: "primary",
  connection: { phase: "connected" },
};

vi.mock("gt-react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("gt-react")>();
  return {
    ...actual,
    T: ({ children }: { children?: ReactNode }) => children ?? null,
    useGT: () => (text: string) => text,
  };
});

vi.mock("../state/environments", () => ({
  usePrimaryEnvironment: () => mockPrimaryEnvironment,
}));

vi.mock("../state/use-atom-command", () => ({
  useAtomCommand: () => vi.fn(),
}));

import { TucanaOfflineBanner } from "./TucanaOfflineBanner";

const EXPECTED_DISCONNECT_COPY = "Tucana local engine disconnected — reconnecting...";

describe("Tucana offline & disconnect state (zero T3 leaks)", () => {
  it("renders nothing when browser is online and primary environment is connected", () => {
    mockPrimaryEnvironment = {
      environmentId: "primary",
      connection: { phase: "connected" },
    };
    const html = renderToStaticMarkup(<TucanaOfflineBanner />);
    expect(html).toBe("");
  });

  it("renders clean Tucana offline banner when network connectivity is lost", () => {
    mockPrimaryEnvironment = {
      environmentId: "primary",
      connection: { phase: "connected" },
    };
    const html = renderToStaticMarkup(<TucanaOfflineBanner forceOffline />);

    expect(html).toContain('data-slot="tucana-offline-banner"');
    expect(html).toContain('data-offline-reason="network-offline"');
    expect(html).toContain('role="status"');
    expect(html).toContain(EXPECTED_DISCONNECT_COPY);
    expect(html).toContain("Network connection lost. Waiting for connectivity to resume.");
    expect(html).toContain("Retry now");
    expect(html).toContain("bg-card");
    expect(html).toContain("border-border");
    expect(html).toContain("text-foreground");
    expect(html).not.toMatch(/\bT3\s+Code\b|\bT3\s+Chat\b|pingdotgg/i);
  });

  it("renders Tucana reconnecting banner when primary WebSocket engine phase is reconnecting, offline, or error", () => {
    for (const phase of ["reconnecting", "offline", "error"] as const) {
      mockPrimaryEnvironment = {
        environmentId: "primary",
        connection: { phase },
      };
      const html = renderToStaticMarkup(<TucanaOfflineBanner />);

      expect(html).toContain('data-slot="tucana-offline-banner"');
      expect(html).toContain(`data-offline-reason="${phase}"`);
      expect(html).toContain(EXPECTED_DISCONNECT_COPY);
      expect(html).toContain("Attempting to restore local WebSocket link.");
      expect(html).toContain("Retry now");
      expect(html).not.toMatch(/\bT3\s+Code\b|\bT3\s+Chat\b|pingdotgg/i);
    }
  });

  it("purges T3 branding and non-Tucana boot-error colors across all disconnect, pairing, and error surfaces", () => {
    const componentsDir = NodePath.dirname(new URL(import.meta.url).pathname);
    const webRoot = NodePath.resolve(componentsDir, "..", "..");

    const auditedFiles = [
      "index.html",
      "src/components/TucanaOfflineBanner.tsx",
      "src/components/chat/useSystemComposerBanners.tsx",
      "src/components/auth/PairingRouteSurface.tsx",
      "src/components/HostedEmptyState.tsx",
      "src/components/cloud/CloudEnvironmentConnectList.tsx",
      "src/components/cloud/cloudEnvironmentConnectionPresentation.ts",
      "src/components/settings/ConnectionDiagnosisDetails.tsx",
      "src/components/ui/standalone-page.tsx",
      "src/routes/__root.tsx",
    ];

    for (const relPath of auditedFiles) {
      const content = NodeFS.readFileSync(NodePath.join(webRoot, relPath), "utf8");
      expect(content, `Unexpected "T3 Code" copy in ${relPath}`).not.toMatch(/\bT3 Code\b/i);
      expect(content, `Unexpected "T3 Chat" copy in ${relPath}`).not.toMatch(/\bT3 Chat\b/i);
      expect(content, `Unexpected pingdotgg reference in ${relPath}`).not.toContain("pingdotgg");
    }

    // Verify index.html #boot-error uses Tucana Light (#f4eee3 / #faf6ee) and Space (#0b101b / #131b2b) tokens
    const indexHtml = NodeFS.readFileSync(NodePath.join(webRoot, "index.html"), "utf8");
    const bootErrorBlock = indexHtml.slice(indexHtml.indexOf("#boot-error {"));
    expect(bootErrorBlock).toContain("--boot-error-bg: #f4eee3");
    expect(bootErrorBlock).toContain("--boot-error-surface: #faf6ee");
    expect(bootErrorBlock).toContain("--boot-error-line: #e1d9ca");
    expect(bootErrorBlock).toContain("--boot-error-bg: #0b101b");
    expect(bootErrorBlock).toContain("--boot-error-surface: #131b2b");
    expect(bootErrorBlock).toContain("--boot-error-line: #25324a");
  });
});
