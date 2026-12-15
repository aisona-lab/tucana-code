// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off globalConsole:off cryptoRandomUUID:off globalRandom:off -- Zero-Effect pure Node/TS module.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import {
  DECISION_TRACE_SCHEMA_VERSION,
  type DecisionTraceRecord,
} from "@tucana/jev-core";

import { resolveDefaultTracePath } from "../budget.ts";
import type { ApprovedSystem0Rule } from "../policy.ts";
import { evaluateSystem0Command, type System0Verdict } from "../system0.ts";
import { appendChainedDecisionTraceJsonl } from "../traceLedger.ts";

export type ObjectiveVerifierKind =
  | "test"
  | "typecheck"
  | "lint"
  | "build"
  | "terraform_validate"
  | "terraform_plan"
  | "json_schema"
  | "custom_command";

export type ObjectiveVerifierStatus =
  | "pass"
  | "fail"
  | "skipped_missing_tool"
  | "blocked_system0";

export interface ObjectiveVerifierSpec {
  readonly id?: string;
  readonly kind: ObjectiveVerifierKind;
  readonly command?: string;
  readonly args?: ReadonlyArray<string>;
  readonly cwd?: string;
  readonly timeoutMs?: number;
  readonly requiredTool?: string;
  readonly allowShell?: boolean;
  readonly schema?: Readonly<Record<string, unknown>>;
  readonly schemaPath?: string;
  readonly targetPath?: string;
  readonly targetData?: unknown;
  readonly approvedRules?: ReadonlyArray<ApprovedSystem0Rule>;
}

export interface RunObjectiveVerifiersOptions {
  readonly cwd?: string;
  readonly timeoutMs?: number;
  readonly threadId?: string;
  readonly model?: string;
  readonly traceFilePath?: string;
  readonly skipTraceWrite?: boolean;
  readonly approvedRules?: ReadonlyArray<ApprovedSystem0Rule>;
  readonly pathEnv?: string;
  readonly toolCheckOverride?: (tool: string) => boolean;
  readonly allowMissingTools?: boolean;
}

export interface ObjectiveVerifierResult {
  readonly id: string;
  readonly kind: ObjectiveVerifierKind;
  readonly command?: string;
  readonly status: ObjectiveVerifierStatus;
  readonly exitCode: number | null;
  readonly missingTool?: string;
  readonly system0Verdict?: System0Verdict;
  readonly system0RuleId?: string;
  readonly stdout: string;
  readonly stderr: string;
  readonly reason: string;
  readonly durationMs: number;
  readonly timedOut?: boolean;
  readonly validationErrors?: ReadonlyArray<string>;
  readonly traceId?: string;
}

export interface ObjectiveVerifierSuiteResult {
  readonly ok: boolean;
  readonly allPassed: boolean;
  readonly hasFailures: boolean;
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly skippedMissingTool: number;
  readonly blockedSystem0: number;
  readonly results: ReadonlyArray<ObjectiveVerifierResult>;
}

const DEFAULT_VERIFIER_TIMEOUT_MS = 30_000;
const MAX_CAPTURE_CHARS = 8192;
const MUTATING_TERRAFORM_RE =
  /\b(?:terraform|tofu)\s+(?:apply|destroy|import|taint|untaint|force-unlock|state\s+(?:rm|mv|push|replace-provider))\b/iu;

function defaultCommandForKind(spec: ObjectiveVerifierSpec): string | undefined {
  const tool = spec.requiredTool?.trim();
  switch (spec.kind) {
    case "test":
      return "corepack pnpm test";
    case "typecheck":
      return "corepack pnpm run typecheck";
    case "lint":
      return "corepack pnpm run lint";
    case "build":
      return "corepack pnpm run build";
    case "terraform_validate":
      return `${tool && tool.length > 0 ? tool : "terraform"} validate`;
    case "terraform_plan":
      return `${tool && tool.length > 0 ? tool : "terraform"} plan -input=false -no-color`;
    case "json_schema":
    case "custom_command":
      return undefined;
  }
}

interface ParsedCommandTokens {
  readonly tokens: ReadonlyArray<string>;
  readonly hasUnquotedShellOps: boolean;
}

