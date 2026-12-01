import { runGuardianCli } from "@tucana/guardian/cli";
import { DECISION_TRACE_SCHEMA_VERSION } from "@tucana/jev-core";

declare const __TUCANA_CLI_VERSION__: string | undefined;

const CLI_VERSION =
  typeof __TUCANA_CLI_VERSION__ === "string" ? __TUCANA_CLI_VERSION__ : "0.1.0";

function ignoreBrokenPipe(error: NodeJS.ErrnoException): void {
  if (error.code === "EPIPE") return;
  throw error;
}

process.stdout.on("error", ignoreBrokenPipe);
process.stderr.on("error", ignoreBrokenPipe);

const argv = process.argv.slice(2);

if (argv[0] === "--version" || argv[0] === "-v") {
  process.stdout.write(
    `tucana-code v${CLI_VERSION} (trace-schema v${DECISION_TRACE_SCHEMA_VERSION})\n`,
  );
} else {
  await runGuardianCli(argv);
}
