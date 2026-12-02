import { ExternalLinkIcon, ShieldCheckIcon, ShieldIcon } from "lucide-react";
import { T, useGT } from "gt-react";
import { useEffect, useState } from "react";

import { readDesktopPrimaryBearerToken } from "../../environments/primary/desktopAuth";
import { resolvePrimaryEnvironmentHttpUrl } from "../../environments/primary/target";
import { cn } from "../../lib/utils";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export interface TucanaBudgetStatus {
  readonly currency: string;
  readonly todaySpendUsd: number;
  readonly dailyLimitUsd: number | null;
  readonly threadLimitUsd: number | null;
  readonly formattedDailySpend: string;
  readonly formattedDailyLimit: string | null;
  readonly formattedThreadLimit: string | null;
  readonly summary: string;
}

export interface TucanaStatusData {
  readonly system0: "active" | "dry-run";
  readonly budget: TucanaBudgetStatus | null;
  readonly labUrl: string;
}

const DEFAULT_TUCANA_LAB_URL = "http://127.0.0.1:3774";
const TUCANA_STATUS_POLL_INTERVAL_MS = 60_000;

function isTucanaBudgetStatus(value: unknown): value is TucanaBudgetStatus {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.currency === "string" &&
    typeof candidate.todaySpendUsd === "number" &&
    (candidate.dailyLimitUsd === null || typeof candidate.dailyLimitUsd === "number") &&
    (candidate.threadLimitUsd === null || typeof candidate.threadLimitUsd === "number") &&
    typeof candidate.formattedDailySpend === "string" &&
    (candidate.formattedDailyLimit === null ||
      typeof candidate.formattedDailyLimit === "string") &&
    (candidate.formattedThreadLimit === null ||
      typeof candidate.formattedThreadLimit === "string") &&
    typeof candidate.summary === "string"
  );
}

function parseTucanaStatus(value: unknown): TucanaStatusData | null {
  if (typeof value !== "object" || value === null) return null;
  const candidate = value as Record<string, unknown>;
  if (candidate.system0 !== "active" && candidate.system0 !== "dry-run") {
    return null;
  }
  const budget =
    candidate.budget === null
      ? null
      : isTucanaBudgetStatus(candidate.budget)
        ? candidate.budget
        : null;
  const labUrl =
    typeof candidate.labUrl === "string" && candidate.labUrl.length > 0
      ? candidate.labUrl
      : DEFAULT_TUCANA_LAB_URL;
  return {
    system0: candidate.system0,
    budget,
    labUrl,
  };
}

async function fetchTucanaStatus(signal: AbortSignal): Promise<TucanaStatusData | null> {
  const url = resolvePrimaryEnvironmentHttpUrl("/api/tucana/status");
  const isSameOrigin =
    typeof window !== "undefined" &&
    window.desktopBridge === undefined &&
    window.location.origin.startsWith("http") &&
    new URL(url).origin === window.location.origin;

  const headers: Record<string, string> = { Accept: "application/json" };
  if (!isSameOrigin) {
    const bearerToken = await readDesktopPrimaryBearerToken().catch(() => null);
    if (bearerToken) {
      headers.Authorization = `Bearer ${bearerToken}`;
    }
  }

  const response = await fetch(url, {
    method: "GET",
    headers,
    credentials: isSameOrigin ? "include" : "omit",
    signal,
  });
  if (!response.ok) {
    return null;
  }
  return parseTucanaStatus(await response.json());
}