function tokenizeCommand(command: string): ParsedCommandTokens {
  const tokens: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  let escaped = false;
  let hasUnquotedShellOps = false;
  let tokenStarted = false;

  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i]!;

    if (escaped) {
      current += ch;
      escaped = false;
      tokenStarted = true;
      continue;
    }

    if (quote === "'") {
      if (ch === "'") {
        quote = null;
      } else {
        current += ch;
      }
      tokenStarted = true;
      continue;
    }

    if (quote === '"') {
      if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        quote = null;
      } else {
        current += ch;
      }
      tokenStarted = true;
      continue;
    }

    if (ch === "\\") {
      escaped = true;
      tokenStarted = true;
      continue;
    }

    if (ch === "'" || ch === '"') {
      quote = ch;
      tokenStarted = true;
      continue;
    }

    if (ch === ";" || ch === "|" || ch === "&" || ch === ">" || ch === "<" || ch === "`") {
      hasUnquotedShellOps = true;
    } else if (ch === "$" && command[i + 1] === "(") {
      hasUnquotedShellOps = true;
    }

    if (/\s/u.test(ch)) {
      if (tokenStarted) {
        tokens.push(current);
        current = "";
        tokenStarted = false;
      }
      continue;
    }

    current += ch;
    tokenStarted = true;
  }

  if (tokenStarted) {
    tokens.push(current);
  }

  return { tokens, hasUnquotedShellOps };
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

async function findExecutableInPath(
  tool: string,
  pathEnv: string,
  override?: (tool: string) => boolean,
): Promise<boolean> {
  if (override) {
    return override(tool);
  }
  const trimmed = tool.trim();
  if (trimmed.length === 0) return false;

  if (trimmed.includes("/") || trimmed.includes("\\")) {
    return isExecutableFile(trimmed);
  }

  const dirs = pathEnv.split(NodePath.delimiter).filter((d) => d.trim().length > 0);
  const exts =
    // oxlint-disable-next-line tucana/no-global-process-runtime -- Zero-Effect pure Node/TS module.
    process.platform === "win32"
      ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";")
      : [""];

  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = NodePath.join(dir, `${trimmed}${ext}`);
      if (await isExecutableFile(candidate)) {
        return true;
      }
    }
  }
  return false;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function jsonTypeMatches(value: unknown, expectedType: string): boolean {
  switch (expectedType) {
    case "null":
      return value === null;
    case "boolean":
      return typeof value === "boolean";
    case "string":
      return typeof value === "string";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "array":
      return Array.isArray(value);
    case "object":
      return isPlainObject(value);
    default:
      return true;
  }
}

function deepEquals(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEquals(a[i], b[i])) return false;
    }
    return true;
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    for (const key of keysA) {
      if (!Object.hasOwn(b, key) || !deepEquals(a[key], b[key])) return false;
    }
    return true;
  }
  return false;
}

function resolveJsonPointer(rootSchema: Record<string, unknown>, ref: string): unknown {
  if (!ref.startsWith("#/")) return undefined;
  const segments = ref
    .slice(2)
    .split("/")
    .map((s) => s.replace(/~1/gu, "/").replace(/~0/gu, "~"));
  let cursor: unknown = rootSchema;
  for (const seg of segments) {
    if (!isPlainObject(cursor) || !Object.hasOwn(cursor, seg)) return undefined;
    cursor = cursor[seg];
  }
  return cursor;
}

