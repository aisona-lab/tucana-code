import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { layer, RelayClientTracer } from "./relayTracing.ts";

describe("relayTracing", () => {
  it.effect("layer always disables RelayClientTracer", () =>
    Effect.gen(function* () {
      const tracer = yield* RelayClientTracer;
      expect(Option.isNone(tracer)).toBe(true);
    }).pipe(
      Effect.provide(
        layer(
          { tracesUrl: "https://example.com", tracesDataset: "ds", tracesToken: "tok" },
          {
            serviceName: "tucana",
            runtime: "node",
            serviceInstanceId: "inst-1",
            client: "cli",
          },
        ),
      ),
    ),
  );
});
