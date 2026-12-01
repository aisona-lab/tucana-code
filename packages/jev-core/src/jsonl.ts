// @effect-diagnostics nodeBuiltinImport:off globalDate:off
import * as NodeFS from "node:fs/promises";
import * as NodePath from "node:path";

import { parseFeedbackLine, serializeDecisionTrace, serializeFeedback } from "./index.ts";
import type { DecisionTraceRecord, FeedbackRecord } from "./types.ts";

export { parseFeedbackLine };

/**
 * Appends a single System 1 decision trace as a JSONL line to a local file (`O_APPEND`).
 * Zero outbound telemetry: writes exclusively to the caller-specified local path.
 */
export async function appendDecisionTraceJsonl(
  filePath: string,
  record: DecisionTraceRecord,
): Promise<void> {
  await NodeFS.mkdir(NodePath.dirname(filePath), { recursive: true });
  await NodeFS.appendFile(filePath, `${serializeDecisionTrace(record)}\n`, {
    encoding: "utf8",
    flag: "a",
  });
}

/**
 * Appends a single human feedback record as a JSONL line to `<trace-dir>/feedback.jsonl` (`O_APPEND`).
 * Zero outbound telemetry: writes exclusively to the caller-specified local path.
 */
export async function appendFeedbackJsonl(
  filePath: string,
  record: FeedbackRecord,
): Promise<void> {
  await NodeFS.mkdir(NodePath.dirname(filePath), { recursive: true });
  await NodeFS.appendFile(filePath, `${serializeFeedback(record)}\n`, {
    encoding: "utf8",
    flag: "a",
  });
}