function validateAgainstJsonSchema(
  value: unknown,
  schema: unknown,
  rootSchema: Record<string, unknown>,
  path: string,
  errors: string[],
): void {
  if (typeof schema === "boolean") {
    if (!schema) {
      errors.push(`${path}: value disallowed by false schema`);
    }
    return;
  }
  if (!isPlainObject(schema)) return;

  if (typeof schema.$ref === "string") {
    const resolved = resolveJsonPointer(rootSchema, schema.$ref);
    if (resolved !== undefined) {
      validateAgainstJsonSchema(value, resolved, rootSchema, path, errors);
      return;
    }
  }

  if (schema.const !== undefined && !deepEquals(value, schema.const)) {
    errors.push(`${path}: expected constant ${JSON.stringify(schema.const)}`);
  }

  if (Array.isArray(schema.enum)) {
    const matched = schema.enum.some((opt) => deepEquals(value, opt));
    if (!matched) {
      errors.push(`${path}: value must be one of enum ${JSON.stringify(schema.enum)}`);
    }
  }

  if (typeof schema.type === "string") {
    if (!jsonTypeMatches(value, schema.type)) {
      errors.push(`${path}: expected type ${schema.type}`);
      return;
    }
  } else if (Array.isArray(schema.type)) {
    const types = schema.type.filter((t): t is string => typeof t === "string");
    if (types.length > 0 && !types.some((t) => jsonTypeMatches(value, t))) {
      errors.push(`${path}: expected one of types [${types.join(", ")}]`);
      return;
    }
  }

  if (typeof value === "string") {
    if (typeof schema.minLength === "number" && value.length < schema.minLength) {
      errors.push(`${path}: string length ${value.length} < minLength ${schema.minLength}`);
    }
    if (typeof schema.maxLength === "number" && value.length > schema.maxLength) {
      errors.push(`${path}: string length ${value.length} > maxLength ${schema.maxLength}`);
    }
    if (typeof schema.pattern === "string") {
      const re = new RegExp(schema.pattern, "u");
      if (!re.test(value)) {
        errors.push(`${path}: string does not match pattern ${schema.pattern}`);
      }
    }
    if (schema.format === "date-time") {
      const isoDateTimeRe = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u;
      if (!isoDateTimeRe.test(value) || !Number.isFinite(Date.parse(value))) {
        errors.push(`${path}: invalid date-time format "${value}"`);
      }
    }
  }

  if (typeof value === "number") {
    if (typeof schema.minimum === "number" && value < schema.minimum) {
      errors.push(`${path}: number ${value} < minimum ${schema.minimum}`);
    }
    if (typeof schema.maximum === "number" && value > schema.maximum) {
      errors.push(`${path}: number ${value} > maximum ${schema.maximum}`);
    }
    if (typeof schema.exclusiveMinimum === "number" && value <= schema.exclusiveMinimum) {
      errors.push(`${path}: number ${value} <= exclusiveMinimum ${schema.exclusiveMinimum}`);
    }
    if (typeof schema.exclusiveMaximum === "number" && value >= schema.exclusiveMaximum) {
      errors.push(`${path}: number ${value} >= exclusiveMaximum ${schema.exclusiveMaximum}`);
    }
    if (
      typeof schema.multipleOf === "number" &&
      schema.multipleOf > 0 &&
      Math.abs(value % schema.multipleOf) > 1e-9
    ) {
      errors.push(`${path}: number ${value} is not multipleOf ${schema.multipleOf}`);
    }
  }

  if (Array.isArray(value)) {
    if (typeof schema.minItems === "number" && value.length < schema.minItems) {
      errors.push(`${path}: array length ${value.length} < minItems ${schema.minItems}`);
    }
    if (typeof schema.maxItems === "number" && value.length > schema.maxItems) {
      errors.push(`${path}: array length ${value.length} > maxItems ${schema.maxItems}`);
    }
    if (schema.items !== undefined) {
      for (let i = 0; i < value.length; i += 1) {
        validateAgainstJsonSchema(value[i], schema.items, rootSchema, `${path}[${i}]`, errors);
      }
    }
  }

  if (isPlainObject(value)) {
    const properties = isPlainObject(schema.properties) ? schema.properties : undefined;
    if (Array.isArray(schema.required)) {
      for (const reqKey of schema.required) {
        if (typeof reqKey === "string" && !Object.hasOwn(value, reqKey)) {
          errors.push(`${path}: missing required property "${reqKey}"`);
        }
      }
    }

    for (const [propKey, propVal] of Object.entries(value)) {
      if (properties && Object.hasOwn(properties, propKey)) {
        validateAgainstJsonSchema(
          propVal,
          properties[propKey],
          rootSchema,
          `${path}.${propKey}`,
          errors,
        );
      } else if (schema.additionalProperties === false) {
        errors.push(`${path}: unexpected additional property "${propKey}"`);
      } else if (isPlainObject(schema.additionalProperties)) {
        validateAgainstJsonSchema(
          propVal,
          schema.additionalProperties,
          rootSchema,
          `${path}.${propKey}`,
          errors,
        );
      }
    }
  }

  if (Array.isArray(schema.allOf)) {
    for (const sub of schema.allOf) {
      validateAgainstJsonSchema(value, sub, rootSchema, path, errors);
    }
  }

  if (Array.isArray(schema.anyOf)) {
    const anyMatched = schema.anyOf.some((sub) => {
      const subErrors: string[] = [];
      validateAgainstJsonSchema(value, sub, rootSchema, path, subErrors);
      return subErrors.length === 0;
    });
    if (!anyMatched) {
      errors.push(`${path}: failed anyOf constraint`);
    }
  }

  if (Array.isArray(schema.oneOf)) {
    let matchCount = 0;
    for (const sub of schema.oneOf) {
      const subErrors: string[] = [];
      validateAgainstJsonSchema(value, sub, rootSchema, path, subErrors);
      if (subErrors.length === 0) matchCount += 1;
    }
    if (matchCount !== 1) {
      errors.push(`${path}: expected exactly 1 oneOf match, got ${matchCount}`);
    }
  }

  if (schema.not !== undefined) {
    const notErrors: string[] = [];
    validateAgainstJsonSchema(value, schema.not, rootSchema, path, notErrors);
    if (notErrors.length === 0) {
      errors.push(`${path}: value matched disallowed 'not' schema`);
    }
  }
}

