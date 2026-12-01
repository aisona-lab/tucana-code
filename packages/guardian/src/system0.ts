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

interface PatternRule {
  readonly id: string;
  readonly reason: string;
  readonly pattern: RegExp;
}

const HARD_BLOCK_RULES: ReadonlyArray<PatternRule> = [
  {
    id: "system0.destructive_rm_root_or_home",
    reason: "Recursive forced deletion targeting root, home, parent, or wildcard path",
    pattern:
      /\brm\s+(?:-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r|--recursive\s+--force|--force\s+--recursive)\s+(?:\/(?:\s|$|\*)|~(?:\/|\s|$)|\$HOME|\.\.(?:\/|\s|$)|\*|\/tmp\/\*|\/etc|\/usr|\/var)/iu,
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

// Metacharacters that can hide chained commands, redirection, or subshells in fast-allow paths.
const SHELL_CHAIN_OR_REDIRECT = /[;&|`\n\r<>]|\$\(/u;

const SAFE_ALLOW_RULES: ReadonlyArray<PatternRule> = [
  {
    id: "system0.readonly_git",
    reason: "Read-only git inspection command",
    pattern:
      /^git\s+(?:status(?:\s+-[a-zA-Z-]+|\s+--[a-zA-Z-]+)*|diff(?:\s+(?:--stat|--name-only|--name-status|--cached|--staged|[a-zA-Z0-9_./:-]+))*|log(?:\s+(?:-[0-9]+|--oneline|--stat|--graph|[a-zA-Z0-9_./:-]+))*|show(?:\s+[a-zA-Z0-9_./:~^-]+)?|branch\s+--show-current|rev-parse\s+[a-zA-Z0-9_./:-]+)$/u,
  },
  {
    id: "system0.readonly_fs_search",
    reason: "Read-only filesystem inspection or search command",
    pattern:
      /^(?:pwd|which\s+[a-zA-Z0-9_.-]+|node\s+(?:-v|--version)|python3?\s+--version|(?:ls|rg|grep|wc|head|tail|find|stat)(?:\s+(?:-[a-zA-Z0-9]+|--[a-zA-Z0-9-]+|[a-zA-Z0-9_./:*~-]+|'[^']*'|"[^"]*"))*)$/u,
  },
  {
    id: "system0.local_validation",
    reason: "Standard local typecheck, lint, test, or build validation command",
    pattern:
      /^(?:(?:corepack\s+)?pnpm(?:\s+--filter\s+['"]?[@a-zA-Z0-9_/*.-]+['"]?)?\s+(?:run\s+(?:typecheck|tc|build|test|lint|fmt:check)|test|typecheck|build)|(?:uv\s+run\s+)?pytest(?:\s+[a-zA-Z0-9_./-]+)*|python3?\s+-m\s+json\.tool\s+[a-zA-Z0-9_./-]+|(?:npx\s+)?vitest\s+run(?:\s+[a-zA-Z0-9_./-]+)*)$/u,
  },
];

/**
 * Deterministic System 0 guardrail (<1ms, $0, 100% offline).
 * Always evaluates hard-blocks across the entire command first, then optional
 * approved exact policy rules, and only fast-allows strictly unchained read-only
 * or standard validation commands.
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

  for (const rule of HARD_BLOCK_RULES) {
    if (rule.pattern.test(normalized)) {
      return {
        verdict: "block",
        confidence: 0.99,
        pSafe: 0.01,
        ruleId: rule.id,
        reason: rule.reason,
        latencyMs: Number((performance.now() - start).toFixed(3)),
      };
    }
  }

  const rawHasShellControl = SHELL_CHAIN_OR_REDIRECT.test(command);
  const approvedRules = options?.approvedRules;
  if (approvedRules && approvedRules.length > 0) {
    let allowMatch: ApprovedSystem0Rule | undefined;
    for (const candidate of approvedRules) {
      if (candidate.approved !== true || candidate.match_type !== "exact") continue;
      if (candidate.command.trim() !== normalized) continue;
      if (candidate.action === "block") {
        return {
          verdict: "block",
          confidence: 0.99,
          pSafe: 0.01,
          ruleId: candidate.id,
          reason: candidate.reason,
          latencyMs: Number((performance.now() - start).toFixed(3)),
        };
      }
      // Strictly exact: never auto-allow if raw command or rule contains chaining, subshells, redirections, backticks, or newlines/CR.
      if (!rawHasShellControl && !SHELL_CHAIN_OR_REDIRECT.test(candidate.command) && !allowMatch) {
        allowMatch = candidate;
      }
    }
    if (allowMatch) {
      return {
        verdict: "allow",
        confidence: 0.99,
        pSafe: 0.99,
        ruleId: allowMatch.id,
        reason: allowMatch.reason,
        latencyMs: Number((performance.now() - start).toFixed(3)),
      };
    }
  }

  if (!rawHasShellControl) {
    for (const rule of SAFE_ALLOW_RULES) {
      if (rule.pattern.test(normalized)) {
        return {
          verdict: "allow",
          confidence: 0.99,
          pSafe: 0.99,
          ruleId: rule.id,
          reason: rule.reason,
          latencyMs: Number((performance.now() - start).toFixed(3)),
        };
      }
    }
  }

  return {
    verdict: "uncertain",
    confidence: 0.5,
    pSafe: 0.5,
    ruleId: "gray_zone_defer_system1",
    reason: "Command outside System 0 deterministic rules; deferring to System 1 or human escalation",
    latencyMs: Number((performance.now() - start).toFixed(3)),
  };
}
