// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off -- Zero-Effect pure Node/TS CLI package.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

export const DEFAULT_GITHUB_REPO = "aisona-lab/tucana-code";
export const DEFAULT_UPDATE_CACHE_TTL_MS = 5 * 60 * 1000;
export const DEFAULT_UPDATE_CHECK_TIMEOUT_MS = 2_500;
export const DEFAULT_DOWNLOAD_TIMEOUT_MS = 30_000;
export const MAX_MANIFEST_BYTES = 64 * 1024;
export const MAX_ASSET_BYTES = 25 * 1024 * 1024;
export const INSTALL_SCRIPT_FALLBACK_CMD =
  "curl -fsSL https://raw.githubusercontent.com/aisona-lab/tucana-code/main/install.sh | bash";
export const NPX_INSTALL_FALLBACK_CMD = "npm install -g tucana-code";
export const GIT_DEV_UPDATE_CMD = "git pull && corepack pnpm --filter tucana-code build";
export const HOMEBREW_UPGRADE_CMD = "brew upgrade tucana-code";

export type InstallMethod =
  | "npm-global"
  | "standalone-mjs"
  | "homebrew"
  | "git-dev-link"
  | "unknown";

export interface InstallMethodInfo {
  readonly method: InstallMethod;
  readonly entryRealPath: string | null;
  readonly canSelfUpdate: boolean;
  readonly fallbackCommand: string;
  readonly repoRoot?: string;
}

export type ReleaseUpdateStatus = "up_to_date" | "update_available" | "offline" | "disabled" | "error";

export interface ReleaseUpdateCheckResult {
  readonly status: ReleaseUpdateStatus;
  readonly currentVersion: string;
  readonly latestVersion: string | null;
  readonly tagName: string | null;
  readonly updateAvailable: boolean;
  readonly releaseUrl: string | null;
  readonly publishedAt: string | null;
  readonly releaseNotesSummary: string | null;
  readonly tarballUrl: string | null;
  readonly tarballAssetName: string | null;
  readonly standaloneUrl: string | null;
  readonly checksumsUrl: string | null;
  readonly checkedAt: string;
  readonly cached: boolean;
  readonly stale: boolean;
  readonly installMethod: InstallMethod;
  readonly canSelfUpdate: boolean;
  readonly fallbackCommand: string;
  readonly error?: string;
}

export type ReleaseUpdateErrorCode =
  | "UP_TO_DATE"
  | "DISABLED"
  | "OFFLINE"
  | "DEV_LINK_GUARD"
  | "UNSUPPORTED_INSTALL"
  | "INVALID_URL"
  | "CHECKSUM_MISSING"
  | "CHECKSUM_MISMATCH"
  | "PERMISSION_DENIED"
  | "INSTALL_FAILED";

export interface ReleaseUpdateApplyResult {
  readonly ok: boolean;
  readonly updated: boolean;
  readonly fromVersion: string;
  readonly toVersion: string | null;
  readonly installMethod: InstallMethod;
  readonly restarting: boolean;
  readonly code?: ReleaseUpdateErrorCode;
  readonly fallbackCommand?: string;
  readonly releaseUrl?: string | null;
  readonly error?: string;
}

export interface ParsedSemver {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly prerelease: ReadonlyArray<string>;
}

interface UpdateCheckCacheRecord {
  readonly schemaVersion: 1;
  readonly checkedAt: string;
  readonly etag?: string;
  readonly tagName: string | null;
  readonly latestVersion: string | null;
  readonly releaseUrl: string | null;
  readonly publishedAt: string | null;
  readonly releaseNotesSummary: string | null;
  readonly tarballUrl: string | null;
  readonly tarballAssetName: string | null;
  readonly standaloneUrl: string | null;
  readonly checksumsUrl: string | null;
}

const SEMVER_REGEX = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/i;
const ALLOWED_ASSET_REDIRECT_HOSTS = new Set([
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
]);

function isTruthyEnv(value: string | undefined): boolean {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes";
}

export function isUpdateCheckDisabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return isTruthyEnv(env.TUCANA_NO_UPDATE_CHECK);
}

/** Parses a semantic version string (with optional leading v). */
export function parseSemver(raw: string): ParsedSemver | null {
  const trimmed = raw.trim();
  const match = SEMVER_REGEX.exec(trimmed);
  if (!match) return null;
  const major = Number.parseInt(match[1]!, 10);
  const minor = Number.parseInt(match[2]!, 10);
  const patch = Number.parseInt(match[3]!, 10);
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) {
    return null;
  }
  const prerelease = match[4] ? match[4].split(".").filter((part) => part.length > 0) : [];
  return { major, minor, patch, prerelease };
}

function comparePrereleaseIdentifiers(a: ReadonlyArray<string>, b: ReadonlyArray<string>): number {
  if (a.length === 0 && b.length === 0) return 0;
  if (a.length === 0) return 1;
  if (b.length === 0) return -1;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    const left = a[i];
    const right = b[i];
    if (left === undefined) return -1;
    if (right === undefined) return 1;
    const leftNum = /^\d+$/.test(left) ? Number(left) : null;
    const rightNum = /^\d+$/.test(right) ? Number(right) : null;
    if (leftNum !== null && rightNum !== null) {
      if (leftNum > rightNum) return 1;
      if (leftNum < rightNum) return -1;
      continue;
    }
    if (leftNum !== null) return -1;
    if (rightNum !== null) return 1;
    if (left > right) return 1;
    if (left < right) return -1;
  }
  return 0;
}

/** Compares two semver strings: returns 1 if a > b, -1 if a < b, 0 if equal/invalid. */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  return comparePrereleaseIdentifiers(pa.prerelease, pb.prerelease);
}

