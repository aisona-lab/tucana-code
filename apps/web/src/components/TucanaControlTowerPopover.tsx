import { T, useGT } from "gt-react";
import { ActivityIcon, CheckIcon, RefreshCwIcon, XIcon } from "lucide-react";

import {
  useTucanaStatusStore,
  type TucanaControlTowerSnapshot,
  type TucanaFeedbackStatus,
} from "../state/tucanaStatusStore";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "./ui/popover";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";

function verdictBadgeVariant(
  verdict: string,
): "success" | "error" | "warning" | "info" | "secondary" {
  if (verdict === "allow" || verdict === "pass" || verdict === "hit" || verdict === "sandboxed") {
    return "success";
  }
  if (
    verdict === "block" ||
    verdict === "fail" ||
    verdict === "halt" ||
    verdict === "blocked" ||
    verdict === "blocked_system0"
  ) {
    return "error";
  }
  if (verdict === "escalate" || verdict === "reorient" || verdict === "skipped_missing_tool") {
    return "warning";
  }
  if (verdict === "compacted" || verdict === "dispatched") {
    return "info";
  }
  return "secondary";
}

function feedbackBadgeVariant(
  status: TucanaFeedbackStatus,
): "success" | "warning" | "info" {
  if (status === "approved") return "success";
  if (status === "overridden") return "warning";
  return "info";
}

function ControlTowerMetricsGrid({ telemetry }: { readonly telemetry: TucanaControlTowerSnapshot }) {
  const gt = useGT();
  const { promptCache, diffCompaction, loopBreaker, verifiers, router, system1, sandbox, feedback } =
    telemetry;

  return (
    <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
      <div className="rounded-md border border-border bg-background p-2">
        <div className="text-2xs font-medium text-muted-foreground">
          <T>Cache &amp; Compaction</T>
        </div>
        <div className="mt-0.5 font-semibold text-foreground">
          {promptCache.evaluations === 0 && diffCompaction.evaluations === 0 ? (
            <T>No traces yet</T>
          ) : (
            gt("{rate}% ({source})", {
              rate: String(Math.round(promptCache.hitRate * 100)),
              source: promptCache.source,
            })
          )}
        </div>
        <div className="text-2xs text-muted-foreground">
          {gt("{cached} cached · {saved} saved", {
            cached: String(promptCache.cachedTokensTotal),
            saved: String(diffCompaction.tokensSavedEstimate),
          })}
        </div>
      </div>

      <div className="rounded-md border border-border bg-background p-2">
        <div className="flex items-center gap-1 text-2xs font-medium text-muted-foreground">
          <span>
            {/* oxlint-disable-next-line tucana/no-untranslated-copy -- product subsystem name */}
            {"Noul"}
          </span>
          <span>
            <T>Loop Cuts</T>
          </span>
        </div>
        <div className="mt-0.5 font-semibold text-foreground">
          {loopBreaker.evaluations === 0 ? (
            <T>No traces yet</T>
          ) : (
            gt("{cuts} cuts", { cuts: String(loopBreaker.loopsCaught) })
          )}
        </div>
        <div className="text-2xs text-muted-foreground">
          {gt("{reorient} reorient · {halt} halt", {
            reorient: String(loopBreaker.reorientations),
            halt: String(loopBreaker.halts),
          })}
        </div>
      </div>

      <div className="rounded-md border border-border bg-background p-2">
        <div className="text-2xs font-medium text-muted-foreground">
          <T>Verifiers</T>
        </div>
        <div className="mt-0.5 font-semibold text-foreground">
          {verifiers.total === 0 ? (
            <T>No traces yet</T>
          ) : (
            `${verifiers.passed}P / ${verifiers.failed}F / ${verifiers.skippedMissingTool}S`
          )}
        </div>
        <div className="text-2xs text-muted-foreground">
          {gt("Blocked: {count}", { count: String(verifiers.blockedSystem0) })}
        </div>
      </div>

      <div className="rounded-md border border-border bg-background p-2">
        <div className="flex items-center gap-1 text-2xs font-medium text-muted-foreground">
          <span>
            {/* oxlint-disable-next-line tucana/no-untranslated-copy -- product subsystem name */}
            {"Choice"}
          </span>
          <span>
            <T>Router</T>
          </span>
        </div>
        <div className="mt-0.5 font-semibold text-foreground">
          {router.total === 0 ? (
            <T>No traces yet</T>
          ) : (
            `${router.local}L / ${router.economy}E / ${router.frontier}F`
          )}
        </div>
        <div className="text-2xs text-muted-foreground">
          {gt("Single {single} · Orch {orch}", {
            single: String(router.singleAgentCount),
            orch: String(router.orchestratorWorkerCount),
          })}
        </div>
      </div>

      <div className="rounded-md border border-border bg-background p-2">
        <div className="flex items-center gap-1 text-2xs font-medium text-muted-foreground">
          <span>
            {/* oxlint-disable-next-line tucana/no-untranslated-copy -- product subsystem name */}
            {"System 1"}
          </span>
          <span>
            <T>&amp; Sandbox</T>
          </span>
        </div>
        <div className="mt-0.5 font-semibold text-foreground">
          {system1.evaluations === 0 && sandbox.evaluations === 0 ? (
            <T>No traces yet</T>
          ) : (
            `${system1.evaluations} / ${sandbox.sandboxedRuns}`
          )}
        </div>
        <div className="text-2xs text-muted-foreground">
          {gt("Fail-safe {fs} · Blocked {sb}", {
            fs: String(system1.failSafeOverrides),
            sb: String(sandbox.blockedRuns),
          })}
        </div>
      </div>

      <div className="rounded-md border border-border bg-background p-2">
        <div className="text-2xs font-medium text-muted-foreground">
          <T>Feedback</T>
        </div>
        <div className="mt-0.5 font-semibold text-foreground">{feedback.total}</div>
        <div className="text-2xs text-muted-foreground">
          {gt("Approved {a} · Overridden {o}", {
            a: String(feedback.approved),
            o: String(feedback.overridden),
          })}
        </div>
      </div>
    </div>
  );
}

