import type {
  EditorId,
  EnvironmentId,
  ResolvedKeybindingsConfig,
  ScopedThreadRef,
} from "@tucana/contracts";
import { T, useGT } from "gt-react";
import {
  FileDiffIcon,
  GitBranchIcon,
  ShieldCheckIcon,
  SlidersHorizontalIcon,
  WalletIcon,
} from "lucide-react";

import type { DraftId } from "../../composerDraftStore";
import { cn } from "../../lib/utils";
import { useEnvironmentQuery } from "../../state/query";
import {
  budgetUtilizationRatio,
  deriveTucanaSecurityModeKey,
  useTucanaStatusStore,
  type TucanaModeUpdateRequest,
  type TucanaSecurityModeKey,
} from "../../state/tucanaStatusStore";
import { vcsEnvironment } from "../../state/vcs";
import GitActionsControl from "../GitActionsControl";
import { OpenInPicker } from "./OpenInPicker";

export interface SessionBriefingStripProps {
  readonly environmentId: EnvironmentId;
  readonly activeThreadRef: ScopedThreadRef;
  readonly draftId?: DraftId;
  readonly activeProjectName: string | undefined;
  readonly gitCwd: string | null;
  readonly isGitRepo: boolean;
  readonly branchName: string | null;
  readonly diffStats?: { readonly insertions: number; readonly deletions: number } | null;
  readonly workspaceMutationId: string | null;
  readonly keybindings: ResolvedKeybindingsConfig;
  readonly availableEditors: ReadonlyArray<EditorId>;
  readonly showOpenInPicker: boolean;
  readonly onOpenChanges?: (() => void) | undefined;
}

const BRIEFING_CARD_CLASS =
  "flex flex-col justify-between gap-2.5 rounded-xl border border-border bg-card px-3.5 py-3 text-left transition-colors";

