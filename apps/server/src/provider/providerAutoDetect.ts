// @effect-diagnostics nodeBuiltinImport:off -- inspects host PATH executables without spawning child processes
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import {
  DEFAULT_MODEL,
  DEFAULT_MODEL_BY_PROVIDER,
  ProviderDriverKind,
  ProviderInstanceId,
  type ModelSelection,
  type ServerSettings,
} from "@tucana/contracts";
import * as HostProcess from "@tucana/shared/HostProcess";
import * as Effect from "effect/Effect";

export interface SupportedProviderSpec {
  readonly driverKind: ProviderDriverKind;
  readonly defaultInstanceId: ProviderInstanceId;
  readonly defaultBinary: string;
  readonly defaultModel: string;
}

const CLAUDE_DRIVER = ProviderDriverKind.make("claudeAgent");
const OPENCODE_DRIVER = ProviderDriverKind.make("opencode");
const CODEX_DRIVER = ProviderDriverKind.make("codex");

/**
 * Tucana Code supported provider CLIs in autodetection preference order.
 * Checks Claude Code first, then OpenCode, then Codex.
 */
export const TUCANA_SUPPORTED_PROVIDERS: ReadonlyArray<SupportedProviderSpec> = [
  {
    driverKind: CLAUDE_DRIVER,
    defaultInstanceId: ProviderInstanceId.make("claudeAgent"),
    defaultBinary: "claude",
    defaultModel: DEFAULT_MODEL_BY_PROVIDER[CLAUDE_DRIVER] ?? "claude-opus-5-5",
  },
  {
    driverKind: OPENCODE_DRIVER,
    defaultInstanceId: ProviderInstanceId.make("opencode"),
    defaultBinary: "opencode",
    defaultModel: DEFAULT_MODEL_BY_PROVIDER[OPENCODE_DRIVER] ?? "openai/gpt-5",
  },
  {
    driverKind: CODEX_DRIVER,
    defaultInstanceId: ProviderInstanceId.make("codex"),
    defaultBinary: "codex",
    defaultModel: DEFAULT_MODEL_BY_PROVIDER[CODEX_DRIVER] ?? DEFAULT_MODEL,
  },
];

const SUPPORTED_SPEC_BY_DRIVER = new Map<ProviderDriverKind, SupportedProviderSpec>(
  TUCANA_SUPPORTED_PROVIDERS.map((spec) => [spec.driverKind, spec] as const),
);

export interface DetectedProviderBinary {
  readonly instanceId: ProviderInstanceId;
  readonly driverKind: ProviderDriverKind;
  readonly binaryPath: string;
  readonly resolvedPath: string;
  readonly defaultModel: string;
}

export type ExecutableResolver = (
  binary: string,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
) => Promise<string | null>;

function expandLeadingTilde(filePath: string, homeDir: string): string {
  if (filePath === "~") return homeDir;
  if (filePath.startsWith("~/") || filePath.startsWith("~\\")) {
    return NodePath.join(homeDir, filePath.slice(2));
  }
  return filePath;
}

