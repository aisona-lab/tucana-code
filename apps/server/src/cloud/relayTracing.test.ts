import { assert, it } from "@effect/vitest";
import * as RelayTracing from "@tucana/shared/relayTracing";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { allowedFor, relayLayer } from "./relayTracing.ts";

it.effect("relay tracing is always disabled in Tucana", () =>
  Effect.gen(function* () {
    const tracer = yield* RelayTracing.RelayClientTracer;
    assert.isTrue(Option.isNone(tracer));
  }).pipe(
    Effect.provide(
      relayLayer(
        { serviceName: "tucana-server", runtime: "node", client: "environment-server" },
        { tracesUrl: "https://traces.example.com", tracesDataset: "relay", tracesToken: "token" },
      ),
    ),
  ),
);

it("allowedFor always returns false", () => {
  assert.isFalse(allowedFor({}, undefined));
  assert.isFalse(allowedFor({ T3CODE_TELEMETRY_ENABLED: "true" }, undefined));
});