export function SessionBriefingStrip({
  environmentId,
  activeThreadRef,
  draftId,
  activeProjectName,
  gitCwd,
  isGitRepo,
  branchName,
  diffStats,
  workspaceMutationId,
  keybindings,
  availableEditors,
  showOpenInPicker,
  onOpenChanges,
}: SessionBriefingStripProps) {
  const gt = useGT();
  const status = useTucanaStatusStore((state) => state.status);
  const savingMode = useTucanaStatusStore((state) => state.savingMode);
  const updateMode = useTucanaStatusStore((state) => state.updateMode);
  const setBudgetPopoverOpen = useTucanaStatusStore((state) => state.setBudgetPopoverOpen);

  const modeKey = deriveTucanaSecurityModeKey(status);
  const budget = status?.budget ?? null;
  const ratio = budgetUtilizationRatio(budget);
  const traceCount = status?.recentTraceCount ?? 0;

  const gitStatusQuery = useEnvironmentQuery(
    isGitRepo && gitCwd
      ? vcsEnvironment.status({
          environmentId,
          input: { cwd: gitCwd },
        })
      : null,
  );
  const resolvedBranchName = branchName ?? gitStatusQuery.data?.refName ?? null;
  const resolvedDiffStats =
    diffStats ??
    (gitStatusQuery.data?.isRepo
      ? {
          insertions: gitStatusQuery.data.workingTree.insertions,
          deletions: gitStatusQuery.data.workingTree.deletions,
        }
      : null);

  const hasDiff =
    resolvedDiffStats !== null &&
    (resolvedDiffStats.insertions > 0 || resolvedDiffStats.deletions > 0);

  const selectProfile = (next: TucanaSecurityModeKey) => {
    const request: TucanaModeUpdateRequest =
      next === "dry-run"
        ? { system0: "dry-run" }
        : next === "strict"
          ? { system0: "active", profile: "strict" }
          : { system0: "active", profile: "balanced" };
    void updateMode(request);
  };

  return (
    <section
      aria-label={gt("Session briefing")}
      data-slot="session-briefing-strip"
      className="pointer-events-auto mt-3.5 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-3"
    >
      {/* Card 1: Workspace & Git */}
      <div data-slot="briefing-card-workspace" className={BRIEFING_CARD_CLASS}>
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-2xs font-medium tracking-wide text-muted-foreground uppercase">
              <GitBranchIcon className="size-3 shrink-0" />
              <T>Workspace & Git</T>
            </span>
            {isGitRepo ? (
              <span className="font-mono text-2xs tabular-nums">
                {hasDiff && resolvedDiffStats ? (
                  <>
                    <span className="text-success">+{resolvedDiffStats.insertions}</span>{" "}
                    <span className="text-destructive">-{resolvedDiffStats.deletions}</span>
                  </>
                ) : (
                  <span className="text-muted-foreground">{gt("Clean")}</span>
                )}
              </span>
            ) : null}
          </div>

          <div className="truncate font-mono text-xs font-medium text-foreground">
            {resolvedBranchName ?? activeProjectName ?? gt("No repository")}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {showOpenInPicker && gitCwd ? (
            <OpenInPicker
              keybindings={keybindings}
              environmentId={environmentId}
              availableEditors={availableEditors}
              openInCwd={gitCwd}
              displayMode="toolbar"
              compact
            />
          ) : null}

          {isGitRepo && onOpenChanges ? (
            <button
              type="button"
              onClick={onOpenChanges}
              className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border border-border bg-background px-2 text-2xs font-medium text-foreground transition-colors hover:border-ring/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <FileDiffIcon className="size-3 text-muted-foreground" />
              <T>Changes</T>
            </button>
          ) : null}

          {isGitRepo && gitCwd && activeProjectName ? (
            <div className="inline-flex items-center [&_button]:h-6 [&_button]:text-2xs">
              <GitActionsControl
                compact
                showActions
                showChanges={false}
                gitCwd={gitCwd}
                name={activeProjectName}
                workspaceMutationId={workspaceMutationId}
                activeThreadRef={activeThreadRef}
                {...(draftId ? { draftId } : {})}
              />
            </div>
          ) : null}
        </div>
      </div>

      {/* Card 2: System 0 Gate */}
      <div data-slot="briefing-card-system0" className={BRIEFING_CARD_CLASS}>
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-2xs font-medium tracking-wide text-muted-foreground uppercase">
              <ShieldCheckIcon className="size-3 shrink-0" />
              {/* oxlint-disable-next-line tucana/no-untranslated-copy -- product subsystem name */}
              {"System 0 Gate"}
            </span>
            <span className="rounded-full bg-background px-1.5 py-0.5 font-mono text-3xs font-medium tabular-nums text-muted-foreground">
              {gt("<1ms")}
            </span>
          </div>

          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-foreground">
              {modeKey === "active"
                ? gt("Active · Balanced")
                : modeKey === "strict"
                  ? gt("Active · Strict")
                  : gt("Dry-run")}
            </span>
            <span className="font-mono text-2xs tabular-nums text-muted-foreground">
              {gt("{count} traces", { count: traceCount })}
            </span>
          </div>
        </div>

        <div
          role="group"
          aria-label={gt("Quick System 0 profile switch")}
          className="grid grid-cols-3 gap-1"
        >
          {(
            [
              { key: "active", label: gt("Balanced") },
              { key: "strict", label: gt("Strict") },
              { key: "dry-run", label: gt("Dry-run") },
            ] as const
          ).map((option) => {
            const selected = modeKey === option.key;
            return (
              <button
                key={option.key}
                type="button"
                disabled={savingMode}
                aria-pressed={selected}
                data-briefing-mode={option.key}
                onClick={() => selectProfile(option.key)}
                className={cn(
                  "h-6 cursor-pointer rounded-md border px-1.5 text-2xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-50",
                  selected
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Card 3: Budget Guard */}
      <div data-slot="briefing-card-budget" className={BRIEFING_CARD_CLASS}>
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-2xs font-medium tracking-wide text-muted-foreground uppercase">
              <WalletIcon className="size-3 shrink-0" />
              <T>Budget Guard</T>
            </span>
            <span className="font-mono text-2xs font-medium tabular-nums text-muted-foreground">
              {budget?.currency ?? "USD"}
            </span>
          </div>

          <div className="truncate font-mono text-xs font-medium tabular-nums text-foreground">
            {budget ? budget.summary : gt("No limit configured")}
          </div>

          <div aria-hidden="true" className="h-1 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={cn(
                "h-full rounded-full transition-[width]",
                ratio >= 0.9 ? "bg-destructive" : ratio >= 0.7 ? "bg-warning" : "bg-success",
              )}
              style={{ width: `${Math.round(Math.max(ratio > 0 ? 6 : 0, ratio * 100))}%` }}
            />
          </div>
        </div>

        <button
          type="button"
          data-slot="briefing-edit-budget"
          onClick={() => setBudgetPopoverOpen(true)}
          className="inline-flex h-6 w-fit cursor-pointer items-center gap-1.5 rounded-md border border-border bg-background px-2 text-2xs font-medium text-foreground transition-colors hover:border-ring/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <SlidersHorizontalIcon className="size-3 text-muted-foreground" />
          <T>Edit budget & currency</T>
        </button>
      </div>
    </section>
  );
}