async function isExecutableFile(candidate: string, platform: NodeJS.Platform): Promise<boolean> {
  try {
    const stat = await NodeFS.promises.stat(candidate);
    if (!stat.isFile()) return false;
    if (platform === "win32") return true;
    await NodeFS.promises.access(candidate, NodeFS.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function windowsCandidates(command: string, env: NodeJS.ProcessEnv): ReadonlyArray<string> {
  const pathExt = (env.PATHEXT ?? ".EXE;.CMD;.BAT;.COM")
    .split(";")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  const ext = NodePath.win32.extname(command);
  if (ext.length > 0) {
    return [command];
  }
  return [command, ...pathExt.map((suffix) => `${command}${suffix}`)];
}

export async function resolveHostExecutable(
  binary: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = HostProcess.Platform.defaultValue(),
): Promise<string | null> {
  const trimmed = binary.trim();
  if (trimmed.length === 0) return null;

  const homeDir = env.HOME?.trim() || env.USERPROFILE?.trim() || NodeOS.homedir();
  const expanded = expandLeadingTilde(trimmed, homeDir);
  const pathApi = platform === "win32" ? NodePath.win32 : NodePath.posix;
  const names = platform === "win32" ? windowsCandidates(expanded, env) : [expanded];

  if (expanded.includes("/") || expanded.includes("\\")) {
    for (const candidate of names) {
      if (await isExecutableFile(candidate, platform)) {
        return candidate;
      }
    }
    return null;
  }

  const rawPath =
    platform === "win32" ? (env.Path ?? env.PATH ?? "") : (env.PATH ?? env.Path ?? "");
  const delimiter = platform === "win32" ? ";" : ":";
  const seenDirs = new Set<string>();

  for (const rawDir of rawPath.split(delimiter)) {
    const dir = rawDir.trim().replace(/^"(.*)"$/, "$1");
    if (dir.length === 0 || seenDirs.has(dir)) continue;
    seenDirs.add(dir);
    for (const name of names) {
      const candidate = pathApi.join(dir, name);
      if (await isExecutableFile(candidate, platform)) {
        return candidate;
      }
    }
  }

  return null;
}

function readConfiguredBinaryPath(config: unknown, fallback: string): string {
  if (typeof config === "object" && config !== null && !Array.isArray(config)) {
    const binaryPath = (config as Record<string, unknown>).binaryPath;
    if (typeof binaryPath === "string" && binaryPath.trim().length > 0) {
      return binaryPath.trim();
    }
  }
  return fallback;
}

export interface DetectProviderOptions {
  readonly settings?: Pick<ServerSettings, "providerInstances">;
  readonly env?: NodeJS.ProcessEnv;
  readonly platform?: NodeJS.Platform;
  readonly resolveExecutable?: ExecutableResolver;
}

interface CandidateProviderBinary {
  readonly instanceId: ProviderInstanceId;
  readonly driverKind: ProviderDriverKind;
  readonly binaryPath: string;
  readonly defaultModel: string;
}

function buildProviderDetectionCandidates(
  settings?: Pick<ServerSettings, "providerInstances">,
): ReadonlyArray<CandidateProviderBinary> {
  const instances = settings?.providerInstances ?? {};
  const candidates: Array<CandidateProviderBinary> = [];
  const seenIds = new Set<string>();

  for (const spec of TUCANA_SUPPORTED_PROVIDERS) {
    const configured = Object.hasOwn(instances, spec.defaultInstanceId)
      ? instances[spec.defaultInstanceId]
      : undefined;
    seenIds.add(spec.defaultInstanceId);
    if (configured?.enabled === false) {
      continue;
    }
    candidates.push({
      instanceId: spec.defaultInstanceId,
      driverKind: spec.driverKind,
      binaryPath: readConfiguredBinaryPath(configured?.config, spec.defaultBinary),
      defaultModel: spec.defaultModel,
    });
  }

  // Also inspect any enabled custom instances for supported Tucana drivers.
  for (const [rawId, instance] of Object.entries(instances)) {
    if (seenIds.has(rawId) || instance.enabled === false) continue;
    const spec = SUPPORTED_SPEC_BY_DRIVER.get(instance.driver);
    if (!spec) continue;
    candidates.push({
      instanceId: ProviderInstanceId.make(rawId),
      driverKind: spec.driverKind,
      binaryPath: readConfiguredBinaryPath(instance.config, spec.defaultBinary),
      defaultModel: spec.defaultModel,
    });
  }

  return candidates;
}

/**
 * Scans host `PATH` and configured provider binary paths to find the first installed,
 * enabled Tucana provider CLI (`claude`, `opencode`, `codex`).
 */
export const detectAvailableProviderBinary = Effect.fn(
  "providerAutoDetect.detectAvailableProviderBinary",
)(function* (
  options?: DetectProviderOptions,
): Effect.fn.Return<DetectedProviderBinary | null> {
  const env = options?.env ?? process.env;
  const platform = options?.platform ?? (yield* HostProcess.Platform);
  const resolveExecutable = options?.resolveExecutable ?? resolveHostExecutable;
  const candidates = buildProviderDetectionCandidates(options?.settings);

  for (const candidate of candidates) {
    const resolvedPath = yield* Effect.promise(() =>
      resolveExecutable(candidate.binaryPath, env, platform),
    );
    if (resolvedPath !== null) {
      return {
        instanceId: candidate.instanceId,
        driverKind: candidate.driverKind,
        binaryPath: candidate.binaryPath,
        resolvedPath,
        defaultModel: candidate.defaultModel,
      };
    }
  }

  return null;
});

/**
 * Resolves a genuinely available provider & default model for auto-bootstrapping a thread.
 * Returns `null` when no supported provider CLI is installed/enabled on the host.
 */
export const selectAutoBootstrapModelSelection = Effect.fn(
  "providerAutoDetect.selectAutoBootstrapModelSelection",
)(function* (options?: DetectProviderOptions): Effect.fn.Return<ModelSelection | null> {
  const detected = yield* detectAvailableProviderBinary(options);
  if (detected === null) {
    return null;
  }
  return {
    instanceId: detected.instanceId,
    model: detected.defaultModel,
  };
});
