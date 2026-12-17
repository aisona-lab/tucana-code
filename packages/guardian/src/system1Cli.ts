// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off globalConsole:off cryptoRandomUUID:off globalRandom:off -- Zero-Effect pure Node/TS module.
import type { JevAdapterKind } from "@tucana/jev-core";

import {
  readTucanaConfig,
  resolveDefaultConfigPath,
  updateTucanaSystem1Config,
  type SavedSystem1Config,
  type System1RuntimePreference,
} from "./config.ts";
import { findRiskyLocalModels, formatRiskyLocalModelWarning } from "./environmentDetect.ts";
import {
  DEFAULT_LMSTUDIO_URL,
  DEFAULT_MLX_URL,
  DEFAULT_OLLAMA_URL,
  DEFAULT_TUCANA_GUARD_S1_ADAPTER,
  DEFAULT_XAI_MODEL,
  DEFAULT_XAI_URL,
  discoverSystem1Models,
  evaluateSystem1Command,
  isOpenAiCompatUrl,
  isXaiBaseUrl,
  normalizeOpenAiCompatBaseUrl,
  resolveSystem1Candidates,
} from "./system1.ts";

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

function isLmStudioDefaultPort(rawUrl: string): boolean {
  try {
    const withScheme =
      rawUrl.startsWith("http://") || rawUrl.startsWith("https://") ? rawUrl : `http://${rawUrl}`;
    const parsed = new URL(withScheme);
    return parsed.port === "1234";
  } catch {
    return false;
  }
}

export interface ConnectLocalSystem1Input {
  readonly preset?: "lmstudio" | "ollama" | "mlx" | "xai";
  readonly url?: string;
  readonly model?: string;
  readonly loraAdapter?: string;
  readonly openaiCompat?: boolean;
  readonly timeoutMs?: number;
  readonly configFilePath?: string;
  readonly fetchImpl?: typeof fetch;
}

export interface ConnectLocalSystem1Result {
  readonly configFilePath: string;
  readonly system1: SavedSystem1Config;
  readonly reachable: boolean;
  readonly detectedModels: ReadonlyArray<string>;
  readonly probeError?: string;
  readonly riskyModels?: ReadonlyArray<string>;
  readonly warning?: string;
}

/**
 * Configures and persists a local System 1 backend (MLX, LM Studio, or Ollama / OpenAI-compatible)
 * into `~/.tucana-code/config.json`, probing for loaded models when reachable.
 */
export async function connectLocalSystem1(
  input: ConnectLocalSystem1Input,
): Promise<ConnectLocalSystem1Result> {
  const isMlx = input.preset === "mlx";
  const isLmStudio = input.preset === "lmstudio";
  const isOllama = input.preset === "ollama";
  const isXai = input.preset === "xai" || (!isOllama && !isMlx && !isLmStudio && Boolean(input.url && isXaiBaseUrl(input.url)));
  const rawUrl =
    input.url?.trim() ||
    (isXai
      ? DEFAULT_XAI_URL
      : isMlx
        ? DEFAULT_MLX_URL
        : isOllama
          ? DEFAULT_OLLAMA_URL
          : DEFAULT_LMSTUDIO_URL);

  const useOpenAiCompat =
    input.openaiCompat === true ||
    isXai ||
    isLmStudio ||
    isMlx ||
    isOpenAiCompatUrl(rawUrl) ||
    (!isOllama && isLmStudioDefaultPort(rawUrl));

  const adapter: "local-openai-compat" | "local-ollama" = useOpenAiCompat
    ? "local-openai-compat"
    : "local-ollama";
  const baseUrl =
    adapter === "local-openai-compat"
      ? normalizeOpenAiCompatBaseUrl(rawUrl)
      : (rawUrl.startsWith("http://") || rawUrl.startsWith("https://")
          ? rawUrl
          : `http://${rawUrl}`
        ).replace(/\/+$/, "");

  const probeApiKey = isXai ? process.env.XAI_API_KEY?.trim() : undefined;
  const probe = await discoverSystem1Models({
    adapter,
    baseUrl,
    ...(probeApiKey ? { apiKey: probeApiKey } : {}),
    timeoutMs: 800,
    ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
  });

  const explicitLora = input.loraAdapter?.trim();
  const resolvedLoraAdapter =
    explicitLora && explicitLora.length > 0
      ? explicitLora
      : isMlx
        ? DEFAULT_TUCANA_GUARD_S1_ADAPTER
        : undefined;

  const runtimePreference: System1RuntimePreference | undefined = isXai
    ? "api"
    : isMlx
      ? "mlx"
      : isLmStudio
        ? "lmstudio"
        : isOllama
          ? "ollama"
          : undefined;

  const explicitModel = input.model?.trim();
  const resolvedModel =
    explicitModel && explicitModel.length > 0
      ? explicitModel
      : probe.models[0] ?? (isXai ? DEFAULT_XAI_MODEL : isMlx ? resolvedLoraAdapter : undefined);

  const system1: SavedSystem1Config = {
    adapter,
    baseUrl,
    ...(resolvedModel ? { model: resolvedModel } : {}),
    ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
    ...(runtimePreference ? { runtimePreference } : {}),
    ...(resolvedLoraAdapter ? { loraAdapter: resolvedLoraAdapter } : {}),
  };

  const riskyModels = findRiskyLocalModels([
    ...probe.models,
    ...(resolvedModel ? [resolvedModel] : []),
  ]);
  const warning =
    riskyModels.length > 0 ? formatRiskyLocalModelWarning(riskyModels) : undefined;

  const saved = await updateTucanaSystem1Config(system1, input.configFilePath);
  return {
    configFilePath: saved.filePath,
    system1,
    reachable: probe.reachable,
    detectedModels: probe.models,
    ...(probe.error ? { probeError: probe.error } : {}),
    ...(riskyModels.length > 0 ? { riskyModels, ...(warning ? { warning } : {}) } : {}),
  };
}

