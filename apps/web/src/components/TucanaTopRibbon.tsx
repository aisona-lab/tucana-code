import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { scopeProjectRef } from "@tucana/client-runtime/environment";
import { T, useGT } from "gt-react";
import {
  CheckIcon,
  ChevronDownIcon,
  ExternalLinkIcon,
  GitBranchIcon,
  LoaderCircleIcon,
  SettingsIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  ShieldIcon,
  WalletIcon,
} from "lucide-react";
import { useState, type FormEvent } from "react";

import { openCommandPalette } from "../commandPaletteBus";
import { useComposerDraftStore } from "../composerDraftStore";
import { useShownThreadRouteTarget } from "../hooks/useShownThreadRouteTarget";
import { cn } from "../lib/utils";
import { useProject, useProjects, useQuietThreadShell } from "../state/entities";
import { useEnvironmentQuery } from "../state/query";
import {
  budgetUtilizationRatio,
  DEFAULT_TUCANA_LAB_URL,
  deriveTucanaSecurityModeKey,
  TUCANA_SUPPORTED_CURRENCIES,
  useTucanaStatusPolling,
  useTucanaStatusStore,
  type LocalCurrency,
  type TucanaModeUpdateRequest,
  type TucanaSecurityModeKey,
} from "../state/tucanaStatusStore";
import { vcsEnvironment } from "../state/vcs";
import { ThemeSegmentedControl } from "./ThemeSegmentedControl";
import { TucanaControlTowerPopover } from "./TucanaControlTowerPopover";
import { TucanaLogo } from "./TucanaLogo";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "./ui/menu";
import { Popover, PopoverPopup, PopoverTrigger } from "./ui/popover";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { SidebarTrigger } from "./ui/sidebar";

export interface TucanaTopRibbonProps {
  readonly showSidebarToggle?: boolean;
  readonly projectNameOverride?: string | null;
  readonly branchNameOverride?: string | null;
}

function useActiveWorkspaceBreadcrumb(
  projectNameOverride?: string | null,
  branchNameOverride?: string | null,
): { projectName: string | null; branchName: string | null } {
  const { shownTarget } = useShownThreadRouteTarget();
  const projects = useProjects();
  const draftId = shownTarget?.kind === "draft" ? shownTarget.draftId : null;
  const draftSession = useComposerDraftStore((store) =>
    draftId ? store.getDraftSession(draftId) : null,
  );
  const serverThreadRef = shownTarget?.kind === "server" ? shownTarget.threadRef : null;
  const serverThreadShell = useQuietThreadShell(serverThreadRef);

  const activeProjectRef =
    serverThreadShell !== null
      ? scopeProjectRef(serverThreadShell.environmentId, serverThreadShell.projectId)
      : draftSession !== null
        ? scopeProjectRef(draftSession.environmentId, draftSession.projectId)
        : null;
  const activeProject = useProject(activeProjectRef);
  const fallbackProject =
    activeProject ?? projects.find((project) => project.archivedAt == null) ?? null;

  const gitCwd =
    serverThreadShell?.worktreePath ??
    draftSession?.worktreePath ??
    fallbackProject?.workspaceRoot ??
    null;
  const environmentId =
    serverThreadShell?.environmentId ??
    draftSession?.environmentId ??
    fallbackProject?.environmentId ??
    null;

  const branchQuery = useEnvironmentQuery(
    branchNameOverride === undefined && environmentId !== null && gitCwd !== null
      ? vcsEnvironment.branch({
          environmentId,
          input: { cwd: gitCwd },
        })
      : null,
  );

  const projectName =
    projectNameOverride !== undefined
      ? projectNameOverride
      : fallbackProject?.isScratch
        ? null
        : (fallbackProject?.title ?? null);

  const branchName =
    branchNameOverride !== undefined
      ? branchNameOverride
      : (serverThreadShell?.branch ??
        draftSession?.branch ??
        branchQuery.data?.refName ??
        null);

  return { projectName, branchName };
}

function parseLimitField(raw: string): { ok: true; value: number | null } | { ok: false } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: true, value: null };
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { ok: false };
  }
  return { ok: true, value: parsed };
}

