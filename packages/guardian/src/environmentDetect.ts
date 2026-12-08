// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off -- Zero-Effect pure Node/TS module.
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { detectLocaleCurrency, type LocalCurrency } from "./budget.ts";
import {
  DEFAULT_LMSTUDIO_URL,
  DEFAULT_MLX_URL,
  DEFAULT_OLLAMA_URL,
  discoverSystem1Models,
} from "./system1.ts";

export type Big4AgentId = "claude" | "codex" | "gemini" | "grok";
export type AgentIntegrationKind = "native_hook" | "shell_guard_byok";

export interface DetectedAgentCli {
  readonly id: Big4AgentId;
  readonly label: string;
  readonly binary: string;
  readonly installed: boolean;
  readonly resolvedPath: string | null;
  readonly integrationKind: AgentIntegrationKind;
  readonly hookSupported: boolean;
  readonly hookConfigPath: string | null;
}

export interface DetectedLocalRuntime {
  readonly runtime: "ollama" | "lmstudio" | "mlx";
  readonly label: string;
  readonly adapter: "local-ollama" | "local-openai-compat";
  readonly baseUrl: string;
  readonly reachable: boolean;
  readonly models: ReadonlyArray<string>;
  readonly error?: string;
}

export interface LocalRuntimeProbeSnapshot {
  readonly checkedAt: string;
  readonly runtimes: ReadonlyArray<DetectedLocalRuntime>;
  readonly xaiConfigured: boolean;
}

export interface PreferredLocale {
  readonly language: "es" | "en";
  readonly currency: LocalCurrency;
}

