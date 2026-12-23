// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off -- Zero-Effect pure Node/TS CLI tests.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import {
  applyReleaseUpdate,
  checkForReleaseUpdate,
  compareSemver,
  detectInstallMethod,
  fetchBytesWithAllowlist,
  GIT_DEV_UPDATE_CMD,
  HOMEBREW_UPGRADE_CMD,
  INSTALL_SCRIPT_FALLBACK_CMD,
  isAllowedRedirectUrl,
  isAllowedReleaseAssetUrl,
  NPX_INSTALL_FALLBACK_CMD,
  parseSemver,
  resolveUpdatedRestartTargetBin,
  sanitizeReleaseNotesSummary,
  verifyChecksumFromManifest,
} from "./releaseUpdater.ts";

function sha256Hex(content: Buffer | string): string {
  return NodeCrypto.createHash("sha256").update(content).digest("hex").toLowerCase();
}

describe("packages/cli releaseUpdater", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      await NodeFSP.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  });

  it("parses and compares semantic versions including prereleases and leading v", () => {
    expect(parseSemver("v0.3.2")).toEqual({ major: 0, minor: 3, patch: 2, prerelease: [] });
    expect(compareSemver("v0.3.2", "0.3.1")).toBe(1);
    expect(compareSemver("0.3.1", "v0.3.1")).toBe(0);
    expect(compareSemver("0.3.1", "0.3.2")).toBe(-1);
    expect(compareSemver("0.3.2", "0.3.2-rc.1")).toBe(1);
    expect(compareSemver("0.3.2-rc.2", "0.3.2-rc.1")).toBe(1);
    expect(compareSemver("not-semver", "0.3.1")).toBe(0);
  });

  it("enforces strict HTTPS allowlists for release downloads and redirects", async () => {
    expect(
      isAllowedReleaseAssetUrl(
        "https://github.com/aisona-lab/tucana-code/releases/download/v0.3.2/tucana-code-0.3.2.tgz",
      ),
    ).toBe(true);
    expect(
      isAllowedReleaseAssetUrl(
        "http://github.com/aisona-lab/tucana-code/releases/download/v0.3.2/tucana-code-0.3.2.tgz",
      ),
    ).toBe(false);
    expect(
      isAllowedReleaseAssetUrl(
        "https://github.com/other-org/tucana-code/releases/download/v0.3.2/tucana-code-0.3.2.tgz",
      ),
    ).toBe(false);
    expect(
      isAllowedReleaseAssetUrl(
        "https://github.com/aisona-lab/tucana-code/releases/download/v0.3.2/../evil.tgz",
      ),
    ).toBe(false);

    expect(
      isAllowedRedirectUrl("https://objects.githubusercontent.com/github-production-release-asset/123"),
    ).toBe(true);
    expect(
      isAllowedRedirectUrl("https://release-assets.githubusercontent.com/assets/123"),
    ).toBe(true);
    expect(
      isAllowedRedirectUrl("https://github.com/aisona-lab/tucana-code/releases/tag/v0.3.2"),
    ).toBe(true);
    expect(isAllowedRedirectUrl("https://github.com/other/repo/releases/tag/v0.3.2")).toBe(false);
    expect(isAllowedRedirectUrl("https://evil.example/payload.tgz")).toBe(false);

    // Follow valid relative + CDN redirect, then verify rejection on untrusted redirect host.
    const validFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url === "https://github.com/aisona-lab/tucana-code/releases/download/v0.3.2/SHA256SUMS.txt") {
        return new Response(null, {
          status: 302,
          headers: { Location: "/aisona-lab/tucana-code/releases/download/v0.3.2/redirected" },
        });
      }
      if (url === "https://github.com/aisona-lab/tucana-code/releases/download/v0.3.2/redirected") {
        return new Response(null, {
          status: 302,
          headers: { Location: "https://objects.githubusercontent.com/release/SHA256SUMS.txt" },
        });
      }
      return new Response("ok-bytes", { status: 200 });
    };
    const okRes = await fetchBytesWithAllowlist(
      "https://github.com/aisona-lab/tucana-code/releases/download/v0.3.2/SHA256SUMS.txt",
      { fetchImpl: validFetch },
    );
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.bytes.toString("utf8")).toBe("ok-bytes");
    }

    const evilRedirectFetch: typeof fetch = async () =>
      new Response(null, {
        status: 302,
        headers: { Location: "https://attacker.example/malware.tgz" },
      });
    const blockedRes = await fetchBytesWithAllowlist(
      "https://github.com/aisona-lab/tucana-code/releases/download/v0.3.2/tucana-code-0.3.2.tgz",
      { fetchImpl: evilRedirectFetch },
    );
    expect(blockedRes.ok).toBe(false);
    if (!blockedRes.ok) {
      expect(blockedRes.code).toBe("INVALID_URL");
    }
  });

  it("verifies SHA256SUMS.txt with exact asset matching for space and asterisk formats", () => {
    const payload = Buffer.from("tarball-binary-payload", "utf8");
    const hash = sha256Hex(payload);

    const twoSpaceManifest = `${hash}  tucana-code-0.3.2.tgz\n`;
    expect(
      verifyChecksumFromManifest(twoSpaceManifest, "tucana-code-0.3.2.tgz", payload).ok,
    ).toBe(true);

    const asteriskManifest = `${hash} *./tucana-code-0.3.2.tgz\n`;
    expect(
      verifyChecksumFromManifest(asteriskManifest, "tucana-code-0.3.2.tgz", payload).ok,
    ).toBe(true);

    // Must require exact filename match, never partial substring/prefix fallback
    const genericOnlyManifest = `${hash}  tucana-code.tgz\n${hash}  other/tucana-code-0.3.2.tgz\n`;
    const missing = verifyChecksumFromManifest(genericOnlyManifest, "tucana-code-0.3.2.tgz", payload);
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.code).toBe("CHECKSUM_MISSING");
    }

    const tampered = Buffer.from("tarball-binary-payloae", "utf8");
    const mismatch = verifyChecksumFromManifest(twoSpaceManifest, "tucana-code-0.3.2.tgz", tampered);
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) {
      expect(mismatch.code).toBe("CHECKSUM_MISMATCH");
    }
  });

  it("caches GitHub Releases responses with ETag, handles 304, rate-limit HEAD fallback, offline, and opt-out", async () => {
    const tmpHome = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "tucana-upd-cache-"));
    tempDirs.push(tmpHome);

    let apiCalls = 0;
    let lastIfNoneMatch: string | null = null;
    const mockFetch: typeof fetch = async (input, init) => {
      apiCalls += 1;
      const url = String(input);
      const reqHeaders = new Headers(init?.headers);
      lastIfNoneMatch = reqHeaders.get("if-none-match");
      if (url.endsWith("/releases/latest") && lastIfNoneMatch === 'W/"etag-v032"') {
        return new Response(null, { status: 304 });
      }
      return new Response(
        JSON.stringify({
          tag_name: "v0.3.2",
          html_url: "https://github.com/aisona-lab/tucana-code/releases/tag/v0.3.2",
          published_at: "2026-12-15T01:00:00Z",
          body: "## Highlights\n- In-app 1-click update banner\n",
          assets: [
            {
              name: "tucana-code-0.3.2.tgz",
              browser_download_url:
                "https://github.com/aisona-lab/tucana-code/releases/download/v0.3.2/tucana-code-0.3.2.tgz",
            },
            {
              name: "SHA256SUMS.txt",
              browser_download_url:
                "https://github.com/aisona-lab/tucana-code/releases/download/v0.3.2/SHA256SUMS.txt",
            },
          ],
        }),
        { status: 200, headers: { ETag: 'W/"etag-v032"' } },
      );
    };

    const installInfo = {
      method: "npm-global" as const,
      entryRealPath: "/usr/local/lib/node_modules/tucana-code/dist/bin.mjs",
      canSelfUpdate: true,
      fallbackCommand: INSTALL_SCRIPT_FALLBACK_CMD,
    };

    // First call hits GitHub API and caches ETag
    const first = await checkForReleaseUpdate({
      currentVersion: "0.3.1",
      tucanaHome: tmpHome,
      fetchImpl: mockFetch,
      installInfo,
    });
    expect(first.status).toBe("update_available");
    expect(first.latestVersion).toBe("0.3.2");
    expect(first.updateAvailable).toBe(true);
    expect(first.cached).toBe(false);
    expect(apiCalls).toBe(1);

    // Second call within TTL hits local cache with 0 network calls
    const second = await checkForReleaseUpdate({
      currentVersion: "0.3.1",
      tucanaHome: tmpHome,
      fetchImpl: mockFetch,
      installInfo,
    });
    expect(second.cached).toBe(true);
    expect(second.updateAvailable).toBe(true);
    expect(apiCalls).toBe(1);

    // Forced call sends If-None-Match and honors 304 Not Modified
    const forced = await checkForReleaseUpdate({
      currentVersion: "0.3.1",
      tucanaHome: tmpHome,
      force: true,
      fetchImpl: mockFetch,
      installInfo,
    });
    expect(apiCalls).toBe(2);
    expect(lastIfNoneMatch).toBe('W/"etag-v032"');
    expect(forced.cached).toBe(true);
    expect(forced.latestVersion).toBe("0.3.2");

    // Opt-out disables network completely
    const disabled = await checkForReleaseUpdate({
      currentVersion: "0.3.1",
      tucanaHome: tmpHome,
      force: true,
      env: { TUCANA_NO_UPDATE_CHECK: "1" },
      fetchImpl: mockFetch,
      installInfo,
    });
    expect(disabled.status).toBe("disabled");
    expect(disabled.updateAvailable).toBe(false);
    expect(apiCalls).toBe(2);

    // Rate-limit 403 falls back cleanly to HEAD /releases/latest with relative Location
    const rateLimitHome = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "tucana-upd-rl-"));
    tempDirs.push(rateLimitHome);
    const rateLimitFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes("api.github.com")) {
        return new Response("rate limit", { status: 403 });
      }
      if (init?.method === "HEAD" && url.endsWith("/releases/latest")) {
        return new Response(null, {
          status: 302,
          headers: { Location: "/aisona-lab/tucana-code/releases/tag/v0.3.4" },
        });
      }
      return new Response(null, { status: 404 });
    };
    const rlResult = await checkForReleaseUpdate({
      currentVersion: "0.3.1",
      tucanaHome: rateLimitHome,
      fetchImpl: rateLimitFetch,
      installInfo,
    });
    expect(rlResult.status).toBe("update_available");
    expect(rlResult.latestVersion).toBe("0.3.4");
    expect(rlResult.tarballAssetName).toBe("tucana-code-0.3.4.tgz");

    // Offline without cache returns offline gracefully
    const offlineHome = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "tucana-upd-off-"));
    tempDirs.push(offlineHome);
    const offlineFetch: typeof fetch = async () => {
      throw new Error("ENOTFOUND");
    };
    const offlineRes = await checkForReleaseUpdate({
      currentVersion: "0.3.1",
      tucanaHome: offlineHome,
      fetchImpl: offlineFetch,
      installInfo,
    });
    expect(offlineRes.status).toBe("offline");
    expect(offlineRes.updateAvailable).toBe(false);
  });

  it("detects npm-global, homebrew, git-dev-link, and standalone-mjs installation methods", async () => {
    const devRepo = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "tucana-dev-repo-"));
    tempDirs.push(devRepo);
    await NodeFSP.mkdir(NodePath.join(devRepo, ".git"), { recursive: true });
    await NodeFSP.mkdir(NodePath.join(devRepo, "packages", "cli", "dist"), { recursive: true });
    const devBin = NodePath.join(devRepo, "packages", "cli", "dist", "bin.mjs");
    await NodeFSP.writeFile(devBin, "#!/usr/bin/env node\n", "utf8");

    const devInfo = await detectInstallMethod({ argv1: devBin });
    expect(devInfo.method).toBe("git-dev-link");
    expect(devInfo.canSelfUpdate).toBe(false);
    expect(devInfo.fallbackCommand).toBe(GIT_DEV_UPDATE_CMD);

    const brewInfo = await detectInstallMethod({
      argv1: "/opt/homebrew/bin/tucana-code",
      realpathImpl: async () => "/opt/homebrew/Cellar/tucana-code/0.3.1/libexec/bin/tucana-code",
    });
    expect(brewInfo.method).toBe("homebrew");
    expect(brewInfo.canSelfUpdate).toBe(false);
    expect(brewInfo.fallbackCommand).toBe(HOMEBREW_UPGRADE_CMD);

    const npmInfo = await detectInstallMethod({
      argv1: "/usr/local/bin/tucana-code",
      realpathImpl: async () => "/usr/local/lib/node_modules/tucana-code/dist/bin.mjs",
    });
    expect(npmInfo.method).toBe("npm-global");
    expect(npmInfo.canSelfUpdate).toBe(true);

    const standaloneInfo = await detectInstallMethod({
      argv1: "/usr/local/bin/tucana-code.mjs",
      realpathImpl: async () => "/usr/local/bin/tucana-code.mjs",
    });
    expect(standaloneInfo.method).toBe("standalone-mjs");
    expect(standaloneInfo.canSelfUpdate).toBe(true);

    const npxInfo = await detectInstallMethod({
      argv1: "/tmp/.npm/_npx/abc123/node_modules/tucana-code/dist/bin.mjs",
    });
    expect(npxInfo.method).toBe("unknown");
    expect(npxInfo.canSelfUpdate).toBe(false);
    expect(npxInfo.fallbackCommand).toBe("npm install -g tucana-code");
    expect(NPX_INSTALL_FALLBACK_CMD).toBe("npm install -g tucana-code");

    const npxSymlinkInfo = await detectInstallMethod({
      argv1: "/tmp/.npm/_npx/abc123/node_modules/.bin/tucana-code",
      realpathImpl: async () => "/tmp/.npm/_npx/abc123/node_modules/tucana-code/dist/bin.mjs",
    });
    expect(npxSymlinkInfo.method).toBe("unknown");
    expect(npxSymlinkInfo.canSelfUpdate).toBe(false);
    expect(npxSymlinkInfo.fallbackCommand).toBe("npm install -g tucana-code");
  });

  it("guards dev-links/homebrew, aborts on SHA-256 mismatch, and applies verified updates cleanly", async () => {
    const tmpHome = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "tucana-upd-apply-"));
    tempDirs.push(tmpHome);

    const tgzBytes = Buffer.from("fake-tgz-contents-v032", "utf8");
    const mjsBytes = Buffer.from("#!/usr/bin/env node\nconsole.log('0.3.2');\n", "utf8");
    const sumsContent = [
      `${sha256Hex(tgzBytes)}  tucana-code-0.3.2.tgz`,
      `${sha256Hex(mjsBytes)} *./tucana-code.mjs`,
    ].join("\n");

    let serveTamperedTgz = false;
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/releases/latest")) {
        return new Response(
          JSON.stringify({
            tag_name: "v0.3.2",
            html_url: "https://github.com/aisona-lab/tucana-code/releases/tag/v0.3.2",
            assets: [
              {
                name: "tucana-code-0.3.2.tgz",
                browser_download_url:
                  "https://github.com/aisona-lab/tucana-code/releases/download/v0.3.2/tucana-code-0.3.2.tgz",
              },
              {
                name: "tucana-code.mjs",
                browser_download_url:
                  "https://github.com/aisona-lab/tucana-code/releases/download/v0.3.2/tucana-code.mjs",
              },
              {
                name: "SHA256SUMS.txt",
                browser_download_url:
                  "https://github.com/aisona-lab/tucana-code/releases/download/v0.3.2/SHA256SUMS.txt",
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("SHA256SUMS.txt")) {
        return new Response(sumsContent, { status: 200 });
      }
      if (url.endsWith("tucana-code-0.3.2.tgz")) {
        return new Response(
          serveTamperedTgz ? Buffer.from("corrupted-bytes", "utf8") : tgzBytes,
          { status: 200 },
        );
      }
      if (url.endsWith("tucana-code.mjs")) {
        return new Response(mjsBytes, { status: 200 });
      }
      return new Response("not found", { status: 404 });
    };

    // 1. Homebrew returns UNSUPPORTED_INSTALL with brew upgrade command
    const brewRes = await applyReleaseUpdate({
      currentVersion: "0.3.1",
      tucanaHome: tmpHome,
      fetchImpl: mockFetch,
      installInfo: {
        method: "homebrew",
        entryRealPath: "/opt/homebrew/Cellar/tucana-code/0.3.1/libexec/bin/tucana-code",
        canSelfUpdate: false,
        fallbackCommand: HOMEBREW_UPGRADE_CMD,
      },
    });
    expect(brewRes.ok).toBe(false);
    expect(brewRes.code).toBe("UNSUPPORTED_INSTALL");
    expect(brewRes.fallbackCommand).toBe(HOMEBREW_UPGRADE_CMD);

    // 1b. Ephemeral _npx install returns UNSUPPORTED_INSTALL with npm install -g fallback
    const npxApplyRes = await applyReleaseUpdate({
      currentVersion: "0.3.1",
      tucanaHome: tmpHome,
      fetchImpl: mockFetch,
      installInfo: {
        method: "unknown",
        entryRealPath: "/tmp/.npm/_npx/abc123/node_modules/tucana-code/dist/bin.mjs",
        canSelfUpdate: false,
        fallbackCommand: NPX_INSTALL_FALLBACK_CMD,
      },
    });
    expect(npxApplyRes.ok).toBe(false);
    expect(npxApplyRes.code).toBe("UNSUPPORTED_INSTALL");
    expect(npxApplyRes.fallbackCommand).toBe("npm install -g tucana-code");

    // 2. git-dev-link without forceGlobal returns DEV_LINK_GUARD
    const devGuardRes = await applyReleaseUpdate({
      currentVersion: "0.3.1",
      tucanaHome: tmpHome,
      fetchImpl: mockFetch,
      installInfo: {
        method: "git-dev-link",
        entryRealPath: "/repo/packages/cli/dist/bin.mjs",
        canSelfUpdate: false,
        fallbackCommand: GIT_DEV_UPDATE_CMD,
        repoRoot: "/repo",
      },
    });
    expect(devGuardRes.ok).toBe(false);
    expect(devGuardRes.code).toBe("DEV_LINK_GUARD");
    expect(devGuardRes.fallbackCommand).toBe(GIT_DEV_UPDATE_CMD);

    // 3. Checksum mismatch aborts BEFORE calling npm install
    serveTamperedTgz = true;
    let npmCalled = 0;
    const mismatchRes = await applyReleaseUpdate({
      currentVersion: "0.3.1",
      tucanaHome: tmpHome,
      fetchImpl: mockFetch,
      installInfo: {
        method: "npm-global",
        entryRealPath: "/usr/local/lib/node_modules/tucana-code/dist/bin.mjs",
        canSelfUpdate: true,
        fallbackCommand: INSTALL_SCRIPT_FALLBACK_CMD,
      },
      runNpmInstallImpl: async () => {
        npmCalled += 1;
        return { ok: true };
      },
    });
    expect(mismatchRes.ok).toBe(false);
    expect(mismatchRes.code).toBe("CHECKSUM_MISMATCH");
    expect(npmCalled).toBe(0);

    // 4. Valid tarball succeeds and cleans temp dir
    serveTamperedTgz = false;
    let installedTarballPath = "";
    const okNpmRes = await applyReleaseUpdate({
      currentVersion: "0.3.1",
      tucanaHome: tmpHome,
      fetchImpl: mockFetch,
      installInfo: {
        method: "npm-global",
        entryRealPath: "/usr/local/lib/node_modules/tucana-code/dist/bin.mjs",
        canSelfUpdate: true,
        fallbackCommand: INSTALL_SCRIPT_FALLBACK_CMD,
      },
      runNpmInstallImpl: async (tarPath) => {
        installedTarballPath = tarPath;
        const readBack = await NodeFSP.readFile(tarPath);
        expect(readBack.equals(tgzBytes)).toBe(true);
        return { ok: true };
      },
    });
    expect(okNpmRes.ok).toBe(true);
    expect(okNpmRes.updated).toBe(true);
    expect(okNpmRes.toVersion).toBe("0.3.2");
    expect(okNpmRes.restarting).toBe(true);
    await expect(NodeFSP.stat(installedTarballPath)).rejects.toThrow();

    // 5. Failed npm install returns fallback pointing directly to GitHub Release tarball
    const failedNpmRes = await applyReleaseUpdate({
      currentVersion: "0.3.1",
      tucanaHome: tmpHome,
      fetchImpl: mockFetch,
      installInfo: {
        method: "npm-global",
        entryRealPath: "/usr/local/lib/node_modules/tucana-code/dist/bin.mjs",
        canSelfUpdate: true,
        fallbackCommand: INSTALL_SCRIPT_FALLBACK_CMD,
      },
      runNpmInstallImpl: async () => ({
        ok: false,
        permissionDenied: false,
        stderr: "npm ERR! mock failure",
      }),
    });
    expect(failedNpmRes.ok).toBe(false);
    expect(failedNpmRes.code).toBe("INSTALL_FAILED");
    expect(failedNpmRes.fallbackCommand).toContain(
      "https://github.com/aisona-lab/tucana-code/releases/download/v0.3.2/tucana-code-0.3.2.tgz",
    );

    // 6. Valid standalone-mjs replaces binary cleanly
    const replacedPayloads: Buffer[] = [];
    const okStandaloneRes = await applyReleaseUpdate({
      currentVersion: "0.3.1",
      tucanaHome: tmpHome,
      fetchImpl: mockFetch,
      installInfo: {
        method: "standalone-mjs",
        entryRealPath: "/usr/local/bin/tucana-code.mjs",
        canSelfUpdate: true,
        fallbackCommand: INSTALL_SCRIPT_FALLBACK_CMD,
      },
      replaceStandaloneImpl: async (target, bytes) => {
        expect(target).toBe("/usr/local/bin/tucana-code.mjs");
        replacedPayloads.push(bytes);
      },
    });
    expect(okStandaloneRes.ok).toBe(true);
    expect(okStandaloneRes.updated).toBe(true);
    expect(replacedPayloads[0]?.equals(mjsBytes)).toBe(true);

    // 7. resolveUpdatedRestartTargetBin respects explicit binPath
    expect(resolveUpdatedRestartTargetBin({ binPath: "/custom/bin.mjs" })).toBe("/custom/bin.mjs");
  });

  it("strips single-line, multi-line, and trailing unclosed HTML comments in sanitizeReleaseNotesSummary", () => {
    expect(sanitizeReleaseNotesSummary(null)).toBeNull();
    expect(sanitizeReleaseNotesSummary("")).toBeNull();

    // Single-line HTML comment before real release line
    expect(
      sanitizeReleaseNotesSummary(
        "<!-- Release notes generated using configuration in .github/release.yml -->\n- Fix System 0 release parser",
      ),
    ).toBe("Fix System 0 release parser");

    // Multi-line HTML comment followed by GitHub headings and markdown bullets/links
    expect(
      sanitizeReleaseNotesSummary(
        [
          "<!--",
          "  Auto-generated GitHub release template",
          "  Do not display in Control Tower banner",
          "-->",
          "## What's Changed",
          "* [Fix release summary](https://github.com/aisona-lab/tucana-code/pull/99) \u2014 clean HTML comments",
          "**Full Changelog**: https://github.com/aisona-lab/tucana-code/compare/v0.3.4...v0.3.5",
        ].join("\n"),
      ),
    ).toBe("Fix release summary - clean HTML comments");

    // Comment-only bodies must return null
    expect(sanitizeReleaseNotesSummary("<!-- single line comment -->")).toBeNull();
    expect(
      sanitizeReleaseNotesSummary("<!--\nmulti-line\ncomment only\n-->\n  \n<!-- second -->"),
    ).toBeNull();
    expect(sanitizeReleaseNotesSummary("<!-- unclosed comment only\nnever closed")).toBeNull();

    // Trailing unclosed HTML comment stripped without leaking after-comment lines
    expect(
      sanitizeReleaseNotesSummary("<!-- intro -->\n- Ship faster safety checks <!-- trailing unclosed\nhidden line"),
    ).toBe("Ship faster safety checks");
  });
});
