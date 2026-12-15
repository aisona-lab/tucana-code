// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS CLI package.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

export type LocalCurrency = "USD" | "MXN" | "COP" | "ARS" | "BRL" | "CLP" | "PEN" | "EUR";
export type BillingMode = "subscription" | "api";

export type UsageSource = "actual" | "estimated";
export type TrackedUsageSource = UsageSource | "mixed";
export type KillSwitchUsageSource = TrackedUsageSource | "none";

export interface UsageEntry {
  readonly timestamp: string;
  readonly threadId?: string;
  readonly model: string;
  readonly costUsd: number;
  readonly source: UsageSource;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly provider?: string;
}

export const SUPPORTED_CURRENCIES: ReadonlyArray<LocalCurrency> = [
  "USD",
  "MXN",
  "COP",
  "ARS",
  "BRL",
  "CLP",
  "PEN",
  "EUR",
];

// Reference FX rates per 1 USD (overridable in local budget state)
export const DEFAULT_FX_RATES: Readonly<Record<LocalCurrency, number>> = {
  USD: 1.0,
  MXN: 20.1,
  COP: 4380.0,
  ARS: 1015.0,
  BRL: 5.8,
  CLP: 975.0,
  PEN: 3.77,
  EUR: 0.92,
};

const CURRENCY_PREFIX: Readonly<Record<LocalCurrency, string>> = {
  USD: "$",
  MXN: "MX$",
  COP: "COL$",
  ARS: "ARS$",
  BRL: "R$",
  CLP: "CLP$",
  PEN: "S/",
  EUR: "€",
};

export interface ModelRateCard {
  readonly inputPer1M: number;
  readonly cachedInputPer1M: number;
  readonly outputPer1M: number;
}

export const BUILTIN_MODEL_RATES: Readonly<Record<string, ModelRateCard>> = {
  "gpt-6-astra": { inputPer1M: 8.0, cachedInputPer1M: 0.4, outputPer1M: 40.0 },
  "claude-fable-5-2": { inputPer1M: 8.0, cachedInputPer1M: 0.2, outputPer1M: 40.0 },
  "claude-opus-5-5": { inputPer1M: 4.0, cachedInputPer1M: 0.2, outputPer1M: 20.0 },
  "claude-sonnet-5-5": { inputPer1M: 2.0, cachedInputPer1M: 0.1, outputPer1M: 10.0 },
  "gpt-6.1-sol": { inputPer1M: 2.0, cachedInputPer1M: 0.1, outputPer1M: 10.0 },
  "gpt-6-sol": { inputPer1M: 2.0, cachedInputPer1M: 0.1, outputPer1M: 10.0 },
  "gemini-4-carbon": { inputPer1M: 2.0, cachedInputPer1M: 0.1, outputPer1M: 10.0 },
  "gpt-5.3-codex": { inputPer1M: 1.75, cachedInputPer1M: 0.175, outputPer1M: 14.0 },
  "gpt-5.4": { inputPer1M: 2.5, cachedInputPer1M: 0.25, outputPer1M: 15.0 },
  "claude-haiku-5-5": { inputPer1M: 0.1, cachedInputPer1M: 0.01, outputPer1M: 0.5 },
  "gpt-6-luna": { inputPer1M: 0.1, cachedInputPer1M: 0.01, outputPer1M: 0.5 },
  "deepseek-flash": { inputPer1M: 0.15, cachedInputPer1M: 0.003, outputPer1M: 0.6 },
  "qwen-coder": { inputPer1M: 0.3, cachedInputPer1M: 0.3, outputPer1M: 1.5 },
  "jev-latest": { inputPer1M: 0.042, cachedInputPer1M: 0.042, outputPer1M: 0.0 },
  "kev-qwen-0.8b": { inputPer1M: 0.0, cachedInputPer1M: 0.0, outputPer1M: 0.0 },
  "grok-4.7": { inputPer1M: 2.0, cachedInputPer1M: 0.5, outputPer1M: 6.0 },
  "grok-4.3": { inputPer1M: 1.25, cachedInputPer1M: 0.31, outputPer1M: 2.5 },
  "grok-code-fast-1": { inputPer1M: 1.0, cachedInputPer1M: 0.2, outputPer1M: 2.0 },
  "grok-3": { inputPer1M: 3.0, cachedInputPer1M: 0.75, outputPer1M: 15.0 },
  "grok-3-mini": { inputPer1M: 0.3, cachedInputPer1M: 0.075, outputPer1M: 0.5 },
};

