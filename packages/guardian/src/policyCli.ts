import {
  applyThresholdRelaxation,
  maybeRunHeadlessCalibration,
  readPolicyStatus,
  rollbackPolicyCalibration,
  undoPromotedRule,
  type PolicyStatusReport,
} from "./ratchet.ts";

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

function parseTtlDaysFlag(
  args: ReadonlyArray<string>,
): { readonly ok: true; readonly value: number | null | undefined } | { readonly ok: false; readonly error: string } {
  if (!hasFlag(args, "--ttl-days")) {
    return { ok: true, value: undefined };
  }
  const raw = readFlagValue(args, "--ttl-days")?.trim().toLowerCase();
  if (!raw) {
    return { ok: false, error: 'Missing value for --ttl-days. Expected positive integer or "none".' };
  }
  if (raw === "none" || raw === "off" || raw === "null" || raw === "0") {
    return { ok: true, value: null };
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1) {
    return {
      ok: false,
      error: `Invalid --ttl-days "${raw}". Expected a positive integer (e.g. 30) or "none".`,
    };
  }
  return { ok: true, value: parsed };
}

function printPolicyUsage(): void {
  process.stdout.write(
    [
      "Tucana Policy Calibration CLI (@tucana/guardian)",
      "",
      "Commands:",
      "  policy status [--cwd <dir>] [--policy-file <path>] [--trace-file <path>] [--feedback-file <path>] [--json]",
      "  policy calibrate [--cwd <dir>] [--repo|--global] [--ttl-days <n|none>] [--allow-relax] [--shadow] [--trace-file <path>] [--feedback-file <path>] [--policy-file <path>] [--json]",
      "  policy undo (--rule-id <id> | --command <cmd>) [--cwd <dir>] [--repo|--global] [--policy-file <path>] [--json]",
      "  policy rollback [--snapshot-id <id>] [--cwd <dir>] [--repo|--global] [--policy-file <path>] [--json]",
      "  policy apply-thresholds [--cwd <dir>] [--repo|--global] [--trace-file <path>] [--feedback-file <path>] [--policy-file <path>] [--json]",
      "",
    ].join("\n"),
  );
}

function formatPolicyStatusHuman(status: PolicyStatusReport): string {
  const lines = [
    `Calibration Mode: ${status.calibrationMode}${status.ttlDays !== null ? ` (TTL ${String(status.ttlDays)}d)` : " (TTL disabled)"}`,
    `Repo Scope:       ${status.repo.label} [${status.repo.repoKey}] (${status.repo.loaded ? "active" : "no repo policy"})`,
    `  Repo Policy:    ${status.repo.policyFilePath}`,
    `  Global Policy:  ${status.global.policyFilePath} (${status.global.loaded ? "loaded" : "default"})`,
    `Thresholds:       auto_allow_min=${String(status.effective.autoAllowMin)}, auto_block_max=${String(status.effective.autoBlockMax)}`,
    `Active Rules:     ${String(status.effective.activeAllowCount)} allow, ${String(status.effective.activeBlockCount)} block (${String(status.effective.expiredCount)} expired, ${String(status.effective.undoneCount)} undone)`,
    `Feedback:         ${String(status.feedbackCount)} total (${String(status.feedbackDelta)} since last calibration)`,
    `Snapshots:        ${String(status.snapshots.length)} saved`,
  ];

  if (status.shadow.exists) {
    lines.push(
      `Shadow Policy:    ${status.shadow.activeShadowPath} (${String(status.shadow.candidateCount)} candidate(s))`,
    );
  }
  if (status.pendingThresholdSuggestion) {
    const s = status.pendingThresholdSuggestion;
    lines.push(
      `Pending Relax:    auto_allow_min ${String(s.currentAutoAllowMin)} -> ${String(s.suggestedAutoAllowMin)} (${String(s.reviewedCount)} clean samples, ECE=${String(s.ece)}). Run \`policy apply-thresholds\` to apply.`,
    );
  }
  return lines.join("\n") + "\n";
}

