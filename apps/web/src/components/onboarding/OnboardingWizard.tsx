import { useAtomValue } from "@effect/atom-react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import type { ServerProvider } from "@tucana/contracts";
import {
  CheckCircle2Icon,
  CheckIcon,
  CopyIcon,
  CpuIcon,
  EyeIcon,
  EyeOffIcon,
  KeyRoundIcon,
  RocketIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  ShieldIcon,
  TerminalIcon,
  WalletIcon,
} from "lucide-react";
import { useRef, useState } from "react";

import { cn } from "../../lib/utils";
import { primaryServerProvidersAtom } from "../../state/server";
import {
  useTucanaOnboardingStore,
  type ApiKeyProvider,
  type LocalModelRuntime,
  type OnboardingLanguage,
} from "../../state/tucanaOnboardingStore";
import {
  deriveTucanaSecurityModeKey,
  useTucanaStatusStore,
  type TucanaModeUpdateRequest,
  type TucanaSecurityModeKey,
} from "../../state/tucanaStatusStore";
import { ThemeSegmentedControl } from "../ThemeSegmentedControl";
import { TucanaLogo } from "../TucanaLogo";
import {
  CLI_INSTALL_COMMAND,
  DEFAULT_WIZARD_CAP_USD,
  LMSTUDIO_CONNECT_COMMAND,
  LOCAL_RUNTIME_DEFAULT_ENDPOINTS,
  OLLAMA_PULL_COMMAND,
  ONBOARDING_COPY,
  WIZARD_CURRENCIES,
  WIZARD_CURRENCY_META,
  WIZARD_USD_PRESETS,
  formatWizardDualPreview,
  formatWizardLocalAmount,
  formatWizardUsdAmount,
  resolveWizardCurrency,
  type WizardCurrency,
} from "./onboardingCopy";

const WIZARD_STEPS = [1, 2, 3, 4] as const;
const API_KEY_PROVIDERS: readonly ApiKeyProvider[] = [
  "anthropic",
  "openai",
  "gemini",
  "openrouter",
];
const LOCAL_RUNTIMES: readonly LocalModelRuntime[] = ["ollama", "lmstudio"];
const SYSTEM0_MODES: readonly TucanaSecurityModeKey[] = ["dry-run", "active", "strict"];
const CLI_DRIVERS = ["claudeAgent", "codex", "opencode", "gemini"] as const;
type CliDriver = (typeof CLI_DRIVERS)[number];

type CliDetectionStatus = "ready" | "auth" | "disabled" | "missing";

function resolveCliDetectionStatus(
  providers: ReadonlyArray<ServerProvider>,
  driver: CliDriver,
): CliDetectionStatus {
  const matches = providers.filter((provider) => provider.driver === driver);
  if (matches.length === 0) {
    return "missing";
  }
  const authMatch = matches.find(
    (provider) =>
      provider.enabled && provider.installed && provider.auth.status === "unauthenticated",
  );
  if (authMatch) {
    return "auth";
  }
  const readyMatch = matches.find(
    (provider) =>
      provider.enabled &&
      provider.installed &&
      provider.auth.status !== "unauthenticated" &&
      (provider.status === "ready" || provider.auth.status === "authenticated"),
  );
  if (readyMatch) {
    return "ready";
  }
  const installedMatch = matches.find((provider) => provider.installed);
  if (installedMatch && !installedMatch.enabled) {
    return "disabled";
  }
  return "missing";
}

function toModeUpdateRequest(modeKey: TucanaSecurityModeKey): TucanaModeUpdateRequest {
  if (modeKey === "dry-run") {
    return { system0: "dry-run" };
  }
  if (modeKey === "strict") {
    return { system0: "active", profile: "strict" };
  }
  return { system0: "active", profile: "balanced" };
}

