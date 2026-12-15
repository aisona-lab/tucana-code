import * as Result from "effect/Result";
import { describe, expect, it } from "vite-plus/test";

import { classifySecretProvider, secretProviderFromDraft } from "./SecretProviderDialog.logic";

describe("SecretProviderDialog.logic (pruned v0.1)", () => {
  it("marks external secret providers as unsupported and refuses new drafts", () => {
    expect(
      classifySecretProvider({
        kind: "one_password" as never,
        label: "Personal",
        config: { account: "my.1password.com" },
      }),
    ).toEqual({ kind: "unsupported" });

    const blocked = secretProviderFromDraft(
      { name: "1Password", account: "my.1password.com" },
      new Set(["1password"]),
      { mode: "add" },
    );
    expect(Result.isFailure(blocked) && Object.keys(blocked.failure).toSorted()).toEqual([
      "account",
      "name",
    ]);
  });
});