export async function runPolicyCli(
  subcommand: string | undefined,
  rest: ReadonlyArray<string>,
): Promise<void> {
  if (
    !subcommand ||
    subcommand === "--help" ||
    subcommand === "-h" ||
    hasFlag(rest, "--help") ||
    hasFlag(rest, "-h")
  ) {
    printPolicyUsage();
    return;
  }

  const asJson = hasFlag(rest, "--json");
  const cwd = readFlagValue(rest, "--cwd");
  const hasRepo = hasFlag(rest, "--repo");
  const hasGlobal = hasFlag(rest, "--global");
  if (hasRepo && hasGlobal) {
    process.stderr.write("Cannot combine --repo and --global.\n");
    process.exitCode = 1;
    return;
  }
  const scope: "repo" | "global" | undefined = hasGlobal ? "global" : hasRepo ? "repo" : undefined;
  const traceFilePath = readFlagValue(rest, "--trace-file");
  const feedbackFilePath = readFlagValue(rest, "--feedback-file");
  const policyFilePath = readFlagValue(rest, "--policy-file");
  const configFilePath = readFlagValue(rest, "--config-file");

  if (subcommand === "status") {
    const status = await readPolicyStatus({
      ...(cwd ? { cwd } : {}),
      ...(policyFilePath ? { policyFilePath } : {}),
      ...(traceFilePath ? { traceFilePath } : {}),
      ...(feedbackFilePath ? { feedbackFilePath } : {}),
      ...(configFilePath ? { configFilePath } : {}),
    });
    if (asJson) {
      process.stdout.write(JSON.stringify(status, null, 2) + "\n");
    } else {
      process.stdout.write(formatPolicyStatusHuman(status));
    }
    return;
  }

  if (subcommand === "calibrate") {
    const parsedTtl = parseTtlDaysFlag(rest);
    if (!parsedTtl.ok) {
      process.stderr.write(`${parsedTtl.error}\n`);
      process.exitCode = 1;
      return;
    }
    const allowRelax = hasFlag(rest, "--allow-relax");
    const shadow = hasFlag(rest, "--shadow");

    const result = await maybeRunHeadlessCalibration({
      trigger: "manual",
      ...(cwd ? { cwd } : {}),
      ...(scope ? { scope } : {}),
      ...(parsedTtl.value !== undefined ? { ttlDays: parsedTtl.value } : {}),
      ...(allowRelax ? { allowRelax: true } : {}),
      ...(shadow ? { calibrationMode: "shadow" } : {}),
      ...(traceFilePath ? { traceFilePath } : {}),
      ...(feedbackFilePath ? { feedbackFilePath } : {}),
      ...(policyFilePath ? { policyFilePath } : {}),
      ...(configFilePath ? { configFilePath } : {}),
    });

    if (asJson) {
      process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    } else if (result.shadowWritten) {
      process.stdout.write(
        `Shadow calibration written to ${result.shadowPolicyPath ?? result.policyFilePath} (${String(result.document?.system0_rule_candidates.length ?? 0)} candidate(s), active policy untouched).\n`,
      );
    } else {
      const thresholds = result.document?.recommended_noul_thresholds;
      process.stdout.write(
        `Calibrated policy written to ${result.policyFilePath} (auto_allow_min=${String(thresholds?.auto_allow_min ?? 0.95)}, auto_block_max=${String(thresholds?.auto_block_max ?? 0.25)}, rules=${String(result.document?.system0_rule_candidates.length ?? 0)}, snapshot=${result.snapshotId ?? "none"}).\n`,
      );
    }
    return;
  }

  if (subcommand === "undo") {
    const ruleId = readFlagValue(rest, "--rule-id");
    const command = readFlagValue(rest, "--command");
    if (!ruleId && !command) {
      process.stderr.write("Missing required --rule-id <id> or --command <cmd> flag.\n");
      process.exitCode = 1;
      return;
    }

    const result = await undoPromotedRule({
      ...(ruleId ? { ruleId } : {}),
      ...(command ? { command } : {}),
      ...(cwd ? { cwd } : {}),
      ...(scope ? { scope } : {}),
      ...(policyFilePath ? { policyFilePath } : {}),
    });

    if (!result.ok) {
      if (asJson) {
        process.stdout.write(JSON.stringify(result, null, 2) + "\n");
      } else {
        process.stderr.write(`${result.error}\n`);
      }
      process.exitCode = 1;
      return;
    }

    if (asJson) {
      process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    } else {
      process.stdout.write(
        `Undid rule ${result.undoneRule.id} ("${result.undoneRule.command}") in ${result.policyFilePath} (snapshot: ${result.snapshotId}).\n`,
      );
    }
    return;
  }

  if (subcommand === "rollback") {
    const snapshotId = readFlagValue(rest, "--snapshot-id");
    const result = await rollbackPolicyCalibration({
      ...(snapshotId ? { snapshotId } : {}),
      ...(cwd ? { cwd } : {}),
      ...(scope ? { scope } : {}),
      ...(policyFilePath ? { policyFilePath } : {}),
    });

    if (!result.ok) {
      if (asJson) {
        process.stdout.write(JSON.stringify(result, null, 2) + "\n");
      } else {
        process.stderr.write(`${result.error}\n`);
      }
      process.exitCode = 1;
      return;
    }

    if (asJson) {
      process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    } else {
      process.stdout.write(
        result.unlinked
          ? `Rolled back snapshot ${result.snapshotId}: removed ${result.policyFilePath}.\n`
          : `Rolled back snapshot ${result.snapshotId}: restored ${result.policyFilePath}.\n`,
      );
    }
    return;
  }

  if (subcommand === "apply-thresholds") {
    const result = await applyThresholdRelaxation({
      ...(cwd ? { cwd } : {}),
      ...(scope ? { scope } : {}),
      ...(traceFilePath ? { traceFilePath } : {}),
      ...(feedbackFilePath ? { feedbackFilePath } : {}),
      ...(policyFilePath ? { policyFilePath } : {}),
    });

    if (!result.ok) {
      if (asJson) {
        process.stdout.write(JSON.stringify(result, null, 2) + "\n");
      } else {
        process.stderr.write(`${result.error}\n`);
      }
      process.exitCode = 1;
      return;
    }

    if (asJson) {
      process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    } else {
      process.stdout.write(
        `Applied threshold relaxation to ${result.policyFilePath}: auto_allow_min ${String(result.previousThresholds.auto_allow_min)} -> ${String(result.thresholds.auto_allow_min)}, auto_block_max ${String(result.previousThresholds.auto_block_max)} -> ${String(result.thresholds.auto_block_max)} (snapshot: ${result.snapshotId}).\n`,
      );
    }
    return;
  }

  printPolicyUsage();
  process.exitCode = 1;
}
