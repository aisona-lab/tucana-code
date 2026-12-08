// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS CLI package.
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

declare const __TUCANA_CLI_VERSION__: string | undefined;

const CLI_VERSION = typeof __TUCANA_CLI_VERSION__ === "string" ? __TUCANA_CLI_VERSION__ : "0.2.1";

function registerSourceWorkspaceHooks(): void {
  if (typeof __TUCANA_CLI_VERSION__ === "string") return;
  const srcDir = NodePath.dirname(NodeURL.fileURLToPath(import.meta.url));
  const cliRoot = NodePath.resolve(srcDir, "..");
  const repoRoot = NodePath.resolve(cliRoot, "../..");
  const guardianEntry = NodePath.join(repoRoot, "packages/guardian/src/index.ts");
  const guardianNodeModules = NodePath.join(repoRoot, "node_modules/@tucana/guardian");
  const cliNodeModules = NodePath.join(cliRoot, "node_modules/@tucana/guardian");
  if (
    !NodeFS.existsSync(guardianEntry) ||
    NodeFS.existsSync(guardianNodeModules) ||
    NodeFS.existsSync(cliNodeModules)
  ) {
    return;
  }

  const workspaceMap = new Map<string, string>([
    [
      "@tucana/guardian",
      NodeURL.pathToFileURL(NodePath.join(repoRoot, "packages/guardian/src/index.ts")).href,
    ],
    [
      "@tucana/guardian/cli",
      NodeURL.pathToFileURL(NodePath.join(repoRoot, "packages/guardian/src/cli.ts")).href,
    ],
    [
      "@tucana/jev-core",
      NodeURL.pathToFileURL(NodePath.join(repoRoot, "packages/jev-core/src/index.ts")).href,
    ],
    [
      "@tucana/jev-core/jsonl",
      NodeURL.pathToFileURL(NodePath.join(repoRoot, "packages/jev-core/src/jsonl.ts")).href,
    ],
    [
      "@tucana/jev-core/types",
      NodeURL.pathToFileURL(NodePath.join(repoRoot, "packages/jev-core/src/types.ts")).href,
    ],
  ]);

  NodeModule.registerHooks({
    resolve(specifier, context, nextResolve) {
      const target = workspaceMap.get(specifier);
      if (target !== undefined) {
        return { url: target, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
}

function ignoreBrokenPipe(error: NodeJS.ErrnoException): void {
  if (error.code === "EPIPE") return;
  throw error;
}

process.stdout.on("error", ignoreBrokenPipe);
process.stderr.on("error", ignoreBrokenPipe);

registerSourceWorkspaceHooks();

const { dispatchTucanaCli } = await import("./dispatch.ts");
await dispatchTucanaCli(process.argv.slice(2), { version: CLI_VERSION });