const ALIAS_MODEL_RATE_PREFIXES: ReadonlyArray<readonly [string, ModelRateCard]> = [
  ["grok-4", { inputPer1M: 2.0, cachedInputPer1M: 0.5, outputPer1M: 6.0 }],
  ["grok-code-fast", { inputPer1M: 1.0, cachedInputPer1M: 0.2, outputPer1M: 2.0 }],
  ["grok-3-mini", { inputPer1M: 0.3, cachedInputPer1M: 0.075, outputPer1M: 0.5 }],
  ["grok-3", { inputPer1M: 3.0, cachedInputPer1M: 0.75, outputPer1M: 15.0 }],
  ["claude-opus-4", { inputPer1M: 15.0, cachedInputPer1M: 1.5, outputPer1M: 75.0 }],
  ["claude-sonnet-4", { inputPer1M: 3.0, cachedInputPer1M: 0.3, outputPer1M: 15.0 }],
  ["gemini-4", { inputPer1M: 2.0, cachedInputPer1M: 0.1, outputPer1M: 10.0 }],
  ["gemini-3.5-pro", { inputPer1M: 2.0, cachedInputPer1M: 0.2, outputPer1M: 12.0 }],
  ["gemini-3", { inputPer1M: 2.0, cachedInputPer1M: 0.2, outputPer1M: 12.0 }],
  ["gemini-2.5-pro", { inputPer1M: 1.25, cachedInputPer1M: 0.31, outputPer1M: 10.0 }],
  ["gemini-2.5-flash", { inputPer1M: 0.3, cachedInputPer1M: 0.075, outputPer1M: 2.5 }],
  ["gemini-2.5", { inputPer1M: 1.25, cachedInputPer1M: 0.31, outputPer1M: 10.0 }],
  ["claude-3-7-sonnet", { inputPer1M: 3.0, cachedInputPer1M: 0.3, outputPer1M: 15.0 }],
  ["claude-3.7-sonnet", { inputPer1M: 3.0, cachedInputPer1M: 0.3, outputPer1M: 15.0 }],
  ["claude-3-5-sonnet", { inputPer1M: 3.0, cachedInputPer1M: 0.3, outputPer1M: 15.0 }],
  ["claude-3.5-sonnet", { inputPer1M: 3.0, cachedInputPer1M: 0.3, outputPer1M: 15.0 }],
  ["claude-haiku-4", { inputPer1M: 1.0, cachedInputPer1M: 0.1, outputPer1M: 5.0 }],
  ["claude-3-5-haiku", { inputPer1M: 0.8, cachedInputPer1M: 0.08, outputPer1M: 4.0 }],
  ["claude-3.5-haiku", { inputPer1M: 0.8, cachedInputPer1M: 0.08, outputPer1M: 4.0 }],
  ["deepseek-reasoner", { inputPer1M: 0.55, cachedInputPer1M: 0.14, outputPer1M: 2.19 }],
  ["deepseek-r1", { inputPer1M: 0.55, cachedInputPer1M: 0.14, outputPer1M: 2.19 }],
  ["deepseek-chat", { inputPer1M: 0.27, cachedInputPer1M: 0.07, outputPer1M: 1.1 }],
  ["deepseek-v3", { inputPer1M: 0.27, cachedInputPer1M: 0.07, outputPer1M: 1.1 }],
  ["gpt-4o-mini", { inputPer1M: 0.15, cachedInputPer1M: 0.075, outputPer1M: 0.6 }],
  ["gpt-4o", { inputPer1M: 2.5, cachedInputPer1M: 1.25, outputPer1M: 10.0 }],
  ["gpt-4.1-mini", { inputPer1M: 0.4, cachedInputPer1M: 0.1, outputPer1M: 1.6 }],
  ["gpt-4.1", { inputPer1M: 2.0, cachedInputPer1M: 0.5, outputPer1M: 8.0 }],
  ["o4-mini", { inputPer1M: 1.1, cachedInputPer1M: 0.275, outputPer1M: 4.4 }],
  ["o3", { inputPer1M: 2.0, cachedInputPer1M: 0.5, outputPer1M: 8.0 }],
];

export const DEFAULT_FALLBACK_MODEL_RATE: ModelRateCard = {
  inputPer1M: 3.0,
  cachedInputPer1M: 0.3,
  outputPer1M: 15.0,
};

export function resolveModelRateCard(model: string): {
  readonly rate: ModelRateCard;
  readonly matched: boolean;
} {
  const normalized = model.trim().toLowerCase();
  const direct = BUILTIN_MODEL_RATES[normalized];
  if (direct) return { rate: direct, matched: true };

  const slashIdx = normalized.lastIndexOf("/");
  const stripped = slashIdx >= 0 ? normalized.slice(slashIdx + 1) : normalized;
  const colonIdx = stripped.indexOf(":");
  const baseName = colonIdx >= 0 ? stripped.slice(0, colonIdx) : stripped;

  const strippedBuiltin = BUILTIN_MODEL_RATES[baseName];
  if (strippedBuiltin) return { rate: strippedBuiltin, matched: true };

  for (const [prefix, rate] of ALIAS_MODEL_RATE_PREFIXES) {
    if (baseName === prefix || baseName.startsWith(prefix)) {
      return { rate, matched: true };
    }
  }

  return {
    rate: { inputPer1M: 0, cachedInputPer1M: 0, outputPer1M: 0 },
    matched: false,
  };
}

export const DEFAULT_SOFT_WARN_PCT = 80;

export type BudgetStatus = "ok" | "soft_warn" | "halted";

