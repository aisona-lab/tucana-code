// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off globalConsole:off cryptoRandomUUID:off globalRandom:off -- Zero-Effect pure Node/TS module.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import type { JevAdapterKind } from "@tucana/jev-core";

import { resolveTucanaHome } from "./budget.ts";
import type { GuardianProfile } from "./policy.ts";

export type System1RuntimePreference = "auto" | "mlx" | "ollama" | "lmstudio" | "api";

export type CalibrationMode = "auto" | "shadow";

export interface SavedSystem1Config {
  readonly adapter?: JevAdapterKind;
  readonly baseUrl?: string;
  readonly model?: string;
  readonly timeoutMs?: number;
  readonly runtimePreference?: System1RuntimePreference;
  readonly loraAdapter?: string;
}

export interface TucanaConfigFile {
  readonly system0?: "active" | "dry-run";
  readonly profile?: GuardianProfile;
  readonly calibration_mode?: CalibrationMode;
  readonly onboardingCompleted?: boolean;
  readonly language?: "es" | "en";
  readonly system1?: SavedSystem1Config;
  readonly [key: string]: unknown;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidAdapter(value: unknown): value is JevAdapterKind {
  return value === "local-ollama" || value === "local-openai-compat" || value === "jev-api";
}

function isValidRuntimePreference(value: unknown): value is System1RuntimePreference {
  return (
    value === "auto" ||
    value === "mlx" ||
    value === "ollama" ||
    value === "lmstudio" ||
    value === "api"
  );
}

export function resolveDefaultConfigPath(explicitConfigPath?: string): string {
  const explicit = explicitConfigPath?.trim();
  if (explicit && explicit.length > 0) {
    return explicit;
  }
  const envConfig = process.env.TUCANA_CONFIG_FILE?.trim();
  if (envConfig && envConfig.length > 0) {
    return envConfig;
  }
  return NodePath.join(resolveTucanaHome(), "config.json");
}

function normalizeSavedSystem1(raw: unknown): SavedSystem1Config | undefined {
  if (!isPlainObject(raw)) return undefined;
  const adapter = isValidAdapter(raw.adapter) ? raw.adapter : undefined;
  const baseUrl =
    typeof raw.baseUrl === "string" && raw.baseUrl.trim().length > 0
      ? raw.baseUrl.trim()
      : undefined;
  const model =
    typeof raw.model === "string" && raw.model.trim().length > 0 ? raw.model.trim() : undefined;
  const timeoutMs =
    typeof raw.timeoutMs === "number" && Number.isFinite(raw.timeoutMs) && raw.timeoutMs > 0
      ? raw.timeoutMs
      : undefined;
  const runtimePreference = isValidRuntimePreference(raw.runtimePreference)
    ? raw.runtimePreference
    : undefined;
  const loraAdapter =
    typeof raw.loraAdapter === "string" && raw.loraAdapter.trim().length > 0
      ? raw.loraAdapter.trim()
      : undefined;

  if (
    !adapter &&
    !baseUrl &&
    !model &&
    timeoutMs === undefined &&
    !runtimePreference &&
    !loraAdapter
  ) {
    return undefined;
  }
  return {
    ...(adapter ? { adapter } : {}),
    ...(baseUrl ? { baseUrl } : {}),
    ...(model ? { model } : {}),
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    ...(runtimePreference ? { runtimePreference } : {}),
    ...(loraAdapter ? { loraAdapter } : {}),
  };
}

export async function readTucanaConfig(configFilePath?: string): Promise<TucanaConfigFile> {
  const path = resolveDefaultConfigPath(configFilePath);
  let raw: string;
  try {
    raw = await NodeFSP.readFile(path, "utf8");
  } catch {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!isPlainObject(parsed)) {
    return {};
  }
  const system1 = normalizeSavedSystem1(parsed.system1);
  const { calibration_mode: rawCalibrationMode, ...restParsed } = parsed;
  const calibrationMode: CalibrationMode | undefined =
    rawCalibrationMode === "auto" || rawCalibrationMode === "shadow"
      ? rawCalibrationMode
      : undefined;
  const config: TucanaConfigFile = {
    ...restParsed,
    ...(calibrationMode ? { calibration_mode: calibrationMode } : {}),
    ...(system1 ? { system1 } : {}),
  };
  try {
    const stat = await NodeFSP.stat(path);
    configCache.set(path, { mtimeMs: stat.mtimeMs, size: stat.size, config });
  } catch {
    // Best-effort cache population
  }
  return config;
}

const configCache = new Map<
  string,
  { readonly mtimeMs: number; readonly size: number; readonly config: TucanaConfigFile }
>();

/**
 * Stat-validated config reader for the System 0 hot path so unchanged config files
 * avoid repeated JSON parsing while still picking up external edits immediately.
 */
export async function readTucanaConfigCached(configFilePath?: string): Promise<TucanaConfigFile> {
  const path = resolveDefaultConfigPath(configFilePath);
  let stat: { readonly mtimeMs: number; readonly size: number };
  try {
    stat = await NodeFSP.stat(path);
  } catch {
    configCache.delete(path);
    return {};
  }
  const cached = configCache.get(path);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    return cached.config;
  }
  return readTucanaConfig(path);
}

