import * as NodeOS from "node:os";
import * as Clock from "effect/Clock";
import * as Config from "effect/Config";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Random from "effect/Random";
import * as Schema from "effect/Schema";

import {
  readControlTowerSnapshot,
  recordTraceFeedback,
  type ControlTowerSnapshot,
  type RecordTraceFeedbackResult,
} from "@tucana/guardian";

export const TUCANA_STATUS_PATH = "/api/tucana/status";
export const TUCANA_BUDGET_PATH = "/api/tucana/budget";
export const TUCANA_MODE_PATH = "/api/tucana/mode";
export const TUCANA_TELEMETRY_PATH = "/api/tucana/telemetry";
export const TUCANA_FEEDBACK_PATH = "/api/tucana/feedback";
export const DEFAULT_TUCANA_LAB_URL = "http://127.0.0.1:3774";
export const DEFAULT_LAB_PROBE_TIMEOUT_MS = 300;

export const SUPPORTED_LOCAL_CURRENCIES = [
  "USD",
  "MXN",
  "COP",
  "ARS",
  "BRL",
  "CLP",
  "PEN",
  "EUR",
] as const;

export const LocalCurrencySchema = Schema.Literals(SUPPORTED_LOCAL_CURRENCIES);
export type LocalCurrency = Schema.Schema.Type<typeof LocalCurrencySchema>;

export const TucanaSystem0ModeSchema = Schema.Literals(["active", "dry-run"]);
export type TucanaSystem0Mode = Schema.Schema.Type<typeof TucanaSystem0ModeSchema>;

export const TucanaGuardianProfileSchema = Schema.Literals(["balanced", "strict"]);
export type TucanaGuardianProfile = Schema.Schema.Type<typeof TucanaGuardianProfileSchema>;

export const TucanaFeedbackStatusSchema = Schema.Literals([
  "approved",
  "overridden",
  "corrected_label",
]);
export type TucanaFeedbackStatus = Schema.Schema.Type<typeof TucanaFeedbackStatusSchema>;

const NonNegativeFiniteLimitSchema = Schema.NullOr(
  Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
);

const isNonBlankTraceId = Schema.makeFilter(
  (value: string) => value.trim().length > 0 || "traceId must be a non-blank string.",
);

export const TucanaBudgetUpdateRequestSchema = Schema.Struct({
  currency: LocalCurrencySchema,
  threadLimitUsd: NonNegativeFiniteLimitSchema,
  dailyLimitUsd: NonNegativeFiniteLimitSchema,
});
export type TucanaBudgetUpdateRequest = Schema.Schema.Type<typeof TucanaBudgetUpdateRequestSchema>;

export const TucanaModeUpdateRequestSchema = Schema.Struct({
  system0: Schema.optional(TucanaSystem0ModeSchema),
  profile: Schema.optional(TucanaGuardianProfileSchema),
});
export type TucanaModeUpdateRequest = Schema.Schema.Type<typeof TucanaModeUpdateRequestSchema>;

export const TucanaFeedbackRequestSchema = Schema.Struct({
  traceId: Schema.String.check(isNonBlankTraceId),
  status: TucanaFeedbackStatusSchema,
  correctedLabel: Schema.optional(Schema.Unknown),
  notes: Schema.optional(Schema.String),
});
export type TucanaFeedbackRequest = Schema.Schema.Type<typeof TucanaFeedbackRequestSchema>;

export const decodeTucanaBudgetUpdateRequest = Schema.decodeUnknownEffect(
  TucanaBudgetUpdateRequestSchema,
);
export const decodeTucanaModeUpdateRequest = Schema.decodeUnknownEffect(
  TucanaModeUpdateRequestSchema,
);
export const decodeTucanaFeedbackRequest = Schema.decodeUnknownEffect(
  TucanaFeedbackRequestSchema,
);