/**
 * Normalizes a `soft_warn_pct` threshold into `(0, 100)` percentage units (accepting either
 * fractional `0 < v < 1` ratios like `0.8` -> `80` or percentage values `1 <= v < 100`),
 * `null` to explicitly disable soft warnings, or `undefined` when absent/invalid.
 */
export function normalizeSoftWarnPct(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  if (value <= 0 || value >= 100) return undefined;
  if (value < 1) {
    return Number((value * 100).toFixed(4));
  }
  return Number(value.toFixed(4));
}

export interface BudgetState {
  readonly schemaVersion: "0.1.0";
  readonly currency: LocalCurrency;
  readonly billingMode?: BillingMode;
  readonly subscriptionMonthlyUsd?: number | null;
  readonly subscriptionPlanLabel?: string;
  readonly fxRates: Record<LocalCurrency, number>;
  readonly threadLimitUsd: number | null;
  readonly dailyLimitUsd: number | null;
  readonly softWarnPct?: number | null;
  readonly dailySpendUsd: Record<string, number>;
  readonly threadSpendUsd: Record<string, number>;
  readonly dailySpendSource?: Record<string, TrackedUsageSource>;
  readonly spendSourceByThread?: Record<string, TrackedUsageSource>;
  readonly usageEntries?: ReadonlyArray<UsageEntry>;
}

export interface KillSwitchCheck {
  readonly halted: boolean;
  readonly status: BudgetStatus;
  readonly scope: "thread" | "daily" | null;
  readonly softWarning: boolean;
  readonly softWarningScope: "thread" | "daily" | null;
  readonly softWarnPct: number | null;
  readonly utilizationPct: number | null;
  readonly reason: string;
  readonly usageSource: KillSwitchUsageSource;
  readonly currency: LocalCurrency;
  readonly threadUsd: number;
  readonly dailyUsd: number;
  readonly threadLimitUsd: number | null;
  readonly dailyLimitUsd: number | null;
  readonly formattedThread: string;
  readonly formattedDaily: string;
  readonly formattedLimit: string | null;
}

export function resolveTucanaHome(explicitHome?: string): string {
  return explicitHome ?? process.env.TUCANA_HOME ?? NodePath.join(NodeOS.homedir(), ".tucana-code");
}

export function resolveDefaultBudgetPath(explicitHome?: string): string {
  return NodePath.join(resolveTucanaHome(explicitHome), "budget.json");
}

export function resolveDefaultTracePath(explicitHome?: string): string {
  return (
    process.env.TUCANA_TRACE_FILE ??
    NodePath.join(resolveTucanaHome(explicitHome), "traces", "decision-trace.jsonl")
  );
}

export function todayUtcDay(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function isSupportedCurrency(value: string): value is LocalCurrency {
  return SUPPORTED_CURRENCIES.includes(value as LocalCurrency);
}

export function formatLocalCurrency(
  usdAmount: number,
  currency: LocalCurrency,
  fxRates: Readonly<Record<LocalCurrency, number>> = DEFAULT_FX_RATES,
): string {
  const rate = fxRates[currency] ?? 1.0;
  const converted = usdAmount * rate;
  const prefix = CURRENCY_PREFIX[currency];
  if (currency === "COP" || currency === "ARS" || currency === "CLP") {
    return `${prefix}${converted.toFixed(0)}`;
  }
  const decimals = Math.abs(converted) > 0 && Math.abs(converted) < 0.05 ? 4 : 2;
  return `${prefix}${converted.toFixed(decimals)}`;
}

export const FRIENDLY_LOCAL_PRESETS: Readonly<
  Record<LocalCurrency, readonly [number, number, number, number]>
> = {
  USD: [2, 5, 10, 25],
  EUR: [2, 5, 10, 25],
  MXN: [40, 100, 200, 500],
  CLP: [2000, 5000, 10000, 25000],
  COP: [10000, 20000, 50000, 100000],
  ARS: [2000, 5000, 10000, 25000],
  BRL: [10, 30, 60, 150],
  PEN: [10, 20, 40, 100],
};

export interface FriendlyCurrencyPreset {
  readonly localAmount: number;
  readonly usdAmount: number;
  readonly label: string;
}

export function localAmountToUsd(
  localAmount: number,
  currency: LocalCurrency,
  fxRates: Readonly<Record<LocalCurrency, number>> = DEFAULT_FX_RATES,
): number {
  if (!Number.isFinite(localAmount) || localAmount <= 0) return 0;
  const rawRate = fxRates[currency];
  const rate = typeof rawRate === "number" && Number.isFinite(rawRate) && rawRate > 0 ? rawRate : 1.0;
  return Number((localAmount / rate).toFixed(6));
}

export function usdToLocalAmount(
  usdAmount: number,
  currency: LocalCurrency,
  fxRates: Readonly<Record<LocalCurrency, number>> = DEFAULT_FX_RATES,
): number {
  if (!Number.isFinite(usdAmount) || usdAmount <= 0) return 0;
  const rawRate = fxRates[currency];
  const rate = typeof rawRate === "number" && Number.isFinite(rawRate) && rawRate > 0 ? rawRate : 1.0;
  const converted = usdAmount * rate;
  if (currency === "COP" || currency === "ARS" || currency === "CLP") {
    return Math.round(converted);
  }
  return Number(converted.toFixed(2));
}

export function formatFriendlyLocalAmount(
  localAmount: number,
  currency: LocalCurrency,
): string {
  const safe = Number.isFinite(localAmount) && localAmount >= 0 ? localAmount : 0;
  const prefix = CURRENCY_PREFIX[currency];
  const zeroDecimals = currency === "COP" || currency === "ARS" || currency === "CLP";
  const formatted = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: zeroDecimals || Number.isInteger(safe) ? 0 : 2,
    maximumFractionDigits: zeroDecimals ? 0 : 2,
  }).format(zeroDecimals ? Math.round(safe) : safe);
  return `${prefix}${formatted}`;
}

