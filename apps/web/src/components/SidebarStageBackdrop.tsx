import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentIdentificationMode } from "@tucana/contracts";

import { APP_STAGE_LABEL } from "../branding";
import { resolveServerBackedAppStageLabel } from "../branding.logic";
import { primaryServerConfigAtom } from "../state/server";

export type SidebarStageBackdropVariant = "nightly" | "dev";
export type EnvironmentIdentificationPillLabel = "Dev" | "Nightly";

/**
 * Tucana Code uses the clean Tucana Constellation mark + wordmark in the sidebar header
 * rather than the legacy blue spatial/blueprint banner.
 */
export function resolveSidebarStageBackdropVariant(
  _stageLabel: string,
  _mode: EnvironmentIdentificationMode = "artwork",
): SidebarStageBackdropVariant | null {
  return null;
}

export function resolveEnvironmentIdentificationPillLabel(
  stageLabel: string,
): EnvironmentIdentificationPillLabel | null {
  const normalized = stageLabel.trim().toLowerCase();
  // oxlint-disable-next-line tucana/no-untranslated-copy -- release channel names
  if (normalized === "dev") return "Dev";
  // oxlint-disable-next-line tucana/no-untranslated-copy -- release channel names
  if (normalized === "nightly") return "Nightly";
  return null;
}

export function useEnvironmentStageLabel(): string {
  const primaryServerVersion =
    useAtomValue(primaryServerConfigAtom)?.environment.serverVersion ?? null;

  return resolveServerBackedAppStageLabel({
    primaryServerVersion,
    fallbackStageLabel: APP_STAGE_LABEL,
  });
}

export function useSidebarStageBackdropVariant(
  mode: EnvironmentIdentificationMode,
): SidebarStageBackdropVariant | null {
  return resolveSidebarStageBackdropVariant(useEnvironmentStageLabel(), mode);
}

export function SidebarStageBackdrop(_props: { variant: SidebarStageBackdropVariant }) {
  return null;
}

export function StageBackdropButtonArt(_props: { variant: SidebarStageBackdropVariant }) {
  return null;
}