export class TucanaControlTowerError extends Schema.TaggedError<TucanaControlTowerError>()(
  "TucanaControlTowerError",
  { cause: Schema.Defect() },
) {}

const DEFAULT_FX_RATES: Readonly<Record<LocalCurrency, number>> = {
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

const SUPPORTED_CURRENCIES: ReadonlySet<string> = new Set<LocalCurrency>(
  SUPPORTED_LOCAL_CURRENCIES,
);

export interface TucanaBudgetStatus {
  readonly currency: LocalCurrency;
  readonly todaySpendUsd: number;
  readonly dailyLimitUsd: number | null;
  readonly threadLimitUsd: number | null;
  readonly formattedDailySpend: string;
  readonly formattedDailyLimit: string | null;
  readonly formattedThreadLimit: string | null;
  readonly summary: string;
}

export interface TucanaStatus {
  readonly system0: TucanaSystem0Mode;
  readonly profile: TucanaGuardianProfile;
  readonly budget: TucanaBudgetStatus | null;
  readonly recentTraceCount: number;
  readonly labUrl: string;
  readonly labReachable: boolean;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isLocalCurrency(value: unknown): value is LocalCurrency {
  return typeof value === "string" && SUPPORTED_CURRENCIES.has(value);
}

function normalizeNumberMap(raw: unknown): Record<string, number> {
  if (!isPlainObject(raw)) return {};
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "number" && Number.isFinite(value)) {
      out[key] = value;
    }
  }
  return out;
}

export function formatTucanaLocalCurrency(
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

const TUCANA_HOOK_COMMAND_PATTERN = /@tucana\/code\b|tucana-code\b|\bclaude-pretool\b/i;
const DRY_RUN_FLAG_PATTERN = /(?:^|\s)--dry-run(?:\s|$)/;
const PROFILE_FLAG_PATTERN = /(?:^|\s)--profile(?:=|\s+)(balanced|strict)(?=\s|$)/i;

/**
 * Inspects a Claude `settings.json` payload (or Tucana config payload) for a configured
 * System 0 `PreToolUse` hook command. Returns `"active"`, `"dry-run"`, or `null` if absent.
 */
export function parseSystem0StateFromSettingsJson(raw: string): TucanaSystem0Mode | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isPlainObject(parsed)) return null;

  const hooks = parsed.hooks;
  if (isPlainObject(hooks) && Array.isArray(hooks.PreToolUse)) {
    let foundDryRun = false;
    for (const matcherEntry of hooks.PreToolUse) {
      if (!isPlainObject(matcherEntry) || !Array.isArray(matcherEntry.hooks)) {
        continue;
      }
      for (const hook of matcherEntry.hooks) {
        if (!isPlainObject(hook) || typeof hook.command !== "string") {
          continue;
        }
        if (!TUCANA_HOOK_COMMAND_PATTERN.test(hook.command)) {
          continue;
        }
        if (DRY_RUN_FLAG_PATTERN.test(hook.command)) {
          foundDryRun = true;
        } else {
          return "active";
        }
      }
    }
    if (foundDryRun) {
      return "dry-run";
    }
  }

  if (parsed.system0 === "active" || parsed.system0 === "dry-run") {
    return parsed.system0;
  }
  if (typeof parsed.dryRun === "boolean") {
    return parsed.dryRun ? "dry-run" : "active";
  }

  return null;
}

/**
 * Inspects a Tucana `config.json` or Claude `settings.json` payload for a configured
 * Guardian profile (`"balanced"` | `"strict"`). Returns `null` if absent.
 */
