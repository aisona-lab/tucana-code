import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import {
  DEFAULT_SERVER_SETTINGS,
  ProviderDriverKind,
  ProviderInstanceId,
} from "@tucana/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as ServerSecretStore from "./auth/ServerSecretStore.ts";
import * as ServerConfig from "./config.ts";
import * as SqlitePersistence from "./persistence/Sqlite.ts";
import * as ManagedPolicy from "./policy/ManagedPolicy.ts";
import {
  detectAvailableProviderBinary,
  resolveHostExecutable,
  selectAutoBootstrapModelSelection,
  TUCANA_SUPPORTED_PROVIDERS,
} from "./provider/providerAutoDetect.ts";
import * as ServerSettingsModule from "./serverSettings.ts";

it("restricts supported autodetect providers to claudeAgent, opencode, and codex in preference order", () => {
  assert.deepStrictEqual(
    TUCANA_SUPPORTED_PROVIDERS.map((spec) => spec.driverKind),
    [
      ProviderDriverKind.make("claudeAgent"),
      ProviderDriverKind.make("opencode"),
      ProviderDriverKind.make("codex"),
    ],
  );
});

it.effect("returns null without fatal error when codex and all other provider CLIs are missing from PATH", () =>
  Effect.gen(function* () {
    const detected = yield* detectAvailableProviderBinary({
      env: { PATH: "" },
      platform: "darwin",
      resolveExecutable: async () => null,
    });
    const selection = yield* selectAutoBootstrapModelSelection({
      env: { PATH: "" },
      platform: "darwin",
      resolveExecutable: async () => null,
    });

    assert.strictEqual(detected, null);
    assert.strictEqual(selection, null);
  }),
);

it.effect("prefers claude over opencode and codex when codex is missing or present", () =>
  Effect.gen(function* () {
    const onlyClaude = yield* selectAutoBootstrapModelSelection({
      platform: "darwin",
      resolveExecutable: async (binary) => (binary === "claude" ? "/opt/bin/claude" : null),
    });
    assert.strictEqual(onlyClaude?.instanceId, ProviderInstanceId.make("claudeAgent"));

    const onlyOpenCode = yield* selectAutoBootstrapModelSelection({
      platform: "darwin",
      resolveExecutable: async (binary) => (binary === "opencode" ? "/opt/bin/opencode" : null),
    });
    assert.strictEqual(onlyOpenCode?.instanceId, ProviderInstanceId.make("opencode"));

    const claudeAndCodex = yield* selectAutoBootstrapModelSelection({
      platform: "darwin",
      resolveExecutable: async (binary) =>
        binary === "claude" || binary === "codex" ? `/usr/local/bin/${binary}` : null,
    });
    assert.strictEqual(claudeAndCodex?.instanceId, ProviderInstanceId.make("claudeAgent"));
  }),
);

it.effect("skips disabled providers and honors custom configured binaryPath", () =>
  Effect.gen(function* () {
    const settings = {
      providerInstances: {
        ...DEFAULT_SERVER_SETTINGS.providerInstances,
        [ProviderInstanceId.make("claudeAgent")]: {
          driver: ProviderDriverKind.make("claudeAgent"),
          enabled: false,
          config: {},
        },
        [ProviderInstanceId.make("opencode")]: {
          driver: ProviderDriverKind.make("opencode"),
          enabled: true,
          config: { binaryPath: "/custom/bin/opencode-local" },
        },
      },
    };

    const detected = yield* detectAvailableProviderBinary({
      settings,
      platform: "darwin",
      resolveExecutable: async (binary) =>
        binary === "/custom/bin/opencode-local" ? binary : null,
    });

    assert.strictEqual(detected?.instanceId, ProviderInstanceId.make("opencode"));
    assert.strictEqual(detected?.binaryPath, "/custom/bin/opencode-local");
    assert.strictEqual(detected?.resolvedPath, "/custom/bin/opencode-local");
  }),
);

it.effect("resolves real executable files from PATH and ignores non-executable files", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const tmpDir = yield* fs.makeTempDirectoryScoped({ prefix: "tucana-autodetect-path-" });
    const claudeBin = path.join(tmpDir, "claude");
    const nonExecCodex = path.join(tmpDir, "codex");

    yield* fs.writeFileString(claudeBin, "#!/bin/sh\necho ok\n");
    yield* fs.writeFileString(nonExecCodex, "#!/bin/sh\necho no\n");
    yield* fs.chmod(claudeBin, 0o755);
    yield* fs.chmod(nonExecCodex, 0o644);

    const env = { PATH: tmpDir, HOME: tmpDir };
    const foundClaude = yield* Effect.promise(() => resolveHostExecutable("claude", env, "darwin"));
    const skippedCodex = yield* Effect.promise(() => resolveHostExecutable("codex", env, "darwin"));
    const tildeClaude = yield* Effect.promise(() => resolveHostExecutable("~/claude", env, "darwin"));

    assert.strictEqual(foundClaude, claudeBin);
    assert.strictEqual(skippedCodex, null);
    assert.strictEqual(tildeClaude, claudeBin);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("persists provider binaryPath updates through ServerSettings to disk", () =>
  Effect.gen(function* () {
    const settingsService = yield* ServerSettingsModule.ServerSettingsService;
    const config = yield* ServerConfig.ServerConfig;
    const fs = yield* FileSystem.FileSystem;
    const claudeId = ProviderInstanceId.make("claudeAgent");

    const updated = yield* settingsService.updateSettings({
      providerInstances: {
        [claudeId]: {
          driver: ProviderDriverKind.make("claudeAgent"),
          enabled: true,
          config: { binaryPath: "/opt/tucana/bin/claude" },
        },
      },
    });

    assert.strictEqual(
      (updated.providerInstances[claudeId]?.config as Record<string, unknown> | undefined)
        ?.binaryPath,
      "/opt/tucana/bin/claude",
    );

    const persistedRaw = yield* fs.readFileString(config.settingsPath);
    const persisted = JSON.parse(persistedRaw) as {
      providerInstances?: Record<string, { config?: { binaryPath?: string } }>;
    };
    assert.strictEqual(
      persisted.providerInstances?.[claudeId]?.config?.binaryPath,
      "/opt/tucana/bin/claude",
    );
  }).pipe(
    Effect.provide(
      ServerSettingsModule.layer.pipe(
        Layer.provide(ServerSecretStore.layer),
        Layer.provide(ManagedPolicy.layerTest()),
        Layer.provideMerge(Layer.fresh(SqlitePersistence.layerMemory)),
        Layer.provideMerge(
          Layer.fresh(
            ServerConfig.layerTest(process.cwd(), {
              prefix: "tucana-settings-persist-",
            }),
          ),
        ),
        Layer.provideMerge(NodeCrypto.layer),
        Layer.provideMerge(NodeServices.layer),
      ),
    ),
  ),
);
