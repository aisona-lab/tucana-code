// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS CLI package.
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import {
  isSupportedCurrency,
  resolveDefaultBudgetPath,
  resolveDefaultTracePath,
} from "./budget.ts";
import {
  detectAntigravityApp,
  detectInstalledAgentClis,
  inspectExecutableShebang,
  isNodeBinaryName,
  resolveAntigravityHooksFilePath,
  resolveCodexHooksFilePath,
  resolveGeminiSettingsFilePath,
} from "./environmentDetect.ts";
import {
  ANTIGRAVITY_HOOK_KEY,
  inspectAgentHookStatus,
  resolveEffectiveAgentHookStatus,
  type AgentHookStatus,
} from "./hooks.ts";
import { isTucanaHookCommand, resolveDefaultClaudeSettingsPath } from "./init.ts";
import {
  parsePolicyCalibrationJson,
  POLICY_CALIBRATION_SCHEMA_VERSION,
  resolveDefaultPolicyPath,
  resolveGuardianProfile,
} from "./policy.ts";
import { evaluateSystem0Command } from "./system0.ts";
import { discoverSystem1Models, resolveSystem1Candidates } from "./system1.ts";
import {
  verifyDecisionTraceChain,
  type TraceChainVerificationResult,
} from "./traceLedger.ts";

export type DoctorStatus = "OK" | "WARN" | "FAIL";

export interface DoctorCheck {
  readonly id:
    | "claude_hook"
    | "hook_gui_path"
    | "system0_latency"
    | "system1_status"
    | "config_files"
    | "trace_writable"
    | "trace_ledger";
  readonly name: string;
  readonly status: DoctorStatus;
  readonly detail: string;
}

export interface DoctorAgentSummary {
  readonly id: "antigravity" | "claude" | "codex" | "gemini" | "grok";
  readonly label: string;
  readonly installed: boolean;
  readonly integrationKind: "native_hook" | "shell_guard_byok";
  readonly status: string;
  readonly detail: string;
}

export type TraceLedgerVerificationResult = TraceChainVerificationResult;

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
  readonly antigravityHooksFilePath?: string;
  readonly budgetFilePath?: string;
  readonly policyFilePath?: string;
  readonly traceFilePath?: string;
  readonly configFilePath?: string;
  readonly homeDir?: string;
  readonly pathEnv?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly platform?: NodeJS.Platform;
  readonly systemBinDirs?: ReadonlyArray<string>;
  readonly antigravityAppPaths?: ReadonlyArray<string>;
  readonly fetchImpl?: typeof fetch;
  readonly verifyTraceChainImpl?: (
    traceFilePath: string,
  ) => Promise<TraceLedgerVerificationResult> | TraceLedgerVerificationResult;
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
      if (quote === '"' && ch === "\\" && i + 1 < command.length) {
        const next = command[i + 1]!;
        if (next === '"' || next === "\\" || next === "$" || next === "`") {
          current += next;
          i += 1;
          continue;
        }
      }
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
  claudeInstalled?: boolean,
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
      detail: `Hook uses "${binBase || "npx"}" (${foundCommand}), adding ~400ms-2s overhead and npm cache/network lookups per Bash call. Install globally (npm i -g tucana-code) and re-run \`tucana-code init\`, or point directly to \`<abs-path-to-node> <abs-path-to-bin.mjs> hook claude-pretool\`.`,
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

  if (claudeInstalled === false) {
    return {
      id: "claude_hook",
      name: "Claude PreToolUse hook",
      status: "WARN",
      detail: `Stale hook configured in ${settingsPath}, but Claude Code CLI was not detected; run \`tucana-code\` to reconcile or remove the unused hook.`,
    };
  }

  return {
    id: "claude_hook",
    name: "Claude PreToolUse hook",
    status: "OK",
    detail: `Configured (${foundCommand}); binary executable at ${resolvedBin}`,
  };
}

interface ConfiguredHookCommandEntry {
  readonly agentLabel: string;
  readonly event: string;
  readonly command: string;
}

