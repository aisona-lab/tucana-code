// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS CLI package.
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

import {
  isSupportedCurrency,
  resolveDefaultBudgetPath,
  resolveDefaultTracePath,
} from "./budget.ts";
import { detectInstalledAgentClis } from "./environmentDetect.ts";
import { inspectAgentHookStatus, type AgentHookStatus } from "./hooks.ts";
import { isTucanaHookCommand, resolveDefaultClaudeSettingsPath } from "./init.ts";
import {
  parsePolicyCalibrationJson,
  POLICY_CALIBRATION_SCHEMA_VERSION,
  resolveDefaultPolicyPath,
  resolveGuardianProfile,
} from "./policy.ts";
import { evaluateSystem0Command } from "./system0.ts";
import { discoverSystem1Models, resolveSystem1Candidates } from "./system1.ts";

export type DoctorStatus = "OK" | "WARN" | "FAIL";

export interface DoctorCheck {
  readonly id:
    | "claude_hook"
    | "system0_latency"
    | "system1_status"
    | "config_files"
    | "trace_writable";
  readonly name: string;
  readonly status: DoctorStatus;
  readonly detail: string;
}

export interface DoctorAgentSummary {
  readonly id: "claude" | "codex" | "gemini" | "grok";
  readonly label: string;
  readonly installed: boolean;
  readonly integrationKind: "native_hook" | "shell_guard_byok";
  readonly status: string;
  readonly detail: string;
}

export interface DoctorReport {
  readonly ok: boolean;
  readonly checks: ReadonlyArray<DoctorCheck>;
  readonly agents?: ReadonlyArray<DoctorAgentSummary>;
  readonly summary: {
    readonly ok: number;
    readonly warn: number;
    readonly fail: number;
  };
}

export interface RunDoctorOptions {
  readonly settingsFilePath?: string;
  readonly codexHooksFilePath?: string;
  readonly geminiSettingsFilePath?: string;
  readonly budgetFilePath?: string;
  readonly policyFilePath?: string;
  readonly traceFilePath?: string;
  readonly configFilePath?: string;
  readonly pathEnv?: string;
  readonly fetchImpl?: typeof fetch;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractCommandTokens(command: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i]!;
    if (quote !== null) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = "";
      }
      continue;
    }
    current += ch;
  }
  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