async function runJsonSchemaVerifier(
  id: string,
  spec: ObjectiveVerifierSpec,
  cwd: string,
  startTime: number,
): Promise<ObjectiveVerifierResult> {
  let schemaObj: Record<string, unknown> | undefined = spec.schema
    ? { ...spec.schema }
    : undefined;
  if (!schemaObj && spec.schemaPath) {
    const resolvedSchemaPath = NodePath.isAbsolute(spec.schemaPath)
      ? spec.schemaPath
      : NodePath.resolve(cwd, spec.schemaPath);
    try {
      const raw = await NodeFSP.readFile(resolvedSchemaPath, "utf8");
      const parsed: unknown = JSON.parse(raw);
      if (!isPlainObject(parsed)) {
        return {
          id,
          kind: "json_schema",
          status: "fail",
          exitCode: 1,
          stdout: "",
          stderr: `Schema at ${resolvedSchemaPath} is not a JSON object`,
          reason: "Invalid JSON schema object",
          durationMs: Number((performance.now() - startTime).toFixed(3)),
        };
      }
      schemaObj = parsed;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        id,
        kind: "json_schema",
        status: "fail",
        exitCode: 1,
        stdout: "",
        stderr: msg,
        reason: `Failed to read JSON schema: ${msg}`,
        durationMs: Number((performance.now() - startTime).toFixed(3)),
      };
    }
  }

  if (!schemaObj) {
    return {
      id,
      kind: "json_schema",
      status: "fail",
      exitCode: 1,
      stdout: "",
      stderr: "Missing schema or schemaPath",
      reason: "json_schema verifier requires schema or schemaPath",
      durationMs: Number((performance.now() - startTime).toFixed(3)),
    };
  }

  let targetData: unknown = spec.targetData;
  if (targetData === undefined && spec.targetPath) {
    const resolvedTargetPath = NodePath.isAbsolute(spec.targetPath)
      ? spec.targetPath
      : NodePath.resolve(cwd, spec.targetPath);
    try {
      const raw = await NodeFSP.readFile(resolvedTargetPath, "utf8");
      targetData = JSON.parse(raw);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        id,
        kind: "json_schema",
        status: "fail",
        exitCode: 1,
        stdout: "",
        stderr: msg,
        reason: `Failed to parse target JSON: ${msg}`,
        durationMs: Number((performance.now() - startTime).toFixed(3)),
      };
    }
  }

  if (targetData === undefined) {
    return {
      id,
      kind: "json_schema",
      status: "fail",
      exitCode: 1,
      stdout: "",
      stderr: "Missing targetData or targetPath",
      reason: "json_schema verifier requires targetData or targetPath",
      durationMs: Number((performance.now() - startTime).toFixed(3)),
    };
  }

  const errors: string[] = [];
  validateAgainstJsonSchema(targetData, schemaObj, schemaObj, "$", errors);
  const durationMs = Number((performance.now() - startTime).toFixed(3));

  if (errors.length === 0) {
    return {
      id,
      kind: "json_schema",
      status: "pass",
      exitCode: 0,
      stdout: "JSON schema validation passed",
      stderr: "",
      reason: "JSON payload matches schema constraints",
      durationMs,
      validationErrors: [],
    };
  }

  return {
    id,
    kind: "json_schema",
    status: "fail",
    exitCode: 1,
    stdout: "",
    stderr: errors.join("\n"),
    reason: `JSON schema validation failed with ${errors.length} error(s): ${errors[0] ?? ""}`,
    durationMs,
    validationErrors: errors,
  };
}

