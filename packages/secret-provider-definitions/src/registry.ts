import { makeSecretProviderDefinitionRegistry } from "@tucana/secret-provider-core/shared/definition";
import * as OnePassword from "@tucana/secret-provider-onepassword/shared/definition";

export const builtInSecretProviderDefinitions = makeSecretProviderDefinitionRegistry([
  OnePassword.definition,
]);