export function parseProfileFromConfigJson(raw: string): TucanaGuardianProfile | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isPlainObject(parsed)) return null;

  if (parsed.profile === "balanced" || parsed.profile === "strict") {
    return parsed.profile;
  }

  const hooks = parsed.hooks;
  if (isPlainObject(hooks) && Array.isArray(hooks.PreToolUse)) {
    for (const matcherEntry of hooks.PreToolUse) {
      if (!isPlainObject(matcherEntry) || !Array.isArray(matcherEntry.hooks)) {
        continue;
      }
      for (const hook of matcherEntry.hooks) {
        if (!isPlainObject(hook) || typeof hook.command !== "string") {
          continue;
        }
        if (!TUCANA_HOOK_COMMAND_PATTERN.test(hook.command)) {
          continue;
        }
        const match = PROFILE_FLAG_PATTERN.exec(hook.command);
        if (match?.[1]) {
          const normalized = match[1].toLowerCase();
          if (normalized === "balanced" || normalized === "strict") {
            return normalized;
          }
        }
      }
    }
  }

  return null;
}

/**
 * Adds or removes `--dry-run` on a Tucana Claude PreToolUse hook command string.
 */
export function syncHookCommandDryRunFlag(command: string, mode: TucanaSystem0Mode): string {
  if (mode === "dry-run") {
    if (DRY_RUN_FLAG_PATTERN.test(command)) {
      return command;
    }
    return `${command.trimEnd()} --dry-run`;
  }
  if (!DRY_RUN_FLAG_PATTERN.test(command)) {
    return command;
  }
  return command
    .replace(/(?:^|\s)--dry-run(?=\s|$)/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Syncs `--dry-run` inside any existing Tucana `PreToolUse` hook entry in a Claude
 * `settings.json` payload while preserving all unrelated keys and hook entries.
 * Returns the updated JSON string when modified, or `null` when no Tucana hook entry
 * exists or no change was required.
 */
export function syncClaudeSettingsJsonDryRun(raw: string, mode: TucanaSystem0Mode): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isPlainObject(parsed)) return null;

  const hooks = parsed.hooks;
  if (!isPlainObject(hooks) || !Array.isArray(hooks.PreToolUse)) {
    return null;
  }

  let modified = false;
  const nextPreToolUse = hooks.PreToolUse.map((matcherEntry) => {
    if (!isPlainObject(matcherEntry) || !Array.isArray(matcherEntry.hooks)) {
      return matcherEntry;
    }
    let entryChanged = false;
    const nextEntryHooks = matcherEntry.hooks.map((hook) => {
      if (!isPlainObject(hook) || typeof hook.command !== "string") {
        return hook;
      }
      if (!TUCANA_HOOK_COMMAND_PATTERN.test(hook.command)) {
        return hook;
      }
      const nextCommand = syncHookCommandDryRunFlag(hook.command, mode);
      if (nextCommand === hook.command) {
        return hook;
      }
      entryChanged = true;
      modified = true;
      return {
        ...hook,
        command: nextCommand,
      };
    });
    if (!entryChanged) {
      return matcherEntry;
    }
    return {
      ...matcherEntry,
      hooks: nextEntryHooks,
    };
  });

  if (!modified) {
    return null;
  }

  const nextSettings: Record<string, unknown> = {
    ...parsed,
    hooks: {
      ...hooks,
      PreToolUse: nextPreToolUse,
    },
  };
  return `${JSON.stringify(nextSettings, null, 2)}\n`;
}

/**
 * Tolerantly counts non-empty lines in a JSONL trace file payload.
 */
export function countNonEmptyLines(raw: string): number {
  let count = 0;
  for (const line of raw.split(/\r?\n/)) {
    if (line.trim().length > 0) {
      count += 1;
    }
  }
  return count;
}

/**
 * Tolerantly parses `~/.tucana-code/budget.json` into a formatted local-currency summary.
 * Returns `null` if the payload is malformed or not a valid JSON object.
 */
