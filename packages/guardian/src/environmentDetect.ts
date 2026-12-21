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

export const RISKY_LOCAL_MODEL_PATTERN =
  /uncensored|heretic|abliterat|dolphin|josiefied|lorablated|roleplay/iu;

export function isRiskyLocalModelId(modelId: string): boolean {
  return RISKY_LOCAL_MODEL_PATTERN.test(modelId.trim());
}

export function findRiskyLocalModels(models: ReadonlyArray<string>): ReadonlyArray<string> {
  const seen = new Set<string>();
  const risky: string[] = [];
  for (const raw of models) {
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    if (isRiskyLocalModelId(trimmed)) {
      seen.add(trimmed);
      risky.push(trimmed);
    }
  }
  return risky;
}

export function formatRiskyLocalModelWarning(
  models: ReadonlyArray<string>,
  lang: "en" | "es" = "en",
): string {
  const unique = Array.from(new Set(models.map((m) => m.trim()).filter((m) => m.length > 0)));
  if (unique.length === 0) return "";
  const list = unique.join(", ");
  if (lang === "es") {
    return `Modelo local riesgoso detectado (${list}): modelos uncensored/abliterated pueden debilitar la alineación de seguridad. Recomendado: Offline ($0) con \`tucana-code system1 set --off\` o un modelo instruct con alineación de seguridad.`;
  }
  return `Risky local model detected (${list}): uncensored/abliterated models can weaken safety alignment. Recommended: Offline ($0) via \`tucana-code system1 set --off\` or a safety-aligned instruct model.`;
}

export function isEphemeralNpxPath(filePath: string): boolean {
  const normalized = filePath.trim().replace(/\\/g, "/");
  if (!normalized) return false;
  return /(?:^|\/)_npx(?:\/|$)/i.test(normalized);
}

