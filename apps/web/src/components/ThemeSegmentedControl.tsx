import { useGT } from "gt-react";

import { useTheme } from "../hooks/useTheme";
import { cn } from "../lib/utils";
import type { ThemeAppearance } from "../themePalette";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";

export function ThemeSegmentedControl({
  className,
  size = "compact",
}: {
  className?: string;
  size?: "compact" | "default";
}) {
  const gt = useGT();
  const { theme, resolvedTheme, setAppearanceMode, setTheme } = useTheme();

  const selectMode = (nextMode: ThemeAppearance) => {
    // Persist explicit appearance mode first so prefers-color-scheme never overrides it.
    setAppearanceMode(nextMode);
    if (theme === "light" || theme === "dark" || theme === "system") {
      setTheme(nextMode);
    }
  };

  const buttonSizeClass =
    size === "compact" ? "px-2 py-0.5 text-2xs leading-4" : "px-2.5 py-1 text-xs leading-4";

  return (
    <div
      data-slot="theme-segmented-control"
      role="group"
      aria-label={gt("Theme")}
      className={cn(
        "inline-flex shrink-0 items-center gap-0.5 rounded-full border border-border bg-background p-0.5",
        className,
      )}
    >
      <SharedTooltipTrigger
        render={
          <button
            type="button"
            data-theme-option="light"
            aria-pressed={resolvedTheme === "light"}
            onClick={() => selectMode("light")}
            className={cn(
              "cursor-pointer rounded-full font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
              buttonSizeClass,
              resolvedTheme === "light"
                ? "bg-primary font-semibold text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {gt("Light")}
          </button>
        }
        label={gt("Tucana Light (Paper)")}
      />
      <SharedTooltipTrigger
        render={
          <button
            type="button"
            data-theme-option="dark"
            aria-pressed={resolvedTheme === "dark"}
            onClick={() => selectMode("dark")}
            className={cn(
              "cursor-pointer rounded-full font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
              buttonSizeClass,
              resolvedTheme === "dark"
                ? "bg-primary font-semibold text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {gt("Space")}
          </button>
        }
        label={gt("Tucana Space (Dark)")}
      />
    </div>
  );
}