function appendBoundedOutput(current: string, chunk: string): string {
  if (current.length >= MAX_CAPTURE_CHARS) return current;
  return `${current}${chunk}`.slice(0, MAX_CAPTURE_CHARS);
}

async function spawnCommandProcess(input: {
  readonly bin: string;
  readonly args: ReadonlyArray<string>;
  readonly useShell: boolean;
  readonly rawCommand: string;
  readonly cwd: string;
  readonly timeoutMs: number;
}): Promise<{
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
  readonly spawnErrorCode?: string;
  readonly spawnErrorMessage?: string;
}> {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;

    const child = input.useShell
      ? NodeChildProcess.spawn("/bin/sh", ["-c", input.rawCommand], {
          cwd: input.cwd,
          stdio: ["ignore", "pipe", "pipe"],
        })
      : NodeChildProcess.spawn(input.bin, [...input.args], {
          cwd: input.cwd,
          shell: false,
          stdio: ["ignore", "pipe", "pipe"],
        });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, input.timeoutMs);

    child.stdout?.on("data", (chunk: Buffer | string) => {
      stdout = appendBoundedOutput(
        stdout,
        typeof chunk === "string" ? chunk : chunk.toString("utf8"),
      );
    });

    child.stderr?.on("data", (chunk: Buffer | string) => {
      stderr = appendBoundedOutput(
        stderr,
        typeof chunk === "string" ? chunk : chunk.toString("utf8"),
      );
    });

    child.on("error", (err: NodeJS.ErrnoException) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        exitCode: null,
        stdout,
        stderr,
        timedOut,
        ...(err.code ? { spawnErrorCode: err.code } : {}),
        spawnErrorMessage: err.message,
      });
    });

    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        exitCode: code,
        stdout,
        stderr,
        timedOut,
      });
    });
  });
}