function printSystem1Usage(): void {
  process.stdout.write(
    [
      "Tucana System 1 CLI (@tucana/guardian)",
      "",
      "Commands:",
      "  system1 status [--config-file <path>] [--json]",
      "  system1 set --mlx [--url <http://127.0.0.1:8080/v1>] [--model <id>] [--lora-adapter <name>] [--timeout-ms <ms>] [--config-file <path>] [--json]",
      "  system1 set --lmstudio [--url <http://localhost:1234/v1>] [--model <id>] [--lora-adapter <name>] [--timeout-ms <ms>] [--config-file <path>] [--json]",
      "  system1 set --ollama [--url <http://127.0.0.1:11434>] [--model <id>] [--lora-adapter <name>] [--timeout-ms <ms>] [--config-file <path>] [--json]",
      "  system1 set --xai [--model <grok-code-fast-1>] [--timeout-ms <ms>] [--config-file <path>] [--json]",
      "  system1 set --url <url> [--openai-compat] [--model <id>] [--lora-adapter <name>] [--timeout-ms <ms>] [--config-file <path>] [--json]",
      "  system1 set --off [--config-file <path>] [--json]",
      "  system1 test [--command <cmd>] [--config-file <path>] [--json]",
      "",
    ].join("\n"),
  );
}

