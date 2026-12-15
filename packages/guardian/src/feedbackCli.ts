// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off globalConsole:off cryptoRandomUUID:off globalRandom:off -- Zero-Effect pure Node/TS module.
import type { FeedbackStatus } from "@tucana/jev-core";

import {
  readFeedbackSummary,
  recordTraceFeedback,
  resolveDefaultFeedbackPath,
} from "./controlTower.ts";

function readFlagValue(args: ReadonlyArray<string>, name: string): string | undefined {
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i]!;
    if (token === name) {
      return i + 1 < args.length ? args[i + 1] : undefined;
    }
    if (token.startsWith(`${name}=`)) {
      return token.slice(name.length + 1);
    }
  }
  return undefined;
}

function hasFlag(args: ReadonlyArray<string>, name: string): boolean {
  return args.some((token) => token === name || token.startsWith(`${name}=`));
}

function parseFeedbackStatus(raw: string | undefined): FeedbackStatus | null {
  if (raw === "approved" || raw === "overridden" || raw === "corrected_label") {
    return raw;
  }
  return null;
}

function parseCorrectedLabel(raw: string): unknown {
  const trimmed = raw.trim();
  if (
    trimmed === "true" ||
    trimmed === "false" ||
    trimmed === "null" ||
    trimmed.startsWith("{") ||
    trimmed.startsWith("[") ||
    trimmed.startsWith('"') ||
    /^-?\d+(?:\.\d+)?$/.test(trimmed)
  ) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return raw;
    }
  }
  return raw;
}

function printFeedbackUsage(): void {
  process.stdout.write(
    [
      "Tucana Feedback CLI (@tucana/guardian)",
      "",
      "Commands:",
      "  feedback add --trace-id <id> --status approved|overridden|corrected_label [--corrected-label <val>] [--notes <text>] [--feedback-file <path>] [--trace-file <path>] [--json]",
      "  feedback summary [--feedback-file <path>] [--trace-file <path>] [--json]",
      "",
    ].join("\n"),
  );
}

export async function runFeedbackCli(
  subcommand: string | undefined,
  rest: ReadonlyArray<string>,
): Promise<void> {
  if (!subcommand || subcommand === "--help" || subcommand === "-h" || hasFlag(rest, "--help")) {
    printFeedbackUsage();
    return;
  }

  const traceFilePath = readFlagValue(rest, "--trace-file");
  const feedbackFilePath =
    readFlagValue(rest, "--feedback-file") ?? resolveDefaultFeedbackPath(traceFilePath);
  const asJson = hasFlag(rest, "--json");

  if (subcommand === "add") {
    const traceId = readFlagValue(rest, "--trace-id")?.trim();
    if (!traceId) {
      process.stderr.write("Missing required --trace-id <id> flag.\n");
      process.exitCode = 1;
      return;
    }
    const rawStatus = readFlagValue(rest, "--status")?.trim();
    const status = parseFeedbackStatus(rawStatus);
    if (!status) {
      process.stderr.write(
        `Invalid or missing --status "${rawStatus ?? ""}". Expected approved|overridden|corrected_label.\n`,
      );
      process.exitCode = 1;
      return;
    }

    const rawCorrectedLabel = readFlagValue(rest, "--corrected-label");
    const correctedLabel =
      rawCorrectedLabel !== undefined ? parseCorrectedLabel(rawCorrectedLabel) : undefined;
    const notes = readFlagValue(rest, "--notes");

    try {
      const result = await recordTraceFeedback({
        traceId,
        status,
        ...(correctedLabel !== undefined ? { correctedLabel } : {}),
        ...(notes !== undefined ? { notes } : {}),
        feedbackFilePath,
        ...(traceFilePath ? { traceFilePath } : {}),
      });
      if (asJson) {
        process.stdout.write(JSON.stringify({ ok: true, ...result }, null, 2) + "\n");
      } else {
        process.stdout.write(
          `Recorded ${result.record.status} feedback for ${result.record.trace_id} -> ${result.feedbackFilePath}\n`,
        );
      }
    } catch (error) {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    }
    return;
  }

  if (subcommand === "summary") {
    const { summary } = await readFeedbackSummary({
      feedbackFilePath,
      ...(traceFilePath ? { traceFilePath } : {}),
    });
    if (asJson) {
      process.stdout.write(JSON.stringify(summary, null, 2) + "\n");
    } else {
      process.stdout.write(
        [
          `Feedback file: ${summary.file}`,
          `  Total:           ${String(summary.total)}`,
          `  Approved:        ${String(summary.approved)}`,
          `  Overridden:      ${String(summary.overridden)}`,
          `  Corrected label: ${String(summary.correctedLabel)}`,
        ].join("\n") + "\n",
      );
    }
    return;
  }

  printFeedbackUsage();
  process.exitCode = 1;
}