export function getFriendlyCurrencyPresets(
  currency: LocalCurrency,
  fxRates: Readonly<Record<LocalCurrency, number>> = DEFAULT_FX_RATES,
): ReadonlyArray<FriendlyCurrencyPreset> {
  const values = FRIENDLY_LOCAL_PRESETS[currency] ?? FRIENDLY_LOCAL_PRESETS.USD;
  return values.map((localAmount) => ({
    localAmount,
    usdAmount: localAmountToUsd(localAmount, currency, fxRates),
    label: formatFriendlyLocalAmount(localAmount, currency),
  }));
}

const EURO_COUNTRY_CODES = new Set([
  "ES",
  "FR",
  "DE",
  "IT",
  "PT",
  "NL",
  "BE",
  "AT",
  "IE",
  "FI",
  "GR",
  "LU",
  "MT",
  "CY",
  "EE",
  "LV",
  "LT",
  "SK",
  "SI",
  "HR",
]);

const COUNTRY_TO_CURRENCY: Readonly<Record<string, LocalCurrency>> = {
  MX: "MXN",
  CL: "CLP",
  CO: "COP",
  AR: "ARS",
  BR: "BRL",
  PE: "PEN",
  US: "USD",
};

export function detectLocaleCurrency(localeHint?: string): LocalCurrency {
  const candidates: string[] = [];
  if (localeHint && localeHint.trim().length > 0) {
    for (const part of localeHint.split(",")) {
      const cleaned = part.split(";")[0]?.trim();
      if (cleaned) candidates.push(cleaned);
    }
  } else {
    const envLocale = (process.env.LC_ALL ?? process.env.LC_MONETARY ?? process.env.LANG ?? "").trim();
    if (envLocale && envLocale !== "C" && envLocale !== "POSIX") {
      candidates.push(envLocale.split(".")[0] ?? envLocale);
    }
    try {
      const intlLocale = Intl.DateTimeFormat().resolvedOptions().locale;
      if (intlLocale) candidates.push(intlLocale);
    } catch {
      // Ignore Intl errors in constrained environments.
    }
  }

  for (const tag of candidates) {
    const normalized = tag.replace(/_/g, "-");
    const segments = normalized.split("-").filter((s) => s.length > 0);
    const lang = segments[0]?.toLowerCase() ?? "";
    const region = segments.find((s, idx) => idx > 0 && /^[a-zA-Z]{2}$/.test(s))?.toUpperCase();

    if (region) {
      const direct = COUNTRY_TO_CURRENCY[region];
      if (direct) return direct;
      if (EURO_COUNTRY_CODES.has(region)) return "EUR";
    }
    if (lang === "fr" || lang === "de" || lang === "it" || lang === "nl") {
      return "EUR";
    }
  }
  return "USD";
}

export function computeModelSpendUsd(input: {
  readonly model: string;
  readonly uncachedInputTokens: number;
  readonly cachedInputTokens?: number;
  readonly outputTokens: number;
  readonly customRate?: ModelRateCard;
}): number {
  const rate = input.customRate ?? resolveModelRateCard(input.model).rate;
  const cost =
    (Math.max(0, input.uncachedInputTokens) / 1_000_000) * rate.inputPer1M +
    (Math.max(0, input.cachedInputTokens ?? 0) / 1_000_000) * rate.cachedInputPer1M +
    (Math.max(0, input.outputTokens) / 1_000_000) * rate.outputPer1M;
  return Number(cost.toFixed(8));
}

export function defaultBudgetState(): BudgetState {
  return {
    schemaVersion: "0.1.0",
    currency: "USD",
    fxRates: { ...DEFAULT_FX_RATES },
    threadLimitUsd: null,
    dailyLimitUsd: null,
    softWarnPct: DEFAULT_SOFT_WARN_PCT,
    dailySpendUsd: {},
    threadSpendUsd: {},
    dailySpendSource: {},
    spendSourceByThread: {},
    usageEntries: [],
  };
}

function isTrackedUsageSource(value: unknown): value is TrackedUsageSource {
  return value === "actual" || value === "estimated" || value === "mixed";
}

function normalizeSourceMap(raw: unknown): Record<string, TrackedUsageSource> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, TrackedUsageSource> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (isTrackedUsageSource(value)) {
      out[key] = value;
    }
  }
  return out;
}

