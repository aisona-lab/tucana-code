import { describe, expect, it } from "@effect/vitest";
import type { EasDeviceHostConfig } from "@tucana/contracts";
import * as Effect from "effect/Effect";

import * as EasDeviceHost from "./EasDeviceHost.ts";

const config: EasDeviceHostConfig = {
  kind: "eas",
  id: "eas",
  label: "Expo Simulators",
  appId: "d763fcb8-d37c-41ea-a773-b54a0ab4a454",
  accessToken: "expo-token",
  maxSessionMinutes: 25,
  idleMinutes: 5,
  maxConcurrentSessions: 2,
};

describe("EasDeviceHost", () => {
  it.effect("reports unavailable and rejects ensureReady when EAS integration is disabled", () =>
    Effect.gen(function* () {
      const host = yield* EasDeviceHost.make(config);
      const summary = yield* host.summary;
      expect(summary.kind).toBe("eas");
      expect(summary.platforms.every((platform) => !platform.available)).toBe(true);
      const error = yield* host.ensureReady(() => Effect.void).pipe(Effect.flip);
      expect(error._tag).toBe("DeviceHostError");
    }),
  );
});
