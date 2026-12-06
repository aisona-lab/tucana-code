// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off globalConsole:off cryptoRandomUUID:off globalRandom:off -- Zero-Effect pure Node/TS module.
export * from "./protocol.ts";
export * from "./hub.ts";
export * from "./node.ts";

import { TucanaMeshHub } from "./hub.ts";
import { probeNodeCapabilities, TucanaNodeAgent } from "./node.ts";
import {
  detectPrivateTransport,
  ensureMeshToken,
  isPrivateMeshHost,
  isPrivateMeshUrl,
  resolveDefaultMeshConfigPath,
  resolveMeshToken,
} from "./protocol.ts";

function readFlagValue(args: ReadonlyArray<string>, name: string): string | undefined {
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token === undefined) continue;
    if (token === name) {
      return i + 1 < args.length ? args[i + 1] : undefined;
    }
    if (token.startsWith(`${name}=`)) {
      return token.slice(name.length + 1);
    }
  }
  return undefined;
}

function hasFlag(args: ReadonlyArray<string>, name: string): boolean {
  return args.some((token) => token === name || token.startsWith(`${name}=`));
}

function printMeshUsage(): void {
  process.stdout.write(
    [
      "Tucana Private P2P Mesh CLI (@tucana/guardian)",
      "",
      "Commands:",
      "  mesh status [--mesh-file <path>] [--json]",
      "  mesh hub [--host <private-ip>] [--port <n>] [--token <secret>] [--mesh-file <path>] [--trace-file <path>] [--once] [--json]",
      "  mesh node --hub <private-url> [--host <private-ip>] [--node-id <id>] [--token <secret>] [--mesh-file <path>] [--once] [--json]",
      "",
    ].join("\n"),
  );
}

/**
 * Handles `tucana-code mesh status|hub|node`.
 */
export async function runMeshCli(
  subcommand: string | undefined,
  args: ReadonlyArray<string>,
): Promise<void> {
  if (!subcommand || subcommand === "--help" || subcommand === "-h" || hasFlag(args, "--help")) {
    printMeshUsage();
    return;
  }

  const asJson = hasFlag(args, "--json");
  const meshFilePath = readFlagValue(args, "--mesh-file");

  if (subcommand === "status") {
    const transport = detectPrivateTransport();
    const capabilities = await probeNodeCapabilities({ probeRuntimes: true });
    const existingToken = await resolveMeshToken(
      meshFilePath ? { meshFilePath } : undefined,
    );
    const configPath = resolveDefaultMeshConfigPath(meshFilePath);

    const payload = {
      privateOnly: true,
      transport,
      capabilities,
      tokenConfigured: existingToken !== null,
      meshConfigPath: configPath,
    };

    if (asJson) {
      process.stdout.write(JSON.stringify(payload, null, 2) + "\n");
    } else {
      process.stdout.write(
        [
          `Tucana Private Mesh (${transport.kind}): ${transport.reason}`,
          `  Bind Host:  ${transport.recommendedBindHost}`,
          `  Auth Token: ${existingToken ? "configured" : "not generated yet"} (${configPath})`,
          `  Node Caps:  ${capabilities.os}/${capabilities.arch}, ${capabilities.availableMemoryGb}/${capabilities.totalMemoryGb} GB RAM, appleSilicon=${capabilities.appleSilicon}`,
          `  Runtimes:   ${capabilities.runtimes.join(", ") || "none"}`,
          `  Sandbox:    ${capabilities.sandboxBackend}`,
          "",
        ].join("\n"),
      );
    }
    return;
  }

  if (subcommand === "hub") {
    const transport = detectPrivateTransport();
    const host = readFlagValue(args, "--host") ?? transport.recommendedBindHost;
    if (!isPrivateMeshHost(host)) {
      const errMsg = `Refusing non-private bind host "${host}".`;
      if (asJson) {
        process.stdout.write(JSON.stringify({ ok: false, error: errMsg }, null, 2) + "\n");
      } else {
        process.stderr.write(errMsg + "\n");
      }
      process.exitCode = 1;
      return;
    }

    const rawPort = readFlagValue(args, "--port");
    let port = 5740;
    if (rawPort !== undefined) {
      const parsed = Number(rawPort);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
        process.stderr.write(`Invalid --port "${rawPort}".\n`);
        process.exitCode = 1;
        return;
      }
      port = parsed;
    }

    const token = readFlagValue(args, "--token");
    const traceFilePath = readFlagValue(args, "--trace-file");
    const once = hasFlag(args, "--once");

    const hub = new TucanaMeshHub({
      host,
      port,
      ...(token ? { token } : {}),
      ...(meshFilePath ? { meshFilePath } : {}),
      ...(traceFilePath ? { traceFilePath } : {}),
    });

    const address = await hub.start();
    if (asJson) {
      process.stdout.write(JSON.stringify({ ok: true, ...address }, null, 2) + "\n");
    } else {
      process.stdout.write(`Tucana Mesh Hub listening privately at ${address.url}\n`);
    }

    if (once) {
      await hub.stop();
      return;
    }

    await new Promise<void>((resolve) => {
      const shutdown = () => {
        void hub.stop().finally(resolve);
      };
      process.once("SIGINT", shutdown);
      process.once("SIGTERM", shutdown);
    });
    return;
  }

  if (subcommand === "node") {
    const hubUrl = readFlagValue(args, "--hub");
    if (!hubUrl) {
      process.stderr.write("Missing required --hub <private-url> argument.\n");
      process.exitCode = 1;
      return;
    }
    if (!isPrivateMeshUrl(hubUrl)) {
      process.stderr.write(`Refusing non-private hub URL "${hubUrl}".\n`);
      process.exitCode = 1;
      return;
    }

    const transport = detectPrivateTransport();
    const host = readFlagValue(args, "--host") ?? transport.recommendedBindHost;
    if (!isPrivateMeshHost(host)) {
      process.stderr.write(`Refusing non-private node host "${host}".\n`);
      process.exitCode = 1;
      return;
    }

    const nodeId = readFlagValue(args, "--node-id");
    const explicitToken = readFlagValue(args, "--token");
    const tokenInfo = await ensureMeshToken({
      ...(explicitToken ? { token: explicitToken } : {}),
      ...(meshFilePath ? { meshFilePath } : {}),
    });
    const once = hasFlag(args, "--once");

    const agent = new TucanaNodeAgent({
      hubUrl,
      host,
      token: tokenInfo.token,
      ...(nodeId ? { nodeId } : {}),
      ...(meshFilePath ? { meshFilePath } : {}),
    });

    const record = once ? await agent.register() : await agent.start();
    if (asJson) {
      process.stdout.write(JSON.stringify({ ok: true, node: record }, null, 2) + "\n");
    } else {
      process.stdout.write(
        `Registered tucana-node "${record.nodeId}" with ${hubUrl} (${record.capabilities.os}/${record.capabilities.arch}, sandbox=${record.capabilities.sandboxBackend})\n`,
      );
    }

    if (once) {
      await agent.stop();
      return;
    }

    await new Promise<void>((resolve) => {
      const shutdown = () => {
        void agent.stop().finally(resolve);
      };
      process.once("SIGINT", shutdown);
      process.once("SIGTERM", shutdown);
    });
    return;
  }

  printMeshUsage();
  process.exitCode = 1;
}