export interface DetectedLocalRuntime {
  readonly runtime: "ollama" | "lmstudio" | "mlx";
  readonly label: string;
  readonly adapter: "local-ollama" | "local-openai-compat";
  readonly baseUrl: string;
  readonly reachable: boolean;
  readonly models: ReadonlyArray<string>;
  readonly error?: string;
  readonly riskyModels?: ReadonlyArray<string>;
  readonly warning?: string;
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

export interface GuiSafeBinarySearchOptions {
  readonly pathEnv?: string;
  readonly homeDir?: string;
  readonly execPath?: string;
  readonly platform?: NodeJS.Platform;
  readonly pathExtEnv?: string;
  readonly systemBinDirs?: ReadonlyArray<string>;
}

export interface AgentCliBinarySearchOptions {
  readonly pathEnv?: string;
  readonly homeDir?: string;
  readonly platform?: NodeJS.Platform;
  readonly pathExtEnv?: string;
  readonly systemBinDirs?: ReadonlyArray<string>;
  readonly extraDirs?: ReadonlyArray<string>;
}

export interface ExecutableShebangInfo {
  readonly isScript: boolean;
  readonly isNodeScript: boolean;
  readonly usesEnvNodeShebang: boolean;
  readonly shebang: string | null;
}

export interface ResolvedTucanaEntrypoint {
  readonly foundPath: string;
  readonly realPath: string;
  readonly kind: "node_script" | "native_binary";
  readonly shebangInfo: ExecutableShebangInfo;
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

function executableExtensions(platform: NodeJS.Platform, pathExtEnv?: string): ReadonlyArray<string> {
  if (platform !== "win32") return [""];
  return (pathExtEnv ?? process.env.PATHEXT ?? ".EXE;.CMD;.BAT")
    .split(";")
    .map((ext) => ext.trim())
    .filter((ext) => ext.length > 0);
}

async function findBinaryInDir(
  dir: string,
  binaryName: string,
  exts: ReadonlyArray<string>,
): Promise<string | null> {
  if (!dir) return null;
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
  return null;
}

export function isNodeBinaryName(filePath: string): boolean {
  const base = NodePath.basename(filePath.trim()).toLowerCase();
  return /^node(?:\d+(?:\.\d+)*)?(?:\.exe)?$/.test(base);
}

function parseSemverTuple(versionName: string): readonly [number, number, number, number] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/.exec(versionName.trim());
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  const stability = match[4] ? 0 : 1;
  if (!Number.isFinite(major) || !Number.isFinite(minor) || !Number.isFinite(patch)) {
    return null;
  }
  return [major, minor, patch, stability];
}

export function compareSemverVersionsDesc(a: string, b: string): number {
  const parsedA = parseSemverTuple(a);
  const parsedB = parseSemverTuple(b);
  if (parsedA && parsedB) {
    for (let i = 0; i < 4; i += 1) {
      const diff = parsedB[i]! - parsedA[i]!;
      if (diff !== 0) return diff;
    }
  } else if (parsedA) {
    return -1;
  } else if (parsedB) {
    return 1;
  }
  return b.localeCompare(a);
}

async function listVersionedSubdirs(
  baseDir: string,
  suffixSegments: ReadonlyArray<string>,
): Promise<ReadonlyArray<string>> {
  let entries: NodeFS.Dirent[];
  try {
    entries = await NodeFSP.readdir(baseDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const names = entries
    .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
    .map((entry) => entry.name)
    .sort(compareSemverVersionsDesc);
  return names.map((name) => NodePath.join(baseDir, name, ...suffixSegments));
}

export async function listStandardNodeBinDirs(options?: {
  readonly homeDir?: string;
  readonly platform?: NodeJS.Platform;
  readonly systemBinDirs?: ReadonlyArray<string>;
}): Promise<ReadonlyArray<string>> {
  const homeDir = options?.homeDir?.trim() || NodeOS.homedir();
  // oxlint-disable-next-line tucana/no-global-process-runtime -- Zero-Effect pure Node/TS module.
  const platform = options?.platform ?? process.platform;
  const systemBinDirs =
    options?.systemBinDirs ?? (platform === "win32" ? [] : ["/opt/homebrew/bin", "/usr/local/bin"]);

  const [fnmVersionedBins, nvmVersionedBins] = await Promise.all([
    listVersionedSubdirs(NodePath.join(homeDir, ".fnm", "node-versions"), ["installation", "bin"]),
    listVersionedSubdirs(NodePath.join(homeDir, ".nvm", "versions", "node"), ["bin"]),
  ]);

  const rawDirs = [
    NodePath.join(homeDir, ".volta", "bin"),
    NodePath.join(homeDir, ".fnm", "current", "bin"),
    ...fnmVersionedBins,
    ...nvmVersionedBins,
    NodePath.join(homeDir, ".local", "bin"),
    ...systemBinDirs,
  ];

  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const dir of rawDirs) {
    const trimmed = dir.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    deduped.push(trimmed);
  }
  return deduped;
}

export async function inspectExecutableShebang(filePath: string): Promise<ExecutableShebangInfo> {
  const hasJsExtension = /\.(?:mjs|cjs|js)$/i.test(filePath);
  let shebang: string | null = null;
  let handle: NodeFSP.FileHandle | null = null;
  try {
    handle = await NodeFSP.open(filePath, "r");
    const buffer = Buffer.alloc(256);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead >= 2 && buffer[0] === 0x23 && buffer[1] === 0x21) {
      const header = buffer.subarray(0, bytesRead).toString("utf8");
      const firstLine = (header.split(/\r?\n/, 1)[0] ?? "").trim();
      if (firstLine.startsWith("#!")) {
        shebang = firstLine;
      }
    }
  } catch {
    shebang = null;
  } finally {
    if (handle !== null) {
      await handle.close().catch(() => {});
    }
  }

  const usesEnvNodeShebang =
    shebang !== null &&
    /^#!\s*\/usr\/bin\/env(?:\s+-\S+)*\s+node(?:\d+(?:\.\d+)*)?(?:\s|$)/i.test(shebang);
  const isNodeShebang =
    usesEnvNodeShebang ||
    (shebang !== null && /^#!\s*\S*\/node(?:\d+(?:\.\d+)*)?(?:\s|$)/i.test(shebang));

  return {
    isScript: shebang !== null || hasJsExtension,
    isNodeScript: isNodeShebang || hasJsExtension,
    usesEnvNodeShebang,
    shebang,
  };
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
  const exts = executableExtensions(platform, options?.pathExtEnv);

  for (const dir of pathEnv.split(NodePath.delimiter)) {
    const found = await findBinaryInDir(dir, binaryName, exts);
    if (found) {
      return found;
    }
  }
  return null;
}

export async function findAgentCliBinary(
  binaryName: string,
  options?: AgentCliBinarySearchOptions,
): Promise<string | null> {
  // oxlint-disable-next-line tucana/no-global-process-runtime -- Zero-Effect pure Node/TS module.
  const platform = options?.platform ?? process.platform;
  const exts = executableExtensions(platform, options?.pathExtEnv);
  const pathEnv = options?.pathEnv !== undefined ? options.pathEnv : (process.env.PATH ?? "");
  const checkedDirs = new Set<string>();

  if (pathEnv) {
    for (const rawDir of pathEnv.split(NodePath.delimiter)) {
      const dir = rawDir.trim();
      if (!dir || checkedDirs.has(dir)) continue;
      checkedDirs.add(dir);
      const found = await findBinaryInDir(dir, binaryName, exts);
      if (found) {
        return found;
      }
    }
  }

  const homeDir = options?.homeDir?.trim() || NodeOS.homedir();
  const standardNodeDirs = await listStandardNodeBinDirs({
    homeDir,
    platform,
    ...(options?.systemBinDirs !== undefined ? { systemBinDirs: options.systemBinDirs } : {}),
  });

  const fallbackDirs = [
    ...(binaryName.toLowerCase() === "claude"
      ? [NodePath.join(homeDir, ".claude", "local")]
      : []),
    ...(options?.extraDirs ?? []),
    NodePath.join(homeDir, ".local", "bin"),
    NodePath.join(homeDir, ".bun", "bin"),
    NodePath.join(homeDir, ".npm-global", "bin"),
    ...standardNodeDirs,
  ];

  for (const rawDir of fallbackDirs) {
    const dir = rawDir.trim();
    if (!dir || checkedDirs.has(dir)) continue;
    checkedDirs.add(dir);
    const found = await findBinaryInDir(dir, binaryName, exts);
    if (found) {
      return found;
    }
  }

  return null;
}

export async function resolveGuiSafeNodePath(
  options?: GuiSafeBinarySearchOptions & { readonly preferredDir?: string },
): Promise<string | null> {
  // oxlint-disable-next-line tucana/no-global-process-runtime -- Zero-Effect pure Node/TS module.
  const platform = options?.platform ?? process.platform;
  const exts = executableExtensions(platform, options?.pathExtEnv);

  const rawExecPath = (options?.execPath !== undefined ? options.execPath : process.execPath).trim();
  let resolvedExecPath: string | null = null;
  if (rawExecPath.length > 0 && NodePath.isAbsolute(rawExecPath)) {
    const candidate = NodePath.resolve(rawExecPath);
    if (isNodeBinaryName(candidate) && (await isExecutableBinary(candidate))) {
      resolvedExecPath = candidate;
    }
  }

  if (resolvedExecPath) {
    if (options?.execPath === undefined && options?.preferredDir) {
      const siblingNode = await findBinaryInDir(options.preferredDir, "node", exts);
      if (siblingNode) {
        const [siblingReal, execReal] = await Promise.all([
          NodeFSP.realpath(siblingNode).catch(() => siblingNode),
          NodeFSP.realpath(resolvedExecPath).catch(() => resolvedExecPath),
        ]);
        if (siblingReal === execReal) {
          return NodePath.resolve(siblingNode);
        }
      }
    }
    return resolvedExecPath;
  }

  if (options?.preferredDir) {
    const siblingNode = await findBinaryInDir(options.preferredDir, "node", exts);
    if (siblingNode) {
      return NodePath.resolve(siblingNode);
    }
  }

  const pathEnv = options?.pathEnv !== undefined ? options.pathEnv : (process.env.PATH ?? "");
  if (pathEnv) {
    const inPath = await findBinaryInPath("node", {
      pathEnv,
      platform,
      ...(options?.pathExtEnv !== undefined ? { pathExtEnv: options.pathExtEnv } : {}),
    });
    if (inPath) {
      return NodePath.resolve(inPath);
    }
  }

  const standardDirs = await listStandardNodeBinDirs({
    ...(options?.homeDir !== undefined ? { homeDir: options.homeDir } : {}),
    platform,
    ...(options?.systemBinDirs !== undefined ? { systemBinDirs: options.systemBinDirs } : {}),
  });
  for (const dir of standardDirs) {
    const found = await findBinaryInDir(dir, "node", exts);
    if (found) {
      return NodePath.resolve(found);
    }
  }

  return null;
}

async function tryResolveNonNpxTucanaEntrypoint(
  candidate: string,
): Promise<ResolvedTucanaEntrypoint | null> {
  const resolvedFound = NodePath.resolve(candidate);
  if (isEphemeralNpxPath(resolvedFound)) {
    return null;
  }
  const realPath = await NodeFSP.realpath(resolvedFound).catch(() => resolvedFound);
  if (isEphemeralNpxPath(realPath)) {
    return null;
  }
  const shebangInfo = await inspectExecutableShebang(realPath);
  return {
    foundPath: resolvedFound,
    realPath,
    kind: shebangInfo.isNodeScript ? "node_script" : "native_binary",
    shebangInfo,
  };
}

export async function resolveGuiSafeTucanaEntrypoint(
  options?: GuiSafeBinarySearchOptions,
): Promise<ResolvedTucanaEntrypoint | null> {
  // oxlint-disable-next-line tucana/no-global-process-runtime -- Zero-Effect pure Node/TS module.
  const platform = options?.platform ?? process.platform;
  const exts = executableExtensions(platform, options?.pathExtEnv);
  const pathEnv = options?.pathEnv !== undefined ? options.pathEnv : (process.env.PATH ?? "");

  if (pathEnv) {
    for (const dir of pathEnv.split(NodePath.delimiter)) {
      const candidate = await findBinaryInDir(dir, "tucana-code", exts);
      if (!candidate) continue;
      const resolved = await tryResolveNonNpxTucanaEntrypoint(candidate);
      if (resolved) return resolved;
    }
  }

  const standardDirs = await listStandardNodeBinDirs({
    ...(options?.homeDir !== undefined ? { homeDir: options.homeDir } : {}),
    platform,
    ...(options?.systemBinDirs !== undefined ? { systemBinDirs: options.systemBinDirs } : {}),
  });
  for (const dir of standardDirs) {
    const candidate = await findBinaryInDir(dir, "tucana-code", exts);
    if (!candidate) continue;
    const resolved = await tryResolveNonNpxTucanaEntrypoint(candidate);
    if (resolved) return resolved;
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
  readonly platform?: NodeJS.Platform;
  readonly pathEnv?: string;
  readonly pathExtEnv?: string;
  readonly systemBinDirs?: ReadonlyArray<string>;
  readonly appPaths?: ReadonlyArray<string>;
}): Promise<DetectedAntigravityApp> {
  const homeDir = options?.homeDir?.trim() || NodeOS.homedir();
  const env = options?.env ?? process.env;
  // oxlint-disable-next-line tucana/no-global-process-runtime -- Zero-Effect pure Node/TS module.
  const platform = options?.platform ?? process.platform;
  const hooksFilePath = resolveAntigravityHooksFilePath({
    ...(options?.hooksFilePath ? { explicitPath: options.hooksFilePath } : {}),
    homeDir,
  });
  const antigravityDirPath = NodePath.join(homeDir, ".gemini", "antigravity");
  const hasEnvMarker = Boolean(
    env.ANTIGRAVITY_AGENT?.trim() || env.ANTIGRAVITY_HOME?.trim() || env.AGY_VERSION?.trim(),
  );
  const appPaths =
    options?.appPaths !== undefined
      ? options.appPaths
      : platform === "darwin"
        ? [
            "/Applications/Antigravity.app",
            NodePath.join(homeDir, "Applications", "Antigravity.app"),
          ]
        : [];
  const binaryOpts: AgentCliBinarySearchOptions = {
    homeDir,
    platform,
    ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
    ...(options?.pathExtEnv !== undefined ? { pathExtEnv: options.pathExtEnv } : {}),
    ...(options?.systemBinDirs !== undefined ? { systemBinDirs: options.systemBinDirs } : {}),
  };

  const [hasDir, appExistsResults, antigravityBin, agyBin] = await Promise.all([
    NodeFSP.stat(antigravityDirPath)
      .then((s) => s.isDirectory())
      .catch(() => false),
    Promise.all(
      appPaths.map(async (appPath) => {
        const trimmed = appPath.trim();
        if (!trimmed) return false;
        return NodeFSP.stat(trimmed)
          .then((s) => s.isDirectory() || s.isFile())
          .catch(() => false);
      }),
    ),
    findAgentCliBinary("antigravity", binaryOpts),
    findAgentCliBinary("agy", binaryOpts),
  ]);
  const hasAppBundle = appExistsResults.some(Boolean);

  return {
    id: "antigravity",
    label: "Antigravity App",
    installed:
      hasDir || hasEnvMarker || hasAppBundle || antigravityBin !== null || agyBin !== null,
    hookConfigPath: hooksFilePath,
    antigravityDirPath,
  };
}

export async function detectInstalledAgentClis(options?: {
  readonly pathEnv?: string;
  readonly homeDir?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly platform?: NodeJS.Platform;
  readonly pathExtEnv?: string;
  readonly systemBinDirs?: ReadonlyArray<string>;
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

  const searchOpts: AgentCliBinarySearchOptions = {
    homeDir,
    ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
    ...(options?.platform !== undefined ? { platform: options.platform } : {}),
    ...(options?.pathExtEnv !== undefined ? { pathExtEnv: options.pathExtEnv } : {}),
    ...(options?.systemBinDirs !== undefined ? { systemBinDirs: options.systemBinDirs } : {}),
  };

  const [claudePath, codexPath, geminiPath, grokPath] = await Promise.all([
    findAgentCliBinary("claude", searchOpts),
    findAgentCliBinary("codex", searchOpts),
    findAgentCliBinary("gemini", searchOpts),
    findAgentCliBinary("grok", searchOpts),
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
      const riskyModels = findRiskyLocalModels(probe.models);
      const warning =
        riskyModels.length > 0 ? formatRiskyLocalModelWarning(riskyModels) : undefined;
      return {
        runtime: target.runtime,
        label: target.label,
        adapter: target.adapter,
        baseUrl: target.baseUrl,
        reachable: probe.reachable,
        models: probe.models,
        ...(probe.error ? { error: probe.error } : {}),
        ...(riskyModels.length > 0 ? { riskyModels, ...(warning ? { warning } : {}) } : {}),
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
