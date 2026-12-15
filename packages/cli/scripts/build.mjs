import * as NodeFS from "node:fs/promises";
import { createRequire } from "node:module";
import * as NodePath from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = NodePath.dirname(fileURLToPath(import.meta.url));
const cliRoot = NodePath.resolve(__dirname, "..");
const repoRoot = NodePath.resolve(cliRoot, "../..");

function resolveEsbuild() {
  const candidateRoots = [
    NodePath.join(repoRoot, "scripts/package.json"),
    NodePath.join(repoRoot, "package.json"),
    import.meta.url,
  ];
  for (const base of candidateRoots) {
    try {
      const req = createRequire(base);
      return req("esbuild");
    } catch {
      // Try next candidate
    }
  }
  throw new Error("Unable to resolve esbuild from the monorepo workspace.");
}

const esbuild = resolveEsbuild();
const pkgJson = JSON.parse(
  await NodeFS.readFile(NodePath.join(cliRoot, "package.json"), "utf8"),
);

const distDir = NodePath.join(cliRoot, "dist");
const outFile = NodePath.join(distDir, "bin.mjs");

await NodeFS.rm(distDir, { recursive: true, force: true });
await NodeFS.mkdir(distDir, { recursive: true });

await esbuild.build({
  entryPoints: [NodePath.join(cliRoot, "src/bin.ts")],
  outfile: outFile,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  minify: false,
  sourcemap: false,
  legalComments: "none",
  banner: {
    js: "#!/usr/bin/env node",
  },
  define: {
    __TUCANA_CLI_VERSION__: JSON.stringify(pkgJson.version),
  },
  alias: {
    "@tucana/guardian": NodePath.join(repoRoot, "packages/guardian/src/index.ts"),
    "@tucana/guardian/cli": NodePath.join(repoRoot, "packages/guardian/src/cli.ts"),
    "@tucana/jev-core": NodePath.join(repoRoot, "packages/jev-core/src/index.ts"),
    "@tucana/jev-core/jsonl": NodePath.join(repoRoot, "packages/jev-core/src/jsonl.ts"),
    "@tucana/jev-core/types": NodePath.join(repoRoot, "packages/jev-core/src/types.ts"),
  },
});

await NodeFS.chmod(outFile, 0o755);
