// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off globalConsole:off cryptoRandomUUID:off globalRandom:off -- Zero-Effect pure Node/TS module.
import * as NodeCrypto from "node:crypto";
import {
  DECISION_TRACE_SCHEMA_VERSION,
  type DecisionTraceRecord,
} from "@tucana/jev-core";

import { resolveDefaultTracePath } from "../budget.ts";
import { appendChainedDecisionTraceJsonl } from "../traceLedger.ts";
import { estimateTextTokens, sha256Hex } from "./promptCache.ts";

export interface CompactionTurnEntry {
  readonly turnIndex?: number;
  readonly role?: string;
  readonly content: string;
  readonly tokensEstimate?: number;
  readonly modifiedFiles?: ReadonlyArray<string>;
  readonly verifierErrors?: ReadonlyArray<string>;
  readonly diff?: string;
}

export interface DiffCompactionInput {
  readonly staticPrefix?: string;
  readonly semiStaticBlock?: string;
  readonly turns?: ReadonlyArray<CompactionTurnEntry | string>;
  readonly gitDiff?: string;
  readonly modifiedFiles?: ReadonlyArray<string>;
  readonly verifierErrors?: ReadonlyArray<string>;
  readonly maxContextTokens: number;
  readonly keepRecentTurns?: number;
  readonly maxDiffHunks?: number;
  readonly maxDiffLines?: number;
  readonly maxDiffChars?: number;
  readonly maxErrorCount?: number;
  readonly threadId?: string;
  readonly model?: string;
  readonly traceFilePath?: string;
  readonly skipTraceWrite?: boolean;
}

export interface BoundedDiffHunksResult {
  readonly text: string;
  readonly hunksIncluded: number;
  readonly hunksTotal: number;
  readonly filesDetected: ReadonlyArray<string>;
  readonly truncated: boolean;
}

export interface DiffCompactionResult {
  readonly triggered: boolean;
  readonly beforeTokensEstimate: number;
  readonly afterTokensEstimate: number;
  readonly savedTokensEstimate: number;
  readonly compressionRatio: number;
  readonly compactedContext: string;
  readonly staticPrefix: string;
  readonly staticPrefixHash: string;
  readonly staticPrefixPreserved: boolean;
  readonly semiStaticBlock: string;
  readonly keptRecentTurns: ReadonlyArray<CompactionTurnEntry>;
  readonly compactedTurnsCount: number;
  readonly keptRecentTurnsCount: number;
  readonly modifiedFiles: ReadonlyArray<string>;
  readonly deduplicatedErrors: ReadonlyArray<string>;
  readonly boundedDiffHunks: string;
  readonly diffHunksIncluded: number;
  readonly diffHunksTotal: number;
  readonly traceId?: string;
}

const DEFAULT_KEEP_RECENT_TURNS = 2;
const DEFAULT_MAX_DIFF_HUNKS = 12;
const DEFAULT_MAX_DIFF_LINES = 120;
const DEFAULT_MAX_DIFF_CHARS = 3600;
const DEFAULT_MAX_ERROR_COUNT = 10;

interface ParsedHunk {
  readonly header: string;
  readonly filePath: string | null;
  readonly lines: ReadonlyArray<string>;
}

function normalizeTurnEntry(entry: CompactionTurnEntry | string, idx: number): CompactionTurnEntry {
  if (typeof entry === "string") {
    return {
      turnIndex: idx + 1,
      content: entry,
    };
  }
  return entry.turnIndex !== undefined ? entry : { ...entry, turnIndex: idx + 1 };
}

function renderTurnForPrompt(turn: CompactionTurnEntry): string {
  const parts: string[] = [];
  const header = turn.role ? `[Turn ${turn.turnIndex ?? "?"} (${turn.role})]` : `[Turn ${turn.turnIndex ?? "?"}]`;
  parts.push(`${header}\n${turn.content}`);
  if (turn.diff && turn.diff.trim().length > 0 && !turn.content.includes(turn.diff.trim())) {
    parts.push(turn.diff.trim());
  }
  if (turn.verifierErrors && turn.verifierErrors.length > 0) {
    const missingFromContent = turn.verifierErrors.filter(
      (err) => err.trim().length > 0 && !turn.content.includes(err.trim()),
    );
    if (missingFromContent.length > 0) {
      parts.push(`Verifier errors:\n${missingFromContent.join("\n")}`);
    }
  }
  return parts.join("\n");
}

