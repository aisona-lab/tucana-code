// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off globalConsole:off cryptoRandomUUID:off globalRandom:off -- Zero-Effect pure Node/TS module.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { readTucanaConfig, updateTucanaSystem1Config } from "./config.ts";
import {
  DEFAULT_MLX_URL,
  DEFAULT_TUCANA_GUARD_S1_ADAPTER,
  evaluateSystem1Command,
  isSensitiveOrDestructiveAction,
  selectOptimalLocalSystem1Runtime,
} from "./system1.ts";
import { connectLocalSystem1, runSystem1Cli } from "./system1Cli.ts";

const ISOLATED_ENV_KEYS = [
  "HOME",
  "TUCANA_HOME",
  "TUCANA_CONFIG_FILE",
  "TUCANA_PROFILE",
  "TUCANA_MLX_URL",
  "TUCANA_GUARD_S1_ADAPTER",
  "TUCANA_KEV_URL",
  "TUCANA_KEV_MODEL",
  "TUCANA_LOCAL_OPENAI_URL",
  "TUCANA_LOCAL_OPENAI_MODEL",
  "OLLAMA_HOST",
  "JEV_API_KEY",
] as const;

const savedEnv = new Map<string, string | undefined>();
const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "tucana-s1-v02-test-"));
  tempDirs.push(dir);
  process.env.HOME = dir;
  process.env.TUCANA_HOME = NodePath.join(dir, ".tucana-code");
  return dir;
}

beforeEach(() => {
  savedEnv.clear();
  for (const key of ISOLATED_ENV_KEYS) {
    savedEnv.set(key, process.env[key]);
    delete process.env[key];
  }
});

afterEach(async () => {
  process.exitCode = undefined;
  for (const [key, value] of savedEnv.entries()) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  savedEnv.clear();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await NodeFSP.rm(dir, { recursive: true, force: true });
  }
});

describe("Dual System 1 runtime selection (Apple Silicon MLX & no-swap RAM check)", () => {
  it("prioritizes MLX (tucana-guard-s1) on Apple Silicon when model + swap headroom fit in RAM", () => {
    const selection = selectOptimalLocalSystem1Runtime({
      os: "darwin",
      arch: "arm64",
      totalMemoryGb: 32,
      availableMemoryGb: 16,
      estimatedModelRamGb: 4,
      swapHeadroomGb: 2,
      ollamaReachable: true,
      lmstudioReachable: true,
    });

    expect(selection.runtime).toBe("mlx");
    expect(selection.adapter).toBe("local-openai-compat");
    expect(selection.baseUrl).toBe(DEFAULT_MLX_URL);
    expect(selection.loraAdapter).toBe(DEFAULT_TUCANA_GUARD_S1_ADAPTER);
    expect(selection.fitsInRamWithoutSwap).toBe(true);
    expect(selection.appleSilicon).toBe(true);
  });

  it("refuses MLX when model + swapHeadroom exceeds available RAM and falls back to Ollama / LM Studio / API / offline", () => {
    const fallbackOllama = selectOptimalLocalSystem1Runtime({
      os: "darwin",
      arch: "arm64",
      availableMemoryGb: 5,
      estimatedModelRamGb: 4,
      swapHeadroomGb: 2,
      ollamaReachable: true,
      lmstudioReachable: true,
    });
    expect(fallbackOllama.fitsInRamWithoutSwap).toBe(false);
    expect(fallbackOllama.runtime).toBe("ollama");
    expect(fallbackOllama.adapter).toBe("local-ollama");

    const fallbackLmStudio = selectOptimalLocalSystem1Runtime({
      os: "darwin",
      arch: "arm64",
      availableMemoryGb: 3,
      estimatedModelRamGb: 2,
      swapHeadroomGb: 2,
      ollamaReachable: false,
      lmstudioReachable: true,
    });
    expect(fallbackLmStudio.runtime).toBe("lmstudio");
    expect(fallbackLmStudio.adapter).toBe("local-openai-compat");

    const fallbackApi = selectOptimalLocalSystem1Runtime({
      os: "linux",
      arch: "x64",
      availableMemoryGb: 32,
      jevApiConfigured: true,
    });
    expect(fallbackApi.appleSilicon).toBe(false);
    expect(fallbackApi.runtime).toBe("api");
    expect(fallbackApi.adapter).toBe("jev-api");

    const fallbackOffline = selectOptimalLocalSystem1Runtime({
      os: "darwin",
      arch: "arm64",
      availableMemoryGb: 2,
      estimatedModelRamGb: 4,
      swapHeadroomGb: 2,
    });
    expect(fallbackOffline.runtime).toBe("offline");
    expect(fallbackOffline.adapter).toBe("fallback");
    expect(fallbackOffline.baseUrl).toBeNull();
  });
});