function GuardianModeSelector() {
  const gt = useGT();
  const status = useTucanaStatusStore((state) => state.status);
  const savingMode = useTucanaStatusStore((state) => state.savingMode);
  const modeError = useTucanaStatusStore((state) => state.modeError);
  const updateMode = useTucanaStatusStore((state) => state.updateMode);

  const modeKey = deriveTucanaSecurityModeKey(status);

  const selectMode = (next: TucanaSecurityModeKey) => {
    const request: TucanaModeUpdateRequest =
      next === "dry-run"
        ? { system0: "dry-run" }
        : next === "strict"
          ? { system0: "active", profile: "strict" }
          : { system0: "active", profile: "balanced" };
    void updateMode(request);
  };

  const modeLabel =
    modeKey === "active"
      ? gt("System 0 · Active")
      : modeKey === "strict"
        ? gt("System 0 · Strict")
        : gt("System 0 · Dry-run");

  const dotClassName =
    modeKey === "active"
      ? "bg-success"
      : modeKey === "strict"
        ? "bg-info"
        : "bg-warning";

  return (
    <Menu>
      <SharedTooltipTrigger
        render={
          <MenuTrigger
            render={
              <button
                type="button"
                data-slot="tucana-mode-selector"
                data-system0-state={status?.system0 ?? "dry-run"}
                data-guardian-profile={status?.profile ?? "balanced"}
                data-mode-key={modeKey}
                disabled={savingMode}
                aria-label={gt("System 0 Guardian mode: {mode}", { mode: modeLabel })}
                className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:border-ring/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-60"
              />
            }
          />
        }
        label={
          modeError
            ? modeError
            : gt("Switch System 0 Guardian enforcement mode (Active, Strict, or Dry-run)")
        }
      >
        {savingMode ? (
          <LoaderCircleIcon className="size-3 shrink-0 animate-spin text-muted-foreground" />
        ) : (
          <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", dotClassName)} />
        )}
        <span className="whitespace-nowrap">{modeLabel}</span>
        <ChevronDownIcon className="size-3 shrink-0 text-muted-foreground" />
      </SharedTooltipTrigger>

      <MenuPopup align="center" side="bottom" sideOffset={6} className="w-64">
        <div className="px-2 py-1 text-2xs font-medium tracking-wide text-muted-foreground uppercase">
          <T>System 0 Guardian Mode</T>
        </div>
        <MenuRadioGroup
          value={modeKey}
          onValueChange={(value) => {
            if (value === "active" || value === "strict" || value === "dry-run") {
              selectMode(value);
            }
          }}
        >
          <MenuRadioItem value="active" data-mode-option="active">
            <div className="flex items-start gap-2.5 py-0.5">
              <ShieldCheckIcon className="mt-0.5 size-3.5 shrink-0 text-success" />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-foreground">
                  {gt("System 0 · Active")}
                </div>
                <div className="text-2xs text-muted-foreground">
                  {gt("Balanced enforcement with <1ms local checks")}
                </div>
              </div>
            </div>
          </MenuRadioItem>

          <MenuRadioItem value="strict" data-mode-option="strict">
            <div className="flex items-start gap-2.5 py-0.5">
              <ShieldAlertIcon className="mt-0.5 size-3.5 shrink-0 text-info" />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-foreground">{gt("Strict")}</div>
                <div className="text-2xs text-muted-foreground">
                  {gt("Tighter System 0 guardrails for sensitive repos")}
                </div>
              </div>
            </div>
          </MenuRadioItem>

          <MenuRadioItem value="dry-run" data-mode-option="dry-run">
            <div className="flex items-start gap-2.5 py-0.5">
              <ShieldIcon className="mt-0.5 size-3.5 shrink-0 text-warning" />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-foreground">{gt("Dry-run")}</div>
                <div className="text-2xs text-muted-foreground">
                  {gt("Record decision traces without blocking commands")}
                </div>
              </div>
            </div>
          </MenuRadioItem>
        </MenuRadioGroup>
        {modeError ? (
          <p
            role="alert"
            className="mx-1 mt-1 rounded-md bg-error-surface px-2 py-1 text-2xs text-error-foreground"
          >
            {modeError}
          </p>
        ) : null}
      </MenuPopup>
    </Menu>
  );
}

