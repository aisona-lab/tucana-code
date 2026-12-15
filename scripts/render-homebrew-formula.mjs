#!/usr/bin/env node
/**
 * Pure Node ESM generator for the Homebrew Formula (`tucana-code.rb`).
 * Zero external dependencies.
 */
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

const DEFAULT_REPO = "aisona-lab/tucana-code";
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/i;
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export function normalizeVersion(rawVersion) {
  if (typeof rawVersion !== "string") {
    throw new Error("Missing required --version value.");
  }
  const normalized = rawVersion.trim().replace(/^v/i, "");
  if (!SEMVER_PATTERN.test(normalized)) {
    throw new Error(
      `Invalid version "${rawVersion}". Expected semver format like "0.3.0" or "v0.3.0".`,
    );
  }
  return normalized;
}

export function parseSha256Sums(rawContent) {
  const checksums = new Map();
  if (typeof rawContent !== "string") {
    return checksums;
  }
  for (const rawLine of rawContent.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^([a-fA-F0-9]{64})\s+\*?(.+)$/.exec(line);
    if (!match) continue;
    const digest = match[1].toLowerCase();
    const rawFile = match[2].trim();
    const baseName = NodePath.basename(rawFile);
    checksums.set(rawFile, digest);
    checksums.set(baseName, digest);
  }
  return checksums;
}

export function extractTarballSha256(rawChecksums, rawVersion) {
  const version = normalizeVersion(rawVersion);
  const checksums = parseSha256Sums(rawChecksums);
  const versionedName = `tucana-code-${version}.tgz`;
  const fallbackName = "tucana-code.tgz";
  const digest = checksums.get(versionedName) ?? checksums.get(fallbackName);
  if (!digest || !SHA256_PATTERN.test(digest)) {
    throw new Error(
      `Unable to find 64-hex SHA-256 checksum for "${versionedName}" (or "${fallbackName}") in checksums file.`,
    );
  }
  return digest.toLowerCase();
}

export function renderHomebrewFormula({ version: rawVersion, sha256: rawSha256, repo = DEFAULT_REPO }) {
  const version = normalizeVersion(rawVersion);
  const sha256 = typeof rawSha256 === "string" ? rawSha256.trim().toLowerCase() : "";
  if (!SHA256_PATTERN.test(sha256)) {
    throw new Error(`Invalid sha256 "${String(rawSha256)}". Expected 64 lowercase hex characters.`);
  }
  const normalizedRepo = typeof repo === "string" ? repo.trim() : DEFAULT_REPO;
  if (!REPO_PATTERN.test(normalizedRepo)) {
    throw new Error(`Invalid GitHub repo "${String(repo)}". Expected "owner/repo".`);
  }

  const tarballUrl = `https://github.com/${normalizedRepo}/releases/download/v${version}/tucana-code-${version}.tgz`;
  const homepageUrl = `https://github.com/${normalizedRepo}`;

  return [
    "class TucanaCode < Formula",
    '  desc "Local-first safety shield, loop guard, subscription savings tracker, and spend cap for AI coding agents"',
    `  homepage "${homepageUrl}"`,
    `  url "${tarballUrl}"`,
    `  sha256 "${sha256}"`,
    '  license "MIT"',
    "",
    '  depends_on "node@22"',
    "",
    "  def install",
    '    ENV.prepend_path "PATH", Formula["node@22"].opt_bin',
    '    system "npm", "install", *Language::Node.std_npm_install_args(libexec)',
    '    bin.install_symlink Dir["#{libexec}/bin/*"]',
    "  end",
    "",
    "  test do",
    '    ENV.prepend_path "PATH", Formula["node@22"].opt_bin',
    '    assert_match version.to_s, shell_output("#{bin}/tucana-code --version")',
    "  end",
    "end",
    "",
  ].join("\n");
}

function readFlag(args, name) {
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token === name) {
      return i + 1 < args.length ? args[i + 1] : undefined;
    }
    if (token.startsWith(`${name}=`)) {
      return token.slice(name.length + 1);
    }
  }
  return undefined;
}

function printUsage() {
  process.stdout.write(
    [
      "Usage: node scripts/render-homebrew-formula.mjs \\",
      "  --version <semver> \\",
      "  (--checksums <path/to/SHA256SUMS.txt> | --sha256 <64-hex>) \\",
      "  [--out <path/to/tucana-code.rb>] \\",
      "  [--repo <owner/repo>]",
      "",
    ].join("\n"),
  );
}

export function main(argv = process.argv.slice(2)) {
  if (argv.includes("--help") || argv.includes("-h")) {
    printUsage();
    return 0;
  }

  const rawVersion = readFlag(argv, "--version");
  const checksumsPath = readFlag(argv, "--checksums");
  const explicitSha256 = readFlag(argv, "--sha256");
  const outPath = readFlag(argv, "--out");
  const repo = readFlag(argv, "--repo") ?? DEFAULT_REPO;

  const version = normalizeVersion(rawVersion);
  let sha256;
  if (explicitSha256 !== undefined) {
    sha256 = explicitSha256.trim().toLowerCase();
  } else if (checksumsPath !== undefined) {
    const rawChecksums = NodeFS.readFileSync(checksumsPath, "utf8");
    sha256 = extractTarballSha256(rawChecksums, version);
  } else {
    throw new Error("Provide either --checksums <SHA256SUMS.txt> or --sha256 <64-hex>.");
  }

  const formula = renderHomebrewFormula({ version, sha256, repo });
  if (outPath) {
    NodeFS.mkdirSync(NodePath.dirname(NodePath.resolve(outPath)), { recursive: true });
    NodeFS.writeFileSync(outPath, formula, "utf8");
  } else {
    process.stdout.write(formula);
  }
  return 0;
}

function isMainEntrypoint() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === NodeURL.pathToFileURL(NodeFS.realpathSync(entry)).href;
  } catch {
    return import.meta.url === NodeURL.pathToFileURL(NodePath.resolve(entry)).href;
  }
}

if (isMainEntrypoint()) {
  try {
    process.exitCode = main();
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