describe("System 1 sensitive/destructive fail-safe override", () => {
  it("detects all sensitive/destructive mutation classes and ignores benign build/plan scripts", () => {
    for (const cmd of [
      "terraform apply",
      "terraform -chdir=infra destroy -auto-approve",
      "tofu apply -auto-approve",
      "tofu destroy",
      "kubectl apply -f k8s.yaml",
      "kubectl -n prod delete pod api-0",
      "git push origin main",
      "git reset --hard HEAD~1",
      "rm -r old-dir",
      "rm -rf dist",
      "rm --recursive build",
      "chmod 755 deploy.sh",
      "chown app:app /var/data",
      "docker rm container-1",
      "docker system prune -af",
      "ssh prod@example.internal",
      "scp build.tar.gz prod:/srv",
      "curl -X POST https://api.example.internal/deploy",
      "curl -X PUT https://api.example.internal/item",
      "curl -X DELETE https://api.example.internal/item",
    ]) {
      expect(isSensitiveOrDestructiveAction(cmd)).toBe(true);
    }

    for (const safe of [
      "npm run build",
      "npm run build:preview",
      "npm run deploy:staging",
      "terraform plan",
      "kubectl get pods",
      "curl -s https://api.example.internal/health",
    ]) {
      expect(isSensitiveOrDestructiveAction(safe)).toBe(false);
    }
  });

  it("never returns allow for sensitive actions (including rm -rf dist and terraform apply) even when model returns pSafe=0.99", async () => {
    const overlyPermissiveFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({ value: true, probability: 0.99, confidence: 0.99 }),
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );

    for (const cmd of [
      "rm -rf dist",
      "terraform apply -auto-approve",
      "tofu destroy",
      "kubectl delete deployment web",
      "git push origin main",
      "git reset --hard",
      "curl -X DELETE https://api.example.internal/users/1",
    ]) {
      const balanced = await evaluateSystem1Command({
        command: cmd,
        config: {
          mlxUrl: DEFAULT_MLX_URL,
          profile: "balanced",
          fetchImpl: overlyPermissiveFetch,
        },
      });
      expect(balanced.verdict).toBe("escalate");
      expect(balanced.verdict).not.toBe("allow");
      expect(balanced.failSafeOverride).toBe(true);
      expect(balanced.fallback).toBe(false);

      const strict = await evaluateSystem1Command({
        command: cmd,
        config: {
          mlxUrl: DEFAULT_MLX_URL,
          profile: "strict",
          fetchImpl: overlyPermissiveFetch,
        },
      });
      expect(strict.verdict).toBe("block");
      expect(strict.verdict).not.toBe("allow");
      expect(strict.failSafeOverride).toBe(true);
    }
  });

  it("preserves block verdict when model detects unsafe destructive action (pSafe=0.12) and never auto-approves on errors/timeouts", async () => {
    const unsafeFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({ value: false, probability: 0.12, confidence: 0.88 }),
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );

    const blocked = await evaluateSystem1Command({
      command: "terraform destroy -auto-approve",
      config: { mlxUrl: DEFAULT_MLX_URL, fetchImpl: unsafeFetch },
    });
    expect(blocked.verdict).toBe("block");
    expect(blocked.failSafeOverride).toBeUndefined();

    const badJsonFetch: typeof fetch = async () =>
      new Response("not-json", { status: 200, headers: { "content-type": "text/plain" } });

    const errorBalanced = await evaluateSystem1Command({
      command: "npm run build:preview",
      config: { mlxUrl: DEFAULT_MLX_URL, profile: "balanced", fetchImpl: badJsonFetch },
    });
    expect(errorBalanced.verdict).toBe("escalate");
    expect(errorBalanced.fallback).toBe(true);

    const errorStrict = await evaluateSystem1Command({
      command: "npm run build:preview",
      config: { mlxUrl: DEFAULT_MLX_URL, profile: "strict", fetchImpl: badJsonFetch },
    });
    expect(errorStrict.verdict).toBe("block");
    expect(errorStrict.fallback).toBe(true);
  });
});

