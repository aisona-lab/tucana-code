import { describe, expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../test/render";
import { ThemeSegmentedControl } from "./ThemeSegmentedControl";

function isolatedLightThemeState(): Disposable {
  window.localStorage.clear();
  document.documentElement.classList.remove("dark");
  document.documentElement.dataset.theme = "light";
  return {
    [Symbol.dispose]() {
      window.localStorage.clear();
      document.documentElement.classList.remove("dark");
      document.documentElement.dataset.theme = "light";
    },
  };
}

describe("ThemeSegmentedControl", () => {
  it("defaults to Light and toggles Light -> Space -> Light with localStorage persistence", async () => {
    using _theme = isolatedLightThemeState();
    await using screen = await render(<ThemeSegmentedControl />);

    const lightButton = screen.getByRole("button", { name: "Light" });
    const spaceButton = screen.getByRole("button", { name: "Space" });

    await expect.element(lightButton).toHaveAttribute("aria-pressed", "true");
    await expect.element(spaceButton).toHaveAttribute("aria-pressed", "false");

    await userEvent.click(spaceButton);
    await expect.element(spaceButton).toHaveAttribute("aria-pressed", "true");
    await expect.element(lightButton).toHaveAttribute("aria-pressed", "false");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(window.localStorage.getItem("t3code:theme")).toBe("dark");

    await userEvent.click(lightButton);
    await expect.element(lightButton).toHaveAttribute("aria-pressed", "true");
    await expect.element(spaceButton).toHaveAttribute("aria-pressed", "false");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(window.localStorage.getItem("t3code:theme")).toBe("light");
  });
});
