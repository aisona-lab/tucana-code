export type AutopilotLocale = "es" | "en";

export const AUTOPILOT_ROTATION_INTERVAL_MS = 7500;
export const AUTOPILOT_FADE_DURATION_MS = 250;

export const AUTOPILOT_PHRASES: Record<AutopilotLocale, readonly string[]> = {
  es: [
    "Rumbo fijado. System 0 vigilando el perímetro.",
    "Suelta el volante. Tus límites están armados.",
    "¿Qué vamos a construir hoy en piloto automático?",
    "Cero ruido, límites claros. Listo para despegar.",
    "Tus agentes corren; tú mantienes el control.",
  ],
  en: [
    "Course locked. System 0 watching the perimeter.",
    "Let go of the wheel. Your hard limits are armed.",
    "What are we building on autopilot today?",
    "Zero noise, clear boundaries. Ready for takeoff.",
    "Your agents run; you stay in control.",
  ],
} as const;

export function hashAutopilotSeed(seed: string, length: number): number {
  if (length <= 0) {
    return 0;
  }
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % length;
}

export function resolveAutopilotPhrase(
  locale: AutopilotLocale,
  sessionSeed: string,
  step = 0,
): { readonly index: number; readonly text: string } {
  const phrases = AUTOPILOT_PHRASES[locale];
  const baseIndex = hashAutopilotSeed(sessionSeed, phrases.length);
  const normalizedStep = ((step % phrases.length) + phrases.length) % phrases.length;
  const index = (baseIndex + normalizedStep) % phrases.length;
  return {
    index,
    text: phrases[index] ?? phrases[0] ?? "",
  };
}