function normalizeNumberMap(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "number" && Number.isFinite(value)) {
      out[key] = value;
    }
  }
  return out;
}

function normalizeUsageEntries(raw: unknown): UsageEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: UsageEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    if (
      typeof obj.timestamp !== "string" ||
      typeof obj.model !== "string" ||
      typeof obj.costUsd !== "number" ||
      !Number.isFinite(obj.costUsd) ||
      (obj.source !== "actual" && obj.source !== "estimated")
    ) {
      continue;
    }
    entries.push({
      timestamp: obj.timestamp,
      model: obj.model,
      costUsd: obj.costUsd,
      source: obj.source,
      ...(typeof obj.threadId === "string" && obj.threadId.length > 0
        ? { threadId: obj.threadId }
        : {}),
      ...(typeof obj.inputTokens === "number" && Number.isFinite(obj.inputTokens)
        ? { inputTokens: obj.inputTokens }
        : {}),
      ...(typeof obj.outputTokens === "number" && Number.isFinite(obj.outputTokens)
        ? { outputTokens: obj.outputTokens }
        : {}),
      ...(typeof obj.provider === "string" && obj.provider.length > 0
        ? { provider: obj.provider }
        : {}),
    });
  }
  return entries;
}

export async function readBudgetState(
  budgetFilePath = resolveDefaultBudgetPath(),
): Promise<BudgetState> {
  try {
    const raw = await NodeFSP.readFile(budgetFilePath, "utf8");
    const parsed = JSON.parse(raw) as Partial<BudgetState> & {
      readonly soft_warn_pct?: number | null;
    };
    const currency =
      parsed.currency && isSupportedCurrency(parsed.currency) ? parsed.currency : "USD";
    const rawSoftWarn =
      parsed.softWarnPct !== undefined ? parsed.softWarnPct : parsed.soft_warn_pct;
    const softWarnPct =
      rawSoftWarn === null ? null : (normalizeSoftWarnPct(rawSoftWarn) ?? DEFAULT_SOFT_WARN_PCT);
    const billingMode: BillingMode | undefined =
      parsed.billingMode === "subscription" || parsed.billingMode === "api"
        ? parsed.billingMode
        : undefined;
    const subscriptionMonthlyUsd: number | null | undefined =
      parsed.subscriptionMonthlyUsd === null
        ? null
        : typeof parsed.subscriptionMonthlyUsd === "number" &&
            Number.isFinite(parsed.subscriptionMonthlyUsd) &&
            parsed.subscriptionMonthlyUsd >= 0
          ? parsed.subscriptionMonthlyUsd
          : undefined;
    const subscriptionPlanLabel =
      typeof parsed.subscriptionPlanLabel === "string" && parsed.subscriptionPlanLabel.trim().length > 0
        ? parsed.subscriptionPlanLabel.trim()
        : undefined;
    return {
      schemaVersion: "0.1.0",
      currency,
      ...(billingMode ? { billingMode } : {}),
      ...(subscriptionMonthlyUsd !== undefined ? { subscriptionMonthlyUsd } : {}),
      ...(subscriptionPlanLabel ? { subscriptionPlanLabel } : {}),
      fxRates: { ...DEFAULT_FX_RATES, ...parsed.fxRates },
      threadLimitUsd: typeof parsed.threadLimitUsd === "number" ? parsed.threadLimitUsd : null,
      dailyLimitUsd: typeof parsed.dailyLimitUsd === "number" ? parsed.dailyLimitUsd : null,
      softWarnPct,
      dailySpendUsd: normalizeNumberMap(parsed.dailySpendUsd),
      threadSpendUsd: normalizeNumberMap(parsed.threadSpendUsd),
      dailySpendSource: normalizeSourceMap(parsed.dailySpendSource),
      spendSourceByThread: normalizeSourceMap(parsed.spendSourceByThread),
      usageEntries: normalizeUsageEntries(parsed.usageEntries),
    };
  } catch {
    return defaultBudgetState();
  }
}

export async function writeBudgetState(
  state: BudgetState,
  budgetFilePath = resolveDefaultBudgetPath(),
): Promise<void> {
  await NodeFSP.mkdir(NodePath.dirname(budgetFilePath), { recursive: true });
  const rand = NodeCrypto.randomUUID().slice(0, 8);
  const tmpPath = `${budgetFilePath}.tmp-${process.pid}-${Date.now()}-${rand}`;
  await NodeFSP.writeFile(tmpPath, JSON.stringify(state, null, 2) + "\n", "utf8");
  await NodeFSP.rename(tmpPath, budgetFilePath);
}