function BudgetPopoverControl() {
  const gt = useGT();
  const status = useTucanaStatusStore((state) => state.status);
  const savingBudget = useTucanaStatusStore((state) => state.savingBudget);
  const budgetError = useTucanaStatusStore((state) => state.budgetError);
  const open = useTucanaStatusStore((state) => state.budgetPopoverOpen);
  const setOpen = useTucanaStatusStore((state) => state.setBudgetPopoverOpen);
  const updateBudget = useTucanaStatusStore((state) => state.updateBudget);

  const budget = status?.budget ?? null;
  const [draftCurrency, setDraftCurrency] = useState<LocalCurrency | null>(null);
  const [draftDailyLimit, setDraftDailyLimit] = useState<string | null>(null);
  const [draftThreadLimit, setDraftThreadLimit] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const currency: LocalCurrency = draftCurrency ?? budget?.currency ?? "USD";
  const dailyLimitText =
    draftDailyLimit ??
    (budget?.dailyLimitUsd !== null && budget?.dailyLimitUsd !== undefined
      ? String(budget.dailyLimitUsd)
      : "");
  const threadLimitText =
    draftThreadLimit ??
    (budget?.threadLimitUsd !== null && budget?.threadLimitUsd !== undefined
      ? String(budget.threadLimitUsd)
      : "");

  const handleOpenChange = (nextOpen: boolean) => {
    setDraftCurrency(null);
    setDraftDailyLimit(null);
    setDraftThreadLimit(null);
    setValidationError(null);
    setSavedNotice(false);
    setOpen(nextOpen);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setValidationError(null);
    setSavedNotice(false);

    const parsedDaily = parseLimitField(dailyLimitText);
    if (!parsedDaily.ok) {
      setValidationError(gt("Limits must be 0 or greater."));
      return;
    }
    const parsedThread = parseLimitField(threadLimitText);
    if (!parsedThread.ok) {
      setValidationError(gt("Limits must be 0 or greater."));
      return;
    }

    const result = await updateBudget({
      currency,
      dailyLimitUsd: parsedDaily.value,
      threadLimitUsd: parsedThread.value,
    });
    if (result.ok) {
      setDraftCurrency(null);
      setDraftDailyLimit(null);
      setDraftThreadLimit(null);
      setSavedNotice(true);
    }
  };

  const ratio = budgetUtilizationRatio(budget);
  const barToneClass =
    ratio >= 0.9 ? "bg-destructive" : ratio >= 0.7 ? "bg-warning" : "bg-success";

  const triggerSummary = budget ? `${budget.currency} ${budget.summary}` : gt("Budget · Set limit");
  const activeError = validationError ?? budgetError;

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <SharedTooltipTrigger
        render={
          <PopoverTrigger
            render={
              <button
                type="button"
                data-slot="tucana-budget-trigger"
                data-budget-currency={budget?.currency ?? "USD"}
                aria-label={gt("Budget settings: {summary}", { summary: triggerSummary })}
                className="inline-flex h-7 cursor-pointer items-center gap-2 rounded-full border border-border bg-background px-2.5 text-xs font-medium text-foreground tabular-nums transition-colors hover:border-ring/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              />
            }
          />
        }
        label={gt("Configure currency and daily/thread spend limits")}
      >
        <WalletIcon className="size-3 shrink-0 text-muted-foreground" />
        <span data-slot="tucana-budget-summary" className="whitespace-nowrap tabular-nums">
          {triggerSummary}
        </span>
        <span
          aria-hidden="true"
          className="hidden h-1.5 w-10 overflow-hidden rounded-full bg-muted sm:inline-flex"
        >
          <span
            className={cn("h-full rounded-full transition-[width]", barToneClass)}
            style={{ width: `${Math.round(Math.max(ratio > 0 ? 8 : 0, ratio * 100))}%` }}
          />
        </span>
      </SharedTooltipTrigger>

      <PopoverPopup
        align="center"
        side="bottom"
        sideOffset={6}
        width="md"
        padding="default"
        data-slot="tucana-budget-popover"
      >
        <form onSubmit={(event) => void handleSubmit(event)} className="space-y-3.5">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                <T>Budget Guard</T>
              </h3>
              <p className="text-2xs text-muted-foreground">
                <T>Saved locally in ~/.tucana-code/budget.json</T>
              </p>
            </div>
            {budget ? (
              <span className="font-mono text-xs font-medium text-muted-foreground tabular-nums">
                {budget.formattedDailySpend}
              </span>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <span className="block text-2xs font-medium tracking-wide text-muted-foreground uppercase">
              <T>Display currency</T>
            </span>
            <div
              role="group"
              aria-label={gt("Display currency")}
              className="grid grid-cols-4 gap-1"
            >
              {TUCANA_SUPPORTED_CURRENCIES.map((code) => {
                const selected = currency === code;
                return (
                  <button
                    key={code}
                    type="button"
                    data-currency-option={code}
                    aria-pressed={selected}
                    onClick={() => {
                      setDraftCurrency(code);
                      setSavedNotice(false);
                    }}
                    className={cn(
                      "h-7 cursor-pointer rounded-md border px-2 font-mono text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                      selected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-foreground hover:border-ring",
                    )}
                  >
                    {code}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label
                htmlFor="tucana-daily-limit-usd"
                className="block text-2xs font-medium text-muted-foreground"
              >
                <T>Daily limit (USD)</T>
              </label>
              <Input
                id="tucana-daily-limit-usd"
                data-slot="tucana-daily-limit-input"
                nativeInput
                size="sm"
                type="number"
                min="0"
                step="0.5"
                inputMode="decimal"
                placeholder={gt("Unlimited")}
                value={dailyLimitText}
                onChange={(event) => {
                  setDraftDailyLimit(event.currentTarget.value);
                  setValidationError(null);
                  setSavedNotice(false);
                }}
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="tucana-thread-limit-usd"
                className="block text-2xs font-medium text-muted-foreground"
              >
                <T>Thread limit (USD)</T>
              </label>
              <Input
                id="tucana-thread-limit-usd"
                data-slot="tucana-thread-limit-input"
                nativeInput
                size="sm"
                type="number"
                min="0"
                step="0.5"
                inputMode="decimal"
                placeholder={gt("Unlimited")}
                value={threadLimitText}
                onChange={(event) => {
                  setDraftThreadLimit(event.currentTarget.value);
                  setValidationError(null);
                  setSavedNotice(false);
                }}
              />
            </div>
          </div>

          {activeError ? (
            <p
              role="alert"
              data-slot="tucana-budget-error"
              className="rounded-md border border-error/30 bg-error-surface px-2.5 py-1.5 text-xs text-error-foreground"
            >
              {activeError}
            </p>
          ) : null}

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="min-h-4 text-2xs text-success" role="status">
              {savedNotice ? (
                <span className="inline-flex items-center gap-1">
                  <CheckIcon className="size-3" />
                  <T>Saved</T>
                </span>
              ) : null}
            </span>
            <Button type="submit" size="xs" data-slot="tucana-budget-save" disabled={savingBudget}>
              {savingBudget ? gt("Saving...") : gt("Save budget")}
            </Button>
          </div>
        </form>
      </PopoverPopup>
    </Popover>
  );
}

export function TucanaTopRibbon({
  showSidebarToggle = false,
  projectNameOverride,
  branchNameOverride,
}: TucanaTopRibbonProps) {
  useTucanaStatusPolling();
  const gt = useGT();
  const navigate = useNavigate();
  const pathname = useLocation({ select: (location) => location.pathname });
  const isSettingsOpen = pathname.startsWith("/settings");

  const status = useTucanaStatusStore((state) => state.status);
  const labUrl = status?.labUrl ?? DEFAULT_TUCANA_LAB_URL;
  const labReachable = status?.labReachable ?? false;

  const { projectName, branchName } = useActiveWorkspaceBreadcrumb(
    projectNameOverride,
    branchNameOverride,
  );

  return (
    <header
      data-slot="tucana-top-ribbon"
      className="z-40 flex h-11 min-h-11 w-full shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-3 text-foreground select-none"
    >
      {/* Left: Brand + interactive project / branch breadcrumb */}
      <div className="flex min-w-0 items-center gap-2">
        {showSidebarToggle ? (
          <div className="flex shrink-0 items-center md:hidden">
            <SidebarTrigger
              variant="ghost"
              className="size-7!"
              aria-label={gt("Toggle session rail")}
            />
          </div>
        ) : null}

        <Link
          to="/"
          aria-label={gt("Tucana Code home")}
          className="inline-flex shrink-0 items-center gap-2 rounded-md py-1 text-sm font-semibold tracking-tight text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <TucanaLogo width={24} height={16} className="h-4 w-6 shrink-0" />
          <span className="whitespace-nowrap">
            {/* oxlint-disable-next-line tucana/no-untranslated-copy -- product wordmark */}
            {"Tucana Code"}
          </span>
        </Link>

        {projectName ? (
          <nav
            aria-label={gt("Workspace breadcrumb")}
            className="hidden min-w-0 items-center gap-1.5 border-l border-border pl-2.5 text-xs sm:flex"
          >
            <SharedTooltipTrigger
              render={
                <button
                  type="button"
                  data-slot="tucana-ribbon-project"
                  onClick={() => openCommandPalette({ open: "new-thread-in" })}
                  className="max-w-36 cursor-pointer truncate rounded-sm px-1 py-0.5 font-medium text-foreground transition-colors hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                />
              }
              label={projectName}
            >
              {projectName}
            </SharedTooltipTrigger>
            {branchName ? (
              <>
                <span aria-hidden="true" className="text-muted-foreground/60">
                  /
                </span>
                <SharedTooltipTrigger
                  render={
                    <span
                      data-slot="tucana-ribbon-branch"
                      className="inline-flex max-w-36 items-center gap-1 truncate rounded-sm bg-background px-1.5 py-0.5 font-mono text-2xs text-muted-foreground"
                    />
                  }
                  label={branchName}
                >
                  <GitBranchIcon className="size-3 shrink-0" />
                  <span className="truncate">{branchName}</span>
                </SharedTooltipTrigger>
              </>
            ) : null}
          </nav>
        ) : null}
      </div>

      <div className="flex min-w-0 items-center gap-1.5">
        <GuardianModeSelector />
        <BudgetPopoverControl />
        <TucanaControlTowerPopover />
      </div>

      {/* Right: Tucana Lab link + Theme Segmented Control + Settings */}
      <div className="flex shrink-0 items-center gap-1.5">
        <SharedTooltipTrigger
          render={
            <a
              href={labUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-slot="tucana-lab-link"
              aria-label={gt("Open Tucana Lab ({url})", { url: labUrl })}
              className="hidden h-7 items-center gap-1.5 rounded-full border border-border bg-background px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:border-ring/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset lg:inline-flex"
            />
          }
          label={
            labReachable
              ? gt("Tucana Lab online ({url})", { url: labUrl })
              : gt("Open Tucana Lab ({url})", { url: labUrl })
          }
        >
          {labReachable ? (
            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-success" />
          ) : null}
          <span className="whitespace-nowrap">
            {/* oxlint-disable-next-line tucana/no-untranslated-copy -- product name */}
            {"Tucana Lab"}
          </span>
          <ExternalLinkIcon className="size-3 shrink-0" />
        </SharedTooltipTrigger>

        <ThemeSegmentedControl size="compact" />

        <SharedTooltipTrigger
          render={
            <button
              type="button"
              data-slot="tucana-ribbon-settings"
              aria-label={gt("Settings")}
              aria-pressed={isSettingsOpen}
              onClick={() => {
                if (isSettingsOpen) {
                  void navigate({ to: "/" });
                } else {
                  void navigate({ to: "/settings" });
                }
              }}
              className={cn(
                "inline-flex size-7 cursor-pointer items-center justify-center rounded-full border border-border bg-background text-muted-foreground transition-colors hover:border-ring/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                isSettingsOpen && "border-primary bg-primary text-primary-foreground",
              )}
            />
          }
          label={gt("Settings")}
        >
          <SettingsIcon className="size-3.5" />
        </SharedTooltipTrigger>
      </div>
    </header>
  );
}