export function TucanaStatusStrip() {
  const gt = useGT();
  const [status, setStatus] = useState<TucanaStatusData | null>(null);

  // oxlint-disable-next-line tucana/no-unreasoned-state-sync -- polls the lightweight read-only /api/tucana/status endpoint on mount and interval
  useEffect(() => {
    let cancelled = false;
    let activeController: AbortController | null = null;

    const load = () => {
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;
      void fetchTucanaStatus(controller.signal)
        .then((next) => {
          if (!cancelled && next !== null) {
            setStatus(next);
          }
        })
        .catch(() => {
          // Non-fatal: keep last known status or quiet fallback.
        });
    };

    load();
    const intervalId = window.setInterval(load, TUCANA_STATUS_POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      activeController?.abort();
      window.clearInterval(intervalId);
    };
  }, []);

  const isSystem0Active = status?.system0 === "active";
  const labUrl = status?.labUrl ?? DEFAULT_TUCANA_LAB_URL;
  const budgetSummary = status?.budget?.summary ?? null;

  const system0Tooltip = isSystem0Active
    ? gt("System 0 Guardian hook is active")
    : gt("System 0 Guardian is in dry-run mode");

  const budgetTooltip = status?.budget
    ? status.budget.formattedDailyLimit
      ? gt("Daily budget ({currency}): {spend} of {limit}", {
          currency: status.budget.currency,
          spend: status.budget.formattedDailySpend,
          limit: status.budget.formattedDailyLimit,
        })
      : gt("Daily spend ({currency}): {spend}", {
          currency: status.budget.currency,
          spend: status.budget.formattedDailySpend,
        })
    : gt("No local budget configured (~/.tucana-code/budget.json)");

  return (
    <div
      data-slot="tucana-status-strip"
      className="flex w-full flex-col gap-1 rounded-lg border border-sidebar-border/70 bg-sidebar-control-surface/70 px-2.5 py-1.5 text-2xs leading-4 text-sidebar-foreground/80"
    >
      <div className="flex items-center justify-between gap-2">
        <SharedTooltipTrigger
          render={
            <span
              data-system0-state={status?.system0 ?? "dry-run"}
              className="inline-flex shrink-0 items-center gap-1.5 font-medium text-sidebar-foreground"
            >
              {isSystem0Active ? (
                <ShieldCheckIcon className="size-3 shrink-0 text-success" />
              ) : (
                <ShieldIcon className="size-3 shrink-0 text-warning" />
              )}
              <span className="whitespace-nowrap">
                {/* oxlint-disable-next-line tucana/no-untranslated-copy -- product subsystem name */}
                {"System 0"}
              </span>
            </span>
          }
          label={system0Tooltip}
        />

        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-px text-3xs leading-tight font-medium whitespace-nowrap",
            isSystem0Active ? "bg-success/15 text-success" : "bg-warning/15 text-warning",
          )}
        >
          <span
            aria-hidden="true"
            className={cn("size-1 rounded-full", isSystem0Active ? "bg-success" : "bg-warning")}
          />
          {isSystem0Active ? <T>Active</T> : <T>Dry-run</T>}
        </span>
      </div>

      <div className="flex items-center justify-between gap-2 text-muted-foreground">
        <span className="shrink-0">
          <T>Budget</T>
        </span>
        <SharedTooltipTrigger
          render={
            <span
              data-slot="tucana-budget-summary"
              className={cn(
                "min-w-0 truncate tabular-nums",
                budgetSummary ? "font-medium text-sidebar-foreground/90" : "text-muted-foreground",
              )}
            >
              {budgetSummary ?? <T>Not configured</T>}
            </span>
          }
          label={budgetTooltip}
        />
      </div>

      <SharedTooltipTrigger
        render={
          <a
            href={labUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={gt("Open Tucana Lab ({url})", { url: labUrl })}
            className="flex items-center justify-between gap-2 rounded border-t border-sidebar-border/60 pt-1 text-muted-foreground transition-colors hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            {/* oxlint-disable-next-line tucana/no-untranslated-copy -- product name */}
            <span className="shrink-0 font-medium">{"Tucana Lab"}</span>
            <span className="inline-flex min-w-0 items-center gap-1 truncate tabular-nums">
              <span className="truncate">{"127.0.0.1:3774"}</span>
              <ExternalLinkIcon className="size-2.5 shrink-0" />
            </span>
          </a>
        }
        label={gt("Open Tucana Lab ({url})", { url: labUrl })}
      />
    </div>
  );
}
