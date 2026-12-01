import { makeSourceControlDefinitionRegistry } from "@tucana/source-control-core/shared/definition";
import * as GitHub from "@tucana/source-control-github/shared/definition";

export const canonicalizeGitCafePullRequestUrl = (url: string): string => url;

export const builtInSourceControlDefinitions = makeSourceControlDefinitionRegistry(
  [GitHub.definition],
  {
    claimChangeRequestUrlsFirst: [],
    recognizeRemotesIn: [GitHub.definition.kind],
  },
);