export async function runSystem1Cli(
  subcommand: string | undefined,
  args: ReadonlyArray<string>,
): Promise<void> {
  if (!subcommand || subcommand === "--help" || subcommand === "-h" || hasFlag(args, "--help")) {
    printSystem1Usage();
    return;
  }

  const configFilePath = readFlagValue(args, "--config-file");
  const asJson = hasFlag(args, "--json");

  if (subcommand === "status") {
    const resolved = await resolveSystem1Candidates(
      configFilePath ? { configFilePath } : undefined,
    );
    const configPath = resolveDefaultConfigPath(configFilePath);
    const saved = (await readTucanaConfig(configPath)).system1 ?? null;
    const primary = resolved.candidates[0] ?? null;

    let probe: {
      readonly reachable: boolean;
      readonly models: ReadonlyArray<string>;
      readonly error?: string;
    } | null = null;
    if (
      primary &&
      (primary.adapter === "local-openai-compat" || primary.adapter === "local-ollama")
    ) {
      probe = await discoverSystem1Models({
        adapter: primary.adapter,
        baseUrl: primary.baseUrl,
        ...(primary.apiKey ? { apiKey: primary.apiKey } : {}),
        timeoutMs: 800,
      });
    }

    const activeModel = primary
      ? primary.modelExplicit
        ? primary.model
        : (probe?.models[0] ?? primary.model)
      : undefined;
    const riskyModels = findRiskyLocalModels([
      ...(probe?.models ?? []),
      ...(activeModel ? [activeModel] : []),
      ...(saved?.model ? [saved.model] : []),
    ]);
    const warning =
      riskyModels.length > 0 ? formatRiskyLocalModelWarning(riskyModels) : undefined;

    const payload = {
      configured: primary !== null,
      source: resolved.source,
      configFilePath: configPath,
      saved,
      active: primary
        ? {
            adapter: primary.adapter,
            baseUrl: primary.baseUrl,
            model: activeModel,
            modelExplicit: primary.modelExplicit,
            timeoutMs: primary.timeoutMs,
            ...(primary.loraAdapter ? { loraAdapter: primary.loraAdapter } : {}),
            ...(saved?.runtimePreference ? { runtimePreference: saved.runtimePreference } : {}),
          }
        : null,
      probe,
      ...(riskyModels.length > 0 ? { riskyModels, ...(warning ? { warning } : {}) } : {}),
    };

    if (asJson) {
      process.stdout.write(JSON.stringify(payload, null, 2) + "\n");
      return;
    }

    if (!primary) {
      process.stdout.write(
        [
          "System 1: unconfigured (offline fail-safe active; gray-zone commands escalate to human).",
          `  Config file: ${configPath}`,
          "",
          "Connect Apple Silicon MLX or LM Studio in one command:",
          "  tucana-code system1 set --mlx",
          "  tucana-code system1 set --lmstudio",
          "",
        ].join("\n"),
      );
      return;
    }

    const lines = [
      `System 1 (${resolved.source}): ${primary.adapter} @ ${primary.baseUrl}`,
      `  Config file: ${configPath}`,
      `  Model:       ${primary.modelExplicit ? primary.model : probe?.models[0] ? `${probe.models[0]} (auto-discovered)` : `${primary.model} (default)`}`,
      ...(primary.loraAdapter ? [`  LoRA:        ${primary.loraAdapter}`] : []),
      `  Timeout:     ${primary.timeoutMs} ms`,
    ];
    if (probe) {
      lines.push(
        probe.reachable
          ? `  Server:      reachable (${probe.models.length} model(s): ${probe.models.join(", ") || "none loaded"})`
          : `  Server:      unreachable (${probe.error ?? "offline"})`,
      );
    }
    if (warning) {
      lines.push(`  Warning:  ${warning}`);
    }
    process.stdout.write(lines.join("\n") + "\n");
    return;
  }

  if (subcommand === "set") {
    if (hasFlag(args, "--off")) {
      const cleared = await updateTucanaSystem1Config(null, configFilePath);
      if (asJson) {
        process.stdout.write(
          JSON.stringify({ cleared: true, configFilePath: cleared.filePath }, null, 2) + "\n",
        );
      } else {
        process.stdout.write(
          `Cleared saved System 1 configuration from ${cleared.filePath} (offline fail-safe active).\n`,
        );
      }
      return;
    }

    const useMlx = hasFlag(args, "--mlx");
    const useLmStudio = hasFlag(args, "--lmstudio");
    const useOllama = hasFlag(args, "--ollama");
    const useXai = hasFlag(args, "--xai");
    const explicitUrl = readFlagValue(args, "--url");
    if (!useMlx && !useLmStudio && !useOllama && !useXai && !explicitUrl) {
      process.stderr.write(
        "Specify --mlx, --lmstudio, --ollama, --xai, --url <endpoint>, or --off.\n",
      );
      process.exitCode = 1;
      return;
    }

    const rawTimeout = readFlagValue(args, "--timeout-ms");
    let timeoutMs: number | undefined;
    if (rawTimeout !== undefined) {
      const parsed = Number(rawTimeout);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        process.stderr.write(`Invalid --timeout-ms "${rawTimeout}". Must be a positive number.\n`);
        process.exitCode = 1;
        return;
      }
      timeoutMs = Math.round(parsed);
    }

    const loraAdapter = readFlagValue(args, "--lora-adapter");
    if (hasFlag(args, "--lora-adapter") && (!loraAdapter || loraAdapter.trim().length === 0)) {
      process.stderr.write("Missing value for --lora-adapter.\n");
      process.exitCode = 1;
      return;
    }

    const model = readFlagValue(args, "--model");
    const preset: "mlx" | "lmstudio" | "ollama" | "xai" | undefined = useXai
      ? "xai"
      : useMlx
        ? "mlx"
        : useLmStudio
          ? "lmstudio"
          : useOllama
            ? "ollama"
            : undefined;
    const result = await connectLocalSystem1({
      ...(preset ? { preset } : {}),
      ...(explicitUrl ? { url: explicitUrl } : {}),
      ...(model ? { model } : {}),
      ...(loraAdapter ? { loraAdapter } : {}),
      ...(hasFlag(args, "--openai-compat") ? { openaiCompat: true } : {}),
      ...(timeoutMs !== undefined ? { timeoutMs } : {}),
      ...(configFilePath ? { configFilePath } : {}),
    });

    if (asJson) {
      process.stdout.write(JSON.stringify(result, null, 2) + "\n");
      return;
    }

    const adapterLabel =
      result.system1.runtimePreference === "api" &&
      result.system1.baseUrl &&
      isXaiBaseUrl(result.system1.baseUrl)
        ? "xAI Grok (BYOK, XAI_API_KEY)"
        : result.system1.runtimePreference === "mlx"
          ? "MLX (Apple Silicon)"
          : result.system1.adapter === "local-openai-compat"
            ? "LM Studio / OpenAI-compat"
            : "Ollama";
    const lines = [
      `System 1 configured (${adapterLabel})`,
      `  Config:   ${result.configFilePath}`,
      `  Endpoint: ${result.system1.baseUrl}`,
      `  Model:    ${result.system1.model ?? "(auto-discover on first request)"}`,
      ...(result.system1.loraAdapter ? [`  LoRA:     ${result.system1.loraAdapter}`] : []),
    ];
    if (result.reachable) {
      lines.push(
        result.detectedModels.length > 0
          ? `  Status:   connected (${result.detectedModels.length} model(s) loaded: ${result.detectedModels.join(", ")})`
          : "  Status:   server reachable, but no model is loaded yet (load a model in local runtime).",
      );
    } else {
      lines.push(
        `  Status:   saved (server not currently reachable at ${result.system1.baseUrl}: ${result.probeError ?? "offline"})`,
      );
    }
    if (result.warning) {
      lines.push(`  Warning:  ${result.warning}`);
    }
    lines.push("", "Verify end-to-end anytime with:", "  tucana-code system1 test");
    process.stdout.write(lines.join("\n") + "\n");
    return;
  }

  if (subcommand === "test") {
    const command = readFlagValue(args, "--command") ?? "npm run deploy:staging";
    const resolved = await resolveSystem1Candidates(
      configFilePath ? { configFilePath } : undefined,
    );
    if (resolved.candidates.length === 0) {
      const msg =
        "System 1 is not configured. Run `tucana-code system1 set --mlx` or `--lmstudio` or set TUCANA_LOCAL_OPENAI_URL.";
      if (asJson) {
        process.stdout.write(JSON.stringify({ ok: false, error: msg }, null, 2) + "\n");
      } else {
        process.stderr.write(msg + "\n");
      }
      process.exitCode = 1;
      return;
    }

    const decision = await evaluateSystem1Command({
      command,
      cwd: process.cwd(),
      ...(configFilePath ? { config: { configFilePath } } : {}),
    });
    const ok = !decision.fallback;

    if (asJson) {
      process.stdout.write(JSON.stringify({ ok, command, ...decision }, null, 2) + "\n");
    } else if (ok) {
      process.stdout.write(
        [
          `System 1 OK (${decision.adapter}, model=${decision.model})`,
          `  Command:    ${command}`,
          `  Verdict:    ${decision.verdict.toUpperCase()} (p_safe=${decision.pSafe}, conf=${decision.confidence}, ${decision.latencyMs}ms)`,
        ].join("\n") + "\n",
      );
    } else {
      process.stderr.write(
        [
          `System 1 test failed (fell back to ${decision.verdict.toUpperCase()}):`,
          `  Reason: ${decision.errorDetail ?? decision.reason}`,
          "  Check that LM Studio Local Server is started and a model is loaded.",
        ].join("\n") + "\n",
      );
    }
    process.exitCode = ok ? 0 : 1;
    return;
  }

  printSystem1Usage();
  process.exitCode = 1;
}

export type { JevAdapterKind };