async function runSingleVerifier(
  spec: ObjectiveVerifierSpec,
  index: number,
  options: RunObjectiveVerifiersOptions,
): Promise<ObjectiveVerifierResult> {
  const start = performance.now();
  const id = spec.id ?? `${spec.kind}-${index + 1}`;
  const cwd = spec.cwd ?? options.cwd ?? process.cwd();
  const timeoutMs = Math.max(
    100,
    spec.timeoutMs ?? options.timeoutMs ?? DEFAULT_VERIFIER_TIMEOUT_MS,
  );
  const pathEnv = options.pathEnv ?? process.env.PATH ?? "";
  const approvedRules = spec.approvedRules ?? options.approvedRules;

  if (
    spec.kind === "json_schema" &&
    (spec.schema !== undefined ||
      spec.schemaPath !== undefined ||
      spec.targetData !== undefined ||
      spec.targetPath !== undefined ||
      !spec.command)
  ) {
    return runJsonSchemaVerifier(id, spec, cwd, start);
  }

  const baseCommand = spec.command?.trim() || defaultCommandForKind(spec);
  if (!baseCommand) {
    return {
      id,
      kind: spec.kind,
      status: "fail",
      exitCode: 1,
      stdout: "",
      stderr: `Missing command for verifier kind "${spec.kind}"`,
      reason: `Verifier "${id}" has no command configured`,
      durationMs: Number((performance.now() - start).toFixed(3)),
    };
  }

  const fullCommand =
    spec.args && spec.args.length > 0 ? `${baseCommand} ${spec.args.join(" ")}`.trim() : baseCommand;

  // ALWAYS evaluate with deterministic System 0 before checking PATH or spawning.
  const s0 = evaluateSystem0Command(
    fullCommand,
    cwd,
    approvedRules ? { approvedRules } : undefined,
  );
  if (s0.verdict === "block") {
    return {
      id,
      kind: spec.kind,
      command: fullCommand,
      status: "blocked_system0",
      exitCode: null,
      system0Verdict: s0.verdict,
      system0RuleId: s0.ruleId,
      stdout: "",
      stderr: "",
      reason: `Blocked by System 0 [${s0.ruleId}]: ${s0.reason}`,
      durationMs: Number((performance.now() - start).toFixed(3)),
    };
  }

  if (
    (spec.kind === "terraform_validate" || spec.kind === "terraform_plan") &&
    MUTATING_TERRAFORM_RE.test(fullCommand)
  ) {
    return {
      id,
      kind: spec.kind,
      command: fullCommand,
      status: "blocked_system0",
      exitCode: null,
      system0Verdict: "block",
      system0RuleId: "verifier.mutating_terraform_disallowed",
      stdout: "",
      stderr: "",
      reason: `Blocked mutating IaC subcommand in ${spec.kind} verifier`,
      durationMs: Number((performance.now() - start).toFixed(3)),
    };
  }

  let bin: string;
  let spawnArgs: ReadonlyArray<string>;
  let useShell = false;

  if (spec.args && spec.args.length > 0) {
    bin = baseCommand;
    spawnArgs = spec.args;
  } else {
    const parsed = tokenizeCommand(baseCommand);
    if (parsed.tokens.length === 0) {
      return {
        id,
        kind: spec.kind,
        command: fullCommand,
        status: "fail",
        exitCode: 1,
        stdout: "",
        stderr: "Empty command after tokenization",
        reason: "Empty command",
        durationMs: Number((performance.now() - start).toFixed(3)),
      };
    }
    bin = parsed.tokens[0]!;
    spawnArgs = parsed.tokens.slice(1);
    if (parsed.hasUnquotedShellOps) {
      if (spec.allowShell === true) {
        useShell = true;
      } else {
        return {
          id,
          kind: spec.kind,
          command: fullCommand,
          status: "blocked_system0",
          exitCode: null,
          system0Verdict: s0.verdict,
          system0RuleId: "verifier.unquoted_shell_operator",
          stdout: "",
          stderr: "",
          reason: "Blocked unquoted shell operator in objective verifier command",
          durationMs: Number((performance.now() - start).toFixed(3)),
        };
      }
    }
  }

  const requiredTool = spec.requiredTool?.trim() || bin;
  const toolExists = await findExecutableInPath(requiredTool, pathEnv, options.toolCheckOverride);
  if (!toolExists) {
    return {
      id,
      kind: spec.kind,
      command: fullCommand,
      status: "skipped_missing_tool",
      exitCode: null,
      missingTool: requiredTool,
      system0Verdict: s0.verdict,
      system0RuleId: s0.ruleId,
      stdout: "",
      stderr: "",
      reason: `Skipped: required tool "${requiredTool}" is not installed or not in PATH`,
      durationMs: Number((performance.now() - start).toFixed(3)),
    };
  }

  const execRes = await spawnCommandProcess({
    bin,
    args: spawnArgs,
    useShell,
    rawCommand: fullCommand,
    cwd,
    timeoutMs,
  });

  const durationMs = Number((performance.now() - start).toFixed(3));

  if (execRes.spawnErrorCode === "ENOENT") {
    return {
      id,
      kind: spec.kind,
      command: fullCommand,
      status: "skipped_missing_tool",
      exitCode: null,
      missingTool: requiredTool,
      system0Verdict: s0.verdict,
      system0RuleId: s0.ruleId,
      stdout: execRes.stdout,
      stderr: execRes.stderr,
      reason: `Skipped: executable "${bin}" not found (ENOENT)`,
      durationMs,
    };
  }

  if (execRes.spawnErrorMessage) {
    return {
      id,
      kind: spec.kind,
      command: fullCommand,
      status: "fail",
      exitCode: execRes.exitCode,
      system0Verdict: s0.verdict,
      system0RuleId: s0.ruleId,
      stdout: execRes.stdout,
      stderr: execRes.stderr || execRes.spawnErrorMessage,
      reason: `Spawn error: ${execRes.spawnErrorMessage}`,
      durationMs,
    };
  }

  if (execRes.timedOut) {
    return {
      id,
      kind: spec.kind,
      command: fullCommand,
      status: "fail",
      exitCode: execRes.exitCode,
      system0Verdict: s0.verdict,
      system0RuleId: s0.ruleId,
      stdout: execRes.stdout,
      stderr: execRes.stderr,
      reason: `Verifier timed out after ${timeoutMs}ms`,
      durationMs,
      timedOut: true,
    };
  }

  if (execRes.exitCode === 0) {
    return {
      id,
      kind: spec.kind,
      command: fullCommand,
      status: "pass",
      exitCode: 0,
      system0Verdict: s0.verdict,
      system0RuleId: s0.ruleId,
      stdout: execRes.stdout,
      stderr: execRes.stderr,
      reason: `Verifier passed (exitCode=0)`,
      durationMs,
    };
  }

  return {
    id,
    kind: spec.kind,
    command: fullCommand,
    status: "fail",
    exitCode: execRes.exitCode,
    system0Verdict: s0.verdict,
    system0RuleId: s0.ruleId,
    stdout: execRes.stdout,
    stderr: execRes.stderr,
    reason: `Verifier failed with exitCode=${String(execRes.exitCode)}`,
    durationMs,
  };
}

