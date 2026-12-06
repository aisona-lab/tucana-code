import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import {
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthSessionId,
} from "@tucana/contracts";
import { readBudgetState } from "@tucana/guardian";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { HttpRouter } from "effect/http";

import * as EnvironmentAuth from "./auth/EnvironmentAuth.ts";
import * as ServerConfig from "./config.ts";
import * as ServerHttp from "./http.ts";
import {
  countNonEmptyLines,
  decodeTucanaBudgetUpdateRequest,
  decodeTucanaFeedbackRequest,
  decodeTucanaModeUpdateRequest,
  DEFAULT_TUCANA_LAB_URL,
  formatTucanaLocalCurrency,
  parseProfileFromConfigJson,
  parseSystem0StateFromSettingsJson,
  parseTucanaBudgetStatus,
  probeTucanaLabReachable,
  readTucanaStatus,
  SUPPORTED_LOCAL_CURRENCIES,
  syncClaudeSettingsJsonDryRun,
  syncHookCommandDryRunFlag,
  TUCANA_BUDGET_PATH,
  TUCANA_FEEDBACK_PATH,
  TUCANA_MODE_PATH,
  TUCANA_STATUS_PATH,
  TUCANA_TELEMETRY_PATH,
  type TucanaStatus,
  updateTucanaBudget,
  updateTucanaMode,
} from "./tucanaStatus.ts";

const probeAlwaysFalse = () => Effect.succeed(false);
const probeAlwaysTrue = () => Effect.succeed(true);

type TestAuthScope = typeof AuthOrchestrationReadScope | typeof AuthOrchestrationOperateScope;

const makeStubAuthLayer = (scopes: ReadonlyArray<TestAuthScope>) =>
  Layer.succeed(EnvironmentAuth.EnvironmentAuth, {
    authenticateHttpRequest: () =>
      Effect.succeed({
        sessionId: AuthSessionId.make("tucana-test-session"),
        method: "bearer-session-token" as const,
        role: "owner" as const,
        scopes,
        proofKeyThumbprint: null,
      }),
  } as unknown as EnvironmentAuth.EnvironmentAuth["Service"]);