export function OnboardingWizard() {
  const open = useTucanaOnboardingStore((s) => s.open);
  const step = useTucanaOnboardingStore((s) => s.step);
  const language = useTucanaOnboardingStore((s) => s.language);
  const agentPrefs = useTucanaOnboardingStore((s) => s.agentPrefs);
  const setStep = useTucanaOnboardingStore((s) => s.setStep);
  const setLanguage = useTucanaOnboardingStore((s) => s.setLanguage);
  const setAgentPrefs = useTucanaOnboardingStore((s) => s.setAgentPrefs);
  const completeWizard = useTucanaOnboardingStore((s) => s.completeWizard);

  const status = useTucanaStatusStore((s) => s.status);
  const statusError = useTucanaStatusStore((s) => s.error);
  const savingBudget = useTucanaStatusStore((s) => s.savingBudget);
  const savingMode = useTucanaStatusStore((s) => s.savingMode);
  const updateBudget = useTucanaStatusStore((s) => s.updateBudget);
  const updateMode = useTucanaStatusStore((s) => s.updateMode);

  const providers = useAtomValue(primaryServerProvidersAtom);
  const pathname = useLocation({ select: (location) => location.pathname });
  const navigate = useNavigate();

  const [currencyOverride, setCurrencyOverride] = useState<WizardCurrency | null>(null);
  const [capInputOverride, setCapInputOverride] = useState<string | null>(null);
  const [capError, setCapError] = useState<string | null>(null);
  const [modeOverride, setModeOverride] = useState<TucanaSecurityModeKey | null>(null);
  const [showApiKey, setShowApiKey] = useState(false);
  const [copiedId, setCopiedId] = useState<"cli" | "ollama" | null>(null);
  const [launching, setLaunching] = useState(false);
  const [exiting, setExiting] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  if (!open && !exiting) {
    return null;
  }

  const copy = ONBOARDING_COPY[language];

  const selectedCurrency: WizardCurrency =
    currencyOverride ?? resolveWizardCurrency(status?.budget?.currency);
  const defaultCapUsd =
    status?.budget?.dailyLimitUsd ?? status?.budget?.threadLimitUsd ?? DEFAULT_WIZARD_CAP_USD;
  const capInputValue = capInputOverride ?? String(defaultCapUsd);
  const parsedCapUsd = Number(capInputValue.trim());
  const isCapValid =
    capInputValue.trim().length > 0 && Number.isFinite(parsedCapUsd) && parsedCapUsd >= 0;
  const effectiveCapUsd = isCapValid ? parsedCapUsd : defaultCapUsd;

  const selectedModeKey: TucanaSecurityModeKey =
    modeOverride ?? deriveTucanaSecurityModeKey(status);

  const cliStatuses = CLI_DRIVERS.map((driver) => ({
    driver,
    label: copy.step2.cli.providers[driver],
    state: resolveCliDetectionStatus(providers, driver),
  }));
  const hasReadyCli = cliStatuses.some((item) => item.state === "ready");

  const handleCopyCommand = (id: "cli" | "ollama", command: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(command).catch(() => undefined);
    }
    setCopiedId(id);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedId(null);
      copyTimerRef.current = null;
    }, 1800);
  };

  const handleSelectLanguage = (nextLang: OnboardingLanguage) => {
    setLanguage(nextLang);
    if (capError !== null) {
      setCapError(ONBOARDING_COPY[nextLang].step1.invalidCapError);
    }
  };

  const handleSelectSystem0 = (nextMode: TucanaSecurityModeKey) => {
    setModeOverride(nextMode);
    void updateMode(toModeUpdateRequest(nextMode));
  };

  const handleSelectLocalRuntime = (runtime: LocalModelRuntime) => {
    const previousDefault = LOCAL_RUNTIME_DEFAULT_ENDPOINTS[agentPrefs.localRuntime];
    const nextDefault = LOCAL_RUNTIME_DEFAULT_ENDPOINTS[runtime];
    const shouldReplaceEndpoint =
      agentPrefs.localEndpoint.trim().length === 0 ||
      agentPrefs.localEndpoint.trim() === previousDefault;
    setAgentPrefs({
      mode: "local",
      localRuntime: runtime,
      ...(shouldReplaceEndpoint ? { localEndpoint: nextDefault } : {}),
    });
  };

  const handleBack = () => {
    if (step > 1 && !launching) {
      setStep((step - 1) as 1 | 2 | 3 | 4);
    }
  };

  const handleContinue = () => {
    if (launching) return;
    if (step === 1) {
      if (!isCapValid) {
        setCapError(copy.step1.invalidCapError);
        return;
      }
      setCapError(null);
      void updateBudget({
        currency: selectedCurrency,
        threadLimitUsd: parsedCapUsd,
        dailyLimitUsd: parsedCapUsd,
      });
      setStep(2);
      return;
    }
    if (step < 4) {
      setStep((step + 1) as 1 | 2 | 3 | 4);
    }
  };

  const handleLaunch = async () => {
    if (launching) return;
    setLaunching(true);
    await Promise.allSettled([
      updateBudget({
        currency: selectedCurrency,
        threadLimitUsd: effectiveCapUsd,
        dailyLimitUsd: effectiveCapUsd,
      }),
      updateMode(toModeUpdateRequest(selectedModeKey)),
    ]);

    setExiting(true);
    window.setTimeout(() => {
      completeWizard();
      setExiting(false);
      setLaunching(false);
      if (pathname.startsWith("/settings") || pathname.startsWith("/welcome")) {
        void navigate({ to: "/" });
      }
    }, 200);
  };

  const agentSummaryLabel =
    agentPrefs.mode === "api-key"
      ? `${copy.step4.modeLabels["api-key"]} (${copy.step2.apiKey.providers[agentPrefs.apiProvider]})`
      : agentPrefs.mode === "local"
        ? `${copy.step4.modeLabels.local} (${copy.step2.local.runtimes[agentPrefs.localRuntime]})`
        : copy.step4.modeLabels.cli;

  const formattedCapLocal = formatWizardLocalAmount(effectiveCapUsd, selectedCurrency);
  const budgetSummaryLabel = copy.step4.budgetSummaryTemplate(formattedCapLocal, selectedCurrency);
  const engineConnected = status !== null && statusError === null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={copy.wizardAriaLabel}
      data-slot="tucana-onboarding-wizard"
      data-wizard-step={step}
      data-wizard-language={language}
      data-wizard-exiting={exiting ? "true" : "false"}
      className={cn(
        "scrollbar-gutter-both fixed inset-0 z-50 flex flex-col overflow-y-auto transition-all duration-200",
        exiting ? "scale-95 opacity-0" : "scale-100 opacity-100",
      )}
      style={{
        backgroundColor: "var(--bg-canvas)",
        color: "var(--text-primary)",
      }}
    >
      {/* Header Bar */}
      <header
        data-slot="onboarding-header"
        className="sticky top-0 z-10 flex w-full shrink-0 items-center justify-between gap-4 border-b px-4 py-3 backdrop-blur-sm sm:px-8"
        style={{
          backgroundColor: "var(--bg-canvas)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <div className="flex items-center gap-2.5">
          <TucanaLogo width={28} height={18} className="shrink-0" />
          <span className="text-sm font-semibold tracking-tight">{copy.brandName}</span>
        </div>

        <nav aria-label={copy.stepCounterPrefix} className="hidden items-center gap-1.5 sm:flex">
          {WIZARD_STEPS.map((stepNum, idx) => {
            const isCurrent = step === stepNum;
            const isCompleted = step > stepNum;
            const stepMeta = copy.steps[stepNum];
            return (
              <div key={stepNum} className="flex items-center gap-1.5">
                {idx > 0 ? (
                  <span
                    aria-hidden="true"
                    className="h-px w-4"
                    style={{
                      backgroundColor: isCompleted ? "var(--status-safe)" : "var(--border-subtle)",
                    }}
                  />
                ) : null}
                <button
                  type="button"
                  data-wizard-step-nav={stepNum}
                  disabled={!isCompleted}
                  aria-current={isCurrent ? "step" : undefined}
                  onClick={() => {
                    if (isCompleted && !launching) {
                      setStep(stepNum);
                    }
                  }}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                    isCompleted ? "cursor-pointer" : "cursor-default",
                  )}
                  style={{
                    backgroundColor: isCurrent
                      ? "var(--accent-constellation)"
                      : isCompleted
                        ? "var(--status-safe-bg)"
                        : "var(--bg-surface)",
                    color: isCurrent
                      ? "var(--text-on-accent)"
                      : isCompleted
                        ? "var(--status-safe)"
                        : "var(--text-secondary)",
                    borderColor: isCurrent
                      ? "var(--accent-constellation)"
                      : isCompleted
                        ? "var(--status-safe-border)"
                        : "var(--border-subtle)",
                  }}
                >
                  <span className="font-mono text-2xs tabular-nums">
                    {isCompleted ? "✓" : stepMeta.code}
                  </span>
                  <span>{stepMeta.shortLabel}</span>
                </button>
              </div>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <span
            className="font-mono text-xs tabular-nums sm:hidden"
            style={{ color: "var(--text-secondary)" }}
          >
            {copy.steps[step].code} / 04
          </span>
          <ThemeSegmentedControl size="compact" />
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-4 py-8 sm:px-8 sm:py-10">
        {step === 1 ? (
          <section data-wizard-panel="1" className="space-y-6">
            <div className="space-y-2">
              <div
                className="font-mono text-xs font-medium tracking-wider uppercase"
                style={{ color: "var(--text-secondary)" }}
              >
                {copy.step1.eyebrow}
              </div>
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                {copy.step1.title}
              </h1>
              <p className="text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                {copy.step1.subtitle}
              </p>
            </div>

            {/* Language Segmented Control */}
            <div
              className="rounded-2xl border p-4 sm:p-5"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-sm font-medium">{copy.step1.languageLabel}</span>
                <div
                  role="group"
                  aria-label={copy.step1.languageLabel}
                  data-slot="onboarding-language-toggle"
                  className="inline-flex rounded-full border p-1"
                  style={{
                    backgroundColor: "var(--bg-canvas)",
                    borderColor: "var(--border-subtle)",
                  }}
                >
                  {(
                    [
                      { code: "es", label: copy.step1.languageEs },
                      { code: "en", label: copy.step1.languageEn },
                    ] as const
                  ).map((option) => {
                    const active = language === option.code;
                    return (
                      <button
                        key={option.code}
                        type="button"
                        data-language-option={option.code}
                        aria-pressed={active}
                        onClick={() => handleSelectLanguage(option.code)}
                        className="cursor-pointer rounded-full px-4 py-1.5 text-xs font-semibold transition-colors"
                        style={{
                          backgroundColor: active ? "var(--accent-constellation)" : "transparent",
                          color: active ? "var(--text-on-accent)" : "var(--text-secondary)",
                        }}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Currency Pill Grid */}
            <div
              className="space-y-3 rounded-2xl border p-4 sm:p-5"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <div className="space-y-1">
                <div className="text-sm font-medium">{copy.step1.currencyLabel}</div>
                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                  {copy.step1.currencyHint}
                </p>
              </div>
              <div
                role="group"
                aria-label={copy.step1.currencyLabel}
                className="grid grid-cols-2 gap-2 sm:grid-cols-3"
              >
                {WIZARD_CURRENCIES.map((code) => {
                  const meta = WIZARD_CURRENCY_META[code];
                  const active = selectedCurrency === code;
                  return (
                    <button
                      key={code}
                      type="button"
                      data-wizard-currency={code}
                      aria-pressed={active}
                      onClick={() => setCurrencyOverride(code)}
                      className="flex cursor-pointer items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition-colors"
                      style={{
                        backgroundColor: active
                          ? "var(--accent-constellation)"
                          : "var(--bg-canvas)",
                        color: active ? "var(--text-on-accent)" : "var(--text-primary)",
                        borderColor: active
                          ? "var(--accent-constellation)"
                          : "var(--border-subtle)",
                      }}
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-sm font-semibold">{meta.code}</div>
                        <div
                          className="truncate text-2xs"
                          style={{
                            color: active ? "var(--text-on-accent)" : "var(--text-secondary)",
                            opacity: active ? 0.85 : 1,
                          }}
                        >
                          {meta.name[language]}
                        </div>
                      </div>
                      <span className="font-mono text-xs font-medium">{meta.symbol}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Budget Cap Presets + Custom USD Input */}
            <div
              className="space-y-4 rounded-2xl border p-4 sm:p-5"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <div className="flex items-center gap-2">
                <WalletIcon className="size-4 shrink-0" style={{ color: "var(--accent-star)" }} />
                <span className="text-sm font-medium">{copy.step1.budgetLabel}</span>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  {copy.step1.presetsLabel}
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {WIZARD_USD_PRESETS.map((preset) => {
                    const active = isCapValid && parsedCapUsd === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        data-budget-preset={preset}
                        aria-pressed={active}
                        onClick={() => {
                          setCapInputOverride(String(preset));
                          setCapError(null);
                        }}
                        className="flex cursor-pointer flex-col items-start rounded-xl border px-3.5 py-2.5 transition-colors"
                        style={{
                          backgroundColor: active
                            ? "var(--accent-constellation)"
                            : "var(--bg-canvas)",
                          color: active ? "var(--text-on-accent)" : "var(--text-primary)",
                          borderColor: active
                            ? "var(--accent-constellation)"
                            : "var(--border-subtle)",
                        }}
                      >
                        <span className="font-mono text-sm font-semibold tabular-nums">
                          {formatWizardUsdAmount(preset)}
                        </span>
                        <span
                          className="font-mono text-2xs tabular-nums"
                          style={{
                            color: active ? "var(--text-on-accent)" : "var(--text-secondary)",
                            opacity: active ? 0.85 : 1,
                          }}
                        >
                          {formatWizardDualPreview(preset, selectedCurrency)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1 space-y-1.5">
                  <label
                    htmlFor="tucana-wizard-cap-usd"
                    className="block text-xs font-medium"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {copy.step1.customUsdLabel}
                  </label>
                  <div className="relative flex items-center">
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3 font-mono text-sm"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      $
                    </span>
                    <input
                      id="tucana-wizard-cap-usd"
                      data-slot="wizard-cap-input"
                      type="number"
                      min="0"
                      step="0.5"
                      inputMode="decimal"
                      value={capInputValue}
                      onChange={(event) => {
                        setCapInputOverride(event.currentTarget.value);
                        setCapError(null);
                      }}
                      className="h-10 w-full rounded-xl border pr-14 pl-7 font-mono text-sm font-medium tabular-nums outline-none"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        color: "var(--text-primary)",
                        borderColor: capError ? "var(--status-block)" : "var(--border-subtle)",
                      }}
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute right-3 font-mono text-xs"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {copy.step1.usdInputSuffix}
                    </span>
                  </div>
                </div>

                <div
                  data-slot="wizard-local-preview"
                  className="flex h-10 items-center gap-2 rounded-xl border px-3.5"
                  style={{
                    backgroundColor: "var(--status-safe-bg)",
                    borderColor: "var(--status-safe-border)",
                    color: "var(--status-safe)",
                  }}
                >
                  <span className="text-xs font-medium">{copy.step1.localPreviewLabel}</span>
                  <span className="font-mono text-sm font-semibold tabular-nums">
                    {formatWizardDualPreview(effectiveCapUsd, selectedCurrency)}
                  </span>
                </div>
              </div>

              {capError ? (
                <p
                  role="alert"
                  className="text-xs font-medium"
                  style={{ color: "var(--status-block)" }}
                >
                  {capError}
                </p>
              ) : null}

              <p className="text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                {copy.step1.killSwitchNotice}
              </p>
            </div>
          </section>
        ) : null}

        {step === 2 ? (
          <section data-wizard-panel="2" className="space-y-5">
            <div className="space-y-2">
              <div
                className="font-mono text-xs font-medium tracking-wider uppercase"
                style={{ color: "var(--text-secondary)" }}
              >
                {copy.step2.eyebrow}
              </div>
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                {copy.step2.title}
              </h1>
              <p className="text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                {copy.step2.subtitle}
              </p>
            </div>

            <div className="space-y-3">
              {/* Card 1: Existing Subscription / CLI */}
              <div
                data-agent-mode="cli"
                className="rounded-2xl border transition-colors"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor:
                    agentPrefs.mode === "cli"
                      ? "var(--accent-constellation)"
                      : "var(--border-subtle)",
                  boxShadow: agentPrefs.mode === "cli" ? "var(--shadow-elevated)" : "none",
                }}
              >
                <button
                  type="button"
                  data-select-agent-mode="cli"
                  aria-pressed={agentPrefs.mode === "cli"}
                  onClick={() => setAgentPrefs({ mode: "cli" })}
                  className="flex w-full cursor-pointer items-start justify-between gap-4 p-4 text-left sm:p-5"
                >
                  <div className="flex items-start gap-3">
                    <div
                      className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl border"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      <TerminalIcon className="size-4" />
                    </div>
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold">{copy.step2.cli.title}</span>
                        <span
                          className="rounded-full border px-2 py-0.5 text-2xs font-medium"
                          style={{
                            backgroundColor: "var(--status-safe-bg)",
                            borderColor: "var(--status-safe-border)",
                            color: "var(--status-safe)",
                          }}
                        >
                          {copy.step2.recommendedBadge}
                        </span>
                      </div>
                      <p
                        className="text-xs leading-relaxed"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {copy.step2.cli.description}
                      </p>
                    </div>
                  </div>
                  <span
                    className="mt-1 flex size-5 shrink-0 items-center justify-center rounded-full border"
                    style={{
                      backgroundColor:
                        agentPrefs.mode === "cli" ? "var(--accent-constellation)" : "transparent",
                      borderColor:
                        agentPrefs.mode === "cli"
                          ? "var(--accent-constellation)"
                          : "var(--border-subtle)",
                      color: "var(--text-on-accent)",
                    }}
                  >
                    {agentPrefs.mode === "cli" ? <CheckIcon className="size-3" /> : null}
                  </span>
                </button>

                <div
                  className="space-y-3 border-t px-4 py-3.5 sm:px-5"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {cliStatuses.map((item) => {
                      const statusLabel =
                        item.state === "ready"
                          ? copy.step2.cli.statusReady
                          : item.state === "auth"
                            ? copy.step2.cli.statusAuthRequired
                            : item.state === "disabled"
                              ? copy.step2.cli.statusDisabled
                              : copy.step2.cli.statusNotDetected;
                      const isReady = item.state === "ready";
                      const isAuth = item.state === "auth";
                      return (
                        <div
                          key={item.driver}
                          data-cli-provider={item.driver}
                          data-cli-status={item.state}
                          className="flex items-center justify-between rounded-xl border px-3 py-2"
                          style={{
                            backgroundColor: "var(--bg-canvas)",
                            borderColor: isReady
                              ? "var(--status-safe-border)"
                              : "var(--border-subtle)",
                          }}
                        >
                          <span className="text-xs font-medium">{item.label}</span>
                          <span
                            className="inline-flex items-center gap-1.5 font-mono text-2xs font-medium"
                            style={{
                              color: isReady
                                ? "var(--status-safe)"
                                : isAuth
                                  ? "var(--status-uncertain)"
                                  : "var(--text-secondary)",
                            }}
                          >
                            <span
                              aria-hidden="true"
                              className="size-1.5 rounded-full"
                              style={{
                                backgroundColor: isReady
                                  ? "var(--status-safe)"
                                  : isAuth
                                    ? "var(--status-uncertain)"
                                    : "var(--text-secondary)",
                              }}
                            />
                            {statusLabel}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {!hasReadyCli ? (
                    <div
                      data-slot="cli-install-helper"
                      className="space-y-2 rounded-xl border p-3"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      <div className="text-xs font-medium">{copy.step2.cli.noneDetectedTitle}</div>
                      <p
                        className="text-2xs leading-relaxed"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {copy.step2.cli.noneDetectedHint}
                      </p>
                      <div
                        className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2"
                        style={{
                          backgroundColor: "var(--bg-surface)",
                          borderColor: "var(--border-subtle)",
                        }}
                      >
                        <code className="overflow-x-auto font-mono text-2xs whitespace-nowrap">
                          {CLI_INSTALL_COMMAND}
                        </code>
                        <button
                          type="button"
                          data-copy-command="cli"
                          onClick={() => handleCopyCommand("cli", CLI_INSTALL_COMMAND)}
                          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-2xs font-medium transition-colors"
                          style={{
                            backgroundColor: "var(--bg-canvas)",
                            borderColor: "var(--border-subtle)",
                            color:
                              copiedId === "cli" ? "var(--status-safe)" : "var(--text-primary)",
                          }}
                        >
                          {copiedId === "cli" ? (
                            <CheckIcon className="size-3" />
                          ) : (
                            <CopyIcon className="size-3" />
                          )}
                          <span>
                            {copiedId === "cli" ? copy.step2.copiedLabel : copy.step2.copyLabel}
                          </span>
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Card 2: Direct API Key */}
              <div
                data-agent-mode="api-key"
                className="rounded-2xl border transition-colors"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor:
                    agentPrefs.mode === "api-key"
                      ? "var(--accent-constellation)"
                      : "var(--border-subtle)",
                  boxShadow: agentPrefs.mode === "api-key" ? "var(--shadow-elevated)" : "none",
                }}
              >
                <button
                  type="button"
                  data-select-agent-mode="api-key"
                  aria-pressed={agentPrefs.mode === "api-key"}
                  onClick={() => setAgentPrefs({ mode: "api-key" })}
                  className="flex w-full cursor-pointer items-start justify-between gap-4 p-4 text-left sm:p-5"
                >
                  <div className="flex items-start gap-3">
                    <div
                      className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl border"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      <KeyRoundIcon className="size-4" />
                    </div>
                    <div className="space-y-1">
                      <span className="text-sm font-semibold">{copy.step2.apiKey.title}</span>
                      <p
                        className="text-xs leading-relaxed"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {copy.step2.apiKey.description}
                      </p>
                    </div>
                  </div>
                  <span
                    className="mt-1 flex size-5 shrink-0 items-center justify-center rounded-full border"
                    style={{
                      backgroundColor:
                        agentPrefs.mode === "api-key"
                          ? "var(--accent-constellation)"
                          : "transparent",
                      borderColor:
                        agentPrefs.mode === "api-key"
                          ? "var(--accent-constellation)"
                          : "var(--border-subtle)",
                      color: "var(--text-on-accent)",
                    }}
                  >
                    {agentPrefs.mode === "api-key" ? <CheckIcon className="size-3" /> : null}
                  </span>
                </button>

                <div
                  className="space-y-3 border-t px-4 py-3.5 sm:px-5"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <div className="space-y-1.5">
                    <span
                      className="block text-xs font-medium"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {copy.step2.apiKey.providerLabel}
                    </span>
                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                      {API_KEY_PROVIDERS.map((provider) => {
                        const active = agentPrefs.apiProvider === provider;
                        return (
                          <button
                            key={provider}
                            type="button"
                            data-api-provider={provider}
                            aria-pressed={active}
                            onClick={() =>
                              setAgentPrefs({ mode: "api-key", apiProvider: provider })
                            }
                            className="cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors"
                            style={{
                              backgroundColor: active
                                ? "var(--accent-constellation)"
                                : "var(--bg-canvas)",
                              color: active ? "var(--text-on-accent)" : "var(--text-primary)",
                              borderColor: active
                                ? "var(--accent-constellation)"
                                : "var(--border-subtle)",
                            }}
                          >
                            {copy.step2.apiKey.providers[provider]}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="tucana-wizard-api-key"
                      className="block text-xs font-medium"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {copy.step2.apiKey.keyInputLabel}
                    </label>
                    <div className="relative flex items-center">
                      <input
                        id="tucana-wizard-api-key"
                        data-slot="wizard-api-key-input"
                        type={showApiKey ? "text" : "password"}
                        autoComplete="off"
                        spellCheck={false}
                        placeholder={copy.step2.apiKey.keyInputPlaceholder}
                        value={agentPrefs.apiKey}
                        onFocus={() => {
                          if (agentPrefs.mode !== "api-key") {
                            setAgentPrefs({ mode: "api-key" });
                          }
                        }}
                        onChange={(event) =>
                          setAgentPrefs({ mode: "api-key", apiKey: event.currentTarget.value })
                        }
                        className="h-9 w-full rounded-xl border pr-20 pl-3 font-mono text-xs outline-none"
                        style={{
                          backgroundColor: "var(--bg-canvas)",
                          color: "var(--text-primary)",
                          borderColor: "var(--border-subtle)",
                        }}
                      />
                      <button
                        type="button"
                        data-slot="toggle-api-key-visibility"
                        aria-label={
                          showApiKey ? copy.step2.apiKey.hideKey : copy.step2.apiKey.showKey
                        }
                        onClick={() => setShowApiKey((prev) => !prev)}
                        className="absolute right-2 inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-2xs font-medium"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {showApiKey ? (
                          <EyeOffIcon className="size-3.5" />
                        ) : (
                          <EyeIcon className="size-3.5" />
                        )}
                        <span>
                          {showApiKey ? copy.step2.apiKey.hideKey : copy.step2.apiKey.showKey}
                        </span>
                      </button>
                    </div>
                    <p
                      data-slot="zero-telemetry-notice"
                      className="text-2xs font-medium"
                      style={{ color: "var(--status-safe)" }}
                    >
                      {copy.step2.apiKey.zeroTelemetryNotice}
                    </p>
                  </div>
                </div>
              </div>

              {/* Card 3: Local Model (100% Offline) */}
              <div
                data-agent-mode="local"
                className="rounded-2xl border transition-colors"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor:
                    agentPrefs.mode === "local"
                      ? "var(--accent-constellation)"
                      : "var(--border-subtle)",
                  boxShadow: agentPrefs.mode === "local" ? "var(--shadow-elevated)" : "none",
                }}
              >
                <button
                  type="button"
                  data-select-agent-mode="local"
                  aria-pressed={agentPrefs.mode === "local"}
                  onClick={() => setAgentPrefs({ mode: "local" })}
                  className="flex w-full cursor-pointer items-start justify-between gap-4 p-4 text-left sm:p-5"
                >
                  <div className="flex items-start gap-3">
                    <div
                      className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl border"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      <CpuIcon className="size-4" />
                    </div>
                    <div className="space-y-1">
                      <span className="text-sm font-semibold">{copy.step2.local.title}</span>
                      <p
                        className="text-xs leading-relaxed"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {copy.step2.local.description}
                      </p>
                    </div>
                  </div>
                  <span
                    className="mt-1 flex size-5 shrink-0 items-center justify-center rounded-full border"
                    style={{
                      backgroundColor:
                        agentPrefs.mode === "local" ? "var(--accent-constellation)" : "transparent",
                      borderColor:
                        agentPrefs.mode === "local"
                          ? "var(--accent-constellation)"
                          : "var(--border-subtle)",
                      color: "var(--text-on-accent)",
                    }}
                  >
                    {agentPrefs.mode === "local" ? <CheckIcon className="size-3" /> : null}
                  </span>
                </button>

                <div
                  className="space-y-3 border-t px-4 py-3.5 sm:px-5"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                    <div className="space-y-1.5">
                      <span
                        className="block text-xs font-medium"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {copy.step2.local.runtimeLabel}
                      </span>
                      <div
                        className="inline-flex rounded-xl border p-1"
                        style={{
                          backgroundColor: "var(--bg-canvas)",
                          borderColor: "var(--border-subtle)",
                        }}
                      >
                        {LOCAL_RUNTIMES.map((runtime) => {
                          const active = agentPrefs.localRuntime === runtime;
                          return (
                            <button
                              key={runtime}
                              type="button"
                              data-local-runtime={runtime}
                              aria-pressed={active}
                              onClick={() => handleSelectLocalRuntime(runtime)}
                              className="cursor-pointer rounded-lg px-3 py-1 text-xs font-medium transition-colors"
                              style={{
                                backgroundColor: active
                                  ? "var(--accent-constellation)"
                                  : "transparent",
                                color: active ? "var(--text-on-accent)" : "var(--text-secondary)",
                              }}
                            >
                              {copy.step2.local.runtimes[runtime]}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex-1 space-y-1.5">
                      <label
                        htmlFor="tucana-wizard-local-endpoint"
                        className="block text-xs font-medium"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {copy.step2.local.endpointLabel}
                      </label>
                      <input
                        id="tucana-wizard-local-endpoint"
                        data-slot="wizard-local-endpoint-input"
                        type="url"
                        value={agentPrefs.localEndpoint}
                        onFocus={() => {
                          if (agentPrefs.mode !== "local") {
                            setAgentPrefs({ mode: "local" });
                          }
                        }}
                        onChange={(event) =>
                          setAgentPrefs({
                            mode: "local",
                            localEndpoint: event.currentTarget.value,
                          })
                        }
                        className="h-9 w-full rounded-xl border px-3 font-mono text-xs outline-none"
                        style={{
                          backgroundColor: "var(--bg-canvas)",
                          color: "var(--text-primary)",
                          borderColor: "var(--border-subtle)",
                        }}
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="text-2xs" style={{ color: "var(--text-secondary)" }}>
                      {agentPrefs.localRuntime === "lmstudio"
                        ? copy.step2.local.lmstudioLabel
                        : copy.step2.local.pullLabel}
                    </div>
                    <div
                      className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      <code className="font-mono text-2xs">
                        {agentPrefs.localRuntime === "lmstudio"
                          ? LMSTUDIO_CONNECT_COMMAND
                          : OLLAMA_PULL_COMMAND}
                      </code>
                      <button
                        type="button"
                        data-copy-command="ollama"
                        onClick={() =>
                          handleCopyCommand(
                            "ollama",
                            agentPrefs.localRuntime === "lmstudio"
                              ? LMSTUDIO_CONNECT_COMMAND
                              : OLLAMA_PULL_COMMAND,
                          )
                        }
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-2xs font-medium transition-colors"
                        style={{
                          backgroundColor: "var(--bg-surface)",
                          borderColor: "var(--border-subtle)",
                          color:
                            copiedId === "ollama" ? "var(--status-safe)" : "var(--text-primary)",
                        }}
                      >
                        {copiedId === "ollama" ? (
                          <CheckIcon className="size-3" />
                        ) : (
                          <CopyIcon className="size-3" />
                        )}
                        <span>
                          {copiedId === "ollama" ? copy.step2.copiedLabel : copy.step2.copyLabel}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        ) : null}

        {step === 3 ? (
          <section data-wizard-panel="3" className="space-y-6">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <span
                  className="font-mono text-xs font-medium tracking-wider uppercase"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {copy.step3.eyebrow}
                </span>
                <span
                  className="rounded-full border px-2 py-0.5 font-mono text-2xs font-medium"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-secondary)",
                  }}
                >
                  {copy.step3.latencyBadge}
                </span>
              </div>
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                {copy.step3.title}
              </h1>
              <p className="text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                {copy.step3.subtitle}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3">
              {SYSTEM0_MODES.map((modeKey) => {
                const modeCopy = copy.step3.modes[modeKey];
                const selected = selectedModeKey === modeKey;
                return (
                  <button
                    key={modeKey}
                    type="button"
                    data-system0-card={modeKey}
                    aria-pressed={selected}
                    disabled={savingMode}
                    onClick={() => handleSelectSystem0(modeKey)}
                    className="flex w-full cursor-pointer items-start justify-between gap-4 rounded-2xl border p-4 text-left transition-all sm:p-5"
                    style={{
                      backgroundColor: "var(--bg-surface)",
                      borderColor: selected
                        ? "var(--accent-constellation)"
                        : "var(--border-subtle)",
                      boxShadow: selected ? "var(--shadow-elevated)" : "none",
                    }}
                  >
                    <div className="flex items-start gap-3.5">
                      <div
                        className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl border"
                        style={{
                          backgroundColor: selected ? "var(--status-safe-bg)" : "var(--bg-canvas)",
                          borderColor: selected
                            ? "var(--status-safe-border)"
                            : "var(--border-subtle)",
                          color:
                            modeKey === "dry-run"
                              ? "var(--status-uncertain)"
                              : modeKey === "strict"
                                ? "var(--accent-focus)"
                                : "var(--status-safe)",
                        }}
                      >
                        {modeKey === "dry-run" ? (
                          <ShieldIcon className="size-5" />
                        ) : modeKey === "strict" ? (
                          <ShieldAlertIcon className="size-5" />
                        ) : (
                          <ShieldCheckIcon className="size-5" />
                        )}
                      </div>

                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-semibold">{modeCopy.title}</span>
                          {modeCopy.badge ? (
                            <span
                              className="rounded-full border px-2 py-0.5 text-2xs font-medium"
                              style={{
                                backgroundColor: "var(--status-safe-bg)",
                                borderColor: "var(--status-safe-border)",
                                color: "var(--status-safe)",
                              }}
                            >
                              {modeCopy.badge}
                            </span>
                          ) : null}
                        </div>
                        <p
                          className="text-xs leading-relaxed"
                          style={{ color: "var(--text-primary)" }}
                        >
                          {modeCopy.description}
                        </p>
                        <p className="text-2xs" style={{ color: "var(--text-secondary)" }}>
                          {modeCopy.detail}
                        </p>
                      </div>
                    </div>

                    <span
                      className="mt-1 flex size-5 shrink-0 items-center justify-center rounded-full border"
                      style={{
                        backgroundColor: selected ? "var(--accent-constellation)" : "transparent",
                        borderColor: selected
                          ? "var(--accent-constellation)"
                          : "var(--border-subtle)",
                        color: "var(--text-on-accent)",
                      }}
                    >
                      {selected ? <CheckIcon className="size-3" /> : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}

        {step === 4 ? (
          <section data-wizard-panel="4" className="space-y-6">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <RocketIcon className="size-4" style={{ color: "var(--accent-star)" }} />
                <span
                  className="font-mono text-xs font-medium tracking-wider uppercase"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {copy.step4.eyebrow}
                </span>
              </div>
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                {copy.step4.title}
              </h1>
              <p className="text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                {copy.step4.subtitle}
              </p>
            </div>

            <div className="space-y-3">
              {/* Check 1: Local engine connected */}
              <div
                data-preflight-check="engine"
                className="flex items-start gap-3.5 rounded-2xl border p-4 sm:p-5"
                style={{
                  backgroundColor: "var(--status-safe-bg)",
                  borderColor: "var(--status-safe-border)",
                }}
              >
                <CheckCircle2Icon
                  className="mt-0.5 size-5 shrink-0"
                  style={{ color: "var(--status-safe)" }}
                />
                <div className="space-y-1">
                  <div className="text-sm font-semibold" style={{ color: "var(--status-safe)" }}>
                    {copy.step4.checks.engineConnected}
                  </div>
                  <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                    {engineConnected
                      ? copy.step4.checks.engineOnlineNote
                      : copy.step4.checks.engineOfflineNote}
                  </p>
                </div>
              </div>

              {/* Check 2: Configuration ready */}
              <div
                data-preflight-check="config"
                className="flex items-start gap-3.5 rounded-2xl border p-4 sm:p-5"
                style={{
                  backgroundColor: "var(--status-safe-bg)",
                  borderColor: "var(--status-safe-border)",
                }}
              >
                <CheckCircle2Icon
                  className="mt-0.5 size-5 shrink-0"
                  style={{ color: "var(--status-safe)" }}
                />
                <div className="space-y-1">
                  <div className="text-sm font-semibold" style={{ color: "var(--status-safe)" }}>
                    {copy.step4.checks.configReady}
                  </div>
                  <p
                    className="font-mono text-xs tabular-nums"
                    style={{ color: "var(--text-primary)" }}
                  >
                    {copy.step4.configLineTemplate(agentSummaryLabel, budgetSummaryLabel)}
                  </p>
                </div>
              </div>

              {/* Check 3: System 0 & Budget Guard armed */}
              <div
                data-preflight-check="armed"
                className="flex items-start gap-3.5 rounded-2xl border p-4 sm:p-5"
                style={{
                  backgroundColor: "var(--status-safe-bg)",
                  borderColor: "var(--status-safe-border)",
                }}
              >
                <CheckCircle2Icon
                  className="mt-0.5 size-5 shrink-0"
                  style={{ color: "var(--status-safe)" }}
                />
                <div className="space-y-1">
                  <div className="text-sm font-semibold" style={{ color: "var(--status-safe)" }}>
                    {copy.step4.checks.armedTitle}
                  </div>
                  <p
                    className="font-mono text-xs tabular-nums"
                    style={{ color: "var(--text-primary)" }}
                  >
                    {copy.step4.armedLineTemplate(
                      copy.step4.system0Labels[selectedModeKey],
                      budgetSummaryLabel,
                    )}
                  </p>
                </div>
              </div>
            </div>

            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
              {copy.step4.readyFootnote}
            </p>
          </section>
        ) : null}
      </main>

      {/* Footer Bar */}
      <footer
        data-slot="onboarding-footer"
        className="sticky bottom-0 z-10 w-full shrink-0 border-t px-4 py-3.5 sm:px-8"
        style={{
          backgroundColor: "var(--bg-canvas)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3">
          {step > 1 ? (
            <button
              type="button"
              data-slot="wizard-back-button"
              disabled={launching}
              onClick={handleBack}
              className="cursor-pointer rounded-xl border px-4 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-primary)",
              }}
            >
              {copy.nav.back}
            </button>
          ) : (
            <span aria-hidden="true" />
          )}

          {step < 4 ? (
            <button
              type="button"
              data-slot="wizard-continue-button"
              disabled={savingBudget}
              onClick={handleContinue}
              className="cursor-pointer rounded-xl px-5 py-2 text-sm font-semibold transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60"
              style={{
                backgroundColor: "var(--accent-constellation)",
                color: "var(--text-on-accent)",
              }}
            >
              {savingBudget ? copy.nav.saving : copy.nav.continue}
            </button>
          ) : (
            <button
              type="button"
              data-slot="wizard-launch-button"
              disabled={launching}
              onClick={() => void handleLaunch()}
              className="cursor-pointer rounded-xl px-6 py-2.5 text-sm font-semibold transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60"
              style={{
                backgroundColor: "var(--accent-constellation)",
                color: "var(--text-on-accent)",
                boxShadow: "var(--shadow-elevated)",
              }}
            >
              {launching ? copy.nav.launching : copy.nav.launch}
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}