export function parseTucanaBudgetStatus(
  raw: string,
  todayUtcDay: string,
): TucanaBudgetStatus | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isPlainObject(parsed)) {
    return null;
  }

  const currency: LocalCurrency = isLocalCurrency(parsed.currency) ? parsed.currency : "USD";
  const fxRates: Record<LocalCurrency, number> = { ...DEFAULT_FX_RATES };
  if (isPlainObject(parsed.fxRates)) {
    for (const [key, value] of Object.entries(parsed.fxRates)) {
      if (
        isLocalCurrency(key) &&
        typeof value === "number" &&
        Number.isFinite(value) &&
        value > 0
      ) {
        fxRates[key] = value;
      }
    }
  }

  let todaySpendUsd = 0;
  if (isPlainObject(parsed.dailySpendUsd)) {
    const rawToday = parsed.dailySpendUsd[todayUtcDay];
    if (typeof rawToday === "number" && Number.isFinite(rawToday) && rawToday >= 0) {
      todaySpendUsd = rawToday;
    }
  }

  const dailyLimitUsd =
    typeof parsed.dailyLimitUsd === "number" &&
    Number.isFinite(parsed.dailyLimitUsd) &&
    parsed.dailyLimitUsd >= 0
      ? parsed.dailyLimitUsd
      : null;
  const threadLimitUsd =
    typeof parsed.threadLimitUsd === "number" &&
    Number.isFinite(parsed.threadLimitUsd) &&
    parsed.threadLimitUsd >= 0
      ? parsed.threadLimitUsd
      : null;

  const formattedDailySpend = formatTucanaLocalCurrency(todaySpendUsd, currency, fxRates);
  const formattedDailyLimit =
    dailyLimitUsd !== null ? formatTucanaLocalCurrency(dailyLimitUsd, currency, fxRates) : null;
  const formattedThreadLimit =
    threadLimitUsd !== null ? formatTucanaLocalCurrency(threadLimitUsd, currency, fxRates) : null;
  const summary =
    formattedDailyLimit !== null
      ? `${formattedDailySpend} / ${formattedDailyLimit}`
      : formattedDailySpend;

  return {
    currency,
    todaySpendUsd,
    dailyLimitUsd,
    threadLimitUsd,
    formattedDailySpend,
    formattedDailyLimit,
    formattedThreadLimit,
    summary,
  };
}

export interface ReadTucanaStatusOptions {
  readonly cwd?: string;
  readonly homeDir?: string;
  readonly tucanaHome?: string;
  readonly todayUtcDay?: string;
  readonly traceFilePath?: string;
  readonly labUrl?: string;
  readonly labProbeTimeoutMs?: number;
  readonly probeLabReachable?: (labUrl: string) => Effect.Effect<boolean>;
}

const readFileStringOrNull = Effect.fn("tucanaStatus.readFileStringOrNull")(function* (
  filePath: string,
) {
  const fs = yield* FileSystem.FileSystem;
  return yield* fs.readFileString(filePath).pipe(Effect.orElseSucceed(() => null));
});

const readEnvStringOption = (name: string) =>
  Config.option(Config.String(name)).pipe(
    Effect.map(Option.getOrUndefined),
    Effect.orElseSucceed(() => undefined),
  );

const writeFileAtomic = Effect.fn("tucanaStatus.writeFileAtomic")(function* (
  filePath: string,
  content: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const dir = path.dirname(filePath);
  yield* fs.makeDirectory(dir, { recursive: true });
  const now = yield* Clock.currentTimeMillis;
  const nonce = yield* Random.nextIntBetween(0, 0x7fffffff);
  const tmpPath = path.join(
    dir,
    `.${path.basename(filePath)}.tmp-${process.pid}-${now}-${nonce.toString(16)}`,
  );
  yield* fs.writeFileString(tmpPath, content).pipe(
    Effect.andThen(fs.rename(tmpPath, filePath)),
    Effect.onError(() => fs.remove(tmpPath, { force: true }).pipe(Effect.ignore)),
  );
});

