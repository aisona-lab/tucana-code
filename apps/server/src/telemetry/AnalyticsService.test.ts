import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import * as AnalyticsService from "./AnalyticsService.ts";

it.effect("AnalyticsService is a zero-telemetry no-op", () =>
  Effect.gen(function* () {
    const analytics = yield* AnalyticsService.AnalyticsService;
    const queued = yield* analytics.record("client.session.started", { foo: "bar" });
    assert.isFalse(queued);
    yield* analytics.recordOwners([{ source: "device", ownerId: "abc" }], "server");
    yield* analytics.flush;
  }).pipe(Effect.provide(AnalyticsService.layer)),
);

it("wslDistroFamily maps well-known distros", () => {
  assert.strictEqual(AnalyticsService.wslDistroFamily("Ubuntu-24.04"), "Ubuntu");
  assert.isUndefined(AnalyticsService.wslDistroFamily("  "));
});