function normalizeFilePath(raw: string): string {
  return raw.trim().replace(/^(?:a|b)\//u, "").replace(/^\.\//u, "");
}

function parseDiffHunks(rawDiff: string): {
  readonly hunks: ReadonlyArray<ParsedHunk>;
  readonly files: ReadonlyArray<string>;
} {
  if (rawDiff.trim().length === 0) {
    return { hunks: [], files: [] };
  }

  const lines = rawDiff.split(/\r?\n/u);
  const files = new Set<string>();
  const hunks: ParsedHunk[] = [];

  let currentFile: string | null = null;
  let currentFileHeader: string[] = [];
  let activeHunkHeader: string | null = null;
  let activeHunkLines: string[] = [];

  const flushHunk = (): void => {
    if (activeHunkHeader !== null) {
      hunks.push({
        header: currentFileHeader.join("\n"),
        filePath: currentFile,
        lines: [activeHunkHeader, ...activeHunkLines],
      });
      activeHunkHeader = null;
      activeHunkLines = [];
    }
  };

  for (const line of lines) {
    const gitMatch = /^diff --git a\/(.+?) b\/(.+)$/u.exec(line);
    if (gitMatch) {
      flushHunk();
      const target = gitMatch[2] ? normalizeFilePath(gitMatch[2]) : null;
      currentFile = target;
      if (target) files.add(target);
      currentFileHeader = [line];
      continue;
    }

    const plusMatch = /^\+\+\+\s+(?:b\/)?(.+)$/u.exec(line);
    if (plusMatch?.[1]) {
      const candidate = plusMatch[1].trim();
      if (candidate !== "/dev/null") {
        currentFile = normalizeFilePath(candidate);
        files.add(currentFile);
      }
      if (activeHunkHeader === null) {
        currentFileHeader.push(line);
      }
      continue;
    }

    if (line.startsWith("--- ") && activeHunkHeader === null) {
      currentFileHeader.push(line);
      continue;
    }

    if (line.startsWith("@@")) {
      flushHunk();
      activeHunkHeader = line;
      activeHunkLines = [];
      continue;
    }

    if (activeHunkHeader !== null) {
      activeHunkLines.push(line);
    }
  }

  flushHunk();

  if (hunks.length === 0 && rawDiff.trim().length > 0) {
    const nonEmptyLines = lines.filter((l) => l.length > 0);
    hunks.push({
      header: "",
      filePath: currentFile,
      lines: nonEmptyLines,
    });
  }

  return {
    hunks,
    files: Array.from(files),
  };
}

export function extractBoundedDiffHunks(
  rawDiff: string,
  options?: {
    readonly maxHunks?: number;
    readonly maxLines?: number;
    readonly maxChars?: number;
  },
): BoundedDiffHunksResult {
  const maxHunks = Math.max(1, options?.maxHunks ?? DEFAULT_MAX_DIFF_HUNKS);
  const maxLines = Math.max(4, options?.maxLines ?? DEFAULT_MAX_DIFF_LINES);
  const maxChars = Math.max(120, options?.maxChars ?? DEFAULT_MAX_DIFF_CHARS);

  const parsed = parseDiffHunks(rawDiff);
  if (parsed.hunks.length === 0) {
    return {
      text: "",
      hunksIncluded: 0,
      hunksTotal: 0,
      filesDetected: parsed.files,
      truncated: false,
    };
  }

  const chunks: string[] = [];
  let usedLines = 0;
  let usedChars = 0;
  let includedCount = 0;
  let lastHeaderPrinted = "";

  for (const hunk of parsed.hunks) {
    if (includedCount >= maxHunks || usedLines >= maxLines || usedChars >= maxChars) {
      break;
    }

    const headerToPrint =
      hunk.header.length > 0 && hunk.header !== lastHeaderPrinted ? `${hunk.header}\n` : "";
    const remainingLines = maxLines - usedLines;
    const slicedHunkLines = hunk.lines.slice(0, remainingLines);
    const body = `${headerToPrint}${slicedHunkLines.join("\n")}`;

    if (usedChars + body.length > maxChars) {
      const remainingChars = maxChars - usedChars;
      if (remainingChars < 60 && includedCount > 0) {
        break;
      }
      const clipped = body.slice(0, Math.max(40, remainingChars - 24)).trimEnd();
      chunks.push(`${clipped}\n... [diff truncated]`);
      includedCount += 1;
      usedChars = maxChars;
      break;
    }

    chunks.push(body);
    lastHeaderPrinted = hunk.header;
    usedLines += slicedHunkLines.length + (headerToPrint.length > 0 ? 1 : 0);
    usedChars += body.length + 1;
    includedCount += 1;
  }

  const omitted = parsed.hunks.length - includedCount;
  const truncated = omitted > 0 || usedChars >= maxChars;
  if (omitted > 0) {
    chunks.push(`[... ${omitted} additional diff hunk(s) omitted]`);
  }

  return {
    text: chunks.join("\n"),
    hunksIncluded: includedCount,
    hunksTotal: parsed.hunks.length,
    filesDetected: parsed.files,
    truncated,
  };
}

function normalizeErrorSignature(raw: string): string {
  return raw
    .trim()
    .replace(/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})\b/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
}