const resolveTucanaPaths = Effect.fn("tucanaStatus.resolveTucanaPaths")(function* (
  options?: ReadTucanaStatusOptions,
) {
  const path = yield* Path.Path;
  const envHome = options?.homeDir ?? (yield* readEnvStringOption("HOME"));
  const homeDir = envHome?.trim() || NodeOS.homedir();
  const envTucanaHome = options?.tucanaHome ?? (yield* readEnvStringOption("TUCANA_HOME"));
  const tucanaHome = envTucanaHome?.trim() || path.join(homeDir, ".tucana-code");

  const claudeSettingsCandidates: Array<string> = [];
  const pushUnique = (candidate: string) => {
    const resolved = path.resolve(candidate);
    if (!claudeSettingsCandidates.includes(resolved)) {
      claudeSettingsCandidates.push(resolved);
    }
  };
  if (options?.cwd) {
    pushUnique(path.join(options.cwd, ".claude", "settings.json"));
  }
  pushUnique(path.join(homeDir, ".claude", "settings.json"));
  pushUnique(path.join(tucanaHome, "settings.json"));

  const configPath = path.join(tucanaHome, "config.json");
  const budgetPath = path.join(tucanaHome, "budget.json");

  let tracePath = options?.traceFilePath?.trim();
  if (!tracePath) {
    if (options?.tucanaHome === undefined) {
      const envTraceFile = yield* readEnvStringOption("TUCANA_TRACE_FILE");
      if (envTraceFile && envTraceFile.trim().length > 0) {
        tracePath = envTraceFile.trim();
      }
    }
  }
  if (!tracePath) {
    tracePath = path.join(tucanaHome, "traces", "decision-trace.jsonl");
  }

  return {
    homeDir,
    tucanaHome,
    claudeSettingsCandidates,
    configPath,
    budgetPath,
    tracePath,
  } as const;
});

/**
 * Fast, non-blocking reachability probe for Tucana Lab with a short timeout (~300ms).
 * Never throws; returns `false` on refusal, error, or timeout.
 */
export const probeTucanaLabReachable = Effect.fn("tucanaStatus.probeTucanaLabReachable")(function* (
  labUrl: string,
  timeoutMs: number = DEFAULT_LAB_PROBE_TIMEOUT_MS,
  fetchImpl: typeof fetch = fetch,
) {
  const normalizedBase = labUrl.replace(/\/+$/, "");
  const healthUrl = `${normalizedBase}/api/health`;
  return yield* Effect.tryPromise({
    try: async (signal) => {
      const response = await fetchImpl(healthUrl, { method: "GET", signal });
      await response.body?.cancel().catch(() => undefined);
      return response.ok;
    },
    catch: () => false,
  }).pipe(
    Effect.timeoutOption(Duration.millis(timeoutMs)),
    Effect.map(Option.getOrElse(() => false)),
    Effect.orElseSucceed(() => false),
  );
});