async function writeFileAtomic(filePath: string, content: string): Promise<void> {
  await NodeFSP.mkdir(NodePath.dirname(filePath), { recursive: true });
  const rand = NodeCrypto.randomUUID().slice(0, 8);
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${rand}`;
  await NodeFSP.writeFile(tmpPath, content, "utf8");
  await NodeFSP.rename(tmpPath, filePath);
}

/**
 * Atomically updates `system1` inside `~/.tucana-code/config.json` while preserving
 * `system0`, `profile`, and any unrelated keys. Pass `null` to remove `system1`.
 */
export async function updateTucanaSystem1Config(
  system1: SavedSystem1Config | null,
  configFilePath?: string,
): Promise<{ readonly filePath: string; readonly config: TucanaConfigFile }> {
  const filePath = resolveDefaultConfigPath(configFilePath);
  const existing = await readTucanaConfig(filePath);
  const next: Record<string, unknown> = { ...existing };

  if (system1 === null) {
    delete next.system1;
  } else {
    const normalized = normalizeSavedSystem1(system1);
    if (normalized) {
      next.system1 = normalized;
    } else {
      delete next.system1;
    }
  }

  await writeFileAtomic(filePath, JSON.stringify(next, null, 2) + "\n");
  configCache.delete(filePath);
  return {
    filePath,
    config: next as TucanaConfigFile,
  };
}

/**
 * Atomically persists `system0`, `profile`, `calibration_mode`, `onboardingCompleted`,
 * and/or `language` to `~/.tucana-code/config.json` while preserving unrelated keys.
 */
export async function updateTucanaModeConfig(
  patch: {
    readonly system0?: "active" | "dry-run";
    readonly profile?: GuardianProfile;
    readonly calibration_mode?: CalibrationMode;
    readonly onboardingCompleted?: boolean;
    readonly language?: "es" | "en";
  },
  configFilePath?: string,
): Promise<{ readonly filePath: string; readonly config: TucanaConfigFile }> {
  const filePath = resolveDefaultConfigPath(configFilePath);
  const existing = await readTucanaConfig(filePath);
  const next: Record<string, unknown> = {
    ...existing,
    ...(patch.system0 !== undefined ? { system0: patch.system0 } : {}),
    ...(patch.profile !== undefined ? { profile: patch.profile } : {}),
    ...(patch.calibration_mode !== undefined ? { calibration_mode: patch.calibration_mode } : {}),
    ...(patch.onboardingCompleted !== undefined
      ? { onboardingCompleted: patch.onboardingCompleted }
      : {}),
    ...(patch.language !== undefined ? { language: patch.language } : {}),
  };
  await writeFileAtomic(filePath, JSON.stringify(next, null, 2) + "\n");
  configCache.delete(filePath);
  return {
    filePath,
    config: next as TucanaConfigFile,
  };
}