export function deduplicateVerifierErrors(
  errors: ReadonlyArray<string>,
  maxCount = DEFAULT_MAX_ERROR_COUNT,
): ReadonlyArray<string> {
  const counts = new Map<string, { readonly display: string; count: number }>();

  for (const raw of errors) {
    const trimmed = raw.trim();
    if (trimmed.length === 0) continue;
    const key = normalizeErrorSignature(trimmed);
    if (key.length === 0) continue;
    const existing = counts.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      counts.set(key, { display: trimmed.slice(0, 320), count: 1 });
    }
  }

  const out: string[] = [];
  for (const entry of counts.values()) {
    if (out.length >= maxCount) break;
    out.push(entry.count > 1 ? `${entry.display} (x${entry.count})` : entry.display);
  }
  return out;
}

function buildContextString(
  staticPrefix: string,
  semiStaticBlock: string,
  middleSections: ReadonlyArray<string>,
  trailingTurns: ReadonlyArray<CompactionTurnEntry>,
): string {
  const parts: string[] = [];
  if (staticPrefix.length > 0) {
    parts.push(staticPrefix);
  }
  if (semiStaticBlock.length > 0) {
    parts.push(semiStaticBlock);
  }
  for (const sec of middleSections) {
    if (sec.trim().length > 0) {
      parts.push(sec.trim());
    }
  }
  for (const turn of trailingTurns) {
    parts.push(renderTurnForPrompt(turn));
  }
  return parts.join("\n\n");
}

function round4(value: number): number {
  return Number(value.toFixed(4));
}