export function TucanaControlTowerPopover() {
  const gt = useGT();
  const status = useTucanaStatusStore((state) => state.status);
  const telemetry = useTucanaStatusStore((state) => state.telemetry);
  const loadingTelemetry = useTucanaStatusStore((state) => state.loadingTelemetry);
  const submittingFeedbackTraceId = useTucanaStatusStore(
    (state) => state.submittingFeedbackTraceId,
  );
  const telemetryError = useTucanaStatusStore((state) => state.telemetryError);
  const feedbackError = useTucanaStatusStore((state) => state.feedbackError);
  const open = useTucanaStatusStore((state) => state.controlTowerPopoverOpen);
  const setOpen = useTucanaStatusStore((state) => state.setControlTowerPopoverOpen);
  const refreshTelemetry = useTucanaStatusStore((state) => state.refreshTelemetry);
  const submitFeedback = useTucanaStatusStore((state) => state.submitFeedback);

  const traceCount = telemetry?.traces.total ?? status?.recentTraceCount ?? 0;
  const activeError = feedbackError ?? telemetryError;

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      void refreshTelemetry();
    }
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <SharedTooltipTrigger
        render={
          <PopoverTrigger
            render={
              <button
                type="button"
                data-slot="tucana-control-tower-trigger"
                data-trace-count={traceCount}
                aria-label={gt("Control Tower telemetry ({count} traces)", {
                  count: String(traceCount),
                })}
                className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-background px-2.5 text-xs font-medium text-foreground tabular-nums transition-colors hover:border-ring/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              />
            }
          />
        }
        label={gt("Inspect local Control Tower telemetry and record trace feedback")}
      >
        <ActivityIcon className="size-3 shrink-0 text-muted-foreground" />
        <span className="hidden whitespace-nowrap md:inline">
          <T>Control Tower</T>
        </span>
        <span
          data-slot="tucana-control-tower-count"
          className="rounded-full bg-muted px-1.5 py-px font-mono text-3xs text-muted-foreground"
        >
          {traceCount}
        </span>
      </SharedTooltipTrigger>

      <PopoverPopup
        align="center"
        side="bottom"
        sideOffset={6}
        width="lg"
        padding="default"
        data-slot="tucana-control-tower-popover"
      >
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                <T>Control Tower</T>
              </h3>
              <p className="text-2xs text-muted-foreground">
                <T>Observed local traces and separated feedback.jsonl</T>
              </p>
            </div>
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-slot="tucana-control-tower-refresh"
              disabled={loadingTelemetry}
              aria-label={gt("Refresh telemetry")}
              onClick={() => void refreshTelemetry()}
            >
              <RefreshCwIcon />
              <T>Refresh</T>
            </Button>
          </div>

          {activeError ? (
            <p
              role="alert"
              data-slot="tucana-control-tower-error"
              className="rounded-md border border-error/30 bg-error-surface px-2.5 py-1.5 text-xs text-error-foreground"
            >
              {activeError}
            </p>
          ) : null}

          {!telemetry ? (
            <p className="rounded-md border border-border bg-background px-2.5 py-2 text-xs text-muted-foreground">
              {loadingTelemetry ? <T>Loading local telemetry...</T> : <T>No traces yet</T>}
            </p>
          ) : (
            <>
              <ControlTowerMetricsGrid telemetry={telemetry} />

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-2xs font-medium tracking-wide text-muted-foreground uppercase">
                  <span>
                    <T>Recent Traces</T>
                  </span>
                  <span className="font-mono tabular-nums">{telemetry.traces.formattedTotalCost}</span>
                </div>

                {telemetry.recentTraces.length === 0 ? (
                  <p className="rounded-md border border-border bg-background px-2.5 py-2 text-xs text-muted-foreground">
                    <T>No traces yet</T>
                  </p>
                ) : (
                  <div className="max-h-48 space-y-1.5 overflow-y-auto pr-0.5">
                    {telemetry.recentTraces.slice(0, 8).map((trace) => {
                      const reviewedStatus = telemetry.feedbackByTraceId[trace.traceId];
                      const isSubmitting = submittingFeedbackTraceId === trace.traceId;
                      return (
                        <div
                          key={trace.traceId}
                          data-trace-id={trace.traceId}
                          className="space-y-1 rounded-md border border-border bg-background p-2 text-xs"
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="truncate font-mono text-2xs font-medium text-foreground">
                              {trace.schemaName}
                            </span>
                            <div className="flex shrink-0 items-center gap-1">
                              <Badge size="sm" variant={verdictBadgeVariant(trace.verdict)}>
                                {trace.verdict}
                              </Badge>
                              {reviewedStatus ? (
                                <Badge size="sm" variant={feedbackBadgeVariant(reviewedStatus)}>
                                  {reviewedStatus}
                                </Badge>
                              ) : null}
                            </div>
                          </div>
                          <div className="truncate font-mono text-2xs text-muted-foreground">
                            <code>{trace.summary}</code>
                          </div>
                          <div className="flex items-center justify-between gap-2 pt-0.5">
                            <span className="text-3xs text-muted-foreground tabular-nums">
                              {trace.engine}
                            </span>
                            <div className="flex shrink-0 items-center gap-1">
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                data-feedback-action="approve"
                                disabled={isSubmitting}
                                onClick={() =>
                                  void submitFeedback({
                                    traceId: trace.traceId,
                                    status: "approved",
                                  })
                                }
                              >
                                <CheckIcon />
                                <T>Approve</T>
                              </Button>
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                data-feedback-action="override"
                                disabled={isSubmitting}
                                onClick={() =>
                                  void submitFeedback({
                                    traceId: trace.traceId,
                                    status: "overridden",
                                  })
                                }
                              >
                                <XIcon />
                                <T>Override</T>
                              </Button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </PopoverPopup>
    </Popover>
  );
}