function hasPathTraversal(rawTarget: string): boolean {
  const lower = rawTarget.toLowerCase();
  if (lower.includes("%2e") || rawTarget.includes("\\")) {
    return true;
  }
  return /(?:^|\/)\.\.(?:\/|$|[?#])/u.test(rawTarget);
}

/** Validates initial download URL strictly to HTTPS GitHub release assets of the configured repo. */
export function isAllowedReleaseAssetUrl(
  rawUrl: string,
  repo: string = DEFAULT_GITHUB_REPO,
): boolean {
  if (hasPathTraversal(rawUrl)) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    if (parsed.hostname.toLowerCase() !== "github.com") return false;
    if (hasPathTraversal(parsed.pathname)) return false;
    return parsed.pathname.startsWith(`/${repo}/releases/download/`);
  } catch {
    return false;
  }
}

/** Validates redirect target URL strictly to HTTPS github.com/<repo>/ or GitHub asset CDNs. */
export function isAllowedRedirectUrl(
  rawUrl: string,
  repo: string = DEFAULT_GITHUB_REPO,
): boolean {
  if (hasPathTraversal(rawUrl)) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (host === "github.com") {
      if (hasPathTraversal(parsed.pathname)) return false;
      return parsed.pathname.startsWith(`/${repo}/`);
    }
    return ALLOWED_ASSET_REDIRECT_HOSTS.has(host);
  } catch {
    return false;
  }
}

/** Strips HTML comments and markdown chrome to extract a concise release summary line. */
export function sanitizeReleaseNotesSummary(rawBody: unknown): string | null {
  if (typeof rawBody !== "string") return null;
  const withoutComments = rawBody
    .replace(/<!--[\s\S]*?-->/gu, "")
    .replace(/<!--[\s\S]*$/u, "");
  const lines = withoutComments.split(/\r?\n/u);
  for (const rawLine of lines) {
    const stripped = rawLine
      .trim()
      .replace(/^#+\s*/u, "")
      .replace(/^[-*]\s+/u, "")
      .replace(/\[([^\]]+)\]\([^)]+\)/gu, "$1")
      .replace(/[\u2014\u2013]/gu, "-")
      .replace(/\s+/gu, " ")
      .trim();
    if (stripped.length >= 6 && !/^what's changed/i.test(stripped) && !/^full changelog/i.test(stripped)) {
      return stripped.length > 160 ? `${stripped.slice(0, 157)}...` : stripped;
    }
  }
  return null;
}