export function compactDiffContextSync(input: DiffCompactionInput): DiffCompactionResult {
  // Keep staticPrefix & semiStaticBlock byte-for-byte untouched so prompt cache prefixes never break.
  const staticPrefix = input.staticPrefix ?? "";
  const semiStaticBlock = input.semiStaticBlock ?? "";
  const staticPrefixHash = sha256Hex(staticPrefix);

  const turns = (input.turns ?? []).map(normalizeTurnEntry);
  const keepRecentTurns = Math.max(0, Math.floor(input.keepRecentTurns ?? DEFAULT_KEEP_RECENT_TURNS));
  const maxContextTokens = Math.max(1, Math.floor(input.maxContextTokens));

  const splitIndex = Math.max(0, turns.length - keepRecentTurns);
  const olderTurns = turns.slice(0, splitIndex);
  const recentTurns = turns.slice(splitIndex);

  const rawTurnsTokens = turns.reduce(
    (sum, turn) => sum + (turn.tokensEstimate ?? estimateTextTokens(renderTurnForPrompt(turn))),
    0,
  );
  const rawPrefixTokens = estimateTextTokens(staticPrefix) + estimateTextTokens(semiStaticBlock);
  const rawGitDiff = input.gitDiff ?? "";
  const rawDiffTokens = estimateTextTokens(rawGitDiff);

  const baseTokens = rawPrefixTokens + rawTurnsTokens;
  const shouldIncludeGitDiffInBefore =
    rawDiffTokens > 0 &&
    (turns.length <= keepRecentTurns ||
      (baseTokens <= maxContextTokens && baseTokens + rawDiffTokens > maxContextTokens));

  const beforeTokensEstimate = shouldIncludeGitDiffInBefore ? baseTokens + rawDiffTokens : baseTokens;
  const uncompactedContext = buildContextString(
    staticPrefix,
    semiStaticBlock,
    shouldIncludeGitDiffInBefore && rawGitDiff.trim().length > 0 ? [rawGitDiff] : [],
    turns,
  );

  const buildPassthroughResult = (): DiffCompactionResult => ({
    triggered: false,
    beforeTokensEstimate,
    afterTokensEstimate: beforeTokensEstimate,
    savedTokensEstimate: 0,
    compressionRatio: 1,
    compactedContext: uncompactedContext,
    staticPrefix,
    staticPrefixHash,
    staticPrefixPreserved: true,
    semiStaticBlock,
    keptRecentTurns: turns,
    compactedTurnsCount: 0,
    keptRecentTurnsCount: turns.length,
    modifiedFiles: Array.from(new Set(input.modifiedFiles ?? [])),
    deduplicatedErrors: deduplicateVerifierErrors(input.verifierErrors ?? [], input.maxErrorCount),
    boundedDiffHunks: rawGitDiff,
    diffHunksIncluded: 0,
    diffHunksTotal: 0,
  });

  if (beforeTokensEstimate <= maxContextTokens || (olderTurns.length === 0 && rawDiffTokens === 0)) {
    return buildPassthroughResult();
  }

  // Merge diffs, modified files, and verifier errors from older turns + top-level inputs.
  const collectedDiffs: string[] = [];
  if (rawGitDiff.trim().length > 0) {
    collectedDiffs.push(rawGitDiff.trim());
  }
  for (const turn of olderTurns) {
    if (turn.diff && turn.diff.trim().length > 0) {
      collectedDiffs.push(turn.diff.trim());
    }
  }
  const combinedDiffText = collectedDiffs.join("\n");

  const recentTokensEstimate = recentTurns.reduce(
    (sum, turn) => sum + (turn.tokensEstimate ?? estimateTextTokens(renderTurnForPrompt(turn))),
    0,
  );
  const fixedTokens = rawPrefixTokens + recentTokensEstimate;
  const remainingCharBudget = Math.max(
    180,
    Math.min(
      input.maxDiffChars ?? DEFAULT_MAX_DIFF_CHARS,
      (maxContextTokens - fixedTokens) * 3,
    ),
  );

  const boundedDiff = extractBoundedDiffHunks(combinedDiffText, {
    ...(input.maxDiffHunks !== undefined ? { maxHunks: input.maxDiffHunks } : {}),
    ...(input.maxDiffLines !== undefined ? { maxLines: input.maxDiffLines } : {}),
    maxChars: remainingCharBudget,
  });

  const filesSet = new Set<string>();
  for (const file of input.modifiedFiles ?? []) {
    const clean = file.trim();
    if (clean.length > 0) filesSet.add(clean);
  }
  for (const turn of olderTurns) {
    for (const file of turn.modifiedFiles ?? []) {
      const clean = file.trim();
      if (clean.length > 0) filesSet.add(clean);
    }
  }
  for (const file of boundedDiff.filesDetected) {
    if (file.length > 0) filesSet.add(file);
  }
  const modifiedFiles = Array.from(filesSet);

  const rawErrors: string[] = [...(input.verifierErrors ?? [])];
  for (const turn of olderTurns) {
    for (const err of turn.verifierErrors ?? []) {
      rawErrors.push(err);
    }
  }
  const deduplicatedErrors = deduplicateVerifierErrors(
    rawErrors,
    input.maxErrorCount ?? DEFAULT_MAX_ERROR_COUNT,
  );

  const summaryLines: string[] = [
    `[Compacted History Summary (${olderTurns.length} older turn(s) compacted, ${recentTurns.length} recent turn(s) kept verbatim)]`,
  ];
  if (modifiedFiles.length > 0) {
    summaryLines.push(`Modified files (${modifiedFiles.length}): ${modifiedFiles.join(", ")}`);
  } else {
    summaryLines.push("Modified files: none");
  }
  if (deduplicatedErrors.length > 0) {
    summaryLines.push(
      `Deduplicated verifier errors (${deduplicatedErrors.length}):\n${deduplicatedErrors.map((e) => `- ${e}`).join("\n")}`,
    );
  }
  if (boundedDiff.text.length > 0) {
    summaryLines.push(`Bounded git diff hunks (${boundedDiff.hunksIncluded}/${boundedDiff.hunksTotal}):\n${boundedDiff.text}`);
  }

  const compactedContext = buildContextString(
    staticPrefix,
    semiStaticBlock,
    [summaryLines.join("\n")],
    recentTurns,
  );

  // Measure compacted tokens consistently with beforeTokensEstimate (prefix + summary + recent turns).
  const summaryTokens = estimateTextTokens(summaryLines.join("\n"));
  const afterTokensEstimate = rawPrefixTokens + summaryTokens + recentTokensEstimate;
  if (afterTokensEstimate >= beforeTokensEstimate) {
    return buildPassthroughResult();
  }
  const savedTokensEstimate = Math.max(0, beforeTokensEstimate - afterTokensEstimate);
  const compressionRatio =
    beforeTokensEstimate > 0 ? round4(afterTokensEstimate / beforeTokensEstimate) : 1;

  return {
    triggered: true,
    beforeTokensEstimate,
    afterTokensEstimate,
    savedTokensEstimate,
    compressionRatio,
    compactedContext,
    staticPrefix,
    staticPrefixHash,
    staticPrefixPreserved: sha256Hex(staticPrefix) === staticPrefixHash,
    semiStaticBlock,
    keptRecentTurns: recentTurns,
    compactedTurnsCount: olderTurns.length,
    keptRecentTurnsCount: recentTurns.length,
    modifiedFiles,
    deduplicatedErrors,
    boundedDiffHunks: boundedDiff.text,
    diffHunksIncluded: boundedDiff.hunksIncluded,
    diffHunksTotal: boundedDiff.hunksTotal,
  };
}