async function isExecutableFile(filePath: string): Promise<boolean> {
  try {
    const stat = await NodeFSP.stat(filePath);
    if (!stat.isFile()) return false;
    await NodeFSP.access(filePath, NodeFS.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function resolveExecutableBinary(
  binToken: string,
  pathEnvOverride?: string,
): Promise<string | null> {
  if (!binToken) return null;
  if (binToken.includes("/") || binToken.includes("\\")) {
    const resolved = NodePath.resolve(binToken);
    return (await isExecutableFile(resolved)) ? resolved : null;
  }
  const pathEnv = pathEnvOverride ?? process.env.PATH ?? "";
  for (const dir of pathEnv.split(NodePath.delimiter)) {
    if (!dir) continue;
    const candidate = NodePath.join(dir, binToken);
    if (await isExecutableFile(candidate)) {
      return candidate;
    }
  }
  return null;
}

async function checkClaudeHook(
  settingsFilePath?: string,
  pathEnvOverride?: string,
): Promise<DoctorCheck> {
  const settingsPath = resolveDefaultClaudeSettingsPath(settingsFilePath);
  let raw: string;
  try {
    raw = await NodeFSP.readFile(settingsPath, "utf8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      return {
        id: "claude_hook",
        name: "Claude PreToolUse hook",
        status: "WARN",
        detail: `Settings file not found at ${settingsPath}; run \`tucana-code init\` to configure.`,
      };
    }
    return {
      id: "claude_hook",
      name: "Claude PreToolUse hook",
      status: "FAIL",
      detail: `Failed to read ${settingsPath}: ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return {
      id: "claude_hook",
      name: "Claude PreToolUse hook",
      status: "FAIL",
      detail: `Invalid JSON in ${settingsPath}: ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      id: "claude_hook",
      name: "Claude PreToolUse hook",
      status: "FAIL",
      detail: `Settings at ${settingsPath} must be a JSON object.`,
    };
  }

  const hooksObj = isPlainObject(parsed.hooks) ? parsed.hooks : null;
  const preToolUse = hooksObj && Array.isArray(hooksObj.PreToolUse) ? hooksObj.PreToolUse : null;
  if (!preToolUse) {
    return {
      id: "claude_hook",
      name: "Claude PreToolUse hook",
      status: "WARN",
      detail: `No PreToolUse hooks configured in ${settingsPath}; run \`tucana-code init\`.`,
    };
  }

  let foundCommand: string | null = null;
  for (const entry of preToolUse) {
    if (!isPlainObject(entry) || !Array.isArray(entry.hooks)) continue;
    for (const item of entry.hooks) {
      if (
        isPlainObject(item) &&
        typeof item.command === "string" &&
        isTucanaHookCommand(item.command)
      ) {
        foundCommand = item.command;
        break;
      }
    }
    if (foundCommand) break;
  }

  if (!foundCommand) {
    return {
      id: "claude_hook",
      name: "Claude PreToolUse hook",
      status: "WARN",
      detail: `No Tucana PreToolUse hook found in ${settingsPath}; run \`tucana-code init\`.`,
    };
  }

  const tokens = extractCommandTokens(foundCommand);
  const binToken = tokens[0] ?? "";
  const binBase = NodePath.basename(binToken).toLowerCase();
  if (
    binBase === "npx" ||
    binBase === "pnpx" ||
    binBase === "bunx" ||
    /\bnpx\b/i.test(foundCommand)
  ) {
    return {
      id: "claude_hook",
      name: "Claude PreToolUse hook",
      status: "WARN",
      detail: `Hook uses "${binBase || "npx"}" (${foundCommand}), adding ~400ms-2s overhead and npm cache/network lookups per Bash call. Install globally (npm i -g tucana-code) and re-run \`tucana-code init\`, or point directly to \`node <abs-path-to-bin.mjs> hook claude-pretool\`.`,
    };
  }

  const resolvedBin = await resolveExecutableBinary(binToken, pathEnvOverride);
  if (!resolvedBin) {
    return {
      id: "claude_hook",
      name: "Claude PreToolUse hook",
      status: "FAIL",
      detail: `Hook command "${foundCommand}" references non-executable or missing binary "${binToken}".`,
    };
  }

  if (
    NodePath.basename(resolvedBin).startsWith("node") &&
    tokens[1] &&
    !tokens[1].startsWith("-")
  ) {
    const scriptPath = NodePath.resolve(tokens[1]);
    try {
      await NodeFSP.access(scriptPath, NodeFS.constants.R_OK);
    } catch {
      return {
        id: "claude_hook",
        name: "Claude PreToolUse hook",
        status: "FAIL",
        detail: `Hook script "${scriptPath}" referenced by "${foundCommand}" is missing or unreadable.`,
      };
    }
  }

  return {
    id: "claude_hook",
    name: "Claude PreToolUse hook",
    status: "OK",
    detail: `Configured (${foundCommand}); binary executable at ${resolvedBin}`,
  };
}

function checkSystem0Latency(): DoctorCheck {
  // Warm V8 RegExp/Sparkplug JIT (2 calls) before measuring steady-state System 0 evaluation.
  for (let i = 0; i < 2; i += 1) {
    evaluateSystem0Command("git status --short");
    evaluateSystem0Command("rm -rf /");
  }
  const t0 = performance.now();
  const allowDecision = evaluateSystem0Command("git status --short");
  const elapsedMs = Number((performance.now() - t0).toFixed(3));
  const blockDecision = evaluateSystem0Command("rm -rf /");

  if (allowDecision.verdict !== "allow" || blockDecision.verdict !== "block") {
    return {
      id: "system0_latency",
      name: "System 0 engine",
      status: "FAIL",
      detail: `Unexpected System 0 verdicts (allow=${allowDecision.verdict}, block=${blockDecision.verdict}).`,
    };
  }

  if (elapsedMs < 1) {
    return {
      id: "system0_latency",
      name: "System 0 engine",
      status: "OK",
      detail: `Deterministic guardrail healthy in ${elapsedMs} ms (<1 ms, $0, offline)`,
    };
  }

  if (elapsedMs < 5) {
    return {
      id: "system0_latency",
      name: "System 0 engine",
      status: "WARN",
      detail: `Deterministic guardrail responded in ${elapsedMs} ms (target <1 ms)`,
    };
  }

  return {
    id: "system0_latency",
    name: "System 0 engine",
    status: "FAIL",
    detail: `System 0 latency ${elapsedMs} ms exceeded 5 ms threshold`,
  };
}

async function checkSystem1Status(options?: RunDoctorOptions): Promise<DoctorCheck> {
  const profile = resolveGuardianProfile();
  const resolved = await resolveSystem1Candidates(
    options?.configFilePath ? { configFilePath: options.configFilePath } : undefined,
  );

  if (resolved.candidates.length === 0) {
    return {
      id: "system1_status",
      name: "System 1 backend",
      status: "WARN",
      detail: `offline fail-safe active (profile=${profile} -> ${profile === "strict" ? "block" : "escalate"}). Connect LM Studio with \`tucana-code system1 set --lmstudio\``,
    };
  }

  const primary = resolved.candidates[0]!;
  if (primary.adapter === "jev-api") {
    return {
      id: "system1_status",
      name: "System 1 backend",
      status: "OK",
      detail: `Configured (${resolved.source}): jev-api (${primary.baseUrl}, model=${primary.model}) [profile=${profile}]`,
    };
  }

  const probe = await discoverSystem1Models({
    adapter: primary.adapter,
    baseUrl: primary.baseUrl,
    timeoutMs: 600,
    ...(options?.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
  });

  if (!probe.reachable) {
    return {
      id: "system1_status",
      name: "System 1 backend",
      status: "WARN",
      detail: `Configured (${resolved.source}): ${primary.adapter} (${primary.baseUrl}) is unreachable (${probe.error ?? "offline"}); fail-safe active [profile=${profile}]`,
    };
  }

  if (probe.models.length === 0) {
    return {
      id: "system1_status",
      name: "System 1 backend",
      status: "WARN",
      detail: `Configured (${resolved.source}): ${primary.adapter} (${primary.baseUrl}) reachable, but no models are loaded yet [profile=${profile}]`,
    };
  }

  const modelPreview = probe.models.slice(0, 3).join(", ");
  const extra = probe.models.length > 3 ? ` (+${probe.models.length - 3} more)` : "";
  const selectedNote = primary.modelExplicit ? `, active=${primary.model}` : "";
  return {
    id: "system1_status",
    name: "System 1 backend",
    status: "OK",
    detail: `Configured (${resolved.source}): ${primary.adapter} (${primary.baseUrl}${selectedNote}), loaded: ${modelPreview}${extra} [profile=${profile}]`,
  };
}

async function validateBudgetFile(budgetPath: string): Promise<{
  readonly ok: boolean;
  readonly summary: string;
}> {
  let raw: string;
  try {
    raw = await NodeFSP.readFile(budgetPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { ok: true, summary: `budget.json absent (${budgetPath})` };
    }
    return {
      ok: false,
      summary: `budget.json unreadable (${budgetPath}): ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return {
      ok: false,
      summary: `budget.json invalid JSON (${budgetPath}): ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, summary: `budget.json must be a JSON object (${budgetPath})` };
  }
  if (parsed.schemaVersion !== "0.1.0") {
    return {
      ok: false,
      summary: `budget.json unsupported schemaVersion "${String(parsed.schemaVersion)}" (${budgetPath})`,
    };
  }
  if (typeof parsed.currency !== "string" || !isSupportedCurrency(parsed.currency)) {
    return {
      ok: false,
      summary: `budget.json invalid currency "${String(parsed.currency)}" (${budgetPath})`,
    };
  }
  if (
    parsed.threadLimitUsd !== null &&
    parsed.threadLimitUsd !== undefined &&
    (typeof parsed.threadLimitUsd !== "number" ||
      !Number.isFinite(parsed.threadLimitUsd) ||
      parsed.threadLimitUsd < 0)
  ) {
    return { ok: false, summary: `budget.json invalid threadLimitUsd (${budgetPath})` };
  }
  if (
    parsed.dailyLimitUsd !== null &&
    parsed.dailyLimitUsd !== undefined &&
    (typeof parsed.dailyLimitUsd !== "number" ||
      !Number.isFinite(parsed.dailyLimitUsd) ||
      parsed.dailyLimitUsd < 0)
  ) {
    return { ok: false, summary: `budget.json invalid dailyLimitUsd (${budgetPath})` };
  }

  return { ok: true, summary: `budget.json valid (${parsed.currency})` };
}

async function validatePolicyFile(policyPath: string): Promise<{
  readonly ok: boolean;
  readonly summary: string;
}> {
  let raw: string;
  try {
    raw = await NodeFSP.readFile(policyPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { ok: true, summary: `policy-calibration.json absent (${policyPath})` };
    }
    return {
      ok: false,
      summary: `policy-calibration.json unreadable (${policyPath}): ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return {
      ok: false,
      summary: `policy-calibration.json invalid JSON (${policyPath}): ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      summary: `policy-calibration.json must be a JSON object (${policyPath})`,
    };
  }
  if (parsed.schema_version !== POLICY_CALIBRATION_SCHEMA_VERSION) {
    return {
      ok: false,
      summary: `policy-calibration.json unsupported schema_version "${String(parsed.schema_version)}" (${policyPath})`,
    };
  }
  if (
    !isPlainObject(parsed.recommended_noul_thresholds) ||
    typeof parsed.recommended_noul_thresholds.auto_allow_min !== "number" ||
    !Number.isFinite(parsed.recommended_noul_thresholds.auto_allow_min) ||
    typeof parsed.recommended_noul_thresholds.auto_block_max !== "number" ||
    !Number.isFinite(parsed.recommended_noul_thresholds.auto_block_max)
  ) {
    return {
      ok: false,
      summary: `policy-calibration.json invalid recommended_noul_thresholds (${policyPath})`,
    };
  }
  if (!Array.isArray(parsed.system0_rule_candidates)) {
    return {
      ok: false,
      summary: `policy-calibration.json missing system0_rule_candidates array (${policyPath})`,
    };
  }

  const loaded = parsePolicyCalibrationJson(raw, policyPath);
  return {
    ok: true,
    summary: `policy-calibration.json valid (${loaded.approvedRules.length} approved exact rules)`,
  };
}

async function checkConfigFiles(options?: RunDoctorOptions): Promise<DoctorCheck> {
  const budgetPath = options?.budgetFilePath ?? resolveDefaultBudgetPath();
  const policyPath = options?.policyFilePath ?? resolveDefaultPolicyPath();
  const [budgetRes, policyRes] = await Promise.all([
    validateBudgetFile(budgetPath),
    validatePolicyFile(policyPath),
  ]);

  const combined = `${budgetRes.summary}; ${policyRes.summary}`;
  return {
    id: "config_files",
    name: "Budget & policy files",
    status: budgetRes.ok && policyRes.ok ? "OK" : "FAIL",
    detail: combined,
  };
}

async function checkTraceWritable(traceFilePath?: string): Promise<DoctorCheck> {
  const resolvedTrace = traceFilePath ?? resolveDefaultTracePath();

  try {
    const stat = await NodeFSP.stat(resolvedTrace);
    if (!stat.isFile()) {
      return {
        id: "trace_writable",
        name: "Trace append-only path",
        status: "FAIL",
        detail: `Trace path ${resolvedTrace} exists but is not a regular file.`,
      };
    }
    await NodeFSP.access(resolvedTrace, NodeFS.constants.W_OK);
    return {
      id: "trace_writable",
      name: "Trace append-only path",
      status: "OK",
      detail: `Trace file is writable (W_OK, untouched): ${resolvedTrace}`,
    };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT") {
      return {
        id: "trace_writable",
        name: "Trace append-only path",
        status: "FAIL",
        detail: `Trace file not writable (${resolvedTrace}): ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  let cursor = NodePath.dirname(resolvedTrace);
  while (true) {
    try {
      const stat = await NodeFSP.stat(cursor);
      if (!stat.isDirectory()) {
        return {
          id: "trace_writable",
          name: "Trace append-only path",
          status: "FAIL",
          detail: `Trace parent path ${cursor} is not a directory.`,
        };
      }
      await NodeFSP.access(cursor, NodeFS.constants.W_OK | NodeFS.constants.X_OK);
      return {
        id: "trace_writable",
        name: "Trace append-only path",
        status: "OK",
        detail: `Trace file not yet created (${resolvedTrace}); directory is writable (W_OK): ${cursor}`,
      };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT") {
        const parent = NodePath.dirname(cursor);
        if (parent === cursor) {
          return {
            id: "trace_writable",
            name: "Trace append-only path",
            status: "FAIL",
            detail: `No existing parent directory found for ${resolvedTrace}.`,
          };
        }
        cursor = parent;
        continue;
      }
      return {
        id: "trace_writable",
        name: "Trace append-only path",
        status: "FAIL",
        detail: `Trace directory not writable (${cursor}): ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }
}

export async function runDoctor(options?: RunDoctorOptions): Promise<DoctorReport> {
  const [checks, detectedAgents, claudeHookStatus, codexHookStatus, geminiHookStatus] =
    await Promise.all([
      Promise.all([
        checkClaudeHook(options?.settingsFilePath, options?.pathEnv),
        Promise.resolve(checkSystem0Latency()),
        checkSystem1Status(options),
        checkConfigFiles(options),
        checkTraceWritable(options?.traceFilePath),
      ]),
      detectInstalledAgentClis({
        ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
        ...(options?.settingsFilePath ? { claudeSettingsPath: options.settingsFilePath } : {}),
        ...(options?.codexHooksFilePath ? { codexHooksPath: options.codexHooksFilePath } : {}),
        ...(options?.geminiSettingsFilePath
          ? { geminiSettingsPath: options.geminiSettingsFilePath }
          : {}),
      }),
      inspectAgentHookStatus({
        agent: "claude",
        ...(options?.settingsFilePath ? { configPath: options.settingsFilePath } : {}),
      }),
      inspectAgentHookStatus({
        agent: "codex",
        ...(options?.codexHooksFilePath ? { configPath: options.codexHooksFilePath } : {}),
      }),
      inspectAgentHookStatus({
        agent: "gemini",
        ...(options?.geminiSettingsFilePath ? { configPath: options.geminiSettingsFilePath } : {}),
      }),
    ]);

  const hookByAgent: Record<"claude" | "codex" | "gemini", AgentHookStatus> = {
    claude: claudeHookStatus,
    codex: codexHookStatus,
    gemini: geminiHookStatus,
  };
  const xaiConfigured = Boolean(process.env.XAI_API_KEY?.trim());
  const agents: DoctorAgentSummary[] = detectedAgents.map((agent) => {
    if (agent.id === "grok") {
      return {
        id: "grok",
        label: agent.label,
        installed: agent.installed,
        integrationKind: "shell_guard_byok",
        status: "shell_guard_byok",
        detail: xaiConfigured
          ? "Shell Guard (`tucana-code run -- <cmd>`) + xAI BYOK active (XAI_API_KEY set)"
          : "Shell Guard (`tucana-code run -- <cmd>`) + xAI rate cards ready (set XAI_API_KEY for BYOK)",
      };
    }
    const hook = hookByAgent[agent.id];
    return {
      id: agent.id,
      label: agent.label,
      installed: agent.installed,
      integrationKind: "native_hook",
      status: hook.status,
      detail: hook.detail,
    };
  });

  let ok = 0;
  let warn = 0;
  let fail = 0;
  for (const check of checks) {
    if (check.status === "OK") ok += 1;
    else if (check.status === "WARN") warn += 1;
    else fail += 1;
  }

  return {
    ok: fail === 0,
    checks,
    agents,
    summary: { ok, warn, fail },
  };
}

export function formatDoctorReport(report: DoctorReport): string {
  const lines = report.checks.map((check) => {
    const tag = check.status === "OK" ? "[OK]  " : check.status === "WARN" ? "[WARN]" : "[FAIL]";
    return `${tag} ${check.name}: ${check.detail}`;
  });
  if (report.agents && report.agents.length > 0) {
    lines.push("", "Big 4 Agent Integrations:");
    for (const agent of report.agents) {
      const tag =
        agent.status === "protected"
          ? "[ON]  "
          : agent.status === "observing"
            ? "[OBS] "
            : agent.status === "disabled_in_agent"
              ? "[WARN]"
              : agent.status === "shell_guard_byok"
                ? "[BYOK]"
                : "[--]  ";
      const installedTag = agent.installed ? "installed" : "not on PATH";
      lines.push(`  ${tag} ${agent.label} (${installedTag}): ${agent.detail}`);
    }
  }
  lines.push(
    "",
    `Doctor summary: ${report.summary.ok} OK, ${report.summary.warn} WARN, ${report.summary.fail} FAIL`,
  );
  return lines.join("\n") + "\n";
}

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

function printDoctorUsage(): void {
  process.stdout.write(
    [
      "Tucana Doctor CLI (@tucana/guardian)",
      "",
      "Usage:",
      "  doctor [--settings-file <path>] [--budget-file <path>] [--policy-file <path>] [--trace-file <path>] [--config-file <path>] [--json]",
      "",
    ].join("\n"),
  );
}

export async function runDoctorCli(args: ReadonlyArray<string>): Promise<void> {
  if (hasFlag(args, "--help") || hasFlag(args, "-h")) {
    printDoctorUsage();
    return;
  }

  const settingsFilePath = readFlagValue(args, "--settings-file");
  const budgetFilePath = readFlagValue(args, "--budget-file");
  const policyFilePath = readFlagValue(args, "--policy-file");
  const traceFilePath = readFlagValue(args, "--trace-file");
  const configFilePath = readFlagValue(args, "--config-file");

  const report = await runDoctor({
    ...(settingsFilePath ? { settingsFilePath } : {}),
    ...(budgetFilePath ? { budgetFilePath } : {}),
    ...(policyFilePath ? { policyFilePath } : {}),
    ...(traceFilePath ? { traceFilePath } : {}),
    ...(configFilePath ? { configFilePath } : {}),
  });

  if (hasFlag(args, "--json")) {
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  } else {
    process.stdout.write(formatDoctorReport(report));
  }
  process.exitCode = report.ok ? 0 : 1;
}