export async function setBudgetPolicy(input: {
  readonly currency?: LocalCurrency;
  readonly billingMode?: BillingMode;
  readonly subscriptionMonthlyUsd?: number | null;
  readonly subscriptionPlanLabel?: string | null;
  readonly threadLimitUsd?: number | null;
  readonly dailyLimitUsd?: number | null;
  readonly softWarnPct?: number | null;
  readonly soft_warn_pct?: number | null;
  readonly budgetFilePath?: string;
}): Promise<BudgetState> {
  const path = input.budgetFilePath ?? resolveDefaultBudgetPath();
  const current = await readBudgetState(path);
  const rawSoftWarn =
    input.softWarnPct !== undefined ? input.softWarnPct : input.soft_warn_pct;
  let nextSoftWarnPct: number | null | undefined =
    current.softWarnPct === undefined ? DEFAULT_SOFT_WARN_PCT : current.softWarnPct;
  if (rawSoftWarn !== undefined) {
    if (rawSoftWarn === null) {
      nextSoftWarnPct = null;
    } else {
      const normalized = normalizeSoftWarnPct(rawSoftWarn);
      if (normalized === undefined) {
        throw new RangeError(
          `Invalid softWarnPct (${String(rawSoftWarn)}): expected a finite number in (0, 100) or null.`,
        );
      }
      nextSoftWarnPct = normalized;
    }
  }
  const billingMode = input.billingMode ?? current.billingMode;
  const subscriptionMonthlyUsd =
    input.subscriptionMonthlyUsd !== undefined
      ? input.subscriptionMonthlyUsd
      : current.subscriptionMonthlyUsd;
  const nextPlan =
    input.subscriptionPlanLabel === null
      ? undefined
      : input.subscriptionPlanLabel !== undefined
        ? input.subscriptionPlanLabel.trim() || undefined
        : current.subscriptionPlanLabel;
  const { subscriptionPlanLabel: _removedPlan, ...restCurrent } = current;
  const next: BudgetState = {
    ...restCurrent,
    currency: input.currency ?? current.currency,
    ...(billingMode ? { billingMode } : {}),
    ...(subscriptionMonthlyUsd !== undefined ? { subscriptionMonthlyUsd } : {}),
    ...(nextPlan ? { subscriptionPlanLabel: nextPlan } : {}),
    threadLimitUsd:
      input.threadLimitUsd !== undefined ? input.threadLimitUsd : current.threadLimitUsd,
    dailyLimitUsd: input.dailyLimitUsd !== undefined ? input.dailyLimitUsd : current.dailyLimitUsd,
    softWarnPct: nextSoftWarnPct,
  };
  await writeBudgetState(next, path);
  return next;
}

function mergeSpendSource(
  existingSource: TrackedUsageSource | undefined,
  existingSpendUsd: number,
  incomingSource: UsageSource,
): TrackedUsageSource {
  if (existingSource) {
    return existingSource === incomingSource ? existingSource : "mixed";
  }
  if (existingSpendUsd > 0) {
    // Legacy spend recorded without source tracking is treated as estimated.
    return incomingSource === "estimated" ? "estimated" : "mixed";
  }
  return incomingSource;
}

function applyUsageEntriesToState(
  current: BudgetState,
  entries: ReadonlyArray<UsageEntry>,
): BudgetState {
  const nextDaily = { ...current.dailySpendUsd };
  const nextThreads = { ...current.threadSpendUsd };
  const nextDailySources = { ...current.dailySpendSource };
  const nextThreadSources = { ...current.spendSourceByThread };
  const nextEntries = [...(current.usageEntries ?? [])];

  for (const entry of entries) {
    const day = entry.timestamp.slice(0, 10);
    const delta = Math.max(0, entry.costUsd);
    const prevDaily = nextDaily[day] ?? 0;
    nextDailySources[day] = mergeSpendSource(nextDailySources[day], prevDaily, entry.source);
    nextDaily[day] = Number((prevDaily + delta).toFixed(8));

    if (entry.threadId) {
      const prevThread = nextThreads[entry.threadId] ?? 0;
      nextThreadSources[entry.threadId] = mergeSpendSource(
        nextThreadSources[entry.threadId],
        prevThread,
        entry.source,
      );
      nextThreads[entry.threadId] = Number((prevThread + delta).toFixed(8));
    }

    nextEntries.push(entry);
  }

  return {
    ...current,
    dailySpendUsd: nextDaily,
    threadSpendUsd: nextThreads,
    dailySpendSource: nextDailySources,
    spendSourceByThread: nextThreadSources,
    usageEntries: nextEntries.slice(-1000),
  };
}

export async function recordUsageSpend(input: {
  readonly costUsd: number;
  readonly threadId?: string;
  readonly budgetFilePath?: string;
  readonly now?: Date;
  readonly source?: UsageSource;
  readonly model?: string;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly cachedInputTokens?: number;
  readonly provider?: string;
  readonly exactCostProvided?: boolean;
}): Promise<BudgetState> {
  const path = input.budgetFilePath ?? resolveDefaultBudgetPath();
  const current = await readBudgetState(path);
  const now = input.now ?? new Date();
  const hasExactTokens =
    typeof input.inputTokens === "number" &&
    Number.isFinite(input.inputTokens) &&
    typeof input.outputTokens === "number" &&
    Number.isFinite(input.outputTokens);
  const source: UsageSource =
    input.source ?? (input.exactCostProvided === true || hasExactTokens ? "actual" : "estimated");

  const totalInputTokens = hasExactTokens
    ? Math.max(0, input.inputTokens ?? 0) + Math.max(0, input.cachedInputTokens ?? 0)
    : undefined;

  const entry: UsageEntry = {
    timestamp: now.toISOString(),
    model: input.model ?? "unknown",
    costUsd: Math.max(0, Number(input.costUsd.toFixed(8))),
    source,
    ...(input.threadId ? { threadId: input.threadId } : {}),
    ...(totalInputTokens !== undefined ? { inputTokens: totalInputTokens } : {}),
    ...(typeof input.outputTokens === "number" && Number.isFinite(input.outputTokens)
      ? { outputTokens: Math.max(0, input.outputTokens) }
      : {}),
    ...(input.provider ? { provider: input.provider } : {}),
  };

  const next = applyUsageEntriesToState(current, [entry]);
  await writeBudgetState(next, path);
  return next;
}