export const readTucanaStatus = Effect.fn("tucanaStatus.readTucanaStatus")(function* (
  options?: ReadTucanaStatusOptions,
): Effect.fn.Return<TucanaStatus, never, FileSystem.FileSystem | Path.Path> {
  const paths = yield* resolveTucanaPaths(options);
  const envLabUrl = options?.labUrl ?? (yield* readEnvStringOption("TUCANA_LAB_URL"));
  const labUrl = envLabUrl?.trim() || DEFAULT_TUCANA_LAB_URL;
  const probeTimeoutMs = options?.labProbeTimeoutMs ?? DEFAULT_LAB_PROBE_TIMEOUT_MS;

  const settingsCandidates = [...paths.claudeSettingsCandidates, paths.configPath];
  const candidateContents = yield* Effect.forEach(settingsCandidates, (candidate) =>
    readFileStringOrNull(candidate),
  );

  let system0: TucanaSystem0Mode = "dry-run";
  for (const raw of candidateContents) {
    if (raw === null) continue;
    const detected = parseSystem0StateFromSettingsJson(raw);
    if (detected !== null) {
      system0 = detected;
      break;
    }
  }

  const configRaw = candidateContents[candidateContents.length - 1] ?? null;
  let profile: TucanaGuardianProfile | null =
    configRaw !== null ? parseProfileFromConfigJson(configRaw) : null;
  if (profile === null) {
    for (const raw of candidateContents.slice(0, -1)) {
      if (raw === null) continue;
      const detected = parseProfileFromConfigJson(raw);
      if (detected !== null) {
        profile = detected;
        break;
      }
    }
  }
  if (profile === null) {
    const envProfile =
      options?.tucanaHome === undefined
        ? (yield* readEnvStringOption("TUCANA_PROFILE"))?.trim().toLowerCase()
        : undefined;
    profile = envProfile === "strict" ? "strict" : "balanced";
  }

  const todayUtcDay = options?.todayUtcDay ?? DateTime.formatIsoDateUtc(yield* DateTime.now);
  const [rawBudget, rawTrace, labReachable] = yield* Effect.all(
    [
      readFileStringOrNull(paths.budgetPath),
      readFileStringOrNull(paths.tracePath),
      options?.probeLabReachable
        ? options.probeLabReachable(labUrl).pipe(Effect.orElseSucceed(() => false))
        : probeTucanaLabReachable(labUrl, probeTimeoutMs),
    ],
    { concurrency: "unbounded" },
  );

  const budget = rawBudget !== null ? parseTucanaBudgetStatus(rawBudget, todayUtcDay) : null;
  const recentTraceCount = rawTrace !== null ? countNonEmptyLines(rawTrace) : 0;

  return {
    system0,
    profile,
    budget,
    recentTraceCount,
    labUrl,
    labReachable,
  } satisfies TucanaStatus;
});

