import { enableCliCompileCache } from "./cliCompileCache.ts";

// Packaged builds load this graph with require(esm): top-level await anywhere in it breaks them.
// Guardian CLI and ACP bridge subcommands dispatch before the heavy Effect CLI module graph loads.
export async function runCliCommand() {
  const command = process.argv[2];
  if (command === "cli") {
    const { runGuardianCli } = await import("@tucana/guardian/cli");
    await runGuardianCli(process.argv.slice(3));
    return;
  }
  const hasBaseDirFlag = process.argv.some(
    (arg) => arg === "--base-dir" || arg.startsWith("--base-dir="),
  );
  if (
    command === "init" ||
    command === "run" ||
    command === "pause" ||
    command === "resume" ||
    (command === "status" && !hasBaseDirFlag) ||
    command === "doctor" ||
    command === "system1" ||
    command === "guard" ||
    command === "hook" ||
    command === "budget" ||
    command === "trace" ||
    command === "feedback" ||
    command === "sandbox" ||
    command === "mesh"
  ) {
    const { runGuardianCli } = await import("@tucana/guardian/cli");
    await runGuardianCli(process.argv.slice(2));
    return;
  }
  // Install the socket guard before importing code that can open outbound connections.
  const { ignoreMacosTypeOfServiceEinval } = await import("./outboundHttp.ts");
  ignoreMacosTypeOfServiceEinval();
  if (command === "__document-text") {
    const { extractDocumentText } = await import("./provider/documentTextWorker.ts");
    try {
      process.stdout.write(await extractDocumentText(process.argv[3]!, process.argv[4]!));
    } catch (error) {
      if (error instanceof Error && "code" in error && /^E[A-Z0-9]+$/.test(String(error.code))) {
        throw error;
      }
      // Exit 2 identifies document rejections; OS and process failures remain retryable.
      process.exitCode = 2;
    }
  } else if (command === "__managed-chatgpt-token") {
    const { runManagedChatGptTokenCli } = await import("./cli/managedChatGptToken.ts");
    await runManagedChatGptTokenCli(process.argv.slice(3));
  } else if (command === "acp-mcp-bridge" || command === "acp-mcp-call") {
    const { runAcpMcpCliFastPath } = await import("./mcp/AcpMcpStdioBridge.ts");
    await runAcpMcpCliFastPath(command, process.argv.slice(3));
  } else if (command === "__speech-worker") {
    const mode = process.argv[3];
    if (mode !== "discover" && mode !== "model") throw new Error("Unknown speech worker mode.");
    const { runNativeSpeechWorker } = await import("./speech/native.ts");
    await runNativeSpeechWorker(mode, process.argv[4]);
  } else {
    enableCliCompileCache();
    // Windows desktop launches without stdin; attach before reading, except on fast paths using pipes.
    const { attachConsoleStdin } = await import("./cli/consoleStdin.ts");
    attachConsoleStdin();
    const importStart = performance.now();
    const { runCli } = await import("./binCli.ts");
    if (process.env.TUCANA_STARTUP_PROFILE_DIR ?? process.env.T3CODE_STARTUP_PROFILE_DIR) {
      performance.measure("server.import.binCli", { start: importStart });
    }
    runCli();
  }
}