export async function recordUsageEntries(input: {
  readonly entries: ReadonlyArray<UsageEntry>;
  readonly budgetFilePath?: string;
}): Promise<BudgetState> {
  const path = input.budgetFilePath ?? resolveDefaultBudgetPath();
  const current = await readBudgetState(path);
  if (input.entries.length === 0) {
    return current;
  }
  const next = applyUsageEntriesToState(current, input.entries);
  await writeBudgetState(next, path);
  return next;
}

function resolveScopeUsageSource(
  tracked: TrackedUsageSource | undefined,
  spendUsd: number,
): KillSwitchUsageSource {
  if (tracked) return tracked;
  return spendUsd > 0 ? "estimated" : "none";
}

export function evaluateKillSwitchFromState(
  state: BudgetState,
  options?: {
    readonly threadId?: string;
    readonly currencyOverride?: LocalCurrency;
    readonly now?: Date;
    readonly softWarnPct?: number | null;
    readonly soft_warn_pct?: number | null;
  },
): KillSwitchCheck {
  const currency = options?.currencyOverride ?? state.currency;
  const day = todayUtcDay(options?.now);
  const threadUsd = options?.threadId ? (state.threadSpendUsd[options.threadId] ?? 0) : 0;
  const dailyUsd = state.dailySpendUsd[day] ?? 0;

  const rawStateSoftWarn =
    state.softWarnPct !== undefined
      ? state.softWarnPct
      : (state as unknown as { readonly soft_warn_pct?: unknown }).soft_warn_pct;
  const stateSoftWarnPct: number | null =
    rawStateSoftWarn === null
      ? null
      : (normalizeSoftWarnPct(rawStateSoftWarn) ?? DEFAULT_SOFT_WARN_PCT);
  const rawOptionSoftWarn =
    options?.softWarnPct !== undefined ? options.softWarnPct : options?.soft_warn_pct;
  const effectiveSoftWarnPct: number | null =
    rawOptionSoftWarn === undefined
      ? stateSoftWarnPct
      : rawOptionSoftWarn === null
        ? null
        : (normalizeSoftWarnPct(rawOptionSoftWarn) ?? stateSoftWarnPct);

  const threadSource = options?.threadId
    ? resolveScopeUsageSource(state.spendSourceByThread?.[options.threadId], threadUsd)
    : "none";
  const dailySource = resolveScopeUsageSource(state.dailySpendSource?.[day], dailyUsd);

  const formattedThread = formatLocalCurrency(threadUsd, currency, state.fxRates);
  const formattedDaily = formatLocalCurrency(dailyUsd, currency, state.fxRates);

  if (state.threadLimitUsd !== null && options?.threadId && threadUsd >= state.threadLimitUsd) {
    const formattedLimit = formatLocalCurrency(state.threadLimitUsd, currency, state.fxRates);
    const haltSource: KillSwitchUsageSource = threadSource === "none" ? "estimated" : threadSource;
    const utilizationPct =
      state.threadLimitUsd > 0
        ? Number(((threadUsd / state.threadLimitUsd) * 100).toFixed(2))
        : 100;
    return {
      halted: true,
      status: "halted",
      scope: "thread",
      softWarning: false,
      softWarningScope: null,
      softWarnPct: effectiveSoftWarnPct,
      utilizationPct,
      reason: `Kill-switch [${haltSource}]: thread spend ${formattedThread} reached limit ${formattedLimit}`,
      usageSource: haltSource,
      currency,
      threadUsd,
      dailyUsd,
      threadLimitUsd: state.threadLimitUsd,
      dailyLimitUsd: state.dailyLimitUsd,
      formattedThread,
      formattedDaily,
      formattedLimit,
    };
  }

  if (state.dailyLimitUsd !== null && dailyUsd >= state.dailyLimitUsd) {
    const formattedLimit = formatLocalCurrency(state.dailyLimitUsd, currency, state.fxRates);
    const haltSource: KillSwitchUsageSource = dailySource === "none" ? "estimated" : dailySource;
    const utilizationPct =
      state.dailyLimitUsd > 0 ? Number(((dailyUsd / state.dailyLimitUsd) * 100).toFixed(2)) : 100;
    return {
      halted: true,
      status: "halted",
      scope: "daily",
      softWarning: false,
      softWarningScope: null,
      softWarnPct: effectiveSoftWarnPct,
      utilizationPct,
      reason: `Kill-switch [${haltSource}]: daily spend ${formattedDaily} reached limit ${formattedLimit}`,
      usageSource: haltSource,
      currency,
      threadUsd,
      dailyUsd,
      threadLimitUsd: state.threadLimitUsd,
      dailyLimitUsd: state.dailyLimitUsd,
      formattedThread,
      formattedDaily,
      formattedLimit,
    };
  }

  const threadUtilPct =
    state.threadLimitUsd !== null && state.threadLimitUsd > 0 && options?.threadId
      ? Number(((threadUsd / state.threadLimitUsd) * 100).toFixed(6))
      : null;
  const dailyUtilPct =
    state.dailyLimitUsd !== null && state.dailyLimitUsd > 0
      ? Number(((dailyUsd / state.dailyLimitUsd) * 100).toFixed(6))
      : null;

  if (effectiveSoftWarnPct !== null) {
    if (threadUtilPct !== null && state.threadLimitUsd !== null && threadUtilPct >= effectiveSoftWarnPct) {
      const formattedLimit = formatLocalCurrency(state.threadLimitUsd, currency, state.fxRates);
      const warnSource: KillSwitchUsageSource = threadSource === "none" ? "estimated" : threadSource;
      const utilizationPct = Number(threadUtilPct.toFixed(2));
      return {
        halted: false,
        status: "soft_warn",
        scope: null,
        softWarning: true,
        softWarningScope: "thread",
        softWarnPct: effectiveSoftWarnPct,
        utilizationPct,
        reason: `Soft budget warning [${warnSource}]: thread spend ${formattedThread} reached ${Number(threadUtilPct.toFixed(1))}% of limit ${formattedLimit} (threshold ${effectiveSoftWarnPct}%)`,
        usageSource: warnSource,
        currency,
        threadUsd,
        dailyUsd,
        threadLimitUsd: state.threadLimitUsd,
        dailyLimitUsd: state.dailyLimitUsd,
        formattedThread,
        formattedDaily,
        formattedLimit,
      };
    }

    if (dailyUtilPct !== null && state.dailyLimitUsd !== null && dailyUtilPct >= effectiveSoftWarnPct) {
      const formattedLimit = formatLocalCurrency(state.dailyLimitUsd, currency, state.fxRates);
      const warnSource: KillSwitchUsageSource = dailySource === "none" ? "estimated" : dailySource;
      const utilizationPct = Number(dailyUtilPct.toFixed(2));
      return {
        halted: false,
        status: "soft_warn",
        scope: null,
        softWarning: true,
        softWarningScope: "daily",
        softWarnPct: effectiveSoftWarnPct,
        utilizationPct,
        reason: `Soft budget warning [${warnSource}]: daily spend ${formattedDaily} reached ${Number(dailyUtilPct.toFixed(1))}% of limit ${formattedLimit} (threshold ${effectiveSoftWarnPct}%)`,
        usageSource: warnSource,
        currency,
        threadUsd,
        dailyUsd,
        threadLimitUsd: state.threadLimitUsd,
        dailyLimitUsd: state.dailyLimitUsd,
        formattedThread,
        formattedDaily,
        formattedLimit,
      };
    }
  }

  const minActiveLimit =
    state.threadLimitUsd !== null && options?.threadId ? state.threadLimitUsd : state.dailyLimitUsd;

  let activeUsageSource: KillSwitchUsageSource = "none";
  if (options?.threadId && threadSource !== "none") {
    activeUsageSource =
      state.threadLimitUsd === null && state.dailyLimitUsd !== null && dailySource !== "none"
        ? dailySource
        : threadSource;
  } else if (dailySource !== "none") {
    activeUsageSource = dailySource;
  }

  const maxUtil = Math.max(threadUtilPct ?? -1, dailyUtilPct ?? -1);
  const utilizationPct = maxUtil >= 0 ? Number(maxUtil.toFixed(2)) : null;

  return {
    halted: false,
    status: "ok",
    scope: null,
    softWarning: false,
    softWarningScope: null,
    softWarnPct: effectiveSoftWarnPct,
    utilizationPct,
    reason: "Within configured budget",
    usageSource: activeUsageSource,
    currency,
    threadUsd,
    dailyUsd,
    threadLimitUsd: state.threadLimitUsd,
    dailyLimitUsd: state.dailyLimitUsd,
    formattedThread,
    formattedDaily,
    formattedLimit:
      minActiveLimit !== null ? formatLocalCurrency(minActiveLimit, currency, state.fxRates) : null,
  };
}

export async function checkKillSwitch(options?: {
  readonly threadId?: string;
  readonly currencyOverride?: LocalCurrency;
  readonly budgetFilePath?: string;
  readonly now?: Date;
  readonly softWarnPct?: number | null;
  readonly soft_warn_pct?: number | null;
}): Promise<KillSwitchCheck> {
  const state = await readBudgetState(options?.budgetFilePath);
  return evaluateKillSwitchFromState(state, options);
}