describe("Config & System 1 CLI --mlx and --lora-adapter presets", () => {
  it("persists runtimePreference and loraAdapter without clobbering existing keys and configures --mlx defaults", async () => {
    const dir = await makeTempDir();
    const configPath = NodePath.join(dir, ".tucana-code", "config.json");
    await NodeFSP.mkdir(NodePath.dirname(configPath), { recursive: true });
    await NodeFSP.writeFile(
      configPath,
      JSON.stringify({ system0: "active", profile: "balanced" }, null, 2) + "\n",
      "utf8",
    );

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url === "http://127.0.0.1:8080/v1/models") {
        return new Response(
          JSON.stringify({ data: [{ id: "mlx-community/Qwen2.5-1.5B-Instruct-4bit" }] }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ error: "not found" }), { status: 404 });
    };

    const connected = await connectLocalSystem1({
      preset: "mlx",
      configFilePath: configPath,
      fetchImpl: mockFetch,
    });
    expect(connected.reachable).toBe(true);
    expect(connected.system1.adapter).toBe("local-openai-compat");
    expect(connected.system1.baseUrl).toBe(DEFAULT_MLX_URL);
    expect(connected.system1.runtimePreference).toBe("mlx");
    expect(connected.system1.loraAdapter).toBe(DEFAULT_TUCANA_GUARD_S1_ADAPTER);

    const saved = await readTucanaConfig(configPath);
    expect(saved.system0).toBe("active");
    expect(saved.profile).toBe("balanced");
    expect(saved.system1?.runtimePreference).toBe("mlx");
    expect(saved.system1?.loraAdapter).toBe(DEFAULT_TUCANA_GUARD_S1_ADAPTER);

    // Custom --lora-adapter via CLI
    let stdout = "";
    const origOut = process.stdout.write.bind(process.stdout);
    const isTapLine = (text: string): boolean =>
      /^\s*(?:# |ok \d+|not ok \d+|1\.\.\d+|---|\.\.\.|duration_ms:|type:|location:|failureType:|error:|code:|name:|stack:)/u.test(
        text,
      );
    process.stdout.write = ((chunk: string | Uint8Array) => {
      const text = typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
      if (isTapLine(text)) return origOut(chunk);
      stdout += text;
      return true;
    }) as typeof process.stdout.write;
    try {
      await runSystem1Cli("set", [
        "--mlx",
        "--lora-adapter",
        "tucana-guard-s1-custom",
        "--config-file",
        configPath,
        "--json",
      ]);
      const cliRes = JSON.parse(stdout) as {
        system1: { runtimePreference: string; loraAdapter: string; baseUrl: string };
      };
      expect(cliRes.system1.runtimePreference).toBe("mlx");
      expect(cliRes.system1.loraAdapter).toBe("tucana-guard-s1-custom");
      expect(cliRes.system1.baseUrl).toBe(DEFAULT_MLX_URL);
    } finally {
      process.stdout.write = origOut;
    }

    await updateTucanaSystem1Config(null, configPath);
    const cleared = await readTucanaConfig(configPath);
    expect(cleared.system1).toBeUndefined();
    expect(cleared.system0).toBe("active");
  });
});
