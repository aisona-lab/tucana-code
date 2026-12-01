import type { DecisionTraceRecord, FeedbackRecord } from "./types.ts";

export * from "./types.ts";
export { createJevClient } from "./client.ts";

export const DECISION_TRACE_SCHEMA_VERSION = "0.1.0" as const;
export const FEEDBACK_SCHEMA_VERSION = "0.1.0" as const;
export const POLICY_CALIBRATION_SCHEMA_VERSION = "0.1.0" as const;

export function serializeDecisionTrace(record: DecisionTraceRecord): string {
  return JSON.stringify(record);
}

export function parseDecisionTraceLine(line: string): DecisionTraceRecord {
  return JSON.parse(line) as DecisionTraceRecord;
}

export function serializeFeedback(record: FeedbackRecord): string {
  return JSON.stringify(record);
}

export function parseFeedbackLine(line: string): FeedbackRecord {
  const parsed: unknown = JSON.parse(line);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Invalid feedback record: expected JSON object");
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.schema_version !== FEEDBACK_SCHEMA_VERSION) {
    throw new Error(
      `Invalid feedback record: unsupported schema_version '${String(obj.schema_version)}'`,
    );
  }
  if (typeof obj.trace_id !== "string" || obj.trace_id.length === 0) {
    throw new Error("Invalid feedback record: 'trace_id' must be a non-empty string");
  }
  if (
    obj.status !== "approved" &&
    obj.status !== "overridden" &&
    obj.status !== "corrected_label"
  ) {
    throw new Error(`Invalid feedback record: invalid status '${String(obj.status)}'`);
  }
  if (typeof obj.reviewed_at !== "string" || obj.reviewed_at.length === 0) {
    throw new Error("Invalid feedback record: 'reviewed_at' must be a non-empty string");
  }
  if (obj.notes !== undefined && typeof obj.notes !== "string") {
    throw new Error("Invalid feedback record: 'notes' must be a string");
  }
  return obj as unknown as FeedbackRecord;
}
