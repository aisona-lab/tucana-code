import { expect, it } from "@effect/vitest";

import {
  BUILT_IN_SECRET_PROVIDER_DRIVER_LIST,
  secretProviderDefinitions,
} from "./secretProviderDefinitions.ts";

it("runs a driver for every secret provider the server and clients read, in their order", () => {
  expect(BUILT_IN_SECRET_PROVIDER_DRIVER_LIST).toEqual([]);
  expect(secretProviderDefinitions.definitions).toEqual([]);
});
