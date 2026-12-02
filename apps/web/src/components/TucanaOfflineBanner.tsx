import { T, useGT } from "gt-react";
import { RefreshCwIcon, WifiOffIcon } from "lucide-react";
import { useSyncExternalStore } from "react";

import { environmentCatalog } from "../connection/catalog";
import { usePrimaryEnvironment } from "../state/environments";
import { useAtomCommand } from "../state/use-atom-command";
import { Button } from "./ui/button";

function subscribeBrowserOnline(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

function readBrowserOnline(): boolean {
  if (typeof navigator === "undefined") return true;
  return navigator.onLine !== false;
}

export interface TucanaOfflineBannerProps {
  /** Override offline state for isolated testing or static previews. */
  readonly forceOffline?: boolean;
  /** Override retry callback for testing. */
  readonly onRetry?: () => void;
}

export function TucanaOfflineBanner({ forceOffline, onRetry }: TucanaOfflineBannerProps = {}) {
  const gt = useGT();
  const browserOnline = useSyncExternalStore(
    subscribeBrowserOnline,
    readBrowserOnline,
    () => true,
  );
  const primaryEnvironment = usePrimaryEnvironment();
  const retryEnvironment = useAtomCommand(environmentCatalog.retryNow, { reportFailure: false });

  const phase = primaryEnvironment?.connection.phase ?? "connected";
  const engineDisconnected =
    primaryEnvironment !== null &&
    (phase === "reconnecting" || phase === "offline" || phase === "error");

  const isOffline = forceOffline === true || !browserOnline || engineDisconnected;

  if (!isOffline) {
    return null;
  }

  const isErrorPhase = phase === "error" && browserOnline && forceOffline !== true;

  const handleRetry = () => {
    if (onRetry) {
      onRetry();
      return;
    }
    if (primaryEnvironment) {
      void retryEnvironment(primaryEnvironment.environmentId);
      return;
    }
    window.location.reload();
  };

  return (
    <div
      role="status"
      aria-live="polite"
      data-slot="tucana-offline-banner"
      data-offline-reason={!browserOnline || forceOffline ? "network-offline" : phase}
      className="z-30 flex w-full shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-3.5 py-2 text-xs text-foreground"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          aria-hidden="true"
          className={
            isErrorPhase
              ? "inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-error-surface text-error-foreground"
              : "inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-warning-surface text-warning-foreground"
          }
        >
          <WifiOffIcon className="size-3" />
        </span>
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="font-medium text-foreground">
            {/* oxlint-disable-next-line tucana/no-em-dash-copy -- required Tucana disconnect message */}
            {gt("Tucana local engine disconnected — reconnecting...")}
          </span>
          <span className="text-muted-foreground">
            {!browserOnline || forceOffline
              ? gt("Network connection lost. Waiting for connectivity to resume.")
              : gt("Attempting to restore local WebSocket link.")}
          </span>
        </div>
      </div>

      <Button type="button" size="xs" variant="outline" onClick={handleRetry} className="shrink-0">
        <RefreshCwIcon className="size-3" />
        <T>Retry now</T>
      </Button>
    </div>
  );
}