it.effect(
  "returns dry-run, balanced profile, zero traces, and null budget when files are absent",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tmpRoot = yield* fs.makeTempDirectoryScoped({ prefix: "tucana-status-absent-" });
      const cwd = path.join(tmpRoot, "repo");
      const homeDir = path.join(tmpRoot, "home");
      const tucanaHome = path.join(tmpRoot, "tucana-home");
      yield* fs.makeDirectory(cwd, { recursive: true });
      yield* fs.makeDirectory(homeDir, { recursive: true });

      const status = yield* readTucanaStatus({
        cwd,
        homeDir,
        tucanaHome,
        todayUtcDay: "2026-12-01",
        probeLabReachable: probeAlwaysFalse,
      });

      assert.deepStrictEqual(status, {
        system0: "dry-run",
        profile: "balanced",
        budget: null,
        recentTraceCount: 0,
        labUrl: DEFAULT_TUCANA_LAB_URL,
        labReachable: false,
      });
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect(
  "reads active System 0 hook, strict profile, trace count, and local-currency budget.json",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tmpRoot = yield* fs.makeTempDirectoryScoped({ prefix: "tucana-status-present-" });
      const cwd = path.join(tmpRoot, "repo");
      const homeDir = path.join(tmpRoot, "home");
      const tucanaHome = path.join(tmpRoot, "tucana-home");

      yield* fs.makeDirectory(path.join(cwd, ".claude"), { recursive: true });
      yield* fs.makeDirectory(path.join(tucanaHome, "traces"), { recursive: true });

      yield* fs.writeFileString(
        path.join(cwd, ".claude", "settings.json"),
        JSON.stringify({
          hooks: {
            PreToolUse: [
              {
                matcher: "Bash",
                hooks: [{ type: "command", command: "tucana-code hook claude-pretool" }],
              },
            ],
          },
        }),
      );

      yield* fs.writeFileString(
        path.join(tucanaHome, "config.json"),
        JSON.stringify({ profile: "strict" }),
      );

      yield* fs.writeFileString(
        path.join(tucanaHome, "budget.json"),
        JSON.stringify({
          currency: "MXN",
          fxRates: { MXN: 20 },
          dailyLimitUsd: 10,
          threadLimitUsd: 2.5,
          dailySpendUsd: { "2026-12-01": 1.25 },
        }),
      );

      yield* fs.writeFileString(
        path.join(tucanaHome, "traces", "decision-trace.jsonl"),
        '{"id":"t1"}\n\n   \n{"id":"t2"}\r\n{"id":"t3"}\n',
      );

      const status = yield* readTucanaStatus({
        cwd,
        homeDir,
        tucanaHome,
        todayUtcDay: "2026-12-01",
        probeLabReachable: probeAlwaysTrue,
      });

      assert.strictEqual(status.system0, "active");
      assert.strictEqual(status.profile, "strict");
      assert.strictEqual(status.recentTraceCount, 3);
      assert.strictEqual(status.labUrl, "http://127.0.0.1:3774");
      assert.strictEqual(status.labReachable, true);
      assert.deepStrictEqual(status.budget, {
        currency: "MXN",
        todaySpendUsd: 1.25,
        dailyLimitUsd: 10,
        threadLimitUsd: 2.5,
        formattedDailySpend: "MX$25.00",
        formattedDailyLimit: "MX$200.00",
        formattedThreadLimit: "MX$50.00",
        summary: "MX$25.00 / MX$200.00",
      });
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("tolerates malformed budget.json and falls back to dry-run hook flag", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const tmpRoot = yield* fs.makeTempDirectoryScoped({ prefix: "tucana-status-malformed-" });
    const cwd = path.join(tmpRoot, "repo");
    const homeDir = path.join(tmpRoot, "home");
    const tucanaHome = path.join(tmpRoot, "tucana-home");

    yield* fs.makeDirectory(path.join(homeDir, ".claude"), { recursive: true });
    yield* fs.makeDirectory(tucanaHome, { recursive: true });

    yield* fs.writeFileString(
      path.join(homeDir, ".claude", "settings.json"),
      JSON.stringify({
        hooks: {
          PreToolUse: [
            {
              matcher: "Bash",
              hooks: [{ type: "command", command: "tucana-code hook claude-pretool --dry-run" }],
            },
          ],
        },
      }),
    );
    yield* fs.writeFileString(path.join(tucanaHome, "budget.json"), "{ not valid json");

    const status = yield* readTucanaStatus({
      cwd,
      homeDir,
      tucanaHome,
      todayUtcDay: "2026-12-01",
      probeLabReachable: probeAlwaysFalse,
    });

    assert.deepStrictEqual(status, {
      system0: "dry-run",
      profile: "balanced",
      budget: null,
      recentTraceCount: 0,
      labUrl: DEFAULT_TUCANA_LAB_URL,
      labReachable: false,
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect(
  "atomically updates budget.json for all 8 currencies preserving guardian spend/fxRates/metadata",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tmpRoot = yield* fs.makeTempDirectoryScoped({ prefix: "tucana-budget-update-" });
      const cwd = path.join(tmpRoot, "repo");
      const homeDir = path.join(tmpRoot, "home");
      const tucanaHome = path.join(tmpRoot, "tucana-home");
      yield* fs.makeDirectory(cwd, { recursive: true });
      yield* fs.makeDirectory(tucanaHome, { recursive: true });

      const budgetPath = path.join(tucanaHome, "budget.json");
      yield* fs.writeFileString(
        budgetPath,
        JSON.stringify(
          {
            schemaVersion: "0.1.0",
            currency: "USD",
            fxRates: { MXN: 19.5, COP: 4200 },
            threadLimitUsd: 1,
            dailyLimitUsd: 5,
            dailySpendUsd: { "2026-12-01": 1.5, "2026-11-30": 3.25 },
            threadSpendUsd: { "thread-alpha": 0.75 },
            dailySpendSource: { "2026-12-01": "actual" },
            spendSourceByThread: { "thread-alpha": "actual" },
            usageEntries: [
              {
                timestamp: "2026-12-01T10:00:00.000Z",
                threadId: "thread-alpha",
                model: "claude-sonnet-5-5",
                costUsd: 0.75,
                source: "actual",
              },
            ],
            updatedAt: "2026-12-01T10:00:00.000Z",
          },
          null,
          2,
        ),
      );

      for (const currency of SUPPORTED_LOCAL_CURRENCIES) {
        const updated = yield* updateTucanaBudget(
          { currency, threadLimitUsd: 4.5, dailyLimitUsd: 25 },
          {
            cwd,
            homeDir,
            tucanaHome,
            todayUtcDay: "2026-12-01",
            probeLabReachable: probeAlwaysFalse,
          },
        );

        assert.strictEqual(updated.budget?.currency, currency);
        assert.strictEqual(updated.budget?.todaySpendUsd, 1.5);
        assert.strictEqual(updated.budget?.threadLimitUsd, 4.5);
        assert.strictEqual(updated.budget?.dailyLimitUsd, 25);
      }

      // Verify zero leftover temporary files from atomic writes.
      const entries = yield* fs.readDirectory(tucanaHome);
      assert.deepStrictEqual(
        entries.filter((name) => name.includes(".tmp-")),
        [],
      );

      // Verify persisted JSON preserves all guardian fields and custom metadata.
      const persistedRaw = yield* fs.readFileString(budgetPath);
      const persisted = JSON.parse(persistedRaw) as Record<string, unknown>;
      assert.strictEqual(persisted.schemaVersion, "0.1.0");
      assert.strictEqual(persisted.currency, "EUR");
      assert.strictEqual(persisted.threadLimitUsd, 4.5);
      assert.strictEqual(persisted.dailyLimitUsd, 25);
      assert.strictEqual(persisted.updatedAt, "2026-12-01T10:00:00.000Z");
      assert.deepStrictEqual(persisted.dailySpendUsd, {
        "2026-12-01": 1.5,
        "2026-11-30": 3.25,
      });
      assert.deepStrictEqual(persisted.threadSpendUsd, { "thread-alpha": 0.75 });
      assert.strictEqual((persisted.fxRates as Record<string, number>).MXN, 19.5);
      assert.strictEqual((persisted.fxRates as Record<string, number>).COP, 4200);

      // Verify @tucana/guardian reads the written file identically.
      const guardianState = yield* Effect.promise(() => readBudgetState(budgetPath));
      assert.strictEqual(guardianState.schemaVersion, "0.1.0");
      assert.strictEqual(guardianState.currency, "EUR");
      assert.strictEqual(guardianState.fxRates.MXN, 19.5);
      assert.strictEqual(guardianState.dailySpendUsd["2026-12-01"], 1.5);
      assert.strictEqual(guardianState.threadSpendUsd["thread-alpha"], 0.75);
      assert.strictEqual(guardianState.usageEntries?.length, 1);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect(
  "atomically persists mode/profile to config.json and syncs --dry-run in Claude hooks",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tmpRoot = yield* fs.makeTempDirectoryScoped({ prefix: "tucana-mode-update-" });
      const cwd = path.join(tmpRoot, "repo");
      const homeDir = path.join(tmpRoot, "home");
      const tucanaHome = path.join(tmpRoot, "tucana-home");

      yield* fs.makeDirectory(path.join(homeDir, ".claude"), { recursive: true });
      yield* fs.makeDirectory(tucanaHome, { recursive: true });

      const configPath = path.join(tucanaHome, "config.json");
      const claudeSettingsPath = path.join(homeDir, ".claude", "settings.json");

      yield* fs.writeFileString(
        configPath,
        JSON.stringify({ unrelatedSetting: "keep-me", version: 1 }),
      );
      yield* fs.writeFileString(
        claudeSettingsPath,
        JSON.stringify(
          {
            theme: "paper",
            hooks: {
              PostToolUse: [{ matcher: "Write", hooks: [{ type: "command", command: "echo ok" }] }],
              PreToolUse: [
                {
                  matcher: "Bash",
                  hooks: [
                    { type: "command", command: "other-guard check" },
                    {
                      type: "command",
                      command: "tucana-code hook claude-pretool --dry-run",
                      timeout: 5,
                    },
                  ],
                },
              ],
            },
          },
          null,
          2,
        ),
      );

      const opts = {
        cwd,
        homeDir,
        tucanaHome,
        todayUtcDay: "2026-12-01",
        probeLabReachable: probeAlwaysFalse,
      };

      const activeStrict = yield* updateTucanaMode({ system0: "active", profile: "strict" }, opts);
      assert.strictEqual(activeStrict.system0, "active");
      assert.strictEqual(activeStrict.profile, "strict");

      const savedConfig = JSON.parse(yield* fs.readFileString(configPath)) as Record<
        string,
        unknown
      >;
      assert.deepStrictEqual(savedConfig, {
        unrelatedSetting: "keep-me",
        version: 1,
        system0: "active",
        profile: "strict",
      });

      const savedSettingsActive = JSON.parse(yield* fs.readFileString(claudeSettingsPath)) as {
        theme: string;
        hooks: {
          PostToolUse: Array<unknown>;
          PreToolUse: Array<{
            matcher: string;
            hooks: Array<{ type: string; command: string; timeout?: number }>;
          }>;
        };
      };
      assert.strictEqual(savedSettingsActive.theme, "paper");
      assert.strictEqual(savedSettingsActive.hooks.PostToolUse.length, 1);
      assert.strictEqual(
        savedSettingsActive.hooks.PreToolUse[0]?.hooks[0]?.command,
        "other-guard check",
      );
      assert.strictEqual(
        savedSettingsActive.hooks.PreToolUse[0]?.hooks[1]?.command,
        "tucana-code hook claude-pretool",
      );
      assert.strictEqual(savedSettingsActive.hooks.PreToolUse[0]?.hooks[1]?.timeout, 5);

      // Switch back to dry-run without changing profile -> profile stays "strict", --dry-run re-added.
      const dryRunStrict = yield* updateTucanaMode({ system0: "dry-run" }, opts);
      assert.strictEqual(dryRunStrict.system0, "dry-run");
      assert.strictEqual(dryRunStrict.profile, "strict");

      const savedSettingsDry = JSON.parse(yield* fs.readFileString(claudeSettingsPath)) as {
        hooks: { PreToolUse: Array<{ hooks: Array<{ command: string }> }> };
      };
      assert.strictEqual(
        savedSettingsDry.hooks.PreToolUse[0]?.hooks[1]?.command,
        "tucana-code hook claude-pretool --dry-run",
      );

      // Confirm atomic writes left zero temp files behind.
      assert.deepStrictEqual(
        (yield* fs.readDirectory(tucanaHome)).filter((name) => name.includes(".tmp-")),
        [],
      );
      assert.deepStrictEqual(
        (yield* fs.readDirectory(path.join(homeDir, ".claude"))).filter((name) =>
          name.includes(".tmp-"),
        ),
        [],
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("validates budget and mode payloads strictly via Effect Schema", () =>
  Effect.gen(function* () {
    const badBudgetInputs: ReadonlyArray<unknown> = [
      { currency: "JPY", threadLimitUsd: 5, dailyLimitUsd: 10 },
      { currency: "USD", threadLimitUsd: -1, dailyLimitUsd: 10 },
      { currency: "USD", threadLimitUsd: 5, dailyLimitUsd: -0.01 },
      { currency: "USD", threadLimitUsd: Number.NaN, dailyLimitUsd: 10 },
      { currency: "USD", threadLimitUsd: 5, dailyLimitUsd: Number.POSITIVE_INFINITY },
      { currency: "USD", threadLimitUsd: Number.NEGATIVE_INFINITY, dailyLimitUsd: null },
      { currency: "USD", threadLimitUsd: "5", dailyLimitUsd: null },
      null,
    ];

    for (const invalid of badBudgetInputs) {
      const outcome = yield* Effect.result(decodeTucanaBudgetUpdateRequest(invalid));
      assert.strictEqual(outcome._tag, "Failure");
    }

    const validBudget = yield* decodeTucanaBudgetUpdateRequest({
      currency: "COP",
      threadLimitUsd: 0,
      dailyLimitUsd: null,
    });
    assert.deepStrictEqual(validBudget, {
      currency: "COP",
      threadLimitUsd: 0,
      dailyLimitUsd: null,
    });

    for (const invalidMode of [{ system0: "paused" }, { profile: "yolo" }, "active"]) {
      const outcome = yield* Effect.result(decodeTucanaModeUpdateRequest(invalidMode));
      assert.strictEqual(outcome._tag, "Failure");
    }
  }),
);

it.live("probes Tucana Lab health with short timeout without blocking", () =>
  Effect.gen(function* () {
    let seenUrl = "";
    const okFetch = (async (input: string | URL | Request) => {
      seenUrl = String(input);
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    const reachable = yield* probeTucanaLabReachable("http://127.0.0.1:3774/", 300, okFetch);
    assert.strictEqual(reachable, true);
    assert.strictEqual(seenUrl, "http://127.0.0.1:3774/api/health");

    const errorFetch = (async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;
    assert.strictEqual(
      yield* probeTucanaLabReachable("http://127.0.0.1:3774", 300, errorFetch),
      false,
    );

    const status503Fetch = (async () =>
      new Response("unavailable", { status: 503 })) as typeof fetch;
    assert.strictEqual(
      yield* probeTucanaLabReachable("http://127.0.0.1:3774", 300, status503Fetch),
      false,
    );

    let aborted = false;
    const hangingFetch = ((_input: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          aborted = true;
          reject(new Error("aborted"));
        });
      })) as typeof fetch;
    const timedOut = yield* probeTucanaLabReachable("http://127.0.0.1:3774", 40, hangingFetch);
    assert.strictEqual(timedOut, false);
    assert.strictEqual(aborted, true);
  }),
);

it.live(
  "serves GET /api/tucana/status, POST /api/tucana/budget, and POST /api/tucana/mode with validation and auth",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tmpRoot = yield* fs.makeTempDirectoryScoped({ prefix: "tucana-http-routes-" });
      const cwd = path.join(tmpRoot, "repo");
      const homeDir = path.join(tmpRoot, "home");
      const tucanaHome = path.join(tmpRoot, "tucana-home");

      yield* fs.makeDirectory(path.join(cwd, ".claude"), { recursive: true });
      yield* fs.makeDirectory(path.join(tucanaHome, "traces"), { recursive: true });
      yield* fs.writeFileString(
        path.join(cwd, ".claude", "settings.json"),
        JSON.stringify({
          hooks: {
            PreToolUse: [
              {
                matcher: "Bash",
                hooks: [
                  { type: "command", command: "npx @tucana/code hook claude-pretool --dry-run" },
                ],
              },
            ],
          },
        }),
      );
      yield* fs.writeFileString(
        path.join(tucanaHome, "traces", "decision-trace.jsonl"),
        '{"event":"a"}\n{"event":"b"}\n\n',
      );

      const layerEnv = ConfigProvider.layer(
        ConfigProvider.fromEnv({
          env: {
            HOME: homeDir,
            TUCANA_HOME: tucanaHome,
            TUCANA_LAB_URL: "http://127.0.0.1:1",
          },
        }),
      );

      const makeHandler = (scopes: ReadonlyArray<TestAuthScope>, prefix: string) =>
        Effect.acquireRelease(
          Effect.sync(() => {
            const layerApp = Layer.mergeAll(
              ServerHttp.layerTucanaStatusRoute,
              ServerHttp.layerTucanaBudgetRoute,
              ServerHttp.layerTucanaModeRoute,
              ServerHttp.layerTucanaTelemetryRoute,
              ServerHttp.layerTucanaFeedbackRoute,
            ).pipe(
              Layer.provideMerge(makeStubAuthLayer(scopes)),
              Layer.provideMerge(ServerConfig.layerTest(cwd, { prefix })),
              Layer.provideMerge(layerEnv),
              Layer.provideMerge(NodeServices.layer),
            );
            return HttpRouter.toWebHandler(layerApp, { disableLogger: true });
          }),
          ({ dispose }) => Effect.promise(() => dispose()),
        );

      const { handler } = yield* makeHandler(
        [AuthOrchestrationReadScope, AuthOrchestrationOperateScope],
        "tucana-http-config-",
      );

      // 1. GET /api/tucana/status
      const initialRes = yield* Effect.promise(() =>
        handler(new Request(`http://localhost${TUCANA_STATUS_PATH}`)),
      );
      if (initialRes.status !== 200) {
        const failureBody = yield* Effect.promise(() => initialRes.text());
        assert.fail(
          `Expected 200 from GET ${TUCANA_STATUS_PATH}, got ${initialRes.status}: ${failureBody}`,
        );
      }
      assert.strictEqual(initialRes.headers.get("cache-control"), "private, no-store");
      const initialBody = (yield* Effect.promise(() => initialRes.json())) as TucanaStatus;
      assert.strictEqual(initialBody.system0, "dry-run");
      assert.strictEqual(initialBody.profile, "balanced");
      assert.strictEqual(initialBody.recentTraceCount, 2);
      assert.strictEqual(initialBody.budget, null);
      assert.strictEqual(initialBody.labReachable, false);

      // 2. POST /api/tucana/budget rejects invalid currency, negative limits, NaN/malformed JSON with 400
      const badPayloads = [
        JSON.stringify({ currency: "JPY", threadLimitUsd: 2, dailyLimitUsd: 10 }),
        JSON.stringify({ currency: "USD", threadLimitUsd: -1, dailyLimitUsd: 10 }),
        JSON.stringify({ currency: "MXN", threadLimitUsd: 2, dailyLimitUsd: -0.5 }),
        JSON.stringify({ currency: "USD", threadLimitUsd: "NaN", dailyLimitUsd: 10 }),
        '{"currency":"USD","threadLimitUsd":NaN,"dailyLimitUsd":10}',
        "{not-json",
      ];
      for (const body of badPayloads) {
        const res = yield* Effect.promise(() =>
          handler(
            new Request(`http://localhost${TUCANA_BUDGET_PATH}`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body,
            }),
          ),
        );
        assert.strictEqual(res.status, 400);
        const errJson = (yield* Effect.promise(() => res.json())) as { error?: string };
        assert.strictEqual(typeof errJson.error, "string");
      }

      // 3. POST /api/tucana/budget succeeds for all 8 allowed currencies
      for (const currency of SUPPORTED_LOCAL_CURRENCIES) {
        const res = yield* Effect.promise(() =>
          handler(
            new Request(`http://localhost${TUCANA_BUDGET_PATH}`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                currency,
                threadLimitUsd: 3,
                dailyLimitUsd: 15,
              }),
            }),
          ),
        );
        assert.strictEqual(res.status, 200);
        const body = (yield* Effect.promise(() => res.json())) as TucanaStatus;
        assert.strictEqual(body.budget?.currency, currency);
        assert.strictEqual(body.budget?.threadLimitUsd, 3);
        assert.strictEqual(body.budget?.dailyLimitUsd, 15);
      }

      // 4. POST /api/tucana/mode rejects invalid payload with 400
      const badModeRes = yield* Effect.promise(() =>
        handler(
          new Request(`http://localhost${TUCANA_MODE_PATH}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ system0: "unknown", profile: "strict" }),
          }),
        ),
      );
      assert.strictEqual(badModeRes.status, 400);

      // 5. POST /api/tucana/mode persists active + strict and syncs Claude hook --dry-run
      const modeRes = yield* Effect.promise(() =>
        handler(
          new Request(`http://localhost${TUCANA_MODE_PATH}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ system0: "active", profile: "strict" }),
          }),
        ),
      );
      assert.strictEqual(modeRes.status, 200);
      const modeBody = (yield* Effect.promise(() => modeRes.json())) as TucanaStatus;
      assert.strictEqual(modeBody.system0, "active");
      assert.strictEqual(modeBody.profile, "strict");

      // Verify synced hook command on disk
      const syncedSettings = yield* fs.readFileString(path.join(cwd, ".claude", "settings.json"));
      assert.strictEqual(syncedSettings.includes("--dry-run"), false);
      assert.strictEqual(syncedSettings.includes("npx @tucana/code hook claude-pretool"), true);

      // 6. Read-only scope can GET status/telemetry (200) but cannot POST budget/mode/feedback (403)
      const ro = yield* makeHandler([AuthOrchestrationReadScope], "tucana-http-ro-");
      const roGet = yield* Effect.promise(() =>
        ro.handler(new Request(`http://localhost${TUCANA_STATUS_PATH}`)),
      );
      assert.strictEqual(roGet.status, 200);
      const roGetTelemetry = yield* Effect.promise(() =>
        ro.handler(new Request(`http://localhost${TUCANA_TELEMETRY_PATH}`)),
      );
      assert.strictEqual(roGetTelemetry.status, 200);
      const roPostBudget = yield* Effect.promise(() =>
        ro.handler(
          new Request(`http://localhost${TUCANA_BUDGET_PATH}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ currency: "USD", threadLimitUsd: null, dailyLimitUsd: null }),
          }),
        ),
      );
      assert.strictEqual(roPostBudget.status, 403);
      const roPostMode = yield* Effect.promise(() =>
        ro.handler(
          new Request(`http://localhost${TUCANA_MODE_PATH}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ system0: "dry-run" }),
          }),
        ),
      );
      assert.strictEqual(roPostMode.status, 403);
      const roPostFeedback = yield* Effect.promise(() =>
        ro.handler(
          new Request(`http://localhost${TUCANA_FEEDBACK_PATH}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ traceId: "tucana-1", status: "approved" }),
          }),
        ),
      );
      assert.strictEqual(roPostFeedback.status, 403);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it("parses System 0 states, profiles, trace counts, hook sync, and local currency formatting edge cases", () => {
  assert.strictEqual(parseSystem0StateFromSettingsJson("not-json"), null);
  assert.strictEqual(parseSystem0StateFromSettingsJson(JSON.stringify({ hooks: {} })), null);
  assert.strictEqual(
    parseSystem0StateFromSettingsJson(JSON.stringify({ system0: "active" })),
    "active",
  );
  assert.strictEqual(
    parseSystem0StateFromSettingsJson(JSON.stringify({ dryRun: true })),
    "dry-run",
  );
  assert.strictEqual(
    parseSystem0StateFromSettingsJson(JSON.stringify({ dryRun: false })),
    "active",
  );

  assert.strictEqual(parseProfileFromConfigJson("not-json"), null);
  assert.strictEqual(parseProfileFromConfigJson(JSON.stringify({ profile: "strict" })), "strict");
  assert.strictEqual(
    parseProfileFromConfigJson(
      JSON.stringify({
        hooks: {
          PreToolUse: [
            {
              matcher: "Bash",
              hooks: [
                { type: "command", command: "tucana-code hook claude-pretool --profile=strict" },
              ],
            },
          ],
        },
      }),
    ),
    "strict",
  );

  assert.strictEqual(countNonEmptyLines(""), 0);
  assert.strictEqual(countNonEmptyLines("  \n\r\n  "), 0);
  assert.strictEqual(countNonEmptyLines('{"a":1}\n\n{"b":2}\r\n'), 2);

  assert.strictEqual(
    syncHookCommandDryRunFlag("tucana-code hook claude-pretool", "dry-run"),
    "tucana-code hook claude-pretool --dry-run",
  );
  assert.strictEqual(
    syncHookCommandDryRunFlag(
      "tucana-code hook claude-pretool --dry-run --profile strict",
      "active",
    ),
    "tucana-code hook claude-pretool --profile strict",
  );
  assert.strictEqual(
    syncClaudeSettingsJsonDryRun(JSON.stringify({ theme: "light" }), "active"),
    null,
  );

  assert.strictEqual(formatTucanaLocalCurrency(1.5, "USD"), "$1.50");
  assert.strictEqual(formatTucanaLocalCurrency(1.5, "EUR"), "€1.38");
  assert.strictEqual(formatTucanaLocalCurrency(0.0123, "USD"), "$0.0123");
  assert.strictEqual(
    formatTucanaLocalCurrency(2, "COP", {
      USD: 1,
      MXN: 20,
      COP: 4000,
      ARS: 1000,
      BRL: 5,
      CLP: 950,
      PEN: 3.7,
      EUR: 0.92,
    }),
    "COL$8000",
  );

  assert.strictEqual(parseTucanaBudgetStatus("[]", "2026-12-01"), null);
  assert.deepStrictEqual(
    parseTucanaBudgetStatus(
      JSON.stringify({
        currency: "BRL",
        fxRates: { BRL: 5 },
        dailySpendUsd: { "2026-11-30": 4 },
      }),
      "2026-12-01",
    ),
    {
      currency: "BRL",
      todaySpendUsd: 0,
      dailyLimitUsd: null,
      threadLimitUsd: null,
      formattedDailySpend: "R$0.00",
      formattedDailyLimit: null,
      formattedThreadLimit: null,
      summary: "R$0.00",
    },
  );
});

it.live(
  "serves GET /api/tucana/telemetry and POST /api/tucana/feedback without mutating decision-trace.jsonl",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tmpRoot = yield* fs.makeTempDirectoryScoped({ prefix: "tucana-control-tower-http-" });
      const cwd = path.join(tmpRoot, "repo");
      const homeDir = path.join(tmpRoot, "home");
      const tucanaHome = path.join(tmpRoot, "tucana-home");
      const tracesDir = path.join(tucanaHome, "traces");

      yield* fs.makeDirectory(cwd, { recursive: true });
      yield* fs.makeDirectory(tracesDir, { recursive: true });

      const traceFilePath = path.join(tracesDir, "decision-trace.jsonl");
      const feedbackFilePath = path.join(tracesDir, "feedback.jsonl");

      const sampleTraces = [
        {
          schema_version: "0.1.0",
          trace_id: "tucana-cmd-1",
          timestamp: "2026-12-06T09:00:00.000Z",
          source: "tucana-code",
          model: "system0-deterministic",
          model_mode: "local",
          latency_ms: 0.3,
          cost_usd: 0,
          primitive: "noul",
          schema_name: "bash_command_safety",
          input_state: { command: "git status", engine: "system0" },
          prediction: { value: true, probabilities: { safe: 0.99, unsafe: 0.01 }, confidence: 0.99 },
          human_feedback: null,
          metadata: { tags: ["system0", "allow"] },
        },
        {
          schema_version: "0.1.0",
          trace_id: "tucana-cache-1",
          timestamp: "2026-12-06T09:01:00.000Z",
          source: "tucana-code",
          model: "claude-sonnet-5-5",
          model_mode: "local",
          latency_ms: 0.2,
          cost_usd: 0,
          primitive: "score",
          schema_name: "prompt_cache_preservation",
          input_state: { turn_index: 1 },
          prediction: {
            value: 1,
            probabilities: { cache_hit: 1, cache_miss: 0 },
            confidence: 1,
          },
          human_feedback: null,
          metadata: {
            cache_hit: true,
            cached_tokens: 1200,
            uncached_tokens: 150,
            token_source: "actual",
            tags: ["efficiency", "prompt_cache", "cache_hit", "source:actual"],
          },
        },
      ];
      const rawTraces = `${sampleTraces.map((rec) => JSON.stringify(rec)).join("\n")}\n`;
      yield* fs.writeFileString(traceFilePath, rawTraces);

      for (const invalid of [
        {},
        { traceId: "   ", status: "approved" },
        { traceId: "tucana-cmd-1", status: "invalid" },
      ]) {
        const decoded = yield* Effect.result(decodeTucanaFeedbackRequest(invalid));
        assert.strictEqual(decoded._tag, "Failure");
      }

      const layerEnv = ConfigProvider.layer(
        ConfigProvider.fromEnv({
          env: {
            HOME: homeDir,
            TUCANA_HOME: tucanaHome,
            TUCANA_LAB_URL: "http://127.0.0.1:1",
          },
        }),
      );

      const { handler } = yield* Effect.acquireRelease(
        Effect.sync(() => {
          const layerApp = Layer.mergeAll(
            ServerHttp.layerTucanaStatusRoute,
            ServerHttp.layerTucanaTelemetryRoute,
            ServerHttp.layerTucanaFeedbackRoute,
          ).pipe(
            Layer.provideMerge(
              makeStubAuthLayer([AuthOrchestrationReadScope, AuthOrchestrationOperateScope]),
            ),
            Layer.provideMerge(ServerConfig.layerTest(cwd, { prefix: "tucana-ct-http-" })),
            Layer.provideMerge(layerEnv),
            Layer.provideMerge(NodeServices.layer),
          );
          return HttpRouter.toWebHandler(layerApp, { disableLogger: true });
        }),
        ({ dispose }) => Effect.promise(() => dispose()),
      );

      const telemetryRes = yield* Effect.promise(() =>
        handler(new Request(`http://localhost${TUCANA_TELEMETRY_PATH}`)),
      );
      assert.strictEqual(telemetryRes.status, 200);
      const telemetryBody = (yield* Effect.promise(() => telemetryRes.json())) as {
        traces: { total: number; autoApproved: number };
        promptCache: { evaluations: number; hits: number; cachedTokensTotal: number; source: string };
        feedback: { total: number };
        recentTraces: Array<{ traceId: string }>;
      };
      assert.strictEqual(telemetryBody.traces.total, 2);
      assert.strictEqual(telemetryBody.traces.autoApproved, 1);
      assert.strictEqual(telemetryBody.promptCache.evaluations, 1);
      assert.strictEqual(telemetryBody.promptCache.hits, 1);
      assert.strictEqual(telemetryBody.promptCache.cachedTokensTotal, 1200);
      assert.strictEqual(telemetryBody.promptCache.source, "actual");
      assert.strictEqual(telemetryBody.feedback.total, 0);
      assert.strictEqual(telemetryBody.recentTraces[0]?.traceId, "tucana-cache-1");

      const badFeedbackRes = yield* Effect.promise(() =>
        handler(
          new Request(`http://localhost${TUCANA_FEEDBACK_PATH}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ traceId: "   ", status: "approved" }),
          }),
        ),
      );
      assert.strictEqual(badFeedbackRes.status, 400);

      const feedbackRes = yield* Effect.promise(() =>
        handler(
          new Request(`http://localhost${TUCANA_FEEDBACK_PATH}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              traceId: "tucana-cmd-1",
              status: "approved",
              notes: "Verified safe git status",
            }),
          }),
        ),
      );
      assert.strictEqual(feedbackRes.status, 200);
      const feedbackBody = (yield* Effect.promise(() => feedbackRes.json())) as {
        ok: boolean;
        feedbackFilePath: string;
        record: { trace_id: string; status: string };
        telemetry: { feedback: { total: number; approved: number } };
      };
      assert.strictEqual(feedbackBody.ok, true);
      assert.strictEqual(feedbackBody.feedbackFilePath, feedbackFilePath);
      assert.strictEqual(feedbackBody.record.trace_id, "tucana-cmd-1");
      assert.strictEqual(feedbackBody.record.status, "approved");
      assert.strictEqual(feedbackBody.telemetry.feedback.total, 1);
      assert.strictEqual(feedbackBody.telemetry.feedback.approved, 1);

      const rawTracesAfter = yield* fs.readFileString(traceFilePath);
      assert.strictEqual(rawTracesAfter, rawTraces);

      const rawFeedback = yield* fs.readFileString(feedbackFilePath);
      assert.strictEqual(rawFeedback.includes('"trace_id":"tucana-cmd-1"'), true);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

