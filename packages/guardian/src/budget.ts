// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS CLI package.
import * as NodeFS from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

export type LocalCurrency = "USD" | "MXN" | "COP" | "ARS" | "BRL" | "CLP" | "PEN";

export const SUPPORTED_CURRENCIES: ReadonlyArray<LocalCurrency> = [
  "USD",
  "MXN",
  "COP",
  "ARS",
  "BRL",
  "CLP",
  "PEN",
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
};

const CURRENCY_PREFIX: Readonly<Record<LocalCurrency, string>> = {
  USD: "$",
  MXN: "MX$",
  COP: "COL$",
  ARS: "ARS$",
  BRL: "R$",
  CLP: "CLP$",
  PEN: "S/",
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
};

export interface BudgetState {
  readonly schemaVersion: "0.1.0";
  readonly currency: LocalCurrency;
  readonly fxRates: Record<LocalCurrency, number>;
  readonly threadLimitUsd: number | null;
  readonly dailyLimitUsd: number | null;
  readonly dailySpendUsd: Record<string, number>;
  readonly threadSpendUsd: Record<string, number>;
}

export interface KillSwitchCheck {
  readonly halted: boolean;
  readonly scope: "thread" | "daily" | null;
  readonly reason: string;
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
  return (
    explicitHome ??
    process.env.TUCANA_HOME ??
    NodePath.join(NodeOS.homedir(), ".tucana-code")
  );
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

export function computeModelSpendUsd(input: {
  readonly model: string;
  readonly uncachedInputTokens: number;
  readonly cachedInputTokens?: number;
  readonly outputTokens: number;
  readonly customRate?: ModelRateCard;
}): number {
  const key = input.model.trim().toLowerCase();
  const rate = input.customRate ?? BUILTIN_MODEL_RATES[key] ?? {
    inputPer1M: 0,
    cachedInputPer1M: 0,
    outputPer1M: 0,
  };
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
    dailySpendUsd: {},
    threadSpendUsd: {},
  };
}

export async function readBudgetState(budgetFilePath = resolveDefaultBudgetPath()): Promise<BudgetState> {
  try {
    const raw = await NodeFS.readFile(budgetFilePath, "utf8");
    const parsed = JSON.parse(raw) as Partial<BudgetState>;
    const currency = parsed.currency && isSupportedCurrency(parsed.currency) ? parsed.currency : "USD";
    return {
      schemaVersion: "0.1.0",
      currency,
      fxRates: { ...DEFAULT_FX_RATES, ...(parsed.fxRates ?? {}) },
      threadLimitUsd: typeof parsed.threadLimitUsd === "number" ? parsed.threadLimitUsd : null,
      dailyLimitUsd: typeof parsed.dailyLimitUsd === "number" ? parsed.dailyLimitUsd : null,
      dailySpendUsd: parsed.dailySpendUsd ?? {},
      threadSpendUsd: parsed.threadSpendUsd ?? {},
    };
  } catch {
    return defaultBudgetState();
  }
}

export async function writeBudgetState(
  state: BudgetState,
  budgetFilePath = resolveDefaultBudgetPath(),
): Promise<void> {
  await NodeFS.mkdir(NodePath.dirname(budgetFilePath), { recursive: true });
  const tmpPath = `${budgetFilePath}.tmp-${process.pid}-${Date.now()}`;
  await NodeFS.writeFile(tmpPath, JSON.stringify(state, null, 2) + "\n", "utf8");
  await NodeFS.rename(tmpPath, budgetFilePath);
}

export async function setBudgetPolicy(input: {
  readonly currency?: LocalCurrency;
  readonly threadLimitUsd?: number | null;
  readonly dailyLimitUsd?: number | null;
  readonly budgetFilePath?: string;
}): Promise<BudgetState> {
  const path = input.budgetFilePath ?? resolveDefaultBudgetPath();
  const current = await readBudgetState(path);
  const next: BudgetState = {
    ...current,
    currency: input.currency ?? current.currency,
    threadLimitUsd:
      input.threadLimitUsd !== undefined ? input.threadLimitUsd : current.threadLimitUsd,
    dailyLimitUsd: input.dailyLimitUsd !== undefined ? input.dailyLimitUsd : current.dailyLimitUsd,
  };
  await writeBudgetState(next, path);
  return next;
}

export async function recordUsageSpend(input: {
  readonly costUsd: number;
  readonly threadId?: string;
  readonly budgetFilePath?: string;
  readonly now?: Date;
}): Promise<BudgetState> {
  const path = input.budgetFilePath ?? resolveDefaultBudgetPath();
  const current = await readBudgetState(path);
  const day = todayUtcDay(input.now);
  const delta = Math.max(0, input.costUsd);
  const nextDaily = {
    ...current.dailySpendUsd,
    [day]: Number(((current.dailySpendUsd[day] ?? 0) + delta).toFixed(8)),
  };
  const nextThreads = input.threadId
    ? {
        ...current.threadSpendUsd,
        [input.threadId]: Number(((current.threadSpendUsd[input.threadId] ?? 0) + delta).toFixed(8)),
      }
    : current.threadSpendUsd;

  const next: BudgetState = {
    ...current,
    dailySpendUsd: nextDaily,
    threadSpendUsd: nextThreads,
  };
  await writeBudgetState(next, path);
  return next;
}

export function evaluateKillSwitchFromState(
  state: BudgetState,
  options?: {
    readonly threadId?: string;
    readonly currencyOverride?: LocalCurrency;
    readonly now?: Date;
  },
): KillSwitchCheck {
  const currency = options?.currencyOverride ?? state.currency;
  const day = todayUtcDay(options?.now);
  const threadUsd = options?.threadId ? (state.threadSpendUsd[options.threadId] ?? 0) : 0;
  const dailyUsd = state.dailySpendUsd[day] ?? 0;

  const formattedThread = formatLocalCurrency(threadUsd, currency, state.fxRates);
  const formattedDaily = formatLocalCurrency(dailyUsd, currency, state.fxRates);

  if (state.threadLimitUsd !== null && options?.threadId && threadUsd >= state.threadLimitUsd) {
    const formattedLimit = formatLocalCurrency(state.threadLimitUsd, currency, state.fxRates);
    return {
      halted: true,
      scope: "thread",
      reason: `Kill-switch: thread spend ${formattedThread} reached limit ${formattedLimit}`,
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
    return {
      halted: true,
      scope: "daily",
      reason: `Kill-switch: daily spend ${formattedDaily} reached limit ${formattedLimit}`,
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

  const minActiveLimit =
    state.threadLimitUsd !== null && options?.threadId
      ? state.threadLimitUsd
      : state.dailyLimitUsd;

  return {
    halted: false,
    scope: null,
    reason: "Within configured budget",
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
}): Promise<KillSwitchCheck> {
  const state = await readBudgetState(options?.budgetFilePath);
  return evaluateKillSwitchFromState(state, options);
}