function detectNodeManagerHint(filePath: string): string | null {
  const normalized = filePath.replace(/\\/g, "/");
  if (/\/\.nvm\//i.test(normalized)) return "nvm";
  if (/\/\.fnm\//i.test(normalized)) return "fnm";
  if (/\/\.volta\//i.test(normalized)) return "volta";
  if (/^\/opt\/homebrew\//i.test(normalized)) return "/opt/homebrew";
  if (/^\/usr\/local\//i.test(normalized)) return "/usr/local";
  return null;
}

function collectCommandsFromHookArray(
  entries: unknown,
  agentLabel: string,
  event: string,
  out: ConfiguredHookCommandEntry[],
): void {
  if (!Array.isArray(entries)) return;
  for (const entry of entries) {
    if (!isPlainObject(entry)) continue;
    if (typeof entry.command === "string" && isTucanaHookCommand(entry.command)) {
      out.push({ agentLabel, event, command: entry.command });
    }
    if (Array.isArray(entry.hooks)) {
      for (const item of entry.hooks) {
        if (
          isPlainObject(item) &&
          typeof item.command === "string" &&
          isTucanaHookCommand(item.command)
        ) {
          out.push({ agentLabel, event, command: item.command });
        }
      }
    }
  }
}

async function readJsonObjectSilently(filePath: string): Promise<Record<string, unknown> | null> {
  try {
    const raw = await NodeFSP.readFile(filePath, "utf8");
    const parsed: unknown = JSON.parse(raw);
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function collectConfiguredHookCommands(options?: {
  readonly claudeSettingsPath?: string;
  readonly codexHooksPath: string;
  readonly geminiSettingsPath: string;
  readonly antigravityHooksPath: string;
}): Promise<ReadonlyArray<ConfiguredHookCommandEntry>> {
  const claudePath = resolveDefaultClaudeSettingsPath(options?.claudeSettingsPath);
  const [antigravityJson, claudeJson, codexJson, geminiJson] = await Promise.all([
    options ? readJsonObjectSilently(options.antigravityHooksPath) : Promise.resolve(null),
    readJsonObjectSilently(claudePath),
    options ? readJsonObjectSilently(options.codexHooksPath) : Promise.resolve(null),
    options ? readJsonObjectSilently(options.geminiSettingsPath) : Promise.resolve(null),
  ]);

  const found: ConfiguredHookCommandEntry[] = [];

  if (antigravityJson && isPlainObject(antigravityJson[ANTIGRAVITY_HOOK_KEY])) {
    const group = antigravityJson[ANTIGRAVITY_HOOK_KEY];
    collectCommandsFromHookArray(group.PreToolUse, "Antigravity App", "PreToolUse", found);
    collectCommandsFromHookArray(group.PostToolUse, "Antigravity App", "PostToolUse", found);
    collectCommandsFromHookArray(group.Stop, "Antigravity App", "Stop", found);
  }

  if (claudeJson && isPlainObject(claudeJson.hooks)) {
    const hooks = claudeJson.hooks;
    collectCommandsFromHookArray(hooks.PreToolUse, "Claude Code", "PreToolUse", found);
    collectCommandsFromHookArray(hooks.PostToolUse, "Claude Code", "PostToolUse", found);
    collectCommandsFromHookArray(hooks.Stop, "Claude Code", "Stop", found);
  }

  if (codexJson) {
    collectCommandsFromHookArray(codexJson.PreToolUse, "Codex CLI", "PreToolUse", found);
    collectCommandsFromHookArray(codexJson.PostToolUse, "Codex CLI", "PostToolUse", found);
    if (isPlainObject(codexJson.hooks)) {
      collectCommandsFromHookArray(codexJson.hooks.PreToolUse, "Codex CLI", "PreToolUse", found);
      collectCommandsFromHookArray(codexJson.hooks.PostToolUse, "Codex CLI", "PostToolUse", found);
    }
  }

  if (geminiJson && isPlainObject(geminiJson.hooks)) {
    const hooks = geminiJson.hooks;
    collectCommandsFromHookArray(hooks.BeforeTool, "Gemini CLI", "BeforeTool", found);
    collectCommandsFromHookArray(hooks.AfterTool, "Gemini CLI", "AfterTool", found);
  }

  return found;
}

async function evaluateHookCommandGuiSafety(
  entry: ConfiguredHookCommandEntry,
): Promise<string | null> {
  const tokens = extractCommandTokens(entry.command);
  const binToken = tokens[0] ?? "";
  if (!binToken) {
    return `${entry.agentLabel} (${entry.event}) has an empty hook command`;
  }

  const binBase = NodePath.basename(binToken).toLowerCase();
  if (
    binBase === "npx" ||
    binBase === "pnpx" ||
    binBase === "bunx" ||
    /\bnpx\b/i.test(entry.command)
  ) {
    return `${entry.agentLabel} (${entry.event}) invokes "${binBase || "npx"}" (PATH-dependent and slow)`;
  }

  if (!NodePath.isAbsolute(binToken)) {
    return `${entry.agentLabel} (${entry.event}) uses bare/relative "${binToken}" instead of an absolute node/binary path`;
  }

  if (isNodeBinaryName(binToken)) {
    const scriptToken = tokens[1] && !tokens[1].startsWith("-") ? tokens[1] : "";
    if (!scriptToken) {
      return `${entry.agentLabel} (${entry.event}) invokes "${binToken}" without an absolute entrypoint script`;
    }
    if (!NodePath.isAbsolute(scriptToken)) {
      return `${entry.agentLabel} (${entry.event}) invokes "${binToken}" with relative script path "${scriptToken}"`;
    }
    return null;
  }

  const realPath = await NodeFSP.realpath(binToken).catch(() => binToken);
  const shebangInfo = await inspectExecutableShebang(realPath);
  if (shebangInfo.usesEnvNodeShebang || shebangInfo.isNodeScript) {
    const managerHint = detectNodeManagerHint(binToken) ?? detectNodeManagerHint(realPath);
    const managerNote = managerHint ? ` under ${managerHint}` : "";
    const reason = shebangInfo.usesEnvNodeShebang
      ? 'target uses "#!/usr/bin/env node"'
      : "target is a Node script";
    return `${entry.agentLabel} (${entry.event}) invokes "${binToken}" directly without an absolute node prefix (${reason}${managerNote})`;
  }

  return null;
}

async function checkHookGuiPath(paths: {
  readonly claudeSettingsPath?: string;
  readonly codexHooksPath: string;
  readonly geminiSettingsPath: string;
  readonly antigravityHooksPath: string;
}): Promise<DoctorCheck> {
  const configured = await collectConfiguredHookCommands(paths);
  if (configured.length === 0) {
    return {
      id: "hook_gui_path",
      name: "GUI launchd PATH safety",
      status: "OK",
      detail:
        "No native hooks configured yet; run `tucana-code init` to install GUI-safe absolute hooks.",
    };
  }

  const issues: string[] = [];
  const checkedAgents = new Set<string>();
  for (const entry of configured) {
    checkedAgents.add(entry.agentLabel);
    const issue = await evaluateHookCommandGuiSafety(entry);
    if (issue) {
      issues.push(issue);
    }
  }

  if (issues.length > 0) {
    return {
      id: "hook_gui_path",
      name: "GUI launchd PATH safety",
      status: "WARN",
      detail: `${issues.length}/${configured.length} hook command(s) may fail under minimal GUI PATH (/usr/bin:/bin): ${issues.join("; ")}. Run \`tucana-code init\` to resync hooks with absolute <node> <bin.mjs> paths.`,
    };
  }

  return {
    id: "hook_gui_path",
    name: "GUI launchd PATH safety",
    status: "OK",
    detail: `All ${configured.length} configured hook command(s) (${Array.from(checkedAgents).join(", ")}) use GUI-safe absolute paths`,
  };
}

export async function inspectTraceLedgerFile(
  traceFilePath: string,
): Promise<TraceLedgerVerificationResult> {
  return verifyDecisionTraceChain(traceFilePath);
}

async function checkTraceLedger(options?: RunDoctorOptions): Promise<DoctorCheck> {
  const resolvedTrace = options?.traceFilePath ?? resolveDefaultTracePath();
  const verifier = options?.verifyTraceChainImpl ?? verifyDecisionTraceChain;
  const result = await verifier(resolvedTrace);

  if (!result.valid) {
    const loc = result.firstError?.line ? ` at line ${result.firstError.line}` : "";
    const reason = result.firstError?.reason ?? "hash chain verification failed";
    return {
      id: "trace_ledger",
      name: "Trace ledger integrity",
      status: "FAIL",
      detail: `Integrity check failed${loc}: ${reason} (${resolvedTrace})`,
    };
  }

  if (!result.exists) {
    return {
      id: "trace_ledger",
      name: "Trace ledger integrity",
      status: "OK",
      detail: `Trace file not yet created (ready for SHA-256 hash chaining): ${resolvedTrace}`,
    };
  }

  if (result.totalLines === 0) {
    return {
      id: "trace_ledger",
      name: "Trace ledger integrity",
      status: "OK",
      detail: `Trace ledger readable (0 entries; ready for SHA-256 hash chaining): ${resolvedTrace}`,
    };
  }

  if (result.chainedLines > 0) {
    const legacyNote =
      result.legacyLines > 0 ? ` (+${result.legacyLines} legacy pre-chain)` : "";
    const tailPreview = result.tailSha256 ? result.tailSha256.slice(0, 12) : "none";
    return {
      id: "trace_ledger",
      name: "Trace ledger integrity",
      status: "OK",
      detail: `Verified ${result.chainedLines} SHA-256 chained trace(s)${legacyNote} (tail ${tailPreview}…): ${resolvedTrace}`,
    };
  }

  return {
    id: "trace_ledger",
    name: "Trace ledger integrity",
    status: "WARN",
    detail: `Readable (${result.legacyLines} legacy unchained trace(s), no SHA-256 metadata.entry_sha256 entries yet): ${resolvedTrace}`,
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
      status: "OK",
      detail: `Offline fail-safe active ($0, profile=${profile} -> ${profile === "strict" ? "block" : "escalate"}). Gray-zone commands ask you; optional local AI via \`tucana-code system1 set --mlx|--lmstudio\`.`,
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
  const homeDir = options?.homeDir?.trim() || NodeOS.homedir();
  const env = options?.env ?? process.env;
  const effectiveClaudeSettingsPath =
    options?.settingsFilePath ??
    (options?.homeDir ? NodePath.join(homeDir, ".claude", "settings.json") : undefined);
  const effectiveCodexHooksPath = resolveCodexHooksFilePath({
    ...(options?.codexHooksFilePath ? { explicitPath: options.codexHooksFilePath } : {}),
    homeDir,
    env,
  });
  const effectiveGeminiSettingsPath = resolveGeminiSettingsFilePath({
    ...(options?.geminiSettingsFilePath ? { explicitPath: options.geminiSettingsFilePath } : {}),
    homeDir,
  });
  const effectiveAntigravityHooksPath = resolveAntigravityHooksFilePath({
    ...(options?.antigravityHooksFilePath
      ? { explicitPath: options.antigravityHooksFilePath }
      : {}),
    homeDir,
  });

  const [
    detectedAntigravity,
    detectedAgents,
    antigravityHookStatus,
    claudeHookStatus,
    codexHookStatus,
    geminiHookStatus,
    hookGuiCheck,
    system0Check,
    system1Check,
    configCheck,
    traceWritableCheck,
    traceLedgerCheck,
  ] = await Promise.all([
    detectAntigravityApp({
      homeDir,
      env,
      hooksFilePath: effectiveAntigravityHooksPath,
      ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
      ...(options?.platform !== undefined ? { platform: options.platform } : {}),
      ...(options?.systemBinDirs !== undefined ? { systemBinDirs: options.systemBinDirs } : {}),
      ...(options?.antigravityAppPaths !== undefined
        ? { appPaths: options.antigravityAppPaths }
        : {}),
    }),
    detectInstalledAgentClis({
      ...(options?.pathEnv !== undefined ? { pathEnv: options.pathEnv } : {}),
      homeDir,
      env,
      ...(options?.platform !== undefined ? { platform: options.platform } : {}),
      ...(options?.systemBinDirs !== undefined ? { systemBinDirs: options.systemBinDirs } : {}),
      ...(effectiveClaudeSettingsPath ? { claudeSettingsPath: effectiveClaudeSettingsPath } : {}),
      codexHooksPath: effectiveCodexHooksPath,
      geminiSettingsPath: effectiveGeminiSettingsPath,
    }),
    inspectAgentHookStatus({
      agent: "antigravity",
      configPath: effectiveAntigravityHooksPath,
      homeDir,
      env,
    }),
    inspectAgentHookStatus({
      agent: "claude",
      ...(effectiveClaudeSettingsPath ? { configPath: effectiveClaudeSettingsPath } : {}),
      homeDir,
      env,
    }),
    inspectAgentHookStatus({
      agent: "codex",
      configPath: effectiveCodexHooksPath,
      homeDir,
      env,
    }),
    inspectAgentHookStatus({
      agent: "gemini",
      configPath: effectiveGeminiSettingsPath,
      homeDir,
      env,
    }),
    checkHookGuiPath({
      ...(effectiveClaudeSettingsPath ? { claudeSettingsPath: effectiveClaudeSettingsPath } : {}),
      codexHooksPath: effectiveCodexHooksPath,
      geminiSettingsPath: effectiveGeminiSettingsPath,
      antigravityHooksPath: effectiveAntigravityHooksPath,
    }),
    Promise.resolve(checkSystem0Latency()),
    checkSystem1Status(options),
    checkConfigFiles(options),
    checkTraceWritable(options?.traceFilePath),
    checkTraceLedger(options),
  ]);

  const claudeInstalled = detectedAgents.find((a) => a.id === "claude")?.installed ?? false;
  const claudeHookCheck = await checkClaudeHook(
    effectiveClaudeSettingsPath,
    options?.pathEnv,
    claudeInstalled,
  );
  const checks: DoctorCheck[] = [
    claudeHookCheck,
    hookGuiCheck,
    system0Check,
    system1Check,
    configCheck,
    traceWritableCheck,
    traceLedgerCheck,
  ];

  const hookByAgent: Record<"claude" | "codex" | "gemini", AgentHookStatus> = {
    claude: claudeHookStatus,
    codex: codexHookStatus,
    gemini: geminiHookStatus,
  };
  const effectiveAntigravityHook = resolveEffectiveAgentHookStatus(
    antigravityHookStatus,
    detectedAntigravity.installed,
  );
  const xaiConfigured = Boolean(env.XAI_API_KEY?.trim());
  const agents: DoctorAgentSummary[] = [
    {
      id: "antigravity",
      label: detectedAntigravity.label,
      installed: detectedAntigravity.installed,
      integrationKind: "native_hook",
      status: effectiveAntigravityHook.status,
      detail: effectiveAntigravityHook.detail,
    },
    ...detectedAgents.map((agent): DoctorAgentSummary => {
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
      const effectiveHook = resolveEffectiveAgentHookStatus(hookByAgent[agent.id], agent.installed);
      return {
        id: agent.id,
        label: agent.label,
        installed: agent.installed,
        integrationKind: "native_hook",
        status: effectiveHook.status,
        detail: effectiveHook.detail,
      };
    }),
  ];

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
    lines.push("", "Agent Integrations:");
    for (const agent of report.agents) {
      const tag =
        agent.status === "stale_hook"
          ? "[WARN]"
          : agent.status === "shell_guard_byok"
            ? "[BYOK]"
            : !agent.installed
              ? "[--]  "
              : agent.status === "protected"
                ? "[ON]  "
                : agent.status === "observing"
                  ? "[OBS] "
                  : agent.status === "disabled_in_agent"
                    ? "[WARN]"
                    : "[--]  ";
      const installedTag =
        agent.id === "antigravity"
          ? agent.installed
            ? "detected"
            : "not detected"
          : agent.installed
            ? "installed"
            : "not installed";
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
      "  doctor [--settings-file <path>] [--codex-hooks-file <path>] [--gemini-settings-file <path>] [--antigravity-hooks-file <path>] [--budget-file <path>] [--policy-file <path>] [--trace-file <path>] [--config-file <path>] [--json]",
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
  const codexHooksFilePath = readFlagValue(args, "--codex-hooks-file");
  const geminiSettingsFilePath = readFlagValue(args, "--gemini-settings-file");
  const antigravityHooksFilePath = readFlagValue(args, "--antigravity-hooks-file");
  const budgetFilePath = readFlagValue(args, "--budget-file");
  const policyFilePath = readFlagValue(args, "--policy-file");
  const traceFilePath = readFlagValue(args, "--trace-file");
  const configFilePath = readFlagValue(args, "--config-file");

  const report = await runDoctor({
    ...(settingsFilePath ? { settingsFilePath } : {}),
    ...(codexHooksFilePath ? { codexHooksFilePath } : {}),
    ...(geminiSettingsFilePath ? { geminiSettingsFilePath } : {}),
    ...(antigravityHooksFilePath ? { antigravityHooksFilePath } : {}),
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