export function buildObjectiveVerifierTrace(
  result: ObjectiveVerifierResult,
  options?: {
    readonly cwd?: string;
    readonly model?: string;
    readonly threadId?: string;
  },
): DecisionTraceRecord {
  const passed = result.status === "pass";
  const confidence = result.status === "skipped_missing_tool" ? 0.5 : 1;

  return {
    schema_version: DECISION_TRACE_SCHEMA_VERSION,
    trace_id: `tucana-verify-${NodeCrypto.randomUUID()}`,
    timestamp: new Date().toISOString(),
    source: "tucana-code",
    model: options?.model ?? "system0-objective-verifier",
    model_mode: "local",
    latency_ms: result.durationMs,
    cost_usd: 0,
    primitive: "noul",
    schema_name: "objective_verifier",
    input_state: {
      verifier_id: result.id,
      kind: result.kind,
      ...(result.command ? { command: result.command } : {}),
      cwd: options?.cwd ?? process.cwd(),
    },
    prediction: {
      value: passed,
      probabilities: {
        pass: passed ? 1 : 0,
        fail: passed ? 0 : 1,
      },
      confidence,
    },
    human_feedback: null,
    metadata: {
      ...(options?.threadId ? { thread_id: options.threadId } : {}),
      status: result.status,
      kind: result.kind,
      exit_code: result.exitCode,
      ...(result.missingTool ? { missing_tool: result.missingTool } : {}),
      ...(result.system0RuleId ? { system0_rule_id: result.system0RuleId } : {}),
      tags: [
        "efficiency",
        "objective_verifier",
        result.status,
        result.kind,
      ],
    },
  };
}

/**
 * Executes objective verifiers (`test`, `typecheck`, `lint`, `build`, `terraform_validate`,
 * `terraform_plan`, `json_schema`, `custom_command`). Every command is gated by `evaluateSystem0Command`
 * before spawning, and missing tools (e.g. `terraform`/`tofu`) explicitly report `skipped_missing_tool`.
 */
export async function runObjectiveVerifiers(
  specs: ReadonlyArray<ObjectiveVerifierSpec>,
  options: RunObjectiveVerifiersOptions = {},
): Promise<ObjectiveVerifierSuiteResult> {
  const results: ObjectiveVerifierResult[] = [];
  let passed = 0;
  let failed = 0;
  let skippedMissingTool = 0;
  let blockedSystem0 = 0;

  const rawTracePath = !options.skipTraceWrite ? options.traceFilePath : undefined;
  const resolvedTracePath =
    rawTracePath !== undefined
      ? rawTracePath.trim().length > 0
        ? rawTracePath
        : resolveDefaultTracePath()
      : undefined;

  for (let i = 0; i < specs.length; i += 1) {
    const spec = specs[i]!;
    let res = await runSingleVerifier(spec, i, options);

    if (res.status === "pass") passed += 1;
    else if (res.status === "fail") failed += 1;
    else if (res.status === "skipped_missing_tool") skippedMissingTool += 1;
    else blockedSystem0 += 1;

    if (resolvedTracePath !== undefined) {
      const traceCwd = spec.cwd ?? options.cwd;
      const trace = buildObjectiveVerifierTrace(res, {
        ...(traceCwd ? { cwd: traceCwd } : {}),
        ...(options.model ? { model: options.model } : {}),
        ...(options.threadId ? { threadId: options.threadId } : {}),
      });
      await appendChainedDecisionTraceJsonl(resolvedTracePath, trace);
      res = { ...res, traceId: trace.trace_id };
    }

    results.push(res);
  }

  const allPassed = specs.length > 0 ? passed === specs.length : true;
  const hasFailures = failed > 0 || blockedSystem0 > 0;
  const ok =
    !hasFailures && (options.allowMissingTools === true || skippedMissingTool === 0);

  return {
    ok,
    allPassed,
    hasFailures,
    total: results.length,
    passed,
    failed,
    skippedMissingTool,
    blockedSystem0,
    results,
  };
}
