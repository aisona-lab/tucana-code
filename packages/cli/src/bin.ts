// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS CLI package.
import { dispatchTucanaCli } from "./dispatch.ts";

declare const __TUCANA_CLI_VERSION__: string | undefined;

const CLI_VERSION = typeof __TUCANA_CLI_VERSION__ === "string" ? __TUCANA_CLI_VERSION__ : "0.1.1";

function ignoreBrokenPipe(error: NodeJS.ErrnoException): void {
  if (error.code === "EPIPE") return;
  throw error;
}

process.stdout.on("error", ignoreBrokenPipe);
process.stderr.on("error", ignoreBrokenPipe);

await dispatchTucanaCli(process.argv.slice(2), { version: CLI_VERSION });
