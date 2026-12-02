import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";

vi.mock("gt-react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("gt-react")>();
  return {
    ...actual,
    T: ({ children }: { children?: ReactNode }) => children ?? null,
    useGT: () => (text: string) => text,
  };
});

import { TucanaStatusStrip } from "./TucanaStatusStrip";

describe("TucanaStatusStrip (SSR / default fallback)", () => {
  it("renders System 0 dry-run fallback, Not configured budget, and Tucana Lab link cleanly", () => {
    const html = renderToStaticMarkup(<TucanaStatusStrip />);

    expect(html).toContain('data-slot="tucana-status-strip"');
    expect(html).toContain('data-system0-state="dry-run"');
    expect(html).toContain("System 0");
    expect(html).toContain("Dry-run");
    expect(html).toContain("Not configured");
    expect(html).toContain('href="http://127.0.0.1:3774"');
    expect(html).toContain("Tucana Lab");
    expect(html).toContain("tabular-nums");
  });
});
