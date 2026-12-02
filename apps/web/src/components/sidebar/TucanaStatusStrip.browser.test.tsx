import { describe, expect, it, vi } from "vite-plus/test";

import "~/index.css";
import { render } from "../../../test/render";
import { TucanaStatusStrip } from "./TucanaStatusStrip";

function mockFetchOnce(impl: () => Promise<Response>): Disposable {
  const spy = vi.spyOn(globalThis, "fetch").mockImplementationOnce(impl);
  return {
    [Symbol.dispose]() {
      spy.mockRestore();
    },
  };
}

describe("TucanaStatusStrip", () => {
  it("renders Dry-run, Not configured budget, and Tucana Lab link when budget.json is absent", async () => {
    using _fetch = mockFetchOnce(async () =>
      new Response(
        JSON.stringify({
          system0: "dry-run",
          budget: null,
          labUrl: "http://127.0.0.1:3774",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    await using screen = await render(<TucanaStatusStrip />);

    await expect.element(screen.getByText("System 0")).toBeVisible();
    await expect.element(screen.getByText("Dry-run")).toBeVisible();
    await expect.element(screen.getByText("Not configured")).toBeVisible();

    const labLink = screen.container.querySelector('a[href="http://127.0.0.1:3774"]');
    expect(labLink).not.toBeNull();
    expect(labLink?.textContent).toContain("Tucana Lab");
  });

  it("renders Active System 0 and formatted local-currency budget when budget.json is present", async () => {
    using _fetch = mockFetchOnce(async () =>
      new Response(
        JSON.stringify({
          system0: "active",
          budget: {
            currency: "MXN",
            todaySpendUsd: 1.25,
            dailyLimitUsd: 10,
            threadLimitUsd: 2.5,
            formattedDailySpend: "MX$25.00",
            formattedDailyLimit: "MX$200.00",
            formattedThreadLimit: "MX$50.00",
            summary: "MX$25.00 / MX$200.00",
          },
          labUrl: "http://127.0.0.1:3774",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    await using screen = await render(<TucanaStatusStrip />);

    await expect.element(screen.getByText("Active")).toBeVisible();
    await expect.element(screen.getByText("MX$25.00 / MX$200.00")).toBeVisible();

    const stateEl = screen.container.querySelector('[data-system0-state="active"]');
    expect(stateEl).not.toBeNull();
  });

  it("degrades quietly without throwing when /api/tucana/status fails", async () => {
    using _fetch = mockFetchOnce(async () => {
      throw new Error("network offline");
    });

    await using screen = await render(<TucanaStatusStrip />);

    await expect.element(screen.getByText("System 0")).toBeVisible();
    await expect.element(screen.getByText("Dry-run")).toBeVisible();
    await expect.element(screen.getByText("Not configured")).toBeVisible();
  });
});
