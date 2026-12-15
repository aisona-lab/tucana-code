import { providerClients } from "@tucana/client-runtime/provider-clients";

export { providerClients };

/** Supported coding-agent provider drivers surfaced in Tucana Code settings UI. */
export const TUCANA_SUPPORTED_PROVIDER_DRIVERS: ReadonlySet<string> = new Set([
  "claudeAgent",
  "codex",
  "opencode",
]);

/** Supported source control hosting providers surfaced in Tucana Code settings UI. */
export const TUCANA_SUPPORTED_SOURCE_CONTROL_HOSTS: ReadonlySet<string> = new Set(["github"]);

export function isTucanaSupportedProviderDriver(driver: string): boolean {
  return TUCANA_SUPPORTED_PROVIDER_DRIVERS.has(driver);
}

export function isTucanaSupportedSourceControlHost(kind: string): boolean {
  return TUCANA_SUPPORTED_SOURCE_CONTROL_HOSTS.has(kind);
}

export const tucanaSupportedProviderDefinitions = providerClients.definitions.filter((definition) =>
  isTucanaSupportedProviderDriver(definition.driverKind),
);
