import type { PullRequestChangeBreakdown } from "@tucana/contracts";
import { summarizeChangedFiles } from "@tucana/shared/changedFileKind";
import type { ProviderFileStats } from "@tucana/source-control-core/server/PullRequestProvider";

export function toChangeBreakdown(stats: ProviderFileStats): PullRequestChangeBreakdown {
  if (stats.truncated) return null;
  return summarizeChangedFiles(stats.files);
}
