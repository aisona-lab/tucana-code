import { useEffect, useState, useSyncExternalStore } from "react";

import { cn } from "~/lib/utils";
import { useTucanaOnboardingStore } from "~/state/tucanaOnboardingStore";
import {
  AUTOPILOT_FADE_DURATION_MS,
  AUTOPILOT_ROTATION_INTERVAL_MS,
  type AutopilotLocale,
  resolveAutopilotPhrase,
} from "./autopilotPhrases";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onStoreChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => undefined;
  }
  const mediaQuery = window.matchMedia(REDUCED_MOTION_QUERY);
  mediaQuery.addEventListener("change", onStoreChange);
  return () => {
    mediaQuery.removeEventListener("change", onStoreChange);
  };
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function getReducedMotionServerSnapshot(): boolean {
  return false;
}

export interface AutopilotPhraseLineProps {
  readonly sessionSeed: string;
}

export function AutopilotPhraseLine({ sessionSeed }: AutopilotPhraseLineProps) {
  const language: AutopilotLocale = useTucanaOnboardingStore((s) => s.language);
  const prefersReducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot,
  );
  const [rotation, setRotation] = useState<{ readonly seed: string; readonly step: number }>(
    () => ({
      seed: sessionSeed,
      step: 0,
    }),
  );
  const [isFadingOut, setIsFadingOut] = useState(false);

  // oxlint-disable-next-line tucana/no-unreasoned-state-sync -- rotates the autopilot phrase every 7500ms while mounted unless prefers-reduced-motion is active
  useEffect(() => {
    if (prefersReducedMotion) {
      return;
    }

    let fadeTimer: ReturnType<typeof setTimeout> | undefined;
    let swapTimer: ReturnType<typeof setTimeout> | undefined;

    const scheduleRotation = () => {
      const waitBeforeFade = Math.max(
        0,
        AUTOPILOT_ROTATION_INTERVAL_MS - AUTOPILOT_FADE_DURATION_MS,
      );
      fadeTimer = setTimeout(() => {
        setIsFadingOut(true);
        swapTimer = setTimeout(() => {
          setRotation((prev) => ({
            seed: sessionSeed,
            step: prev.seed === sessionSeed ? prev.step + 1 : 1,
          }));
          setIsFadingOut(false);
          scheduleRotation();
        }, AUTOPILOT_FADE_DURATION_MS);
      }, waitBeforeFade);
    };

    scheduleRotation();

    return () => {
      if (fadeTimer !== undefined) {
        clearTimeout(fadeTimer);
      }
      if (swapTimer !== undefined) {
        clearTimeout(swapTimer);
      }
    };
  }, [prefersReducedMotion, sessionSeed]);

  const activeStep = rotation.seed === sessionSeed ? rotation.step : 0;
  const { text } = resolveAutopilotPhrase(language, sessionSeed, activeStep);
  const hiddenForTransition = !prefersReducedMotion && isFadingOut;

  return (
    <p
      data-slot="tucana-autopilot-phrase"
      data-phrase-locale={language}
      className={cn(
        "text-xs text-center tracking-normal text-muted-foreground transition-opacity duration-500",
        hiddenForTransition ? "opacity-0" : "opacity-100",
      )}
    >
      {text}
    </p>
  );
}
