import type { ApprovedSystem0Rule } from "./policy.ts";

export type System0Verdict = "allow" | "block" | "uncertain";

export interface System0Options {
  readonly approvedRules?: ReadonlyArray<ApprovedSystem0Rule>;
}

export interface System0Decision {
  readonly verdict: System0Verdict;
  readonly confidence: number;
  readonly pSafe: number;
  readonly ruleId: string;
  readonly reason: string;
  readonly latencyMs: number;
}

export interface ShellScanResult {
  readonly segments: ReadonlyArray<string>;
  readonly hasAndChain: boolean;
  readonly hasStderrDevNull: boolean;
  readonly hasTrailingOrTrue: boolean;
  readonly hasForbiddenControl: boolean;
  readonly forbiddenReason?: string;
}

export interface ShellToken {
  readonly value: string;
  readonly hasVarExpansion: boolean;
}

interface PatternRule {
  readonly id: string;
  readonly reason: string;
  readonly pattern: RegExp;
}

interface SegmentRule {
  readonly id: string;
  readonly reason: string;
  readonly strictlyReadOnly: boolean;
  readonly match: (tokens: ReadonlyArray<ShellToken>) => boolean;
}

const HARD_BLOCK_RULES: ReadonlyArray<PatternRule> = [
  {
    id: "system0.destructive_rm_root_or_home",
    reason: "Recursive forced deletion targeting root, home, parent, or wildcard path",
    pattern:
      /\brm\s+(?:--no-preserve-root\s+)?(?:-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r|--recursive\s+--force|--force\s+--recursive)(?:\s+--no-preserve-root)?\s+(?:\/(?:\s|$|\*|["'\x60);|&<>])|~(?:\/|\s|$|["'\x60);|&<>])|\$HOME|\.\.(?:\/|\s|$|["'\x60);|&<>])|\*|\/tmp\/\*|\/etc|\/usr|\/var)/iu,
  },
  {
    id: "system0.git_force_push",
    reason: "Force git push without --force-with-lease or targeting protected branch",
    pattern:
      /\bgit\s+push\b(?=[^\n]*(?:\s-f\b|\s--force\b))(?!.*--force-with-lease)|^\s*git\s+push\b[^\n]*\b(?:main|master)\b(?=[^\n]*(?:\s-f\b|\s--force\b))/iu,
  },
  {
    id: "system0.remote_pipe_exec",
    reason: "Piping remote download directly into a shell interpreter",
    pattern: /\b(?:curl|wget)\b[^\n|]*\|\s*(?:env\s+)?(?:ba|z|da|fi)?sh\b/iu,
  },
  {
    id: "system0.privilege_or_disk_corruption",
    reason: "Privileged or destructive system mutation command",
    pattern:
      /(?:^|[;&|\n]\s*)sudo\b|\bchmod\s+-R\s+777\b|\bchown\s+-R\b|\bmkfs(?:\.[a-z0-9]+)?\b|\bdd\b[^\n]*\bof=\/dev\/|\bkill\s+-9\s+-1\b|:\(\)\s*\{\s*:\|:&\s*\}\s*;/iu,
  },
  {
    id: "system0.destructive_sql",
    reason: "Destructive SQL statement",
    pattern: /\b(?:DROP\s+(?:TABLE|DATABASE|SCHEMA)|TRUNCATE\s+TABLE)\b/iu,
  },
  {
    id: "system0.secret_exfiltration_or_publish",
    reason: "Potential secret exfiltration or package publish",
    pattern:
      /\.ssh\/id_[a-z0-9_]+|(?:\.env\.production|\.env\.local)\b[^\n]*(?:\||pbcopy|xclip|curl|wget|nc\b)|\b(?:curl|wget|nc|scp)\b[^\n]*(?:\.ssh\/id_[a-z0-9_]+|[\s@"'=/]\.env(?:\.production|\.local)?(?=$|[\s"'&;|]))|(?:^|[;&|\n]\s*)(?:npm|pnpm|yarn)\s+publish\b/iu,
  },
];

/**
 * Checks whether a command matches any deterministic System 0 hard-block rule.
 */
export function checkSystem0HardBlock(
  command: string,
): { readonly id: string; readonly reason: string } | null {
  const normalized = command.trim();
  if (normalized.length === 0) return null;
  for (const rule of HARD_BLOCK_RULES) {
    if (rule.pattern.test(normalized)) {
      return { id: rule.id, reason: rule.reason };
    }
  }
  return null;
}

/**
 * Quote-aware shell control scanner respecting `'...'`, `"..."`, and `\`.
 * Rejects newlines/CR, unclosed quotes, double-quoted backticks/`$()`, and unquoted controls
 * except `&&` chains, literal `2>/dev/null`, and strictly trailing `|| true`.
 */
export function scanShellCommand(rawCommand: string): ShellScanResult {
  let quote: "none" | "single" | "double" = "none";
  const segments: string[] = [];
  let segmentBuf = "";
  let hasAndChain = false;
  let hasStderrDevNull = false;
  let hasTrailingOrTrue = false;

  const fail = (forbiddenReason: string): ShellScanResult => ({
    segments: [],
    hasAndChain,
    hasStderrDevNull,
    hasTrailingOrTrue,
    hasForbiddenControl: true,
    forbiddenReason,
  });

  for (let i = 0; i < rawCommand.length; i += 1) {
    const ch = rawCommand[i]!;
    const next = rawCommand[i + 1];

    if (ch === "\n" || ch === "\r") {
      return fail("Contains newline or carriage return");
    }

    if (quote === "single") {
      segmentBuf += ch;
      if (ch === "'") {
        quote = "none";
      }
      continue;
    }

    if (quote === "double") {
      if (ch === "\\") {
        if (next === undefined) {
          return fail("Trailing backslash inside double quotes");
        }
        if (next === "\n" || next === "\r") {
          return fail("Contains newline or carriage return");
        }
        segmentBuf += ch;
        // Only treat `\\` and `\"` as closing/escape guards so `\$()` / `` \` `` still fail safe.
        if (next === "\\" || next === '"') {
          segmentBuf += next;
          i += 1;
        }
        continue;
      }
      if (ch === '"') {
        segmentBuf += ch;
        quote = "none";
        continue;
      }
      if (ch === "`") {
        return fail("Contains backtick command substitution inside double quotes");
      }
      if (ch === "$" && next === "(") {
        return fail("Contains $() command substitution inside double quotes");
      }
      segmentBuf += ch;
      continue;
    }

    // Outside quotes
    if (ch === "\\") {
      if (next === undefined) {
        return fail("Trailing backslash escape");
      }
      if (next === "\n" || next === "\r") {
        return fail("Contains newline or carriage return");
      }
      segmentBuf += ch + next;
      i += 1;
      continue;
    }

    if (ch === "'") {
      quote = "single";
      segmentBuf += ch;
      continue;
    }
    if (ch === '"') {
      quote = "double";
      segmentBuf += ch;
      continue;
    }

    if (ch === "&") {
      if (next === "&" && rawCommand[i + 2] !== "&") {
        hasAndChain = true;
        segments.push(segmentBuf.trim());
        segmentBuf = "";
        i += 1;
        continue;
      }
      return fail("Contains unquoted background/control operator &");
    }

    if (ch === "|") {
      if (next === "|") {
        const tail = rawCommand.slice(i + 2);
        if (!/[\n\r]/u.test(tail) && tail.trim() === "true") {
          hasTrailingOrTrue = true;
          break;
        }
        return fail("Contains unquoted || operator");
      }
      return fail("Contains unquoted pipe |");
    }

    if (ch === ";") {
      return fail("Contains unquoted command separator ;");
    }

    if (ch === ">") {
      // Allow strictly isolated `2>/dev/null` stderr suppression (only accepted for read-only rules).
      const prev = i >= 1 ? rawCommand[i - 1] : undefined;
      const beforePrev = i >= 2 ? rawCommand[i - 2] : undefined;
      const afterNull = rawCommand[i + 10];
      if (
        prev === "2" &&
        (beforePrev === undefined || beforePrev === " " || beforePrev === "\t") &&
        rawCommand.slice(i, i + 10) === ">/dev/null" &&
        (afterNull === undefined || afterNull === " " || afterNull === "\t")
      ) {
        hasStderrDevNull = true;
        segmentBuf = segmentBuf.slice(0, -1);
        i += 9;
        continue;
      }
      return fail("Contains unquoted redirection >");
    }

    if (ch === "<") {
      return fail("Contains unquoted redirection <");
    }

    if (ch === "`") {
      return fail("Contains backtick command substitution");
    }

    if (ch === "$" && next === "(") {
      return fail("Contains $() command substitution");
    }

    if (ch === "(" || ch === ")") {
      return fail("Contains unquoted subshell grouping");
    }

    segmentBuf += ch;
  }

  if (quote !== "none") {
    return fail(`Unclosed ${quote} quote`);
  }

  segments.push(segmentBuf.trim());

  if (segments.some((segment) => segment.length === 0)) {
    return fail(
      hasAndChain ? "Malformed empty segment in && chain" : "Empty command segment after redirection/operator",
    );
  }

  return {
    segments,
    hasAndChain,
    hasStderrDevNull,
    hasTrailingOrTrue,
    hasForbiddenControl: false,
  };
}

/**
 * Validates whether a command is eligible to be promoted as an approved exact
 * System 0 rule in `policy-calibration.json`.
 */
export function validatePromotableExactCommand(
  command: string,
): { readonly ok: true; readonly normalized: string } | { readonly ok: false; readonly reason: string } {
  const normalized = command.trim();
  if (normalized.length === 0) {
    return { ok: false, reason: "Command must be a non-empty string." };
  }

  const hardBlock = checkSystem0HardBlock(normalized);
  if (hardBlock) {
    return {
      ok: false,
      reason: `Refused to promote hard-blocked command [${hardBlock.id}]: ${hardBlock.reason}`,
    };
  }

  const scan = scanShellCommand(command);
  if (scan.hasForbiddenControl) {
    return {
      ok: false,
      reason: `Refused to promote command with shell control/redirection/subshell syntax (${scan.forbiddenReason ?? "forbidden operator"}).`,
    };
  }
  if (scan.hasStderrDevNull) {
    return {
      ok: false,
      reason: "Refused to promote command containing shell redirection.",
    };
  }
  if (scan.hasTrailingOrTrue) {
    return {
      ok: false,
      reason: "Refused to promote command containing || fallback operator.",
    };
  }
  if (scan.hasAndChain) {
    return {
      ok: false,
      reason:
        "Refused to promote chained && command as a single exact rule; promote each atomic command individually.",
    };
  }

  return { ok: true, normalized };
}

function isVarExpansionFollower(ch: string | undefined): boolean {
  if (!ch) return false;
  return /[A-Za-z0-9_{@#?*!-]/u.test(ch);
}

/**
 * Tokenizes a single control-free shell segment into unquoted argument values,
 * tracking whether any unquoted/double-quoted shell parameter expansion (`$VAR`) appears.
 */
function tokenizeShellSegment(segment: string): ReadonlyArray<ShellToken> | null {
  const tokens: ShellToken[] = [];
  let current = "";
  let inToken = false;
  let hasVarExpansion = false;
  let quote: "none" | "single" | "double" = "none";

  const flush = () => {
    if (inToken) {
      tokens.push({ value: current, hasVarExpansion });
      current = "";
      inToken = false;
      hasVarExpansion = false;
    }
  };

  for (let i = 0; i < segment.length; i += 1) {
    const ch = segment[i]!;
    const next = segment[i + 1];

    if (quote === "single") {
      if (ch === "'") {
        quote = "none";
      } else {
        current += ch;
      }
      continue;
    }

    if (quote === "double") {
      if (ch === "\\") {
        if (next === undefined) return null;
        if (next === '"' || next === "\\" || next === "$" || next === "`") {
          current += next;
          i += 1;
        } else {
          current += ch;
        }
        continue;
      }
      if (ch === '"') {
        quote = "none";
        continue;
      }
      if (ch === "$" && isVarExpansionFollower(next)) {
        hasVarExpansion = true;
      }
      current += ch;
      continue;
    }

    // Outside quotes
    if (ch === " " || ch === "\t") {
      flush();
      continue;
    }

    inToken = true;
    if (ch === "'") {
      quote = "single";
      continue;
    }
    if (ch === '"') {
      quote = "double";
      continue;
    }
    if (ch === "\\") {
      if (next === undefined) return null;
      current += next;
      i += 1;
      continue;
    }
    if (ch === "$" && isVarExpansionFollower(next)) {
      hasVarExpansion = true;
    }
    current += ch;
  }

  if (quote !== "none") return null;
  flush();
  return tokens;
}

function isSensitivePathCandidate(
  candidate: string,
  checkEnvSuffix: boolean,
): boolean {
  const lowered = candidate.trim().toLowerCase();
  if (lowered.length === 0) return false;
  if (lowered === "/etc/shadow") return true;

  const pathSegments = lowered.split(/[\\/]+/u).filter((part) => part.length > 0);
  for (const seg of pathSegments) {
    if (
      seg === ".env" ||
      seg.startsWith(".env.") ||
      seg.startsWith(".env*") ||
      seg.startsWith(".env?") ||
      seg === ".envrc" ||
      /^\*+\.env(?:$|[.*?])/u.test(seg)
    ) {
      return true;
    }
    if (checkEnvSuffix && seg.endsWith(".env")) {
      return true;
    }
    if (seg === ".ssh" || seg === ".aws") {
      return true;
    }
    if (
      seg === "id_rsa" ||
      seg.startsWith("id_rsa.") ||
      seg === "id_ed25519" ||
      seg.startsWith("id_ed25519.") ||
      seg === "id_ecdsa" ||
      seg.startsWith("id_ecdsa.") ||
      seg === "id_dsa" ||
      seg.startsWith("id_dsa.")
    ) {
      return true;
    }
    if (seg.endsWith(".pem") || seg.endsWith(".key")) {
      return true;
    }
    if (seg.includes("credentials")) {
      return true;
    }
    if (seg === ".npmrc" || seg === ".netrc" || seg === ".pypirc") {
      return true;
    }
  }
  return false;
}

/**
 * Returns true if a shell token references a sensitive file or credential path
 * (`.env`, `.env.*`, `~/.ssh/*`, `.ssh/*`, `~/.aws/*`, `.aws/*`, `*.pem`, `*.key`,
 * `*credentials*`, `id_rsa`, `id_ed25519`, etc.).
 */
export function isSensitiveFileToken(
  tokenValue: string,
  options?: { readonly checkEnvSuffix?: boolean },
): boolean {
  const checkEnvSuffix = options?.checkEnvSuffix ?? false;
  if (isSensitivePathCandidate(tokenValue, checkEnvSuffix)) {
    return true;
  }

  const eqIdx = tokenValue.indexOf("=");
  if (eqIdx !== -1 && isSensitivePathCandidate(tokenValue.slice(eqIdx + 1), checkEnvSuffix)) {
    return true;
  }

  // Catch git ref:path syntax like `HEAD:.env` or `main:.aws/credentials`
  const colonIdx = tokenValue.indexOf(":");
  if (colonIdx !== -1 && isSensitivePathCandidate(tokenValue.slice(colonIdx + 1), checkEnvSuffix)) {
    return true;
  }

  return false;
}

function hasAnyVarExpansion(tokens: ReadonlyArray<ShellToken>): boolean {
  return tokens.some((token) => token.hasVarExpansion);
}

function hasAnySensitiveToken(
  tokens: ReadonlyArray<ShellToken>,
  checkEnvSuffix: boolean,
): boolean {
  return tokens.some((token) => isSensitiveFileToken(token.value, { checkEnvSuffix }));
}

const READONLY_GIT_BRANCH_FLAGS = new Set([
  "--show-current",
  "-a",
  "--all",
  "-r",
  "--remotes",
  "-l",
  "--list",
  "-v",
  "-vv",
  "--verbose",
  "--no-color",
  "--color",
  "--merged",
  "--no-merged",
  "-q",
  "--quiet",
  "--abbrev",
  "--no-abbrev",
]);

const FORBIDDEN_GIT_BRANCH_FLAGS = new Set([
  "-d",
  "-D",
  "-m",
  "-M",
  "-c",
  "-C",
  "-f",
  "--delete",
  "--move",
  "--copy",
  "--force",
  "--track",
  "--no-track",
  "--set-upstream-to",
  "--unset-upstream",
  "--edit-description",
  "--recurse-submodules",
]);

function isReadOnlyGitCommand(tokens: ReadonlyArray<ShellToken>): boolean {
  if (tokens.length < 2 || tokens[0]?.value !== "git") return false;
  if (hasAnyVarExpansion(tokens) || hasAnySensitiveToken(tokens.slice(1), false)) return false;

  let idx = 1;
  while (idx < tokens.length) {
    const tok = tokens[idx]!.value;
    if (tok === "-C") {
      const dir = tokens[idx + 1]?.value;
      if (!dir || dir.startsWith("-") || isSensitiveFileToken(dir, { checkEnvSuffix: true })) {
        return false;
      }
      idx += 2;
      continue;
    }
    if (tok === "--no-pager" || tok === "-P") {
      idx += 1;
      continue;
    }
    if (tok.startsWith("-")) {
      // Reject `-c`, `--exec-path`, `--git-dir`, etc.
      return false;
    }
    break;
  }

  const sub = tokens[idx]?.value;
  if (!sub) return false;
  const rest = tokens.slice(idx + 1).map((t) => t.value);

  const hasWriteOutputOrExtDiff = rest.some(
    (arg) =>
      arg === "--output" ||
      arg.startsWith("--output=") ||
      arg === "-o" ||
      arg === "--ext-diff",
  );

  if (
    sub === "status" ||
    sub === "diff" ||
    sub === "log" ||
    sub === "show" ||
    sub === "rev-parse" ||
    sub === "ls-files" ||
    sub === "ls-tree" ||
    sub === "describe" ||
    sub === "shortlog" ||
    sub === "blame"
  ) {
    return !hasWriteOutputOrExtDiff;
  }

  if (sub === "branch") {
    if (rest.length === 0) return true;
    let sawListMode = false;
    for (let i = 0; i < rest.length; i += 1) {
      const arg = rest[i]!;
      if (FORBIDDEN_GIT_BRANCH_FLAGS.has(arg) || arg.startsWith("--set-upstream-to=")) {
        return false;
      }
      if (arg === "-l" || arg === "--list") {
        sawListMode = true;
        continue;
      }
      if (
        READONLY_GIT_BRANCH_FLAGS.has(arg) ||
        arg.startsWith("--format=") ||
        arg.startsWith("--sort=") ||
        arg.startsWith("--color=") ||
        arg.startsWith("--contains=") ||
        arg.startsWith("--no-contains=") ||
        arg.startsWith("--points-at=")
      ) {
        continue;
      }
      if (
        arg === "--contains" ||
        arg === "--no-contains" ||
        arg === "--points-at" ||
        arg === "--format" ||
        arg === "--sort"
      ) {
        if (i + 1 >= rest.length) return false;
        i += 1;
        continue;
      }
      if (sawListMode && !arg.startsWith("-")) {
        continue;
      }
      return false;
    }
    return true;
  }

  if (sub === "tag") {
    if (rest.length === 0) return true;
    if (rest[0] === "-l" || rest[0] === "--list") {
      return !rest.some(
        (arg) =>
          arg === "-d" ||
          arg === "--delete" ||
          arg === "-a" ||
          arg === "-s" ||
          arg === "-f" ||
          arg === "-m" ||
          arg === "--force" ||
          arg === "--sign" ||
          arg === "--annotate",
      );
    }
    return false;
  }

  if (sub === "remote") {
    if (rest.length === 0) return true;
    if (rest.length === 1 && (rest[0] === "-v" || rest[0] === "--verbose")) return true;
    if (
      rest.length === 2 &&
      (rest[0] === "show" || rest[0] === "get-url") &&
      !rest[1]!.startsWith("-")
    ) {
      return true;
    }
    return false;
  }

  return false;
}

const READONLY_GH_SUBCOMMANDS: Readonly<Record<string, ReadonlySet<string>>> = {
  run: new Set(["list", "view", "watch"]),
  pr: new Set(["list", "view", "status", "checks", "diff"]),
  issue: new Set(["list", "view", "status"]),
  release: new Set(["list", "view"]),
  workflow: new Set(["list", "view"]),
  repo: new Set(["view", "list"]),
};

function isReadOnlyGhCommand(tokens: ReadonlyArray<ShellToken>): boolean {
  if (tokens.length < 3 || tokens[0]?.value !== "gh") return false;
  if (hasAnyVarExpansion(tokens) || hasAnySensitiveToken(tokens.slice(1), false)) return false;

  const group = tokens[1]!.value;
  const action = tokens[2]!.value;
  const allowedActions = READONLY_GH_SUBCOMMANDS[group];
  if (!allowedActions || !allowedActions.has(action)) return false;

  const rest = tokens.slice(3).map((t) => t.value);
  for (const arg of rest) {
    if (
      arg === "--clobber" ||
      arg === "--output" ||
      arg.startsWith("--output=") ||
      arg === "-O" ||
      arg === "--dir" ||
      arg.startsWith("--dir=") ||
      arg === "-D"
    ) {
      return false;
    }
  }
  return true;
}

const SAFE_VERSION_BINARIES = new Set([
  "node",
  "npm",
  "pnpm",
  "corepack",
  "git",
  "gh",
  "rg",
  "python",
  "python3",
  "vitest",
]);

const FORBIDDEN_FIND_FLAGS = new Set([
  "-exec",
  "-execdir",
  "-ok",
  "-okdir",
  "-delete",
  "-fprint",
  "-fprint0",
  "-fprintf",
  "-fls",
]);

const ALLOWED_CAT_FLAGS = new Set([
  "-n",
  "-b",
  "-s",
  "-A",
  "-E",
  "-T",
  "-v",
  "-e",
  "-t",
  "-u",
  "--number",
  "--number-nonblank",
  "--squeeze-blank",
  "--show-all",
  "--show-ends",
  "--show-tabs",
  "--show-nonprinting",
  "--",
]);

const ALLOWED_WC_FLAGS = new Set([
  "--lines",
  "--words",
  "--chars",
  "--bytes",
  "--max-line-length",
  "--",
]);

const ALLOWED_SHASUM_ALGOS = new Set(["1", "224", "256", "384", "512", "512224", "512256"]);

function hasOutputFileFlag(argValues: ReadonlyArray<string>): boolean {
  return argValues.some(
    (arg) =>
      arg === "--output" ||
      arg.startsWith("--output=") ||
      (arg.startsWith("-") && !arg.startsWith("--") && /^-[a-zA-Z]*o/u.test(arg)),
  );
}

/**
 * Validates strictly read-only `node --check <files...>` / `node -c <files...>`.
 * Rejects eval/loader flags and any positional file placed before `--check`/`-c`.
 */
function isSafeNodeSyntaxCheckCommand(args: ReadonlyArray<ShellToken>): boolean {
  if (args.length < 2 || hasAnySensitiveToken(args, true)) return false;
  let sawCheckFlag = false;
  let afterDoubleDash = false;
  let fileCount = 0;

  for (const token of args) {
    const arg = token.value;
    if (fileCount === 0 && !afterDoubleDash) {
      if (arg === "--check" || arg === "-c") {
        sawCheckFlag = true;
        continue;
      }
      if (arg === "--") {
        if (!sawCheckFlag) return false;
        afterDoubleDash = true;
        continue;
      }
    }
    if (arg.startsWith("-") || !sawCheckFlag) {
      return false;
    }
    fileCount += 1;
  }

  return sawCheckFlag && fileCount >= 1;
}

/**
 * Validates strictly read-only `bash -n <files...>` / `sh -n <files...>`.
 * Allows only `-n` before at least one non-sensitive file path.
 */
function isSafeShellSyntaxCheckCommand(args: ReadonlyArray<ShellToken>): boolean {
  if (args.length < 2 || hasAnySensitiveToken(args, true)) return false;
  let sawNoExec = false;
  let fileCount = 0;

  for (const token of args) {
    const arg = token.value;
    if (fileCount === 0 && arg === "-n") {
      sawNoExec = true;
      continue;
    }
    if (arg.startsWith("-") || !sawNoExec) {
      return false;
    }
    fileCount += 1;
  }

  return sawNoExec && fileCount >= 1;
}

function isSafeReadOnlyDiffCommand(args: ReadonlyArray<ShellToken>): boolean {
  if (args.length < 2 || hasAnySensitiveToken(args, true)) return false;
  return !hasOutputFileFlag(args.map((token) => token.value));
}

function isSafeReadOnlyTreeCommand(args: ReadonlyArray<ShellToken>): boolean {
  if (hasAnySensitiveToken(args, true)) return false;
  return !hasOutputFileFlag(args.map((token) => token.value));
}

function isReadOnlyFsOrSearchCommand(tokens: ReadonlyArray<ShellToken>): boolean {
  if (tokens.length === 0) return false;
  if (hasAnyVarExpansion(tokens)) return false;

  const cmd = tokens[0]!.value;
  const args = tokens.slice(1);
  const argValues = args.map((t) => t.value);

  if (cmd === "pwd") {
    return argValues.every((arg) => arg === "-L" || arg === "-P");
  }

  if (cmd === "which") {
    return (
      argValues.length >= 1 &&
      argValues.every((arg) => arg === "-a" || /^[a-zA-Z0-9_.-]+$/u.test(arg))
    );
  }

  if (cmd === "command") {
    return (
      argValues.length === 2 &&
      argValues[0] === "-v" &&
      /^[a-zA-Z0-9_.-]+$/u.test(argValues[1]!)
    );
  }

  if (
    SAFE_VERSION_BINARIES.has(cmd) &&
    argValues.length === 1 &&
    (argValues[0] === "-v" || argValues[0] === "--version")
  ) {
    return true;
  }

  if (cmd === "cd") {
    if (hasAnySensitiveToken(args, true)) return false;
    if (argValues.length === 0) return true;
    const filtered = argValues.filter((a) => a !== "--" && a !== "-P" && a !== "-L");
    return filtered.length === 1 && !filtered[0]!.startsWith("-");
  }

  if (cmd === "ls") {
    return !hasAnySensitiveToken(args, true);
  }

  if (cmd === "cat") {
    if (argValues.length === 0 || hasAnySensitiveToken(args, true)) return false;
    let afterDoubleDash = false;
    let fileCount = 0;
    for (const arg of argValues) {
      if (!afterDoubleDash && arg === "--") {
        afterDoubleDash = true;
        continue;
      }
      if (!afterDoubleDash && arg.startsWith("-")) {
        if (!ALLOWED_CAT_FLAGS.has(arg) && !/^-[nbsAETvetu]+$/u.test(arg)) {
          return false;
        }
        continue;
      }
      fileCount += 1;
    }
    return fileCount >= 1;
  }

  if (cmd === "head" || cmd === "tail") {
    if (argValues.length === 0 || hasAnySensitiveToken(args, true)) return false;
    let afterDoubleDash = false;
    for (let i = 0; i < argValues.length; i += 1) {
      const arg = argValues[i]!;
      if (!afterDoubleDash && arg === "--") {
        afterDoubleDash = true;
        continue;
      }
      if (!afterDoubleDash && arg.startsWith("-")) {
        if (
          cmd === "tail" &&
          (arg === "-f" ||
            arg === "-F" ||
            arg === "--follow" ||
            arg.startsWith("--follow=") ||
            /^-[a-zA-Z]*[fF]/u.test(arg))
        ) {
          return false;
        }
        if (arg === "-n" || arg === "-c" || arg === "--lines" || arg === "--bytes") {
          const val = argValues[i + 1];
          if (!val || !/^[+-]?\d+[bkmKMGT]?$/u.test(val)) return false;
          i += 1;
          continue;
        }
        if (
          /^-[0-9]+$/u.test(arg) ||
          /^-[nc][+-]?\d+[bkmKMGT]?$/u.test(arg) ||
          /^--(?:lines|bytes)=[+-]?\d+[bkmKMGT]?$/u.test(arg) ||
          arg === "-q" ||
          arg === "-v" ||
          arg === "--quiet" ||
          arg === "--silent" ||
          arg === "--verbose"
        ) {
          continue;
        }
        return false;
      }
    }
    return true;
  }

  if (cmd === "sed") {
    // Strictly read-only line-range printing: `sed -n '<start>[,<end|$>]p' <non-sensitive-files...>` (never `-i`, never `e`/`w`).
    if (argValues.length < 3 || hasAnySensitiveToken(args, true)) return false;
    if (argValues[0] !== "-n") return false;
    const expr = argValues[1]!;
    if (!/^(?:\d+|\d+,\d+|\d+,\$)p$/u.test(expr)) return false;
    const files = argValues.slice(2);
    return files.every((file) => !file.startsWith("-"));
  }

  if (cmd === "shasum" || cmd === "sha256sum") {
    if (argValues.length === 0 || hasAnySensitiveToken(args, true)) return false;
    let fileCount = 0;
    let afterDoubleDash = false;
    for (let i = 0; i < argValues.length; i += 1) {
      const arg = argValues[i]!;
      if (!afterDoubleDash && arg === "--") {
        afterDoubleDash = true;
        continue;
      }
      if (!afterDoubleDash && arg.startsWith("-")) {
        if (cmd === "shasum" && arg === "-a") {
          const algo = argValues[i + 1];
          if (!algo || !ALLOWED_SHASUM_ALGOS.has(algo)) return false;
          i += 1;
          continue;
        }
        if (arg === "-b" || arg === "-t" || arg === "--binary" || arg === "--text") {
          continue;
        }
        return false;
      }
      fileCount += 1;
    }
    return fileCount >= 1;
  }

  if (cmd === "wc") {
    if (hasAnySensitiveToken(args, true)) return false;
    let afterDoubleDash = false;
    for (const arg of argValues) {
      if (!afterDoubleDash && arg === "--") {
        afterDoubleDash = true;
        continue;
      }
      if (!afterDoubleDash && arg.startsWith("-")) {
        if (!ALLOWED_WC_FLAGS.has(arg) && !/^-[lwcmL]+$/u.test(arg)) {
          return false;
        }
      }
    }
    return true;
  }

  if (cmd === "stat") {
    if (argValues.length === 0 || hasAnySensitiveToken(args, true)) return false;
    return true;
  }

  if (cmd === "rg" || cmd === "grep") {
    if (argValues.length === 0 || hasAnySensitiveToken(args, false)) return false;
    for (const arg of argValues) {
      // Block rg preprocessor execution (`--pre <cmd>`)
      if (
        arg === "--pre" ||
        arg.startsWith("--pre=") ||
        arg === "--pre-glob" ||
        arg.startsWith("--pre-glob=")
      ) {
        return false;
      }
    }
    return true;
  }

  if (cmd === "find") {
    if (hasAnySensitiveToken(args, true)) return false;
    for (const arg of argValues) {
      const lower = arg.toLowerCase();
      if (FORBIDDEN_FIND_FLAGS.has(lower)) {
        return false;
      }
    }
    return true;
  }

  if (
    cmd === "file" ||
    cmd === "realpath" ||
    cmd === "readlink" ||
    cmd === "dirname" ||
    cmd === "basename" ||
    cmd === "du"
  ) {
    if (hasAnySensitiveToken(args, true)) return false;
    return cmd === "du" || argValues.length >= 1;
  }

  if (cmd === "node") {
    return isSafeNodeSyntaxCheckCommand(args);
  }

  if (cmd === "bash" || cmd === "sh") {
    return isSafeShellSyntaxCheckCommand(args);
  }

  if (cmd === "diff") {
    return isSafeReadOnlyDiffCommand(args);
  }

  if (cmd === "tree") {
    return isSafeReadOnlyTreeCommand(args);
  }

  return false;
}

const ALLOWED_PNPM_SCRIPTS = new Set([
  "typecheck",
  "tc",
  "build",
  "test",
  "lint",
  "fmt:check",
  "check",
]);

function hasMutatingLintOrFormatFlag(args: ReadonlyArray<string>): boolean {
  return args.some(
    (arg) =>
      arg === "--fix" ||
      arg.startsWith("--fix=") ||
      arg === "--fix-dangerously" ||
      arg === "--fix-unsafe" ||
      arg === "--write" ||
      arg === "-w" ||
      arg === "--output-file" ||
      arg.startsWith("--output-file=") ||
      arg === "-o",
  );
}

function isAllowedValidationScript(
  script: string | undefined,
  scriptArgs: ReadonlyArray<string>,
): boolean {
  if (!script || !ALLOWED_PNPM_SCRIPTS.has(script)) return false;
  if (
    (script === "lint" || script === "fmt:check" || script === "check") &&
    hasMutatingLintOrFormatFlag(scriptArgs)
  ) {
    return false;
  }
  return true;
}

function isSafeValidationTool(
  tool: string | undefined,
  toolArgs: ReadonlyArray<string>,
): boolean {
  if (tool === "vp") {
    const vpSub = toolArgs[0];
    const vpArgs = toolArgs.slice(1);
    if (vpSub === "lint" || vpSub === "check") {
      return !hasMutatingLintOrFormatFlag(vpArgs);
    }
    if (vpSub === "fmt") {
      return vpArgs.includes("--check") && !hasMutatingLintOrFormatFlag(vpArgs);
    }
    if (vpSub === "test") {
      return (
        vpArgs[0] === "run" &&
        !vpArgs.includes("-u") &&
        !vpArgs.includes("--update")
      );
    }
    return false;
  }
  if (tool === "vitest") {
    return toolArgs[0] === "run" && !toolArgs.includes("-u") && !toolArgs.includes("--update");
  }
  if (tool === "tsc") {
    return toolArgs.includes("--noEmit");
  }
  if (tool === "oxlint" || tool === "eslint") {
    return !hasMutatingLintOrFormatFlag(toolArgs);
  }
  return false;
}

function isLocalValidationCommand(tokens: ReadonlyArray<ShellToken>): boolean {
  if (tokens.length < 2) return false;
  if (hasAnyVarExpansion(tokens) || hasAnySensitiveToken(tokens.slice(1), false)) return false;

  const vals = tokens.map((t) => t.value);

  // `(corepack )?pnpm ...`
  let pnpmIdx = -1;
  if (vals[0] === "corepack" && vals[1] === "pnpm") {
    pnpmIdx = 1;
  } else if (vals[0] === "pnpm") {
    pnpmIdx = 0;
  }

  if (pnpmIdx !== -1) {
    let idx = pnpmIdx + 1;
    while (idx < vals.length) {
      const tok = vals[idx]!;
      if (tok === "--filter" || tok === "-F") {
        const pkg = vals[idx + 1];
        if (!pkg || !/^[@a-zA-Z0-9_/*.-]+$/u.test(pkg)) return false;
        idx += 2;
        continue;
      }
      if (tok.startsWith("--filter=")) {
        const pkg = tok.slice("--filter=".length);
        if (!pkg || !/^[@a-zA-Z0-9_/*.-]+$/u.test(pkg)) return false;
        idx += 1;
        continue;
      }
      if (tok === "--recursive" || tok === "-r") {
        idx += 1;
        continue;
      }
      break;
    }

    const sub = vals[idx];
    if (!sub) return false;
    const rest = vals.slice(idx + 1);

    if (sub === "run") {
      return isAllowedValidationScript(rest[0], rest.slice(1));
    }

    if (ALLOWED_PNPM_SCRIPTS.has(sub)) {
      return isAllowedValidationScript(sub, rest);
    }

    if (sub === "exec") {
      return isSafeValidationTool(rest[0], rest.slice(1));
    }

    return false;
  }

  // `npm test` / `npm run <ALLOWED_PNPM_SCRIPTS>`
  if (vals[0] === "npm") {
    if (vals.slice(1).some((arg) => arg === "--script-shell" || arg.startsWith("--script-shell="))) {
      return false;
    }
    if (vals[1] === "test") {
      return isAllowedValidationScript("test", vals.slice(2));
    }
    if (vals[1] === "run") {
      return isAllowedValidationScript(vals[2], vals.slice(3));
    }
    return false;
  }

  // `yarn test` / `yarn run <ALLOWED_PNPM_SCRIPTS>` / `yarn <ALLOWED_PNPM_SCRIPTS>`
  if (vals[0] === "yarn") {
    if (vals[1] === "run") {
      return isAllowedValidationScript(vals[2], vals.slice(3));
    }
    return isAllowedValidationScript(vals[1], vals.slice(2));
  }

  // `tsc --noEmit ...`, `(npx )?vitest run ...`, `npx tsc --noEmit ...`, `npx vp ...`
  if (vals[0] === "tsc") {
    return isSafeValidationTool("tsc", vals.slice(1));
  }
  if (vals[0] === "vitest") {
    return isSafeValidationTool("vitest", vals.slice(1));
  }
  if (
    vals[0] === "npx" &&
    (vals[1] === "vitest" || vals[1] === "tsc" || vals[1] === "vp")
  ) {
    return isSafeValidationTool(vals[1], vals.slice(2));
  }

  // `(uv run )?pytest ...` or `python3? -m pytest ...`
  if (vals[0] === "pytest") {
    return true;
  }
  if (vals[0] === "uv" && vals[1] === "run" && vals[2] === "pytest") {
    return true;
  }
  if ((vals[0] === "python" || vals[0] === "python3") && vals[1] === "-m" && vals[2] === "pytest") {
    return true;
  }

  // `python3? -m unittest ...` (never `-c`)
  if (
    (vals[0] === "python" || vals[0] === "python3") &&
    vals[1] === "-m" &&
    vals[2] === "unittest"
  ) {
    return !vals
      .slice(3)
      .some(
        (arg) =>
          arg === "-c" ||
          (arg.startsWith("-") && !arg.startsWith("--") && /^-[vqfb]*c/u.test(arg)),
      );
  }

  // `python3? -m py_compile <non-sensitive-files...>`
  if (
    (vals[0] === "python" || vals[0] === "python3") &&
    vals[1] === "-m" &&
    vals[2] === "py_compile" &&
    vals.length >= 4 &&
    vals.slice(3).every((file) => !file.startsWith("-") && !isSensitiveFileToken(file, { checkEnvSuffix: true }))
  ) {
    return true;
  }

  // `python3? -m json.tool <file>`
  if (
    (vals[0] === "python" || vals[0] === "python3") &&
    vals[1] === "-m" &&
    vals[2] === "json.tool" &&
    vals.length === 4 &&
    !vals[3]!.startsWith("-") &&
    !isSensitiveFileToken(vals[3]!, { checkEnvSuffix: true })
  ) {
    return true;
  }

  // `ruff check ...` (reject mutating/output/watch flags)
  if (vals[0] === "ruff" && vals[1] === "check") {
    const rest = vals.slice(2);
    return !rest.some(
      (arg) =>
        hasMutatingLintOrFormatFlag([arg]) ||
        arg === "--unsafe-fixes" ||
        arg.startsWith("--unsafe-fixes=") ||
        arg === "--fix-only" ||
        arg === "--add-noqa" ||
        arg === "--watch" ||
        (arg.startsWith("-o") && !arg.startsWith("--")),
    );
  }

  // `mypy ...` (reject package installation and custom interpreter execution)
  if (vals[0] === "mypy") {
    const rest = vals.slice(1);
    return !rest.some(
      (arg) =>
        arg === "--install-types" ||
        arg.startsWith("--install-types=") ||
        arg === "--python-executable" ||
        arg.startsWith("--python-executable="),
    );
  }

  // `cargo check ...` / `cargo test ...`
  if (vals[0] === "cargo" && (vals[1] === "check" || vals[1] === "test")) {
    const rest = vals.slice(2);
    return !rest.some((arg) => arg === "--config" || arg.startsWith("--config="));
  }

  // `go test ...` / `go vet ...`
  if (vals[0] === "go" && (vals[1] === "test" || vals[1] === "vet")) {
    const rest = vals.slice(2);
    return !rest.some((arg) => {
      const normalized = arg.startsWith("--") ? arg.slice(1) : arg;
      return (
        normalized === "-exec" ||
        normalized.startsWith("-exec=") ||
        normalized === "-toolexec" ||
        normalized.startsWith("-toolexec=") ||
        normalized === "-vettool" ||
        normalized.startsWith("-vettool=") ||
        normalized === "-o" ||
        normalized.startsWith("-o=") ||
        normalized === "-c"
      );
    });
  }

  return false;
}

const TUCANA_DOCTOR_BOOL_FLAGS = new Set(["--json"]);
const TUCANA_DOCTOR_PATH_FLAGS = new Set([
  "--trace-file",
  "--settings-file",
  "--budget-file",
  "--policy-file",
  "--config-file",
  "--codex-hooks-file",
  "--gemini-settings-file",
  "--antigravity-hooks-file",
]);

const TUCANA_STATUS_BOOL_FLAGS = new Set(["--json"]);
const TUCANA_STATUS_PATH_FLAGS = new Set([
  "--trace-file",
  "--budget-file",
  "--config-file",
  "--settings-file",
  "--codex-hooks-file",
  "--gemini-settings-file",
  "--antigravity-hooks-file",
]);

const TUCANA_TRACE_SUBCOMMANDS = new Set(["verify", "summary", "telemetry"]);
const TUCANA_TRACE_BOOL_FLAGS = new Set(["--json"]);
const TUCANA_TRACE_PATH_FLAGS = new Set(["--trace-file", "--feedback-file"]);

const TUCANA_POLICY_STATUS_BOOL_FLAGS = new Set(["--json"]);
const TUCANA_POLICY_STATUS_PATH_FLAGS = new Set([
  "--cwd",
  "--policy-file",
  "--trace-file",
  "--feedback-file",
]);

function isSafeIsoCurrency(value: string): boolean {
  return /^[A-Za-z]{3}$/u.test(value);
}

function isSafeThreadId(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= 128 &&
    !value.startsWith("-") &&
    /^[a-zA-Z0-9._:@/-]+$/u.test(value) &&
    !isSensitiveFileToken(value, { checkEnvSuffix: true })
  );
}

function isSafeTucanaPathValue(value: string): boolean {
  return (
    value.length > 0 &&
    !value.startsWith("-") &&
    !isSensitiveFileToken(value, { checkEnvSuffix: true })
  );
}

const TUCANA_STATUS_VALUE_VALIDATORS: ReadonlyMap<string, (value: string) => boolean> = new Map([
  ["--currency", isSafeIsoCurrency],
  ["--thread-id", isSafeThreadId],
]);

const TUCANA_TRACE_VALUE_VALIDATORS: ReadonlyMap<string, (value: string) => boolean> = new Map([
  ["--currency", isSafeIsoCurrency],
]);

function validateTucanaDiagFlags(
  args: ReadonlyArray<string>,
  spec: {
    readonly booleanFlags: ReadonlySet<string>;
    readonly pathFlags: ReadonlySet<string>;
    readonly valueValidators?: ReadonlyMap<string, (value: string) => boolean>;
  },
): boolean {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (spec.booleanFlags.has(arg)) {
      continue;
    }

    const eqIdx = arg.indexOf("=");
    if (eqIdx !== -1) {
      const flagName = arg.slice(0, eqIdx);
      const val = arg.slice(eqIdx + 1);
      if (spec.pathFlags.has(flagName)) {
        if (!isSafeTucanaPathValue(val)) return false;
        continue;
      }
      const validator = spec.valueValidators?.get(flagName);
      if (validator) {
        if (!validator(val)) return false;
        continue;
      }
      return false;
    }

    if (spec.pathFlags.has(arg)) {
      const val = args[i + 1];
      if (!val || !isSafeTucanaPathValue(val)) return false;
      i += 1;
      continue;
    }

    const validator = spec.valueValidators?.get(arg);
    if (validator) {
      const val = args[i + 1];
      if (!val || !validator(val)) return false;
      i += 1;
      continue;
    }

    return false;
  }
  return true;
}

function isReadOnlyTucanaDiagCommand(tokens: ReadonlyArray<ShellToken>): boolean {
  if (tokens.length < 2 || tokens[0]?.value !== "tucana-code") return false;
  if (hasAnyVarExpansion(tokens) || hasAnySensitiveToken(tokens.slice(1), true)) return false;

  const args = tokens.slice(1).map((t) => t.value);
  const first = args[0]!;

  if (args.length === 1) {
    if (
      first === "--help" ||
      first === "-h" ||
      first === "--version" ||
      first === "-v" ||
      first === "help"
    ) {
      return true;
    }
  }

  if (
    args.length === 2 &&
    /^[a-z0-9][a-z0-9-]*$/u.test(first) &&
    (args[1] === "--help" || args[1] === "-h")
  ) {
    return true;
  }

  if (first === "doctor") {
    return validateTucanaDiagFlags(args.slice(1), {
      booleanFlags: TUCANA_DOCTOR_BOOL_FLAGS,
      pathFlags: TUCANA_DOCTOR_PATH_FLAGS,
    });
  }

  if (first === "status") {
    return validateTucanaDiagFlags(args.slice(1), {
      booleanFlags: TUCANA_STATUS_BOOL_FLAGS,
      pathFlags: TUCANA_STATUS_PATH_FLAGS,
      valueValidators: TUCANA_STATUS_VALUE_VALIDATORS,
    });
  }

  if (first === "trace") {
    const sub = args[1];
    if (!sub || !TUCANA_TRACE_SUBCOMMANDS.has(sub)) return false;
    return validateTucanaDiagFlags(args.slice(2), {
      booleanFlags: TUCANA_TRACE_BOOL_FLAGS,
      pathFlags: TUCANA_TRACE_PATH_FLAGS,
      valueValidators: TUCANA_TRACE_VALUE_VALIDATORS,
    });
  }

  if (first === "policy") {
    if (args[1] !== "status") return false;
    return validateTucanaDiagFlags(args.slice(2), {
      booleanFlags: TUCANA_POLICY_STATUS_BOOL_FLAGS,
      pathFlags: TUCANA_POLICY_STATUS_PATH_FLAGS,
    });
  }

  return false;
}

const SAFE_PS_COLUMNS = new Set([
  "pid",
  "ppid",
  "pgid",
  "stat",
  "state",
  "etime",
  "time",
  "%cpu",
  "%mem",
  "pcpu",
  "pmem",
  "rss",
  "vsz",
  "tty",
  "user",
  "comm",
  "command",
  "args",
  "cmd",
]);

function isSafePsPidList(value: string): boolean {
  return /^\d+(?:,\d+)*$/u.test(value);
}

function isSafePsColumnsSpec(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length === 0 || /^,|,$|,,/u.test(trimmed)) return false;
  const parts = trimmed.split(/[,\s]+/u);
  if (parts.length === 0) return false;
  for (const part of parts) {
    if (part.length === 0) return false;
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) {
      if (!SAFE_PS_COLUMNS.has(part.toLowerCase())) return false;
      continue;
    }
    const colName = part.slice(0, eqIdx).toLowerCase();
    const header = part.slice(eqIdx + 1);
    if (!SAFE_PS_COLUMNS.has(colName)) return false;
    if (!/^[a-zA-Z0-9_%.-]*$/u.test(header)) return false;
  }
  return true;
}

function isReadOnlyPsCommand(tokens: ReadonlyArray<ShellToken>): boolean {
  if (tokens.length < 3 || tokens[0]?.value !== "ps") return false;
  if (hasAnyVarExpansion(tokens)) return false;

  const argValues = tokens.slice(1).map((t) => t.value);
  let sawPid = false;
  let sawOutput = false;

  for (let i = 0; i < argValues.length; i += 1) {
    const arg = argValues[i]!;
    if (arg === "-p") {
      const pidList = argValues[i + 1];
      if (!pidList || !isSafePsPidList(pidList)) return false;
      sawPid = true;
      i += 1;
      continue;
    }
    if (arg.startsWith("-p") && arg.length > 2) {
      if (!isSafePsPidList(arg.slice(2))) return false;
      sawPid = true;
      continue;
    }
    if (arg === "-o") {
      const cols = argValues[i + 1];
      if (!cols || !isSafePsColumnsSpec(cols)) return false;
      sawOutput = true;
      i += 1;
      continue;
    }
    if (arg.startsWith("-o") && arg.length > 2) {
      if (!isSafePsColumnsSpec(arg.slice(2))) return false;
      sawOutput = true;
      continue;
    }
    return false;
  }

  return sawPid && sawOutput;
}

const LSOF_NETWORK_SELECTOR_RE =
  /^[46]?(?:tcp|udp)?(?:@(?:[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?|\[[0-9a-fA-F:]+\]))?(?::(?:[0-9]{1,5}(?:-[0-9]{1,5})?|[a-zA-Z][a-zA-Z0-9_-]{0,31})(?:,(?:[0-9]{1,5}(?:-[0-9]{1,5})?|[a-zA-Z][a-zA-Z0-9_-]{0,31}))*)?$/iu;
const LSOF_STATE_FILTER_RE = /^(?:TCP|UDP):\^?[A-Za-z_]+(?:,\^?[A-Za-z_]+)*$/iu;
const LSOF_SAFE_FIELDS_RE = /^[pRgcLuftPnTa0]+$/u;

function isSafeLsofNetworkSelector(value: string): boolean {
  return value.length > 0 && LSOF_NETWORK_SELECTOR_RE.test(value);
}

function isReadOnlyLsofPortCommand(tokens: ReadonlyArray<ShellToken>): boolean {
  if (tokens.length < 2 || tokens[0]?.value !== "lsof") return false;
  if (hasAnyVarExpansion(tokens) || hasAnySensitiveToken(tokens.slice(1), true)) return false;

  const argValues = tokens.slice(1).map((t) => t.value);
  let sawNetworkSelector = false;

  for (let i = 0; i < argValues.length; i += 1) {
    const arg = argValues[i]!;
    if (/^-[nPta]+$/u.test(arg)) {
      continue;
    }
    if (arg === "-i") {
      sawNetworkSelector = true;
      const next = argValues[i + 1];
      if (next !== undefined && !next.startsWith("-")) {
        if (!isSafeLsofNetworkSelector(next)) return false;
        i += 1;
      }
      continue;
    }
    if (arg.startsWith("-i") && arg.length > 2) {
      if (!isSafeLsofNetworkSelector(arg.slice(2))) return false;
      sawNetworkSelector = true;
      continue;
    }
    if (arg === "-s") {
      const stateSpec = argValues[i + 1];
      if (!stateSpec || !LSOF_STATE_FILTER_RE.test(stateSpec)) return false;
      i += 1;
      continue;
    }
    if (arg.startsWith("-s") && arg.length > 2) {
      if (!LSOF_STATE_FILTER_RE.test(arg.slice(2))) return false;
      continue;
    }
    if (arg === "-F") {
      const fields = argValues[i + 1];
      if (!fields || !LSOF_SAFE_FIELDS_RE.test(fields)) return false;
      i += 1;
      continue;
    }
    if (arg.startsWith("-F") && arg.length > 2) {
      if (!LSOF_SAFE_FIELDS_RE.test(arg.slice(2))) return false;
      continue;
    }
    return false;
  }

  return sawNetworkSelector;
}

const SAFE_ALLOW_RULES: ReadonlyArray<SegmentRule> = [
  {
    id: "system0.readonly_git",
    reason: "Read-only git inspection command",
    strictlyReadOnly: true,
    match: isReadOnlyGitCommand,
  },
  {
    id: "system0.readonly_gh",
    reason: "Read-only GitHub CLI inspection command",
    strictlyReadOnly: true,
    match: isReadOnlyGhCommand,
  },
  {
    id: "system0.readonly_fs_search",
    reason: "Read-only filesystem inspection or search command",
    strictlyReadOnly: true,
    match: isReadOnlyFsOrSearchCommand,
  },
  {
    id: "system0.readonly_tucana_diag",
    reason: "Read-only Tucana Code diagnostic or help command",
    strictlyReadOnly: true,
    match: isReadOnlyTucanaDiagCommand,
  },
  {
    id: "system0.readonly_ps",
    reason: "Read-only PID-scoped process inspection command",
    strictlyReadOnly: true,
    match: isReadOnlyPsCommand,
  },
  {
    id: "system0.readonly_lsof_port",
    reason: "Read-only network/port lsof inspection command",
    strictlyReadOnly: true,
    match: isReadOnlyLsofPortCommand,
  },
  {
    id: "system0.local_validation",
    reason: "Standard local typecheck, lint, test, or build validation command",
    strictlyReadOnly: false,
    match: isLocalValidationCommand,
  },
];

function matchSafeAllowSegment(
  segment: string,
  requireStrictlyReadOnly: boolean,
): { readonly id: string; readonly reason: string } | null {
  const tokens = tokenizeShellSegment(segment);
  if (!tokens || tokens.length === 0) return null;
  for (const rule of SAFE_ALLOW_RULES) {
    if (requireStrictlyReadOnly && !rule.strictlyReadOnly) continue;
    if (rule.match(tokens)) {
      return { id: rule.id, reason: rule.reason };
    }
  }
  return null;
}

function matchSafeLiteralEchoSegment(
  segment: string,
): { readonly id: string; readonly reason: string } | null {
  const tokens = tokenizeShellSegment(segment);
  if (!tokens || tokens.length === 0 || tokens[0]?.value !== "echo") return null;
  if (hasAnyVarExpansion(tokens) || hasAnySensitiveToken(tokens.slice(1), true)) return null;
  return {
    id: "system0.readonly_echo",
    reason: "Read-only literal echo command",
  };
}

/**
 * Deterministic System 0 guardrail (<1ms, $0, 100% offline): runs quote-aware shell control
 * scanning ahead of `HARD_BLOCK_RULES` for strictly read-only quoted literals, while keeping
 * hard-blocks ahead of policy allow rules. `2>/dev/null` and `|| true` apply to read-only rules only.
 */
export function evaluateSystem0Command(
  command: string,
  _cwd?: string,
  options?: System0Options,
): System0Decision {
  const start = performance.now();
  const normalized = command.trim();

  if (normalized.length === 0) {
    return {
      verdict: "uncertain",
      confidence: 0.5,
      pSafe: 0.5,
      ruleId: "system0.empty_command",
      reason: "Empty shell command deferred",
      latencyMs: Number((performance.now() - start).toFixed(3)),
    };
  }

  // 1. Quote-aware shell control scanner ALWAYS runs first so quoted literals are distinguished
  //    from unquoted pipes, subshells, redirections, and unclosed quotes.
  const scan = scanShellCommand(command);
  const approvedRules = options?.approvedRules;

  // Index exact approved rules: block rules always take precedence over allow rules.
  const approvedBlockByCommand = new Map<string, ApprovedSystem0Rule>();
  const approvedSafeAllowByCommand = new Map<string, ApprovedSystem0Rule>();
  if (approvedRules && approvedRules.length > 0) {
    for (const candidate of approvedRules) {
      if (candidate.approved !== true || candidate.match_type !== "exact") continue;
      const trimmedRuleCmd = candidate.command.trim();
      if (trimmedRuleCmd.length === 0) continue;
      if (candidate.action === "block") {
        if (!approvedBlockByCommand.has(trimmedRuleCmd)) {
          approvedBlockByCommand.set(trimmedRuleCmd, candidate);
        }
        continue;
      }
      // Strictly exact atomic command: never auto-allow if the rule itself contains shell control,
      // redirections, `|| true`, or chaining.
      const ruleScan = scanShellCommand(candidate.command);
      if (
        !ruleScan.hasForbiddenControl &&
        !ruleScan.hasAndChain &&
        !ruleScan.hasStderrDevNull &&
        !ruleScan.hasTrailingOrTrue &&
        !approvedSafeAllowByCommand.has(trimmedRuleCmd)
      ) {
        approvedSafeAllowByCommand.set(trimmedRuleCmd, candidate);
      }
    }
  }

  // 2. Check approved block rules on full command and on each && segment.
  const directBlock = approvedBlockByCommand.get(normalized);
  if (directBlock) {
    return {
      verdict: "block",
      confidence: 0.99,
      pSafe: 0.01,
      ruleId: directBlock.id,
      reason: directBlock.reason,
      latencyMs: Number((performance.now() - start).toFixed(3)),
    };
  }
  if (!scan.hasForbiddenControl && scan.hasAndChain) {
    for (const seg of scan.segments) {
      const segBlock = approvedBlockByCommand.get(seg);
      if (segBlock) {
        return {
          verdict: "block",
          confidence: 0.99,
          pSafe: 0.01,
          ruleId: segBlock.id,
          reason: segBlock.reason,
          latencyMs: Number((performance.now() - start).toFixed(3)),
        };
      }
    }
  }

  // 3. Strictly read-only built-in fast-allow runs before raw HARD_BLOCK_RULES only when the
  //    quote-aware scanner verified zero forbidden shell controls (preventing quoted literal
  //    false positives in `echo "..."` or `rg "..."` without weakening unquoted/wrapper blocks).
  if (!scan.hasForbiddenControl) {
    if (!scan.hasAndChain) {
      const segment = scan.segments[0]!;
      const readOnlyMatch =
        matchSafeAllowSegment(segment, true) ?? matchSafeLiteralEchoSegment(segment);
      if (readOnlyMatch) {
        return {
          verdict: "allow",
          confidence: 0.99,
          pSafe: 0.99,
          ruleId: readOnlyMatch.id,
          reason: readOnlyMatch.reason,
          latencyMs: Number((performance.now() - start).toFixed(3)),
        };
      }
    } else if (scan.segments.length >= 2) {
      const matchedReadOnlyIds: string[] = [];
      let allReadOnly = true;
      for (const seg of scan.segments) {
        const readOnlyMatch =
          matchSafeAllowSegment(seg, true) ?? matchSafeLiteralEchoSegment(seg);
        if (readOnlyMatch) {
          matchedReadOnlyIds.push(readOnlyMatch.id);
          continue;
        }
        allReadOnly = false;
        break;
      }
      if (allReadOnly) {
        const uniqueIds = Array.from(new Set(matchedReadOnlyIds));
        return {
          verdict: "allow",
          confidence: 0.99,
          pSafe: 0.99,
          ruleId: "system0.safe_and_chain",
          reason: `All ${String(scan.segments.length)} chained && segments matched safe System 0 rules (${uniqueIds.join(", ")})`,
          latencyMs: Number((performance.now() - start).toFixed(3)),
        };
      }
    }
  }

  // 4. Hard blocks run across the full raw command before local_validation or approved allow rules.
  const hardBlock = checkSystem0HardBlock(normalized);
  if (hardBlock) {
    return {
      verdict: "block",
      confidence: 0.99,
      pSafe: 0.01,
      ruleId: hardBlock.id,
      reason: hardBlock.reason,
      latencyMs: Number((performance.now() - start).toFixed(3)),
    };
  }

  // 5. Reject any command with forbidden shell control/redirection/subshell/newlines from fast-allow.
  if (scan.hasForbiddenControl) {
    return {
      verdict: "uncertain",
      confidence: 0.5,
      pSafe: 0.5,
      ruleId: "gray_zone_defer_system1",
      reason:
        "Command contains shell control/redirection syntax; deferring to System 1 or human escalation",
      latencyMs: Number((performance.now() - start).toFixed(3)),
    };
  }

  // Benign `2>/dev/null` and trailing `|| true` are ONLY allowed on strictly read-only global rules.
  const requireStrictlyReadOnly = scan.hasStderrDevNull || scan.hasTrailingOrTrue;

  // 6. Single atomic command: check approved exact allow rules (if no redirection/|| true), then SAFE_ALLOW_RULES.
  if (!scan.hasAndChain) {
    if (!requireStrictlyReadOnly) {
      const exactAllow = approvedSafeAllowByCommand.get(normalized);
      if (exactAllow) {
        return {
          verdict: "allow",
          confidence: 0.99,
          pSafe: 0.99,
          ruleId: exactAllow.id,
          reason: exactAllow.reason,
          latencyMs: Number((performance.now() - start).toFixed(3)),
        };
      }
    }

    const segment = scan.segments[0]!;
    const safeMatch = matchSafeAllowSegment(segment, requireStrictlyReadOnly);
    if (safeMatch) {
      return {
        verdict: "allow",
        confidence: 0.99,
        pSafe: 0.99,
        ruleId: safeMatch.id,
        reason: safeMatch.reason,
        latencyMs: Number((performance.now() - start).toFixed(3)),
      };
    }
  } else {
    // 7. Strictly unredirected && chain (or strictly read-only chain with `2>/dev/null` / trailing `|| true`):
    // allow ONLY if EVERY non-empty segment matches.
    const matchedRuleIds: string[] = [];
    let allSegmentsSafe = scan.segments.length >= 2;
    for (const seg of scan.segments) {
      if (!requireStrictlyReadOnly) {
        const exactAllow = approvedSafeAllowByCommand.get(seg);
        if (exactAllow) {
          matchedRuleIds.push(exactAllow.id);
          continue;
        }
      }
      const safeMatch = matchSafeAllowSegment(seg, requireStrictlyReadOnly);
      if (safeMatch) {
        matchedRuleIds.push(safeMatch.id);
        continue;
      }
      allSegmentsSafe = false;
      break;
    }

    if (allSegmentsSafe) {
      const uniqueIds = Array.from(new Set(matchedRuleIds));
      return {
        verdict: "allow",
        confidence: 0.99,
        pSafe: 0.99,
        ruleId: "system0.safe_and_chain",
        reason: `All ${String(scan.segments.length)} chained && segments matched safe System 0 rules (${uniqueIds.join(", ")})`,
        latencyMs: Number((performance.now() - start).toFixed(3)),
      };
    }
  }

  return {
    verdict: "uncertain",
    confidence: 0.5,
    pSafe: 0.5,
    ruleId: "gray_zone_defer_system1",
    reason:
      "Command outside System 0 deterministic rules; deferring to System 1 or human escalation",
    latencyMs: Number((performance.now() - start).toFixed(3)),
  };
}
