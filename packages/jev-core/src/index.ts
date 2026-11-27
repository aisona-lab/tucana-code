import type { DecisionTraceRecord } from "./types.ts";

export * from "./types.ts";

export const DECISION_TRACE_SCHEMA_VERSION = "0.1.0" as const;

export function serializeDecisionTrace(record: DecisionTraceRecord): string {
  return JSON.stringify(record);
}

export function parseDecisionTraceLine(line: string): DecisionTraceRecord {
  return JSON.parse(line) as DecisionTraceRecord;
}
