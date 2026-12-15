/**
 * Stubbed EAS cloud simulator host. Expo Simulators / Expo GraphQL integration
 * is disabled in this local-first build.
 */
import {
  type DeviceHostSummary,
  DeviceHostUnavailableError,
  type DevicePlatform,
  type EasDeviceHostConfig,
} from "@tucana/contracts";
import * as Effect from "effect/Effect";

import * as DeviceHost from "./DeviceHost.ts";

const DISABLED_REASON = "Expo Simulators integration is disabled in this build.";

export const make = Effect.fn("EasDeviceHost.make")(function* (config: EasDeviceHostConfig) {
  const hostId = config.id;

  const disabledError = () =>
    new DeviceHost.DeviceHostError({
      hostId,
      step: "starting Expo Simulators",
      cause: new DeviceHostUnavailableError({
        hostId,
        hostLabel: config.label,
        reason: DISABLED_REASON,
      }),
    });

  const platformAvailability = (platform: DevicePlatform) =>
    Effect.succeed({ platform, available: false, reason: DISABLED_REASON });

  const summary: Effect.Effect<DeviceHostSummary> = Effect.all([
    platformAvailability("ios"),
    platformAvailability("android"),
  ]).pipe(
    Effect.map((platforms) => ({
      id: hostId,
      label: config.label,
      kind: "eas" as const,
      platforms,
      hubInstalled: false,
      agentDeviceInstalled: false,
    })),
  );

  const ensureReady = Effect.fn("EasDeviceHost.ensureReady")(function* (
    _onPhase: (phase: "installing" | "starting", detail?: string) => Effect.Effect<void>,
  ) {
    return yield* disabledError();
  });

  const ensureAgentReady = Effect.fn("EasDeviceHost.ensureAgentReady")(function* (
    _onPhase: (phase: "installing" | "starting", detail?: string) => Effect.Effect<void>,
  ) {
    return yield* disabledError();
  });

  return DeviceHost.DeviceHost.of({
    id: hostId,
    label: config.label,
    summary,
    platformAvailability,
    ensureReady,
    ensureAgentReady,
    current: Effect.succeed(null),
    stopAgent: Effect.void,
    stop: Effect.void,
  });
});
