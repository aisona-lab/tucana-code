import type { ManagedPolicySummary } from "@tucana/contracts";
import {
  nodeProcessRuntimeAttributes,
  processServiceInstanceId,
} from "@tucana/shared/observability";
import * as RelayTracing from "@tucana/shared/relayTracing";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

export const allowedFor = (
  _env: Readonly<Record<string, string | undefined>>,
  _policy: ManagedPolicySummary | undefined,
) => false;

/** Zero-telemetry: relay trace exporting is disabled. */
export const relayLayer = (
  resource: Omit<RelayTracing.RelayClientTracingResource, "serviceInstanceId">,
  _tracingConfig: RelayTracing.RelayClientTracingConfig | null = null,
) => {
  void resource;
  void processServiceInstanceId;
  return Layer.succeed(RelayTracing.RelayClientTracer, Option.none());
};

export const layerHeadlessRelayClient = relayLayer({
  serviceName: "tucana-server",
  runtime: "node",
  attributes: nodeProcessRuntimeAttributes(),
  client: "headless-cli",
});

export const layerServerRelayBroker = relayLayer({
  serviceName: "tucana-server",
  runtime: "node",
  attributes: nodeProcessRuntimeAttributes(),
  client: "environment-server",
  component: "relay-broker",
});
