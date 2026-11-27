// @effect-diagnostics nodeBuiltinImport:off -- Local-only JSONL trace writer for Node/server runtimes.
import * as NodeFS from "node:fs/promises";
import * as NodePath from "node:path";

import { serializeDecisionTrace } from "./index.ts";
import type { DecisionTraceRecord } from "./types.ts";

/**
 * Appends a single System 1 decision trace as a JSONL line to a local file.
 * Zero outbound telemetry: writes exclusively to the caller-specified local path.
 */
export async function appendDecisionTraceJsonl(
  filePath: string,
  record: DecisionTraceRecord,
): Promise<void> {
  await NodeFS.mkdir(NodePath.dirname(filePath), { recursive: true });
  await NodeFS.appendFile(filePath, `${serializeDecisionTrace(record)}\n`, "utf8");
}