/** Verifies fileBytes SHA-256 against an exact entry in SHA256SUMS.txt using timingSafeEqual. */
export function verifyChecksumFromManifest(
  sumsText: string,
  expectedAssetName: string,
  fileBytes: Buffer,
):
  | { readonly ok: true; readonly expected: string; readonly actual: string }
  | {
      readonly ok: false;
      readonly code: "CHECKSUM_MISSING" | "CHECKSUM_MISMATCH";
      readonly expected?: string;
      readonly actual: string;
    } {
  const actual = NodeCrypto.createHash("sha256").update(fileBytes).digest("hex").toLowerCase();
  const normalizedTarget = expectedAssetName.trim().replace(/^\.\//u, "");
  if (!normalizedTarget || normalizedTarget.includes("/") || normalizedTarget.includes("\\")) {
    return { ok: false, code: "CHECKSUM_MISSING", actual };
  }

  let expected: string | undefined;
  for (const rawLine of sumsText.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^([a-fA-F0-9]{64})[ \t]+(?:\*)?(?:\.\/)?(.+?)\s*$/u.exec(line);
    if (!match) continue;
    const digest = match[1]!.toLowerCase();
    const rawFile = match[2]!.trim();
    if (rawFile === normalizedTarget) {
      expected = digest;
      break;
    }
  }

  if (!expected) {
    return { ok: false, code: "CHECKSUM_MISSING", actual };
  }

  const expectedBuf = Buffer.from(expected, "hex");
  const actualBuf = Buffer.from(actual, "hex");
  if (
    expectedBuf.byteLength !== 32 ||
    actualBuf.byteLength !== 32 ||
    !NodeCrypto.timingSafeEqual(expectedBuf, actualBuf)
  ) {
    return { ok: false, code: "CHECKSUM_MISMATCH", expected, actual };
  }
  return { ok: true, expected, actual };
}

/** Detects how tucana-code was installed to guard dev links and pick safe update strategies. */
export async function detectInstallMethod(options?: {
  readonly argv1?: string;
  readonly realpathImpl?: (targetPath: string) => Promise<string>;
  readonly existsSyncImpl?: (targetPath: string) => boolean;
}): Promise<InstallMethodInfo> {
  const rawArgv1 = options?.argv1 ?? process.argv[1];
  const existsSyncFn = options?.existsSyncImpl ?? NodeFS.existsSync;
  const realpathFn = options?.realpathImpl ?? ((target: string) => NodeFSP.realpath(target));

  if (!rawArgv1 || rawArgv1.trim().length === 0) {
    return {
      method: "unknown",
      entryRealPath: null,
      canSelfUpdate: false,
      fallbackCommand: INSTALL_SCRIPT_FALLBACK_CMD,
    };
  }

  let entryRealPath: string;
  try {
    entryRealPath = await realpathFn(rawArgv1);
  } catch {
    entryRealPath = NodePath.resolve(rawArgv1);
  }

  const normalized = entryRealPath.replace(/\\/gu, "/");
  const lower = normalized.toLowerCase();

  if (/(?:^|\/)(?:cellar|linuxbrew\/cellar)\/tucana-code\//i.test(normalized)) {
    return {
      method: "homebrew",
      entryRealPath,
      canSelfUpdate: false,
      fallbackCommand: HOMEBREW_UPGRADE_CMD,
    };
  }

  const devMatch = /^(.+)\/packages\/cli\/(?:dist\/bin\.mjs|src\/bin\.ts)$/iu.exec(normalized);
  if (devMatch) {
    const repoRoot = devMatch[1]!;
    if (existsSyncFn(NodePath.join(repoRoot, ".git"))) {
      return {
        method: "git-dev-link",
        entryRealPath,
        canSelfUpdate: false,
        fallbackCommand: GIT_DEV_UPDATE_CMD,
        repoRoot,
      };
    }
  }

  if (/(?:^|\/)_npx(?:\/|$)/i.test(normalized)) {
    return {
      method: "unknown",
      entryRealPath,
      canSelfUpdate: false,
      fallbackCommand: NPX_INSTALL_FALLBACK_CMD,
    };
  }

  if (
    lower.includes("/node_modules/tucana-code/") ||
    lower.includes("/node_modules/@aisona-lab/tucana-code/")
  ) {
    return {
      method: "npm-global",
      entryRealPath,
      canSelfUpdate: true,
      fallbackCommand: INSTALL_SCRIPT_FALLBACK_CMD,
    };
  }

  const base = NodePath.basename(lower);
  if (
    (base === "tucana-code.mjs" || base === "tucana-code") &&
    !lower.includes("/node_modules/") &&
    !lower.includes("/vitest/")
  ) {
    return {
      method: "standalone-mjs",
      entryRealPath,
      canSelfUpdate: true,
      fallbackCommand: INSTALL_SCRIPT_FALLBACK_CMD,
    };
  }

  return {
    method: "unknown",
    entryRealPath,
    canSelfUpdate: false,
    fallbackCommand: INSTALL_SCRIPT_FALLBACK_CMD,
  };
}

function resolveUpdateCachePath(tucanaHome: string): string {
  return NodePath.join(tucanaHome, "update-check.json");
}

async function readUpdateCache(cachePath: string): Promise<UpdateCheckCacheRecord | null> {
  try {
    const raw = await NodeFSP.readFile(cachePath, "utf8");
    const parsed = JSON.parse(raw) as Partial<UpdateCheckCacheRecord>;
    if (
      parsed.schemaVersion !== 1 ||
      typeof parsed.checkedAt !== "string" ||
      Number.isNaN(Date.parse(parsed.checkedAt))
    ) {
      return null;
    }
    return {
      schemaVersion: 1,
      checkedAt: parsed.checkedAt,
      ...(typeof parsed.etag === "string" && parsed.etag.length > 0 ? { etag: parsed.etag } : {}),
      tagName: typeof parsed.tagName === "string" ? parsed.tagName : null,
      latestVersion: typeof parsed.latestVersion === "string" ? parsed.latestVersion : null,
      releaseUrl: typeof parsed.releaseUrl === "string" ? parsed.releaseUrl : null,
      publishedAt: typeof parsed.publishedAt === "string" ? parsed.publishedAt : null,
      releaseNotesSummary:
        typeof parsed.releaseNotesSummary === "string" ? parsed.releaseNotesSummary : null,
      tarballUrl: typeof parsed.tarballUrl === "string" ? parsed.tarballUrl : null,
      tarballAssetName:
        typeof parsed.tarballAssetName === "string" ? parsed.tarballAssetName : null,
      standaloneUrl: typeof parsed.standaloneUrl === "string" ? parsed.standaloneUrl : null,
      checksumsUrl: typeof parsed.checksumsUrl === "string" ? parsed.checksumsUrl : null,
    };
  } catch {
    return null;
  }
}

async function writeUpdateCacheAtomic(
  cachePath: string,
  record: UpdateCheckCacheRecord,
): Promise<void> {
  try {
    await NodeFSP.mkdir(NodePath.dirname(cachePath), { recursive: true });
    const suffix = NodeCrypto.randomUUID().slice(0, 8);
    const tmpPath = `${cachePath}.tmp-${String(process.pid)}-${suffix}`;
    await NodeFSP.writeFile(tmpPath, `${JSON.stringify(record, null, 2)}\n`, "utf8");
    await NodeFSP.rename(tmpPath, cachePath);
  } catch {
    // Non-fatal cache write failure (e.g. read-only directory).
  }
}

function buildCanonicalReleaseMetadata(
  repo: string,
  tagName: string,
  latestVersion: string,
  extra?: {
    readonly etag?: string;
    readonly releaseUrl?: string | null;
    readonly publishedAt?: string | null;
    readonly releaseNotesSummary?: string | null;
    readonly tarballUrl?: string | null;
    readonly tarballAssetName?: string | null;
    readonly standaloneUrl?: string | null;
    readonly checksumsUrl?: string | null;
  },
): UpdateCheckCacheRecord {
  const versionedAsset = `tucana-code-${latestVersion}.tgz`;
  const downloadPrefix = `https://github.com/${repo}/releases/download/${tagName}`;
  return {
    schemaVersion: 1,
    checkedAt: new Date().toISOString(),
    ...(extra?.etag ? { etag: extra.etag } : {}),
    tagName,
    latestVersion,
    releaseUrl: extra?.releaseUrl ?? `https://github.com/${repo}/releases/tag/${tagName}`,
    publishedAt: extra?.publishedAt ?? null,
    releaseNotesSummary: extra?.releaseNotesSummary ?? null,
    tarballUrl: extra?.tarballUrl ?? `${downloadPrefix}/${versionedAsset}`,
    tarballAssetName: extra?.tarballAssetName ?? versionedAsset,
    standaloneUrl: extra?.standaloneUrl ?? `${downloadPrefix}/tucana-code.mjs`,
    checksumsUrl: extra?.checksumsUrl ?? `${downloadPrefix}/SHA256SUMS.txt`,
  };
}

function toCheckResult(
  record: UpdateCheckCacheRecord,
  currentVersion: string,
  installInfo: InstallMethodInfo,
  flags: { readonly cached: boolean; readonly stale: boolean; readonly error?: string },
): ReleaseUpdateCheckResult {
  const updateAvailable =
    record.latestVersion !== null && compareSemver(record.latestVersion, currentVersion) > 0;
  return {
    status: updateAvailable ? "update_available" : "up_to_date",
    currentVersion,
    latestVersion: record.latestVersion,
    tagName: record.tagName,
    updateAvailable,
    releaseUrl: record.releaseUrl,
    publishedAt: record.publishedAt,
    releaseNotesSummary: record.releaseNotesSummary,
    tarballUrl: record.tarballUrl,
    tarballAssetName: record.tarballAssetName,
    standaloneUrl: record.standaloneUrl,
    checksumsUrl: record.checksumsUrl,
    checkedAt: record.checkedAt,
    cached: flags.cached,
    stale: flags.stale,
    installMethod: installInfo.method,
    canSelfUpdate: installInfo.canSelfUpdate,
    fallbackCommand: installInfo.fallbackCommand,
    ...(flags.error ? { error: flags.error } : {}),
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  fetchImpl: typeof fetch,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fallbackHeadReleaseCheck(
  repo: string,
  timeoutMs: number,
  fetchImpl: typeof fetch,
): Promise<UpdateCheckCacheRecord | null> {
  const latestUrl = `https://github.com/${repo}/releases/latest`;
  const response = await fetchWithTimeout(
    latestUrl,
    {
      method: "HEAD",
      redirect: "manual",
      headers: { "User-Agent": "tucana-code" },
    },
    timeoutMs,
    fetchImpl,
  );
  const locationHeader = response.headers.get("location");
  if (!locationHeader || hasPathTraversal(locationHeader)) return null;
  let resolved: URL;
  try {
    resolved = new URL(locationHeader, "https://github.com/");
  } catch {
    return null;
  }
  if (resolved.protocol !== "https:" || resolved.hostname.toLowerCase() !== "github.com") {
    return null;
  }
  const tagPrefix = `/${repo}/releases/tag/`;
  if (!resolved.pathname.startsWith(tagPrefix)) {
    return null;
  }
  const tagName = resolved.pathname.slice(tagPrefix.length).replace(/\/+$/u, "");
  const parsed = parseSemver(tagName);
  if (!parsed) return null;
  const latestVersion = tagName.replace(/^v/i, "");
  return buildCanonicalReleaseMetadata(repo, tagName, latestVersion);
}

interface GitHubAssetJson {
  readonly name?: unknown;
  readonly browser_download_url?: unknown;
}

interface GitHubReleaseJson {
  readonly tag_name?: unknown;
  readonly html_url?: unknown;
  readonly published_at?: unknown;
  readonly body?: unknown;
  readonly draft?: unknown;
  readonly prerelease?: unknown;
  readonly assets?: unknown;
}

function parseGitHubReleasePayload(
  payload: GitHubReleaseJson,
  repo: string,
  etag?: string,
): UpdateCheckCacheRecord | null {
  if (payload.draft === true || payload.prerelease === true) {
    return null;
  }
  const tagName = typeof payload.tag_name === "string" ? payload.tag_name.trim() : "";
  if (!tagName || !parseSemver(tagName)) {
    return null;
  }
  const latestVersion = tagName.replace(/^v/i, "");
  const versionedTgz = `tucana-code-${latestVersion}.tgz`;
  const assets = Array.isArray(payload.assets) ? (payload.assets as GitHubAssetJson[]) : [];

  const findAsset = (name: string): { readonly url: string; readonly name: string } | null => {
    const match = assets.find(
      (asset) =>
        typeof asset?.name === "string" &&
        asset.name === name &&
        typeof asset.browser_download_url === "string" &&
        isAllowedReleaseAssetUrl(asset.browser_download_url, repo),
    );
    if (!match || typeof match.browser_download_url !== "string") return null;
    return { url: match.browser_download_url, name };
  };

  const chosenTgz = findAsset(versionedTgz) ?? findAsset("tucana-code.tgz");
  const standaloneAsset = findAsset("tucana-code.mjs");
  const checksumsAsset = findAsset("SHA256SUMS.txt");

  const rawHtmlUrl = typeof payload.html_url === "string" ? payload.html_url.trim() : "";
  const releaseUrl = rawHtmlUrl.startsWith(`https://github.com/${repo}/`)
    ? rawHtmlUrl
    : `https://github.com/${repo}/releases/tag/${tagName}`;

  return buildCanonicalReleaseMetadata(repo, tagName, latestVersion, {
    ...(etag ? { etag } : {}),
    releaseUrl,
    publishedAt: typeof payload.published_at === "string" ? payload.published_at : null,
    releaseNotesSummary: sanitizeReleaseNotesSummary(payload.body),
    tarballUrl: chosenTgz?.url ?? null,
    tarballAssetName: chosenTgz?.name ?? null,
    standaloneUrl: standaloneAsset?.url ?? null,
    checksumsUrl: checksumsAsset?.url ?? null,
  });
}

/** Checks GitHub Releases (with ETag cache and offline resilience) for a newer tucana-code release. */
export async function checkForReleaseUpdate(options: {
  readonly currentVersion: string;
  readonly tucanaHome: string;
  readonly force?: boolean;
  readonly ttlMs?: number;
  readonly timeoutMs?: number;
  readonly repo?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly fetchImpl?: typeof fetch;
  readonly installInfo?: InstallMethodInfo;
}): Promise<ReleaseUpdateCheckResult> {
  const env = options.env ?? process.env;
  const repo = options.repo ?? DEFAULT_GITHUB_REPO;
  const ttlMs = options.ttlMs ?? DEFAULT_UPDATE_CACHE_TTL_MS;
  const timeoutMs = options.timeoutMs ?? DEFAULT_UPDATE_CHECK_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl ?? fetch;
  const installInfo = options.installInfo ?? (await detectInstallMethod());

  if (isUpdateCheckDisabled(env)) {
    return {
      status: "disabled",
      currentVersion: options.currentVersion,
      latestVersion: null,
      tagName: null,
      updateAvailable: false,
      releaseUrl: null,
      publishedAt: null,
      releaseNotesSummary: null,
      tarballUrl: null,
      tarballAssetName: null,
      standaloneUrl: null,
      checksumsUrl: null,
      checkedAt: new Date().toISOString(),
      cached: false,
      stale: false,
      installMethod: installInfo.method,
      canSelfUpdate: installInfo.canSelfUpdate,
      fallbackCommand: installInfo.fallbackCommand,
    };
  }

  const cachePath = resolveUpdateCachePath(options.tucanaHome);
  const existingCache = await readUpdateCache(cachePath);
  if (!options.force && existingCache) {
    const ageMs = Date.now() - Date.parse(existingCache.checkedAt);
    if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < ttlMs) {
      return toCheckResult(existingCache, options.currentVersion, installInfo, {
        cached: true,
        stale: false,
      });
    }
  }

  try {
    const apiUrl = `https://api.github.com/repos/${repo}/releases/latest`;
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "User-Agent": "tucana-code",
    };
    if (existingCache?.etag) {
      headers["If-None-Match"] = existingCache.etag;
    }

    const response = await fetchWithTimeout(
      apiUrl,
      { method: "GET", headers },
      timeoutMs,
      fetchImpl,
    );

    if (response.status === 304 && existingCache) {
      const refreshed: UpdateCheckCacheRecord = {
        ...existingCache,
        checkedAt: new Date().toISOString(),
      };
      await writeUpdateCacheAtomic(cachePath, refreshed);
      return toCheckResult(refreshed, options.currentVersion, installInfo, {
        cached: true,
        stale: false,
      });
    }

    if (response.status === 403 || response.status === 429) {
      const headRecord = await fallbackHeadReleaseCheck(repo, timeoutMs, fetchImpl);
      if (headRecord) {
        await writeUpdateCacheAtomic(cachePath, headRecord);
        return toCheckResult(headRecord, options.currentVersion, installInfo, {
          cached: false,
          stale: false,
        });
      }
    }

    if (response.ok) {
      const payload = (await response.json()) as GitHubReleaseJson;
      const etagHeader = response.headers.get("etag")?.trim();
      const parsed = parseGitHubReleasePayload(payload, repo, etagHeader);
      if (parsed) {
        await writeUpdateCacheAtomic(cachePath, parsed);
        return toCheckResult(parsed, options.currentVersion, installInfo, {
          cached: false,
          stale: false,
        });
      }
      if (!existingCache) {
        return {
          status: "up_to_date",
          currentVersion: options.currentVersion,
          latestVersion: options.currentVersion,
          tagName: `v${options.currentVersion.replace(/^v/i, "")}`,
          updateAvailable: false,
          releaseUrl: null,
          publishedAt: null,
          releaseNotesSummary: null,
          tarballUrl: null,
          tarballAssetName: null,
          standaloneUrl: null,
          checksumsUrl: null,
          checkedAt: new Date().toISOString(),
          cached: false,
          stale: false,
          installMethod: installInfo.method,
          canSelfUpdate: installInfo.canSelfUpdate,
          fallbackCommand: installInfo.fallbackCommand,
        };
      }
    }

    if (existingCache) {
      return toCheckResult(existingCache, options.currentVersion, installInfo, {
        cached: true,
        stale: true,
        error: `GitHub returned HTTP ${String(response.status)}`,
      });
    }
  } catch (error) {
    if (existingCache) {
      return toCheckResult(existingCache, options.currentVersion, installInfo, {
        cached: true,
        stale: true,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return {
      status: "offline",
      currentVersion: options.currentVersion,
      latestVersion: null,
      tagName: null,
      updateAvailable: false,
      releaseUrl: null,
      publishedAt: null,
      releaseNotesSummary: null,
      tarballUrl: null,
      tarballAssetName: null,
      standaloneUrl: null,
      checksumsUrl: null,
      checkedAt: new Date().toISOString(),
      cached: false,
      stale: false,
      installMethod: installInfo.method,
      canSelfUpdate: installInfo.canSelfUpdate,
      fallbackCommand: installInfo.fallbackCommand,
      error: error instanceof Error ? error.message : String(error),
    };
  }

  return {
    status: "offline",
    currentVersion: options.currentVersion,
    latestVersion: null,
    tagName: null,
    updateAvailable: false,
    releaseUrl: null,
    publishedAt: null,
    releaseNotesSummary: null,
    tarballUrl: null,
    tarballAssetName: null,
    standaloneUrl: null,
    checksumsUrl: null,
    checkedAt: new Date().toISOString(),
    cached: false,
    stale: false,
    installMethod: installInfo.method,
    canSelfUpdate: installInfo.canSelfUpdate,
    fallbackCommand: installInfo.fallbackCommand,
  };
}

/** Downloads an HTTPS release asset enforcing strict redirect allowlist and byte cap. */
export async function fetchBytesWithAllowlist(
  rawUrl: string,
  options?: {
    readonly maxBytes?: number;
    readonly timeoutMs?: number;
    readonly repo?: string;
    readonly fetchImpl?: typeof fetch;
  },
): Promise<{ readonly ok: true; readonly bytes: Buffer } | { readonly ok: false; readonly code: "INVALID_URL" | "INSTALL_FAILED"; readonly error: string }> {
  const repo = options?.repo ?? DEFAULT_GITHUB_REPO;
  const maxBytes = options?.maxBytes ?? MAX_ASSET_BYTES;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_DOWNLOAD_TIMEOUT_MS;
  const fetchImpl = options?.fetchImpl ?? fetch;

  if (!isAllowedReleaseAssetUrl(rawUrl, repo)) {
    return {
      ok: false,
      code: "INVALID_URL",
      error: `Refused untrusted release download URL: ${rawUrl}`,
    };
  }

  let currentUrl = rawUrl;
  let response: Response | null = null;
  for (let hop = 0; hop <= 5; hop += 1) {
    response = await fetchWithTimeout(
      currentUrl,
      {
        method: "GET",
        redirect: "manual",
        headers: { "User-Agent": "tucana-code" },
      },
      timeoutMs,
      fetchImpl,
    );

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location || hasPathTraversal(location)) {
        return {
          ok: false,
          code: "INVALID_URL",
          error: "Redirect response has missing or unsafe Location header.",
        };
      }
      let nextUrl: string;
      try {
        nextUrl = new URL(location, currentUrl).toString();
      } catch {
        return { ok: false, code: "INVALID_URL", error: "Invalid redirect Location URL." };
      }
      if (!isAllowedRedirectUrl(nextUrl, repo)) {
        return {
          ok: false,
          code: "INVALID_URL",
          error: `Refused untrusted redirect destination: ${nextUrl}`,
        };
      }
      currentUrl = nextUrl;
      response = null;
      continue;
    }
    break;
  }

  if (!response) {
    return { ok: false, code: "INVALID_URL", error: "Exceeded maximum GitHub asset redirects." };
  }
  if (!response.ok) {
    return {
      ok: false,
      code: "INSTALL_FAILED",
      error: `Download failed with HTTP ${String(response.status)} for ${currentUrl}`,
    };
  }

  const lenHeader = response.headers.get("content-length");
  if (lenHeader && Number(lenHeader) > maxBytes) {
    return {
      ok: false,
      code: "INSTALL_FAILED",
      error: `Asset size (${lenHeader} bytes) exceeds allowed limit.`,
    };
  }

  const arrayBuf = await response.arrayBuffer();
  const bytes = Buffer.from(arrayBuf);
  if (bytes.byteLength > maxBytes) {
    return {
      ok: false,
      code: "INSTALL_FAILED",
      error: `Downloaded asset exceeds size limit (${String(maxBytes)} bytes).`,
    };
  }
  return { ok: true, bytes };
}

function resolveSiblingNpmCommand(): {
  readonly command: string;
  readonly prefixArgs: ReadonlyArray<string>;
} {
  const execDir = NodePath.dirname(process.execPath);
  // oxlint-disable-next-line tucana/no-global-process-runtime -- Zero-Effect pure Node/TS CLI package.
  if (NodeOS.platform() === "win32") {
    const npmCliJs = NodePath.resolve(execDir, "node_modules/npm/bin/npm-cli.js");
    if (NodeFS.existsSync(npmCliJs)) {
      return { command: process.execPath, prefixArgs: [npmCliJs] };
    }
    const npmExe = NodePath.join(execDir, "npm.exe");
    if (NodeFS.existsSync(npmExe)) {
      return { command: npmExe, prefixArgs: [] };
    }
    return { command: "npm.cmd", prefixArgs: [] };
  }
  const siblingNpm = NodePath.join(execDir, "npm");
  return {
    command: NodeFS.existsSync(siblingNpm) ? siblingNpm : "npm",
    prefixArgs: [],
  };
}

async function defaultRunNpmInstall(
  tarballPath: string,
): Promise<{ readonly ok: boolean; readonly permissionDenied?: boolean; readonly stderr?: string }> {
  const { command, prefixArgs } = resolveSiblingNpmCommand();
  return await new Promise((resolve) => {
    NodeChildProcess.execFile(
      command,
      [...prefixArgs, "install", "-g", tarballPath],
      { shell: false, timeout: 120_000, maxBuffer: 2 * 1024 * 1024 },
      (error, _stdout, stderr) => {
        if (!error) {
          resolve({ ok: true });
          return;
        }
        const combined = `${error.message}\n${stderr ?? ""}`;
        const permissionDenied = /EACCES|EPERM|permission denied/i.test(combined);
        resolve({
          ok: false,
          permissionDenied,
          stderr: combined.trim().slice(0, 400),
        });
      },
    );
  });
}

async function defaultReplaceStandaloneBinary(targetPath: string, bytes: Buffer): Promise<void> {
  const dir = NodePath.dirname(targetPath);
  const tmpPath = NodePath.join(
    dir,
    `.tucana-code.mjs.tmp-${String(process.pid)}-${NodeCrypto.randomUUID().slice(0, 8)}`,
  );
  await NodeFSP.writeFile(tmpPath, bytes, { mode: 0o755 });
  await NodeFSP.chmod(tmpPath, 0o755);
  await NodeFSP.rename(tmpPath, targetPath);
}

/** Downloads, SHA-256 verifies, and installs the latest GitHub Release of tucana-code. */
export async function applyReleaseUpdate(options: {
  readonly currentVersion: string;
  readonly tucanaHome: string;
  readonly forceGlobal?: boolean;
  readonly repo?: string;
  readonly timeoutMs?: number;
  readonly env?: NodeJS.ProcessEnv;
  readonly fetchImpl?: typeof fetch;
  readonly installInfo?: InstallMethodInfo;
  readonly runNpmInstallImpl?: (
    tarballPath: string,
  ) => Promise<{ readonly ok: boolean; readonly permissionDenied?: boolean; readonly stderr?: string }>;
  readonly replaceStandaloneImpl?: (targetPath: string, bytes: Buffer) => Promise<void>;
}): Promise<ReleaseUpdateApplyResult> {
  const repo = options.repo ?? DEFAULT_GITHUB_REPO;
  const fetchImpl = options.fetchImpl ?? fetch;
  const installInfo = options.installInfo ?? (await detectInstallMethod());
  const check = await checkForReleaseUpdate({
    currentVersion: options.currentVersion,
    tucanaHome: options.tucanaHome,
    force: true,
    repo,
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    ...(options.env ? { env: options.env } : {}),
    fetchImpl,
    installInfo,
  });

  if (check.status === "disabled") {
    return {
      ok: false,
      updated: false,
      fromVersion: options.currentVersion,
      toVersion: null,
      installMethod: installInfo.method,
      restarting: false,
      code: "DISABLED",
      error: "Update checks are disabled via TUCANA_NO_UPDATE_CHECK.",
    };
  }

  if (check.status === "offline" || !check.latestVersion) {
    return {
      ok: false,
      updated: false,
      fromVersion: options.currentVersion,
      toVersion: null,
      installMethod: installInfo.method,
      restarting: false,
      code: "OFFLINE",
      fallbackCommand: installInfo.fallbackCommand,
      error: check.error || "Unable to reach GitHub Releases right now.",
    };
  }

  if (!check.updateAvailable) {
    return {
      ok: true,
      updated: false,
      fromVersion: options.currentVersion,
      toVersion: check.latestVersion,
      installMethod: installInfo.method,
      restarting: false,
      code: "UP_TO_DATE",
      releaseUrl: check.releaseUrl,
    };
  }

  if (installInfo.method === "homebrew") {
    return {
      ok: false,
      updated: false,
      fromVersion: options.currentVersion,
      toVersion: check.latestVersion,
      installMethod: installInfo.method,
      restarting: false,
      code: "UNSUPPORTED_INSTALL",
      fallbackCommand: HOMEBREW_UPGRADE_CMD,
      releaseUrl: check.releaseUrl,
      error: "Homebrew installation detected. Run brew upgrade tucana-code to update.",
    };
  }

  if (installInfo.method === "git-dev-link" && !options.forceGlobal) {
    return {
      ok: false,
      updated: false,
      fromVersion: options.currentVersion,
      toVersion: check.latestVersion,
      installMethod: installInfo.method,
      restarting: false,
      code: "DEV_LINK_GUARD",
      fallbackCommand: GIT_DEV_UPDATE_CMD,
      releaseUrl: check.releaseUrl,
      error:
        "Linked local git workspace detected. Run git pull && corepack pnpm --filter tucana-code build, or choose Install release globally.",
    };
  }

  if (installInfo.method === "unknown" && !options.forceGlobal) {
    return {
      ok: false,
      updated: false,
      fromVersion: options.currentVersion,
      toVersion: check.latestVersion,
      installMethod: installInfo.method,
      restarting: false,
      code: "UNSUPPORTED_INSTALL",
      fallbackCommand: installInfo.fallbackCommand || INSTALL_SCRIPT_FALLBACK_CMD,
      releaseUrl: check.releaseUrl,
      error: "Unable to determine installation location automatically.",
    };
  }

  const useStandalone = installInfo.method === "standalone-mjs" && !options.forceGlobal;
  const assetUrl = useStandalone ? check.standaloneUrl : check.tarballUrl;
  let expectedAssetName = useStandalone
    ? "tucana-code.mjs"
    : check.tarballAssetName || `tucana-code-${check.latestVersion}.tgz`;
  const checksumsUrl = check.checksumsUrl;

  const fallbackTarballCmd = check.tarballUrl
    ? `npm install -g ${check.tarballUrl}`
    : INSTALL_SCRIPT_FALLBACK_CMD;

  if (!assetUrl || !checksumsUrl) {
    return {
      ok: false,
      updated: false,
      fromVersion: options.currentVersion,
      toVersion: check.latestVersion,
      installMethod: installInfo.method,
      restarting: false,
      code: "INSTALL_FAILED",
      fallbackCommand: fallbackTarballCmd,
      releaseUrl: check.releaseUrl,
      error: "Release is missing required binary/tarball or SHA256SUMS.txt assets.",
    };
  }

  const [sumsRes, initialAssetRes] = await Promise.all([
    fetchBytesWithAllowlist(checksumsUrl, {
      maxBytes: MAX_MANIFEST_BYTES,
      repo,
      fetchImpl,
    }),
    fetchBytesWithAllowlist(assetUrl, {
      maxBytes: MAX_ASSET_BYTES,
      repo,
      fetchImpl,
    }),
  ]);

  let assetRes = initialAssetRes;
  if (
    !useStandalone &&
    !assetRes.ok &&
    expectedAssetName !== "tucana-code.tgz" &&
    check.tagName
  ) {
    const genericUrl = `https://github.com/${repo}/releases/download/${check.tagName}/tucana-code.tgz`;
    const retryRes = await fetchBytesWithAllowlist(genericUrl, {
      maxBytes: MAX_ASSET_BYTES,
      repo,
      fetchImpl,
    });
    if (retryRes.ok) {
      expectedAssetName = "tucana-code.tgz";
      assetRes = retryRes;
    }
  }

  if (!sumsRes.ok) {
    return {
      ok: false,
      updated: false,
      fromVersion: options.currentVersion,
      toVersion: check.latestVersion,
      installMethod: installInfo.method,
      restarting: false,
      code: sumsRes.code,
      fallbackCommand: fallbackTarballCmd,
      releaseUrl: check.releaseUrl,
      error: sumsRes.error,
    };
  }

  if (!assetRes.ok) {
    return {
      ok: false,
      updated: false,
      fromVersion: options.currentVersion,
      toVersion: check.latestVersion,
      installMethod: installInfo.method,
      restarting: false,
      code: assetRes.code,
      fallbackCommand: fallbackTarballCmd,
      releaseUrl: check.releaseUrl,
      error: assetRes.error,
    };
  }

  const sumsText = sumsRes.bytes.toString("utf8");
  const checksumCheck = verifyChecksumFromManifest(sumsText, expectedAssetName, assetRes.bytes);
  if (!checksumCheck.ok) {
    return {
      ok: false,
      updated: false,
      fromVersion: options.currentVersion,
      toVersion: check.latestVersion,
      installMethod: installInfo.method,
      restarting: false,
      code: checksumCheck.code,
      fallbackCommand: fallbackTarballCmd,
      releaseUrl: check.releaseUrl,
      error:
        checksumCheck.code === "CHECKSUM_MISSING"
          ? `SHA256SUMS.txt does not contain an exact entry for ${expectedAssetName}.`
          : `SHA-256 verification failed for ${expectedAssetName} (expected ${checksumCheck.expected}, got ${checksumCheck.actual}).`,
    };
  }

  if (useStandalone) {
    const targetPath = installInfo.entryRealPath;
    if (!targetPath) {
      return {
        ok: false,
        updated: false,
        fromVersion: options.currentVersion,
        toVersion: check.latestVersion,
        installMethod: installInfo.method,
        restarting: false,
        code: "UNSUPPORTED_INSTALL",
        fallbackCommand: INSTALL_SCRIPT_FALLBACK_CMD,
        releaseUrl: check.releaseUrl,
        error: "Unable to resolve standalone binary path on disk.",
      };
    }
    const replaceFn = options.replaceStandaloneImpl ?? defaultReplaceStandaloneBinary;
    try {
      await replaceFn(targetPath, assetRes.bytes);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      const isPerm = code === "EACCES" || code === "EPERM";
      return {
        ok: false,
        updated: false,
        fromVersion: options.currentVersion,
        toVersion: check.latestVersion,
        installMethod: installInfo.method,
        restarting: false,
        code: isPerm ? "PERMISSION_DENIED" : "INSTALL_FAILED",
        fallbackCommand: INSTALL_SCRIPT_FALLBACK_CMD,
        releaseUrl: check.releaseUrl,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  } else {
    const tmpDir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "tucana-update-"));
    try {
      await NodeFSP.chmod(tmpDir, 0o700);
      const tarballPath = NodePath.join(tmpDir, expectedAssetName);
      await NodeFSP.writeFile(tarballPath, assetRes.bytes, { mode: 0o600 });
      const runNpmFn = options.runNpmInstallImpl ?? defaultRunNpmInstall;
      const npmResult = await runNpmFn(tarballPath);
      if (!npmResult.ok) {
        return {
          ok: false,
          updated: false,
          fromVersion: options.currentVersion,
          toVersion: check.latestVersion,
          installMethod: installInfo.method,
          restarting: false,
          code: npmResult.permissionDenied ? "PERMISSION_DENIED" : "INSTALL_FAILED",
          fallbackCommand: npmResult.permissionDenied
            ? INSTALL_SCRIPT_FALLBACK_CMD
            : fallbackTarballCmd,
          releaseUrl: check.releaseUrl,
          error:
            npmResult.stderr ||
            "npm global install failed. Use the GitHub Releases tarball or install script below.",
        };
      }
    } finally {
      await NodeFSP.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  return {
    ok: true,
    updated: true,
    fromVersion: options.currentVersion,
    toVersion: check.latestVersion,
    installMethod: installInfo.method,
    restarting: true,
    releaseUrl: check.releaseUrl,
  };
}

/** Resolves the Control Tower entrypoint path to execute after a self-update completes. */
export function resolveUpdatedRestartTargetBin(options?: {
  readonly binPath?: string;
  readonly forceGlobal?: boolean;
  readonly execPath?: string;
  readonly argv1?: string;
}): string {
  if (options?.binPath) return options.binPath;
  const execPath = options?.execPath ?? process.execPath;
  const execDir = NodePath.dirname(execPath);
  const siblingShim = NodePath.join(execDir, "tucana-code");
  const candidates = [
    NodePath.resolve(execDir, "../lib/node_modules/tucana-code/dist/bin.mjs"),
    NodePath.resolve(execDir, "node_modules/tucana-code/dist/bin.mjs"),
  ];
  if (options?.forceGlobal) {
    try {
      if (NodeFS.existsSync(siblingShim)) {
        return NodeFS.realpathSync(siblingShim);
      }
    } catch {
      // Fallback to global node_modules candidates.
    }
    for (const candidate of candidates) {
      if (NodeFS.existsSync(candidate)) {
        return candidate;
      }
    }
  }
  const argv1 = options?.argv1 ?? process.argv[1];
  if (argv1) {
    try {
      return NodeFS.realpathSync(argv1);
    } catch {
      return NodePath.resolve(argv1);
    }
  }
  return candidates[0]!;
}

/** Spawns a detached helper waiting for parentPid exit before restarting Control Tower on host/port. */
export function spawnDetachedControlTowerRestart(options: {
  readonly parentPid: number;
  readonly host: string;
  readonly port: number;
  readonly forceGlobal?: boolean;
  readonly binPath?: string;
  readonly env?: NodeJS.ProcessEnv;
}): void {
  const targetBin = resolveUpdatedRestartTargetBin({
    ...(options.binPath ? { binPath: options.binPath } : {}),
    ...(options.forceGlobal ? { forceGlobal: options.forceGlobal } : {}),
  });
  const restarterScript = `
    const { spawn } = require("node:child_process");
    const parentPid = Number(process.argv[1]);
    const targetBin = process.argv[2];
    const host = process.argv[3];
    const port = process.argv[4];
    const deadline = Date.now() + 8000;
    function isAlive(pid) {
      if (!Number.isInteger(pid) || pid <= 0) return false;
      try {
        process.kill(pid, 0);
        return true;
      } catch (err) {
        return err && err.code === "EPERM";
      }
    }
    function launch() {
      const child = spawn(process.execPath, [targetBin, "open", "--no-browser", "--host", host, "--port", port], {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
        env: process.env,
      });
      child.unref();
      process.exit(0);
    }
    function waitTick() {
      if (!isAlive(parentPid) || Date.now() >= deadline) {
        setTimeout(launch, 120);
        return;
      }
      setTimeout(waitTick, 100);
    }
    waitTick();
  `;
  const helper = NodeChildProcess.spawn(
    process.execPath,
    ["-e", restarterScript, String(options.parentPid), targetBin, options.host, String(options.port)],
    {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: options.env ?? process.env,
    },
  );
  helper.unref();
}