function parsePlainJsonObject(raw: string | null): Record<string, unknown> {
  if (raw === null) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return isPlainObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function serializePrettyJson(value: Record<string, unknown>): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/**
 * Atomically updates `~/.tucana-code/budget.json` matching `@tucana/guardian` `BudgetState`
 * format while preserving existing spend, fxRates, usageEntries, and any extra metadata.
 * Returns the updated `TucanaStatus`.
 */
export const updateTucanaBudget = Effect.fn("tucanaStatus.updateTucanaBudget")(function* (
  input: TucanaBudgetUpdateRequest,
  options?: ReadTucanaStatusOptions,
) {
  const paths = yield* resolveTucanaPaths(options);
  const existingRaw = yield* readFileStringOrNull(paths.budgetPath);
  const existingObj = parsePlainJsonObject(existingRaw);

  const fxRates: Record<LocalCurrency, number> = { ...DEFAULT_FX_RATES };
  if (isPlainObject(existingObj.fxRates)) {
    for (const [key, value] of Object.entries(existingObj.fxRates)) {
      if (
        isLocalCurrency(key) &&
        typeof value === "number" &&
        Number.isFinite(value) &&
        value > 0
      ) {
        fxRates[key] = value;
      }
    }
  }

  const nextBudgetState: Record<string, unknown> = {
    ...existingObj,
    schemaVersion: "0.1.0",
    currency: input.currency,
    fxRates,
    threadLimitUsd: input.threadLimitUsd,
    dailyLimitUsd: input.dailyLimitUsd,
    dailySpendUsd: normalizeNumberMap(existingObj.dailySpendUsd),
    threadSpendUsd: normalizeNumberMap(existingObj.threadSpendUsd),
    dailySpendSource: isPlainObject(existingObj.dailySpendSource)
      ? existingObj.dailySpendSource
      : {},
    spendSourceByThread: isPlainObject(existingObj.spendSourceByThread)
      ? existingObj.spendSourceByThread
      : {},
    usageEntries: Array.isArray(existingObj.usageEntries) ? existingObj.usageEntries : [],
  };

  yield* writeFileAtomic(paths.budgetPath, serializePrettyJson(nextBudgetState));
  return yield* readTucanaStatus(options);
});

/**
 * Atomically persists `system0` and/or `profile` to `~/.tucana-code/config.json` (preserving
 * unrelated keys) and syncs the `--dry-run` flag in any existing Claude `settings.json`
 * Tucana `PreToolUse` hook entry. Returns the updated `TucanaStatus`.
 */
export const updateTucanaMode = Effect.fn("tucanaStatus.updateTucanaMode")(function* (
  input: TucanaModeUpdateRequest,
  options?: ReadTucanaStatusOptions,
) {
  const paths = yield* resolveTucanaPaths(options);
  const existingConfigRaw = yield* readFileStringOrNull(paths.configPath);
  const existingConfig = parsePlainJsonObject(existingConfigRaw);

  const nextConfig: Record<string, unknown> = {
    ...existingConfig,
    ...(input.system0 !== undefined ? { system0: input.system0 } : {}),
    ...(input.profile !== undefined ? { profile: input.profile } : {}),
  };

  yield* writeFileAtomic(paths.configPath, serializePrettyJson(nextConfig));

  if (input.system0 !== undefined) {
    for (const candidate of paths.claudeSettingsCandidates) {
      const rawSettings = yield* readFileStringOrNull(candidate);
      if (rawSettings === null) continue;
      const updatedSettings = syncClaudeSettingsJsonDryRun(rawSettings, input.system0);
      if (updatedSettings !== null) {
        yield* writeFileAtomic(candidate, updatedSettings);
      }
    }
  }

  return yield* readTucanaStatus(options);
});

export interface ReadTucanaTelemetryOptions extends ReadTucanaStatusOptions {
  readonly limit?: number;
  readonly currency?: LocalCurrency;
}

export interface TucanaFeedbackResponse {
  readonly ok: true;
  readonly feedbackFilePath: string;
  readonly record: RecordTraceFeedbackResult["record"];
  readonly telemetry: ControlTowerSnapshot;
}

export const readTucanaTelemetry = Effect.fn("tucanaStatus.readTucanaTelemetry")(function* (
  options?: ReadTucanaTelemetryOptions,
) {
  const paths = yield* resolveTucanaPaths(options);
  const todayUtcDay = options?.todayUtcDay ?? DateTime.formatIsoDateUtc(yield* DateTime.now);
  const rawBudget = yield* readFileStringOrNull(paths.budgetPath);
  const parsedBudget = rawBudget !== null ? parseTucanaBudgetStatus(rawBudget, todayUtcDay) : null;
  const currency = options?.currency ?? parsedBudget?.currency ?? "USD";

  return yield* Effect.tryPromise({
    try: () =>
      readControlTowerSnapshot({
        traceFilePath: paths.tracePath,
        currency,
        ...(options?.limit !== undefined ? { limit: options.limit } : {}),
      }),
    catch: (cause) => new TucanaControlTowerError({ cause }),
  });
});

export const recordTucanaFeedback = Effect.fn("tucanaStatus.recordTucanaFeedback")(function* (
  input: TucanaFeedbackRequest,
  options?: ReadTucanaTelemetryOptions,
) {
  const paths = yield* resolveTucanaPaths(options);
  const reviewedAt = DateTime.formatIso(yield* DateTime.now);
  const saved = yield* Effect.tryPromise({
    try: () =>
      recordTraceFeedback({
        traceId: input.traceId.trim(),
        status: input.status,
        ...(input.correctedLabel !== undefined ? { correctedLabel: input.correctedLabel } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        traceFilePath: paths.tracePath,
        reviewedAt,
      }),
    catch: (cause) => new TucanaControlTowerError({ cause }),
  });
  const telemetry = yield* readTucanaTelemetry(options);
  return {
    ok: true,
    feedbackFilePath: saved.feedbackFilePath,
    record: saved.record,
    telemetry,
  } satisfies TucanaFeedbackResponse;
});