export function buildDiffCompactionTrace(
  result: DiffCompactionResult,
  options?: {
    readonly model?: string;
    readonly threadId?: string;
    readonly latencyMs?: number;
    readonly maxContextTokens?: number;
  },
): DecisionTraceRecord {
  const savingsRatio =
    result.beforeTokensEstimate > 0
      ? round4(Math.min(1, Math.max(0, result.savedTokensEstimate / result.beforeTokensEstimate)))
      : 0;
  const retainedRatio = round4(Math.min(1, Math.max(0, 1 - savingsRatio)));

  return {
    schema_version: DECISION_TRACE_SCHEMA_VERSION,
    trace_id: `tucana-compact-${NodeCrypto.randomUUID()}`,
    timestamp: new Date().toISOString(),
    source: "tucana-code",
    model: options?.model ?? "system0-diff-compactor",
    model_mode: "local",
    latency_ms: options?.latencyMs ?? 0,
    cost_usd: 0,
    primitive: "score",
    schema_name: "diff_compaction",
    input_state: {
      before_tokens_estimate: result.beforeTokensEstimate,
      ...(options?.maxContextTokens !== undefined
        ? { max_context_tokens: options.maxContextTokens }
        : {}),
      compacted_turns_count: result.compactedTurnsCount,
      kept_recent_turns_count: result.keptRecentTurnsCount,
      modified_files_count: result.modifiedFiles.length,
      deduplicated_errors_count: result.deduplicatedErrors.length,
      static_prefix_hash: result.staticPrefixHash,
    },
    prediction: {
      value: savingsRatio,
      probabilities: {
        savings_ratio: savingsRatio,
        retained_ratio: retainedRatio,
      },
      confidence: 1,
    },
    human_feedback: null,
    metadata: {
      ...(options?.threadId ? { thread_id: options.threadId } : {}),
      triggered: result.triggered,
      before_tokens_estimate: result.beforeTokensEstimate,
      after_tokens_estimate: result.afterTokensEstimate,
      saved_tokens_estimate: result.savedTokensEstimate,
      compression_ratio: result.compressionRatio,
      static_prefix_preserved: result.staticPrefixPreserved,
      tags: [
        "efficiency",
        "diff_compaction",
        result.triggered ? "triggered" : "below_threshold",
        ...(result.staticPrefixPreserved ? ["prefix_preserved"] : ["prefix_broken"]),
      ],
    },
  };
}

/**
 * Compacts conversation history once estimated context tokens exceed `maxContextTokens`,
 * keeping `staticPrefix` untouched and preserving the last `keepRecentTurns` turns verbatim
 * while replacing older turns with bounded git diff hunks, modified files, and deduplicated errors.
 */
export async function compactDiffContext(
  input: DiffCompactionInput,
): Promise<DiffCompactionResult> {
  const start = performance.now();
  const result = compactDiffContextSync(input);

  if (!input.skipTraceWrite && input.traceFilePath !== undefined) {
    const resolvedPath =
      input.traceFilePath.trim().length > 0 ? input.traceFilePath : resolveDefaultTracePath();
    const trace = buildDiffCompactionTrace(result, {
      ...(input.model ? { model: input.model } : {}),
      ...(input.threadId ? { threadId: input.threadId } : {}),
      maxContextTokens: input.maxContextTokens,
      latencyMs: Number((performance.now() - start).toFixed(3)),
    });
    await appendChainedDecisionTraceJsonl(resolvedPath, trace);
    return { ...result, traceId: trace.trace_id };
  }

  return result;
}