async function isExecutableBinary(filePath: string): Promise<boolean> {
  try {
    const stat = await NodeFSP.stat(filePath);
    if (!stat.isFile()) return false;
    await NodeFSP.access(filePath, NodeFS.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export async function findBinaryInPath(
  binaryName: string,
  options?: {
    readonly pathEnv?: string;
    readonly platform?: NodeJS.Platform;
    readonly pathExtEnv?: string;
  },
): Promise<string | null> {
  const pathEnv = options?.pathEnv ?? process.env.PATH ?? "";
  if (!pathEnv) return null;
  // oxlint-disable-next-line tucana/no-global-process-runtime -- Zero-Effect pure Node/TS module.
  const platform = options?.platform ?? process.platform;
  const exts =
    platform === "win32"
      ? (options?.pathExtEnv ?? process.env.PATHEXT ?? ".EXE;.CMD;.BAT")
          .split(";")
          .map((ext) => ext.trim())
          .filter((ext) => ext.length > 0)
      : [""];

  for (const dir of pathEnv.split(NodePath.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const fileName =
        ext && !binaryName.toLowerCase().endsWith(ext.toLowerCase())
          ? `${binaryName}${ext}`
          : binaryName;
      const candidate = NodePath.join(dir, fileName);
      if (await isExecutableBinary(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

export function resolveCodexHooksFilePath(options?: {
  readonly explicitPath?: string;
  readonly homeDir?: string;
  readonly env?: NodeJS.ProcessEnv;
}): string {
  const explicit = options?.explicitPath?.trim();
  if (explicit && explicit.length > 0) {
    return explicit;
  }
  const env = options?.env ?? process.env;
  const codexHome = env.CODEX_HOME?.trim();
  if (codexHome && codexHome.length > 0) {
    return NodePath.join(codexHome, "hooks.json");
  }
  const homeDir = options?.homeDir?.trim() || NodeOS.homedir();
  return NodePath.join(homeDir, ".codex", "hooks.json");
}

export function resolveGeminiSettingsFilePath(options?: {
  readonly explicitPath?: string;
  readonly homeDir?: string;
}): string {
  const explicit = options?.explicitPath?.trim();
  if (explicit && explicit.length > 0) {
    return explicit;
  }
  const homeDir = options?.homeDir?.trim() || NodeOS.homedir();
  return NodePath.join(homeDir, ".gemini", "settings.json");
}

export interface DetectedAntigravityApp {
  readonly id: "antigravity";
  readonly label: string;
  readonly installed: boolean;
  readonly hookConfigPath: string;
  readonly antigravityDirPath: string;
}

export function resolveAntigravityHooksFilePath(options?: {
  readonly explicitPath?: string;
  readonly homeDir?: string;
}): string {
  const explicit = options?.explicitPath?.trim();
  if (explicit && explicit.length > 0) {
    return explicit;
  }
  const homeDir = options?.homeDir?.trim() || NodeOS.homedir();
  return NodePath.join(homeDir, ".gemini", "config", "hooks.json");
}

export async function detectAntigravityApp(options?: {
  readonly homeDir?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly hooksFilePath?: string;
}): Promise<DetectedAntigravityApp> {
  const homeDir = options?.homeDir?.trim() || NodeOS.homedir();
  const env = options?.env ?? process.env;
  const hooksFilePath = resolveAntigravityHooksFilePath({
    ...(options?.hooksFilePath ? { explicitPath: options.hooksFilePath } : {}),
    homeDir,
  });
  const antigravityDirPath = NodePath.join(homeDir, ".gemini", "antigravity");
  const hasDir = await NodeFSP.stat(antigravityDirPath)
    .then((s) => s.isDirectory())
    .catch(() => false);
  const hasHooksFile = await NodeFSP.stat(hooksFilePath)
    .then((s) => s.isFile())
    .catch(() => false);
  const hasEnvMarker = Boolean(
    env.ANTIGRAVITY_AGENT?.trim() || env.ANTIGRAVITY_HOME?.trim() || env.AGY_VERSION?.trim(),
  );
  return {
    id: "antigravity",
    label: "Antigravity App",
    installed: hasDir || hasHooksFile || hasEnvMarker,
    hookConfigPath: hooksFilePath,
    antigravityDirPath,
  };
}

export async function detectInstalledAgentClis(options?: {
  readonly pathEnv?: string;
  readonly homeDir?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly platform?: NodeJS.Platform;
  readonly claudeSettingsPath?: string;
  readonly codexHooksPath?: string;
  readonly geminiSettingsPath?: string;
}): Promise<ReadonlyArray<DetectedAgentCli>> {
  const homeDir = options?.homeDir?.trim() || NodeOS.homedir();
  const env = options?.env ?? process.env;
  const claudeSettingsPath =
    options?.claudeSettingsPath?.trim() || NodePath.join(homeDir, ".claude", "settings.json");
  const codexHooksPath = resolveCodexHooksFilePath({
    ...(options?.codexHooksPath ? { explicitPath: options.codexHooksPath } : {}),
    homeDir,
    env,
  });
  const geminiSettingsPath = resolveGeminiSettingsFilePath({
    ...(options?.geminiSettingsPath ? { explicitPath: options.geminiSettingsPath } : {}),
    homeDir,
  });

  const pathOpts = {
    ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
    ...(options?.platform !== undefined ? { platform: options.platform } : {}),
  };

  const [claudePath, codexPath, geminiPath, grokPath] = await Promise.all([
    findBinaryInPath("claude", pathOpts),
    findBinaryInPath("codex", pathOpts),
    findBinaryInPath("gemini", pathOpts),
    findBinaryInPath("grok", pathOpts),
  ]);

  return [
    {
      id: "claude",
      label: "Claude Code",
      binary: "claude",
      installed: claudePath !== null,
      resolvedPath: claudePath,
      integrationKind: "native_hook",
      hookSupported: true,
      hookConfigPath: claudeSettingsPath,
    },
    {
      id: "codex",
      label: "Codex CLI",
      binary: "codex",
      installed: codexPath !== null,
      resolvedPath: codexPath,
      integrationKind: "native_hook",
      hookSupported: true,
      hookConfigPath: codexHooksPath,
    },
    {
      id: "gemini",
      label: "Gemini CLI",
      binary: "gemini",
      installed: geminiPath !== null,
      resolvedPath: geminiPath,
      integrationKind: "native_hook",
      hookSupported: true,
      hookConfigPath: geminiSettingsPath,
    },
    {
      id: "grok",
      label: "Grok (xAI)",
      binary: "grok",
      installed: grokPath !== null,
      resolvedPath: grokPath,
      integrationKind: "shell_guard_byok",
      hookSupported: false,
      hookConfigPath: null,
    },
  ];
}

export async function detectLocalSystem1Runtimes(options?: {
  readonly timeoutMs?: number;
  readonly ollamaUrl?: string;
  readonly lmstudioUrl?: string;
  readonly mlxUrl?: string;
  readonly includeMlx?: boolean;
  readonly fetchImpl?: typeof fetch;
  readonly env?: NodeJS.ProcessEnv;
  readonly platform?: NodeJS.Platform;
  readonly arch?: string;
}): Promise<LocalRuntimeProbeSnapshot> {
  const env = options?.env ?? process.env;
  // oxlint-disable-next-line tucana/no-global-process-runtime -- Zero-Effect pure Node/TS module.
  const platform = options?.platform ?? process.platform;
  // oxlint-disable-next-line tucana/no-global-process-runtime -- Zero-Effect pure Node/TS module.
  const arch = options?.arch ?? process.arch;
  const timeoutMs =
    options?.timeoutMs !== undefined && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : 450;

  const ollamaUrl = options?.ollamaUrl?.trim() || env.OLLAMA_HOST?.trim() || DEFAULT_OLLAMA_URL;
  const lmstudioUrl = options?.lmstudioUrl?.trim() || DEFAULT_LMSTUDIO_URL;
  const mlxUrl = options?.mlxUrl?.trim() || env.TUCANA_MLX_URL?.trim() || DEFAULT_MLX_URL;
  const probeMlx = options?.includeMlx ?? (platform === "darwin" && arch === "arm64");

  const targets: Array<{
    readonly runtime: "ollama" | "lmstudio" | "mlx";
    readonly label: string;
    readonly adapter: "local-ollama" | "local-openai-compat";
    readonly baseUrl: string;
  }> = [
    {
      runtime: "ollama",
      label: "Ollama",
      adapter: "local-ollama",
      baseUrl: ollamaUrl,
    },
    {
      runtime: "lmstudio",
      label: "LM Studio",
      adapter: "local-openai-compat",
      baseUrl: lmstudioUrl,
    },
    ...(probeMlx
      ? [
          {
            runtime: "mlx" as const,
            label: "Apple Silicon MLX",
            adapter: "local-openai-compat" as const,
            baseUrl: mlxUrl,
          },
        ]
      : []),
  ];

  const runtimes = await Promise.all(
    targets.map(async (target): Promise<DetectedLocalRuntime> => {
      const probe = await discoverSystem1Models({
        adapter: target.adapter,
        baseUrl: target.baseUrl,
        timeoutMs,
        ...(options?.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      });
      return {
        runtime: target.runtime,
        label: target.label,
        adapter: target.adapter,
        baseUrl: target.baseUrl,
        reachable: probe.reachable,
        models: probe.models,
        ...(probe.error ? { error: probe.error } : {}),
      };
    }),
  );

  return {
    checkedAt: new Date().toISOString(),
    runtimes,
    xaiConfigured: Boolean(env.XAI_API_KEY?.trim()),
  };
}

export function detectPreferredLocale(options?: {
  readonly acceptLanguage?: string;
  readonly env?: NodeJS.ProcessEnv;
}): PreferredLocale {
  const env = options?.env ?? process.env;
  const acceptLang = options?.acceptLanguage?.trim();
  const envLang = (env.LC_ALL ?? env.LC_MESSAGES ?? env.LANG ?? "").trim();
  let intlLocale = "";
  try {
    intlLocale = Intl.DateTimeFormat().resolvedOptions().locale;
  } catch {
    intlLocale = "";
  }

  const hint =
    acceptLang && acceptLang.length > 0
      ? acceptLang
      : envLang && envLang !== "C" && envLang !== "POSIX"
        ? envLang.split(".")[0] ?? envLang
        : intlLocale;

  const firstTag = hint.split(",")[0]?.split(";")[0]?.trim().toLowerCase() ?? "";
  const language: "es" | "en" = firstTag.startsWith("es") ? "es" : "en";
  const currency = detectLocaleCurrency(hint);
  return { language, currency };
}
