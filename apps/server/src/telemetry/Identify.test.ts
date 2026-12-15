import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import * as Identify from "./Identify.ts";

it.effect("getTelemetryIdentity and getServerOwners return empty zero-telemetry values", () =>
  Effect.gen(function* () {
    const identity = yield* Identify.getTelemetryIdentity;
    assert.deepStrictEqual(identity, { distinctId: null, installId: null });
    const owners = yield* Identify.getServerOwners;
    assert.deepStrictEqual(owners, []);
  }),
);
