// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalFetch:off globalTimers:off -- Zero-Effect pure Node/TS CLI package.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeHttp from "node:http";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { parseDecisionTraceLine } from "@tucana/jev-core";
import type { FeedbackStatus } from "@tucana/jev-core";
import {
  connectLocalSystem1,
  DEFAULT_LMSTUDIO_URL,
  DEFAULT_OLLAMA_URL,
  formatLocalCurrency,
  initTucana,
  isSupportedCurrency,
  readBudgetState,
  readControlTowerSnapshot,
  readTucanaConfig,
  recordTraceFeedback,
  resolveDefaultBudgetPath,
  resolveDefaultClaudeSettingsPath,
  resolveDefaultConfigPath,
  resolveDefaultFeedbackPath,
  resolveDefaultTracePath,
  runDoctor,
  setBudgetPolicy,
  SUPPORTED_CURRENCIES,
  todayUtcDay,
  updateTucanaSystem1Config,
  type LocalCurrency,
} from "@tucana/guardian";

export const DEFAULT_WEB_PORT = 5733;

export interface StandaloneServerOptions {
  readonly port?: number;
  readonly host?: string;
  readonly allowPortFallback?: boolean;
  readonly tucanaHome?: string;
  readonly claudeSettingsPath?: string;
}

export interface RunningStandaloneServer {
  readonly url: string;
  readonly port: number;
  readonly host: string;
  readonly close: () => Promise<void>;
}

interface ResolvedPaths {
  readonly tucanaHome: string;
  readonly configFilePath: string;
  readonly budgetFilePath: string;
  readonly traceFilePath: string;
  readonly feedbackFilePath: string;
  readonly claudeSettingsPath: string;
}

function resolvePaths(options?: StandaloneServerOptions): ResolvedPaths {
  const tucanaHome =
    options?.tucanaHome?.trim() ||
    process.env.TUCANA_HOME?.trim() ||
    NodePath.join(NodeOS.homedir(), ".tucana-code");
  const traceFilePath = options?.tucanaHome
    ? NodePath.join(tucanaHome, "traces", "decision-trace.jsonl")
    : resolveDefaultTracePath();
  return {
    tucanaHome,
    configFilePath: options?.tucanaHome
      ? NodePath.join(tucanaHome, "config.json")
      : resolveDefaultConfigPath(),
    budgetFilePath: options?.tucanaHome
      ? NodePath.join(tucanaHome, "budget.json")
      : resolveDefaultBudgetPath(),
    traceFilePath,
    feedbackFilePath: resolveDefaultFeedbackPath(traceFilePath),
    claudeSettingsPath: options?.claudeSettingsPath?.trim() || resolveDefaultClaudeSettingsPath(),
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function writeFileAtomic(filePath: string, content: string): Promise<void> {
  await NodeFSP.mkdir(NodePath.dirname(filePath), { recursive: true });
  const rand = NodeCrypto.randomUUID().slice(0, 8);
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${rand}`;
  await NodeFSP.writeFile(tmpPath, content, "utf8");
  await NodeFSP.rename(tmpPath, filePath);
}

async function countRecentTraces(traceFilePath: string): Promise<number> {
  try {
    const raw = await NodeFSP.readFile(traceFilePath, "utf8");
    let count = 0;
    for (const line of raw.split("\n")) {
      if (line.trim().length > 0) count += 1;
    }
    return count;
  } catch {
    return 0;
  }
}

async function readRecentTraces(traceFilePath: string, limit = 20) {
  try {
    const raw = await NodeFSP.readFile(traceFilePath, "utf8");
    const lines = raw
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    const tail = lines.slice(-limit).reverse();
    return tail
      .map((line) => {
        try {
          return parseDecisionTraceLine(line);
        } catch {
          return null;
        }
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  } catch {
    return [];
  }
}

function syncHookDryRunFlag(command: string, mode: "active" | "dry-run"): string {
  const withoutDryRun = command
    .replace(/\s+--dry-run(?=\s|$)/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return mode === "dry-run" ? `${withoutDryRun} --dry-run` : withoutDryRun;
}

async function syncClaudeHookDryRun(
  settingsPath: string,
  system0: "active" | "dry-run",
): Promise<void> {
  let raw: string;
  try {
    raw = await NodeFSP.readFile(settingsPath, "utf8");
  } catch {
    return;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return;
  }
  if (!isPlainObject(parsed) || !isPlainObject(parsed.hooks)) {
    return;
  }
  const preToolUse = parsed.hooks.PreToolUse;
  if (!Array.isArray(preToolUse)) {
    return;
  }
  let changed = false;
  const nextPreToolUse = preToolUse.map((entry) => {
    if (!isPlainObject(entry) || !Array.isArray(entry.hooks)) {
      return entry;
    }
    const nextHooks = entry.hooks.map((hookItem) => {
      if (
        !isPlainObject(hookItem) ||
        typeof hookItem.command !== "string" ||
        !/@tucana\/code\b|tucana-code\b|\bclaude-pretool\b/i.test(hookItem.command)
      ) {
        return hookItem;
      }
      const nextCommand = syncHookDryRunFlag(hookItem.command, system0);
      if (nextCommand !== hookItem.command) {
        changed = true;
      }
      return { ...hookItem, command: nextCommand };
    });
    return { ...entry, hooks: nextHooks };
  });
  if (!changed) {
    return;
  }
  const nextSettings = {
    ...parsed,
    hooks: {
      ...parsed.hooks,
      PreToolUse: nextPreToolUse,
    },
  };
  await writeFileAtomic(settingsPath, JSON.stringify(nextSettings, null, 2) + "\n");
}

async function buildStatusPayload(paths: ResolvedPaths) {
  const [config, budgetState, doctor, recentTraceCount] = await Promise.all([
    readTucanaConfig(paths.configFilePath),
    readBudgetState(paths.budgetFilePath),
    runDoctor({
      settingsFilePath: paths.claudeSettingsPath,
      budgetFilePath: paths.budgetFilePath,
      traceFilePath: paths.traceFilePath,
      configFilePath: paths.configFilePath,
    }),
    countRecentTraces(paths.traceFilePath),
  ]);

  const claudeCheck = doctor.checks.find((check) => check.id === "claude_hook");
  const claudeHookInstalled = claudeCheck?.status === "OK";
  const system0: "active" | "dry-run" =
    config.system0 === "dry-run"
      ? "dry-run"
      : config.system0 === "active"
        ? "active"
        : claudeCheck?.detail.includes("dry-run")
          ? "dry-run"
          : "active";
  const profile: "balanced" | "strict" = config.profile === "strict" ? "strict" : "balanced";
  const today = todayUtcDay();
  const todaySpendUsd = budgetState.dailySpendUsd[today] ?? 0;
  const currency = budgetState.currency;
  const formattedDailySpend = formatLocalCurrency(todaySpendUsd, currency, budgetState.fxRates);
  const formattedDailyLimit =
    budgetState.dailyLimitUsd !== null
      ? formatLocalCurrency(budgetState.dailyLimitUsd, currency, budgetState.fxRates)
      : null;
  const formattedThreadLimit =
    budgetState.threadLimitUsd !== null
      ? formatLocalCurrency(budgetState.threadLimitUsd, currency, budgetState.fxRates)
      : null;
  const summary =
    formattedDailyLimit !== null
      ? `${formattedDailySpend} / ${formattedDailyLimit} today`
      : `${formattedDailySpend} today`;

  return {
    mode: "standalone",
    system0,
    profile,
    system1: config.system1 ?? null,
    onboardingCompleted: config.onboardingCompleted === true,
    claudeHookInstalled,
    claudeHookDetail: claudeCheck?.detail ?? "",
    budget: {
      currency,
      todaySpendUsd,
      dailyLimitUsd: budgetState.dailyLimitUsd,
      threadLimitUsd: budgetState.threadLimitUsd,
      formattedDailySpend,
      formattedDailyLimit,
      formattedThreadLimit,
      summary,
    },
    recentTraceCount,
    doctor,
    defaults: {
      lmstudioUrl: DEFAULT_LMSTUDIO_URL,
      ollamaUrl: DEFAULT_OLLAMA_URL,
      currencies: SUPPORTED_CURRENCIES,
    },
  };
}

async function readJsonBody(request: NodeHttp.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of request) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.byteLength;
    if (totalBytes > 256 * 1024) {
      throw new Error("Request body too large.");
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (raw.length === 0) {
    return {};
  }
  const parsed: unknown = JSON.parse(raw);
  if (!isPlainObject(parsed)) {
    throw new Error("JSON payload must be an object.");
  }
  return parsed;
}

function sendJson(response: NodeHttp.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "private, no-store",
  });
  response.end(body);
}

function renderStandaloneHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Tucana Code - Local Safety &amp; Cost Cockpit</title>
  <style>
    :root, :root[data-theme="light"] {
      color-scheme: light;
      --bg: #F4EEE3;
      --surface: #FFFDF8;
      --surface-muted: #EFE6D6;
      --border: #D9CEBA;
      --fg: #131C2E;
      --fg-muted: #5A6270;
      --accent: #131C2E;
      --accent-fg: #FFFDF8;
      --gold: #C89B2B;
      --ok: #1D8A5B;
      --warn: #B86B11;
      --bad: #B9382C;
    }
    :root[data-theme="space"] {
      color-scheme: dark;
      --bg: #0B101B;
      --surface: #131C2E;
      --surface-muted: #1A253B;
      --border: #2A3752;
      --fg: #F3EDE2;
      --fg-muted: #9BA7BC;
      --accent: #E8C55A;
      --accent-fg: #0B101B;
      --gold: #E8C55A;
      --ok: #3FC48B;
      --warn: #F0A340;
      --bad: #F26B5E;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: var(--bg);
      color: var(--fg);
      line-height: 1.5;
    }
    .shell {
      max-width: 960px;
      margin: 0 auto;
      padding: 28px 20px 56px;
    }
    .header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 24px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      border: 1px solid var(--border);
      background: var(--surface);
    }
    .theme-switch {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--surface);
    }
    .theme-btn {
      border: none;
      background: transparent;
      color: var(--fg-muted);
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .theme-btn[aria-pressed="true"] {
      background: var(--accent);
      color: var(--accent-fg);
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 20px;
      margin-bottom: 16px;
      box-shadow: 0 2px 12px rgba(0, 0, 0, 0.04);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 12px;
    }
    .metrics-strip {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 10px;
      margin-top: 8px;
    }
    .metric-cell {
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 10px 12px;
      background: var(--bg);
    }
    .metric-label {
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--fg-muted);
    }
    .metric-value {
      font-size: 15px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      margin-top: 2px;
    }
    .metric-sub {
      font-size: 12px;
      color: var(--fg-muted);
      font-variant-numeric: tabular-nums;
      margin-top: 2px;
    }
    .option-card {
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 14px;
      cursor: pointer;
      background: var(--surface);
      text-align: left;
      color: inherit;
    }
    .option-card[data-active="true"] {
      border-color: var(--gold);
      background: var(--surface-muted);
      box-shadow: 0 0 0 1px var(--gold);
    }
    h1 { font-size: 22px; margin: 0; }
    h2 { font-size: 17px; margin: 0 0 8px; }
    p.muted { color: var(--fg-muted); margin: 4px 0 12px; font-size: 14px; }
    label { display: block; font-size: 13px; font-weight: 600; margin-bottom: 6px; }
    input, select {
      width: 100%;
      padding: 9px 11px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--fg);
      font-size: 14px;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      align-items: end;
    }
    .row > .field { flex: 1 1 200px; }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 9px 15px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--surface-muted);
      color: var(--fg);
      font-weight: 600;
      font-size: 13px;
      cursor: pointer;
    }
    .btn-xs {
      padding: 3px 8px;
      font-size: 11px;
      border-radius: 6px;
    }
    .btn-primary {
      background: var(--accent);
      color: var(--accent-fg);
      border-color: transparent;
    }
    .btn:disabled { opacity: 0.6; cursor: wait; }
    .steps {
      display: flex;
      gap: 8px;
      margin-bottom: 16px;
      flex-wrap: wrap;
    }
    .step-pill {
      padding: 5px 11px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      border: 1px solid var(--border);
      color: var(--fg-muted);
      background: transparent;
      cursor: pointer;
    }
    .step-pill[data-current="true"] {
      background: var(--accent);
      color: var(--accent-fg);
      border-color: transparent;
    }
    .status-dot { width: 8px; height: 8px; border-radius: 999px; display: inline-block; }
    .ok { color: var(--ok); }
    .warn { color: var(--warn); }
    .bad { color: var(--bad); }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      background: var(--surface-muted);
      padding: 2px 6px;
      border-radius: 5px;
    }
    .banner {
      padding: 10px 14px;
      border-radius: 9px;
      font-size: 13px;
      border: 1px solid var(--border);
      background: var(--surface-muted);
      margin-top: 12px;
    }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { text-align: left; padding: 8px 6px; border-bottom: 1px solid var(--border); vertical-align: top; }
    .feedback-actions { display: inline-flex; gap: 6px; align-items: center; flex-wrap: wrap; }
    .hidden { display: none; }
  </style>
</head>
<body>
  <div class="shell">
    <div class="header">
      <div class="brand">
        <div>
          <h1>Tucana Code</h1>
          <div class="muted" id="subtitle">Local-first safety &amp; cost layer (zero telemetry)</div>
        </div>
      </div>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <div class="theme-switch" role="group" aria-label="Theme">
          <button class="theme-btn" data-theme-switch="light" aria-pressed="true" type="button">Light</button>
          <button class="theme-btn" data-theme-switch="space" aria-pressed="false" type="button">Space</button>
        </div>
        <span class="badge" id="status-pill">Loading...</span>
        <button class="btn" id="reopen-wizard-btn" type="button">Setup Wizard</button>
      </div>
    </div>

    <div class="card" id="onboarding-wizard">
      <div class="steps" id="wizard-steps">
        <button class="step-pill" data-step="1" type="button">1. System 0 Mode</button>
        <button class="step-pill" data-step="2" type="button">2. Currency &amp; Budget</button>
        <button class="step-pill" data-step="3" type="button">3. LM Studio / Ollama</button>
        <button class="step-pill" data-step="4" type="button">4. Hook &amp; Finish</button>
      </div>

      <div data-pane="1">
        <h2>Step 1: Choose System 0 Protection Mode</h2>
        <p class="muted">System 0 inspects commands locally in &lt;1 ms ($0, offline). Start in dry-run to observe safely, or enforce active guardrails right away.</p>
        <div class="grid">
          <button class="option-card" data-mode-select="dry-run" type="button">
            <strong>Dry-Run (Recommended first)</strong>
            <p class="muted">Logs risky commands to local traces without blocking tool calls.</p>
          </button>
          <button class="option-card" data-mode-select="active" type="button">
            <strong>Active Balanced</strong>
            <p class="muted">Blocks destructive commands and escalates gray-zone operations.</p>
          </button>
          <button class="option-card" data-mode-select="strict" type="button">
            <strong>Active Strict</strong>
            <p class="muted">Tighter rules around network, workspace changes, and installs.</p>
          </button>
        </div>
      </div>

      <div data-pane="2" class="hidden">
        <h2>Step 2: Local Currency &amp; Kill-Switch Caps</h2>
        <p class="muted">Caps are enforced deterministically before spend snowballs. Leave blank for no limit.</p>
        <div class="row">
          <div class="field">
            <label for="currency-select">Display Currency</label>
            <select id="currency-select"></select>
          </div>
          <div class="field">
            <label for="daily-limit-input">Daily Limit (USD)</label>
            <input id="daily-limit-input" type="number" step="0.01" min="0" placeholder="e.g. 2.00" />
          </div>
          <div class="field">
            <label for="thread-limit-input">Per-Thread Limit (USD)</label>
            <input id="thread-limit-input" type="number" step="0.01" min="0" placeholder="e.g. 0.50" />
          </div>
          <button class="btn btn-primary" id="save-budget-btn" type="button">Save Budget</button>
        </div>
      </div>

      <div data-pane="3" class="hidden">
        <h2>Step 3: Connect Local Model (LM Studio or Ollama)</h2>
        <p class="muted">System 1 only evaluates gray-zone commands. Offline escalation works automatically if no model is running.</p>
        <div class="grid" style="margin-bottom:12px;">
          <button class="option-card" data-s1-preset="lmstudio" type="button">
            <strong>LM Studio</strong>
            <p class="muted"><code>http://localhost:1234/v1</code></p>
          </button>
          <button class="option-card" data-s1-preset="ollama" type="button">
            <strong>Ollama</strong>
            <p class="muted"><code>http://localhost:11434</code></p>
          </button>
          <button class="option-card" data-s1-preset="offline" type="button">
            <strong>Offline Only (Escalate)</strong>
            <p class="muted">Ask confirmation cleanly with $0 network dependency.</p>
          </button>
        </div>
        <div class="row">
          <div class="field">
            <label for="s1-url-input">Endpoint URL</label>
            <input id="s1-url-input" type="url" placeholder="http://localhost:1234/v1" />
          </div>
          <div class="field">
            <label for="s1-model-input">Model ID (optional, auto-detects loaded model)</label>
            <input id="s1-model-input" type="text" placeholder="Auto-detect" />
          </div>
          <button class="btn btn-primary" id="connect-s1-btn" type="button">Connect &amp; Test</button>
        </div>
      </div>

      <div data-pane="4" class="hidden">
        <h2>Step 4: Install Claude Code Hook &amp; CLI Wrappers</h2>
        <p class="muted">Registers Tucana inside <code>~/.claude/settings.json</code> (with automatic timestamped backup).</p>
        <div class="row" style="margin-bottom:12px;">
          <button class="btn btn-primary" id="install-hook-btn" type="button">Install Claude Code Hook</button>
          <span class="muted" id="hook-status-text"></span>
        </div>
        <p class="muted">For Codex, OpenCode, or Gemini CLI, wrap commands with: <code>tucana-code guard check -- &lt;cmd&gt;</code></p>
      </div>

      <div class="banner hidden" id="wizard-feedback"></div>

      <div class="row" style="justify-content:space-between;margin-top:16px;">
        <button class="btn" id="prev-step-btn" type="button">Back</button>
        <div style="display:flex;gap:8px;">
          <button class="btn" id="next-step-btn" type="button">Next</button>
          <button class="btn btn-primary" id="finish-wizard-btn" type="button">Finish Setup</button>
        </div>
      </div>
    </div>

    <div class="grid">
      <div class="card">
        <h2>System 0 Guardrail</h2>
        <div id="card-system0" style="font-size:18px;font-weight:700;">...</div>
        <p class="muted" id="card-hook">Checking hook...</p>
      </div>
      <div class="card">
        <h2>Local Budget</h2>
        <div id="card-budget" style="font-size:18px;font-weight:700;">...</div>
        <p class="muted" id="card-limits">No caps configured</p>
      </div>
      <div class="card">
        <h2>System 1 Judge</h2>
        <div id="card-system1" style="font-size:18px;font-weight:700;">Offline escalate</div>
        <p class="muted" id="card-s1-detail">Optional LM Studio or Ollama backend</p>
      </div>
    </div>

    <div class="card" id="control-tower-strip">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <div>
          <h2 style="margin:0;">Control Tower Metrics</h2>
          <p class="muted" style="margin:2px 0 0;">Observed local telemetry only (never synthetic). Feedback writes to <code>feedback.jsonl</code>.</p>
        </div>
        <span class="badge" id="ct-feedback-pill">Feedback: 0</span>
      </div>
      <div class="metrics-strip">
        <div class="metric-cell">
          <div class="metric-label">Cache &amp; Compaction</div>
          <div class="metric-value" id="ct-cache-val">No traces yet</div>
          <div class="metric-sub" id="ct-cache-sub">0 evals</div>
        </div>
        <div class="metric-cell">
          <div class="metric-label">Noul Loop Cuts</div>
          <div class="metric-value" id="ct-loop-val">No traces yet</div>
          <div class="metric-sub" id="ct-loop-sub">0 evals</div>
        </div>
        <div class="metric-cell">
          <div class="metric-label">Verifiers</div>
          <div class="metric-value" id="ct-verifier-val">No traces yet</div>
          <div class="metric-sub" id="ct-verifier-sub">0 runs</div>
        </div>
        <div class="metric-cell">
          <div class="metric-label">Choice Router</div>
          <div class="metric-value" id="ct-router-val">No traces yet</div>
          <div class="metric-sub" id="ct-router-sub">0 routes</div>
        </div>
        <div class="metric-cell">
          <div class="metric-label">System 1 &amp; Sandbox</div>
          <div class="metric-value" id="ct-s1-sandbox-val">No traces yet</div>
          <div class="metric-sub" id="ct-s1-sandbox-sub">0 evals</div>
        </div>
      </div>
    </div>

    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px;flex-wrap:wrap;">
        <h2>Recent Local Decision Traces</h2>
        <button class="btn" id="refresh-btn" type="button">Refresh</button>
      </div>
      <table>
        <thead>
          <tr><th>Time</th><th>Schema</th><th>Engine</th><th>Verdict</th><th>Summary</th><th>Feedback</th></tr>
        </thead>
        <tbody id="traces-body">
          <tr><td colspan="6" class="muted">No traces recorded yet.</td></tr>
        </tbody>
      </table>
    </div>
  </div>

  <script>
    const ONBOARDING_KEY = "tucana_onboarding_completed";
    const THEME_KEY = "tucana_theme";
    let currentStep = 1;
    let selectedModeKey = "dry-run";
    let selectedS1Preset = "lmstudio";
    let statusCache = null;

    function applyTheme(nextTheme) {
      const normalized = nextTheme === "space" ? "space" : "light";
      document.documentElement.dataset.theme = normalized;
      localStorage.setItem(THEME_KEY, normalized);
      document.querySelectorAll("[data-theme-switch]").forEach((btn) => {
        btn.setAttribute("aria-pressed", String(btn.dataset.themeSwitch === normalized));
      });
    }

    function showFeedback(message, isError = false) {
      const el = document.getElementById("wizard-feedback");
      el.textContent = message;
      el.classList.remove("hidden", "ok", "bad");
      el.classList.add(isError ? "bad" : "ok");
    }

    function renderStep(step) {
      currentStep = Math.max(1, Math.min(4, step));
      document.querySelectorAll("[data-pane]").forEach((pane) => {
        pane.classList.toggle("hidden", Number(pane.dataset.pane) !== currentStep);
      });
      document.querySelectorAll(".step-pill").forEach((pill) => {
        pill.dataset.current = String(Number(pill.dataset.step) === currentStep);
      });
      document.getElementById("prev-step-btn").disabled = currentStep === 1;
      document.getElementById("next-step-btn").classList.toggle("hidden", currentStep === 4);
      document.getElementById("finish-wizard-btn").classList.toggle("hidden", currentStep !== 4);
    }

    async function apiJson(url, options) {
      const res = await fetch(url, {
        headers: { "Content-Type": "application/json" },
        ...options,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || ("HTTP " + res.status));
      }
      return data;
    }

    async function loadStatus() {
      const status = await apiJson("/api/tucana/status");
      statusCache = status;
      const modeKey = status.system0 === "dry-run" ? "dry-run" : (status.profile === "strict" ? "strict" : "active");
      selectedModeKey = modeKey;
      document.querySelectorAll("[data-mode-select]").forEach((btn) => {
        btn.dataset.active = String(btn.dataset.modeSelect === modeKey);
      });

      const curSelect = document.getElementById("currency-select");
      if (curSelect.options.length === 0) {
        for (const c of status.defaults.currencies) {
          const opt = document.createElement("option");
          opt.value = c;
          opt.textContent = c;
          curSelect.appendChild(opt);
        }
      }
      curSelect.value = status.budget.currency;
      document.getElementById("daily-limit-input").value = status.budget.dailyLimitUsd ?? "";
      document.getElementById("thread-limit-input").value = status.budget.threadLimitUsd ?? "";

      const s1 = status.system1;
      selectedS1Preset = s1?.adapter === "local-ollama" ? "ollama" : s1?.baseUrl ? "lmstudio" : "offline";
      document.querySelectorAll("[data-s1-preset]").forEach((btn) => {
        btn.dataset.active = String(btn.dataset.s1Preset === selectedS1Preset);
      });
      document.getElementById("s1-url-input").value =
        s1?.baseUrl || (selectedS1Preset === "ollama" ? status.defaults.ollamaUrl : status.defaults.lmstudioUrl);
      document.getElementById("s1-model-input").value = s1?.model || "";

      document.getElementById("status-pill").textContent =
        "System 0: " + modeKey.toUpperCase() + " | Traces: " + status.recentTraceCount;
      document.getElementById("card-system0").textContent = modeKey.toUpperCase();
      document.getElementById("card-hook").textContent = status.claudeHookInstalled
        ? "Claude Hook: Installed (" + status.claudeHookDetail + ")"
        : "Claude Hook: Not installed yet";
      document.getElementById("hook-status-text").textContent = status.claudeHookInstalled
        ? "Installed: " + status.claudeHookDetail
        : "Not installed yet";
      document.getElementById("card-budget").textContent = status.budget.summary;
      document.getElementById("card-limits").textContent =
        "Thread cap: " + (status.budget.formattedThreadLimit || "none") + " | Daily cap: " + (status.budget.formattedDailyLimit || "none");
      document.getElementById("card-system1").textContent = s1?.baseUrl ? s1.adapter : "Offline escalate";
      document.getElementById("card-s1-detail").textContent = s1?.baseUrl
        ? s1.baseUrl + (s1.model ? " (" + s1.model + ")" : "")
        : "No local model configured yet";

      const completedLocally = localStorage.getItem(ONBOARDING_KEY) === "true";
      const completed = completedLocally || status.onboardingCompleted === true;
      document.getElementById("onboarding-wizard").classList.toggle("hidden", completed);
    }

    function renderTelemetry(telemetry) {
      const pc = telemetry.promptCache;
      const dc = telemetry.diffCompaction;
      if (pc.evaluations === 0 && dc.evaluations === 0) {
        document.getElementById("ct-cache-val").textContent = "No traces yet";
        document.getElementById("ct-cache-sub").textContent = "0 cache/compaction evals";
      } else {
        document.getElementById("ct-cache-val").textContent =
          Math.round(pc.hitRate * 100) + "% hit (" + pc.source + ")";
        document.getElementById("ct-cache-sub").textContent =
          pc.cachedTokensTotal + " cached tok | " + dc.tokensSavedEstimate + " diff saved";
      }

      const lb = telemetry.loopBreaker;
      if (lb.evaluations === 0) {
        document.getElementById("ct-loop-val").textContent = "No traces yet";
        document.getElementById("ct-loop-sub").textContent = "0 evaluations";
      } else {
        document.getElementById("ct-loop-val").textContent = String(lb.loopsCaught) + " cuts";
        document.getElementById("ct-loop-sub").textContent =
          lb.reorientations + " reorient | " + lb.halts + " halt";
      }

      const vf = telemetry.verifiers;
      if (vf.total === 0) {
        document.getElementById("ct-verifier-val").textContent = "No traces yet";
        document.getElementById("ct-verifier-sub").textContent = "0 verifier runs";
      } else {
        document.getElementById("ct-verifier-val").textContent =
          vf.passed + "P / " + vf.failed + "F / " + vf.skippedMissingTool + "S";
        document.getElementById("ct-verifier-sub").textContent =
          "System 0 blocked: " + vf.blockedSystem0;
      }

      const rt = telemetry.router;
      if (rt.total === 0) {
        document.getElementById("ct-router-val").textContent = "No traces yet";
        document.getElementById("ct-router-sub").textContent = "0 routed tasks";
      } else {
        document.getElementById("ct-router-val").textContent =
          rt.local + "L / " + rt.economy + "E / " + rt.frontier + "F";
        document.getElementById("ct-router-sub").textContent =
          "single: " + rt.singleAgentCount + " | orch: " + rt.orchestratorWorkerCount;
      }

      const s1 = telemetry.system1;
      const sb = telemetry.sandbox;
      if (s1.evaluations === 0 && sb.evaluations === 0) {
        document.getElementById("ct-s1-sandbox-val").textContent = "No traces yet";
        document.getElementById("ct-s1-sandbox-sub").textContent = "0 S1/sandbox evals";
      } else {
        document.getElementById("ct-s1-sandbox-val").textContent =
          "S1: " + s1.evaluations + " | SB: " + sb.sandboxedRuns;
        document.getElementById("ct-s1-sandbox-sub").textContent =
          "fb " + s1.fallbacks + " / fs " + s1.failSafeOverrides + " | sb blocked " + sb.blockedRuns;
      }

      const fb = telemetry.feedback;
      document.getElementById("ct-feedback-pill").textContent =
        "Feedback: " + fb.total + " (A:" + fb.approved + " O:" + fb.overridden + " C:" + fb.correctedLabel + ")";

      const tbody = document.getElementById("traces-body");
      tbody.innerHTML = "";
      if (!telemetry.recentTraces || telemetry.recentTraces.length === 0) {
        const tr = document.createElement("tr");
        const td = document.createElement("td");
        td.colSpan = 6;
        td.className = "muted";
        td.textContent = "No traces recorded yet.";
        tr.appendChild(td);
        tbody.appendChild(tr);
        return;
      }

      const byTraceId = telemetry.feedbackByTraceId || {};
      for (const item of telemetry.recentTraces) {
        const tr = document.createElement("tr");
        const timeTd = document.createElement("td");
        timeTd.textContent = (item.timestamp || "").slice(11, 19);
        const schemaTd = document.createElement("td");
        schemaTd.textContent = item.schemaName || "";
        const engTd = document.createElement("td");
        engTd.textContent = item.engine || "";
        const decTd = document.createElement("td");
        decTd.textContent = item.verdict || "";
        const sumTd = document.createElement("td");
        const code = document.createElement("code");
        code.textContent = item.summary || "";
        sumTd.appendChild(code);

        const fbTd = document.createElement("td");
        const wrap = document.createElement("div");
        wrap.className = "feedback-actions";
        const currentFb = byTraceId[item.traceId];
        if (currentFb) {
          const tag = document.createElement("span");
          tag.className = "badge";
          tag.textContent = currentFb;
          wrap.appendChild(tag);
        }
        const approveBtn = document.createElement("button");
        approveBtn.type = "button";
        approveBtn.className = "btn btn-xs";
        approveBtn.textContent = "Approve";
        approveBtn.addEventListener("click", () => submitTraceFeedback(item.traceId, "approved"));
        const overrideBtn = document.createElement("button");
        overrideBtn.type = "button";
        overrideBtn.className = "btn btn-xs";
        overrideBtn.textContent = "Override";
        overrideBtn.addEventListener("click", () => submitTraceFeedback(item.traceId, "overridden"));
        wrap.append(approveBtn, overrideBtn);
        fbTd.appendChild(wrap);

        tr.append(timeTd, schemaTd, engTd, decTd, sumTd, fbTd);
        tbody.appendChild(tr);
      }
    }

    async function loadTelemetry() {
      const telemetry = await apiJson("/api/tucana/telemetry");
      renderTelemetry(telemetry);
    }

    async function submitTraceFeedback(traceId, status) {
      try {
        const res = await apiJson("/api/tucana/feedback", {
          method: "POST",
          body: JSON.stringify({ traceId, status }),
        });
        if (res.telemetry) {
          renderTelemetry(res.telemetry);
        } else {
          await loadTelemetry();
        }
      } catch (err) {
        showFeedback(err.message, true);
      }
    }

    document.querySelectorAll("[data-theme-switch]").forEach((btn) => {
      btn.addEventListener("click", () => applyTheme(btn.dataset.themeSwitch));
    });

    document.querySelectorAll(".step-pill").forEach((pill) => {
      pill.addEventListener("click", () => renderStep(Number(pill.dataset.step)));
    });
    document.getElementById("prev-step-btn").addEventListener("click", () => renderStep(currentStep - 1));
    document.getElementById("next-step-btn").addEventListener("click", () => renderStep(currentStep + 1));
    document.getElementById("reopen-wizard-btn").addEventListener("click", () => {
      localStorage.removeItem(ONBOARDING_KEY);
      document.getElementById("onboarding-wizard").classList.remove("hidden");
      renderStep(1);
    });

    document.querySelectorAll("[data-mode-select]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const mode = btn.dataset.modeSelect;
        const payload = mode === "dry-run"
          ? { system0: "dry-run", profile: "balanced" }
          : mode === "strict"
            ? { system0: "active", profile: "strict" }
            : { system0: "active", profile: "balanced" };
        try {
          await apiJson("/api/tucana/mode", { method: "POST", body: JSON.stringify(payload) });
          await loadStatus();
          showFeedback("Protection mode updated: " + mode);
        } catch (err) {
          showFeedback(err.message, true);
        }
      });
    });

    document.getElementById("save-budget-btn").addEventListener("click", async () => {
      const currency = document.getElementById("currency-select").value;
      const dailyRaw = document.getElementById("daily-limit-input").value.trim();
      const threadRaw = document.getElementById("thread-limit-input").value.trim();
      try {
        await apiJson("/api/tucana/budget", {
          method: "POST",
          body: JSON.stringify({
            currency,
            dailyLimitUsd: dailyRaw === "" ? null : Number(dailyRaw),
            threadLimitUsd: threadRaw === "" ? null : Number(threadRaw),
          }),
        });
        await loadStatus();
        showFeedback("Budget policy saved (" + currency + ").");
      } catch (err) {
        showFeedback(err.message, true);
      }
    });

    document.querySelectorAll("[data-s1-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedS1Preset = btn.dataset.s1Preset;
        document.querySelectorAll("[data-s1-preset]").forEach((b) => {
          b.dataset.active = String(b === btn);
        });
        if (selectedS1Preset === "lmstudio" && statusCache) {
          document.getElementById("s1-url-input").value = statusCache.defaults.lmstudioUrl;
        } else if (selectedS1Preset === "ollama" && statusCache) {
          document.getElementById("s1-url-input").value = statusCache.defaults.ollamaUrl;
        }
      });
    });

    document.getElementById("connect-s1-btn").addEventListener("click", async () => {
      const url = document.getElementById("s1-url-input").value.trim();
      const model = document.getElementById("s1-model-input").value.trim();
      try {
        const res = await apiJson("/api/tucana/system1", {
          method: "POST",
          body: JSON.stringify({
            preset: selectedS1Preset,
            url,
            ...(model ? { model } : {}),
          }),
        });
        await loadStatus();
        if (selectedS1Preset === "offline") {
          showFeedback("System 1 set to offline escalate mode.");
        } else if (res.reachable) {
          showFeedback("Connected! Models: " + (res.detectedModels.join(", ") || "ready"));
        } else {
          showFeedback("Saved config, server unreachable right now: " + (res.probeError || "offline"), true);
        }
      } catch (err) {
        showFeedback(err.message, true);
      }
    });

    document.getElementById("install-hook-btn").addEventListener("click", async () => {
      try {
        await apiJson("/api/tucana/init", {
          method: "POST",
          body: JSON.stringify({ dryRun: selectedModeKey === "dry-run" }),
        });
        await loadStatus();
        showFeedback("Claude Code hook installed safely.");
      } catch (err) {
        showFeedback(err.message, true);
      }
    });

    document.getElementById("finish-wizard-btn").addEventListener("click", async () => {
      localStorage.setItem(ONBOARDING_KEY, "true");
      await apiJson("/api/tucana/mode", {
        method: "POST",
        body: JSON.stringify({ onboardingCompleted: true }),
      }).catch(() => {});
      document.getElementById("onboarding-wizard").classList.add("hidden");
    });

    document.getElementById("refresh-btn").addEventListener("click", () => {
      loadStatus();
      loadTelemetry();
    });

    applyTheme(localStorage.getItem(THEME_KEY) || "light");
    renderStep(1);
    Promise.all([loadStatus(), loadTelemetry()]).catch((err) => showFeedback(err.message, true));
  </script>
</body>
</html>
`;
}

function formatHostForUrl(host: string): string {
  if (host === "0.0.0.0" || host === "::" || host === "[::]" || host === "127.0.0.1") {
    return "localhost";
  }
  return host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
}

function listenServer(server: NodeHttp.Server, port: number, host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const onError = (error: NodeJS.ErrnoException) => {
      server.off("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      server.off("error", onError);
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        reject(new Error("Failed to resolve bound server port."));
        return;
      }
      resolve(addr.port);
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, host);
  });
}

export async function startStandaloneWebServer(
  options?: StandaloneServerOptions,
): Promise<RunningStandaloneServer> {
  const paths = resolvePaths(options);
  const host = options?.host?.trim() || "127.0.0.1";
  const requestedPort = options?.port ?? DEFAULT_WEB_PORT;
  const allowPortFallback = options?.allowPortFallback ?? options?.port === undefined;
  const html = renderStandaloneHtml();

  const server = NodeHttp.createServer(async (request, response) => {
    try {
      const requestUrl = new URL(request.url || "/", `http://${host}:${String(requestedPort)}`);
      const method = request.method ?? "GET";
      const pathname = requestUrl.pathname;

      if (method === "GET" && (pathname === "/health" || pathname === "/api/tucana/health")) {
        sendJson(response, 200, { ok: true, mode: "standalone" });
        return;
      }

      if (method === "GET" && pathname === "/api/tucana/status") {
        sendJson(response, 200, await buildStatusPayload(paths));
        return;
      }

      if (method === "GET" && pathname === "/api/tucana/traces") {
        const traces = await readRecentTraces(paths.traceFilePath, 25);
        sendJson(response, 200, { traces });
        return;
      }

      if (method === "GET" && pathname === "/api/tucana/telemetry") {
        const budgetState = await readBudgetState(paths.budgetFilePath);
        const rawLimit = requestUrl.searchParams.get("limit");
        const limit =
          rawLimit !== null && /^\d+$/.test(rawLimit) ? Math.min(200, Number(rawLimit)) : undefined;
        const snapshot = await readControlTowerSnapshot({
          traceFilePath: paths.traceFilePath,
          feedbackFilePath: paths.feedbackFilePath,
          currency: budgetState.currency,
          ...(limit !== undefined ? { limit } : {}),
        });
        sendJson(response, 200, snapshot);
        return;
      }

      if (method === "POST" && pathname === "/api/tucana/feedback") {
        const body = await readJsonBody(request);
        const traceId = typeof body.traceId === "string" ? body.traceId.trim() : "";
        if (!traceId) {
          sendJson(response, 400, { error: "traceId must be a non-empty string." });
          return;
        }
        const status = body.status;
        if (status !== "approved" && status !== "overridden" && status !== "corrected_label") {
          sendJson(response, 400, {
            error: "status must be one of approved, overridden, or corrected_label.",
          });
          return;
        }
        if (body.notes !== undefined && typeof body.notes !== "string") {
          sendJson(response, 400, { error: "notes must be a string." });
          return;
        }
        const saved = await recordTraceFeedback({
          traceId,
          status: status as FeedbackStatus,
          ...(body.correctedLabel !== undefined ? { correctedLabel: body.correctedLabel } : {}),
          ...(typeof body.notes === "string" ? { notes: body.notes } : {}),
          feedbackFilePath: paths.feedbackFilePath,
          traceFilePath: paths.traceFilePath,
        });
        const budgetState = await readBudgetState(paths.budgetFilePath);
        const telemetry = await readControlTowerSnapshot({
          traceFilePath: paths.traceFilePath,
          feedbackFilePath: paths.feedbackFilePath,
          currency: budgetState.currency,
        });
        sendJson(response, 200, {
          ok: true,
          feedbackFilePath: saved.feedbackFilePath,
          record: saved.record,
          telemetry,
        });
        return;
      }

      if (method === "POST" && pathname === "/api/tucana/budget") {
        const body = await readJsonBody(request);
        const currency = typeof body.currency === "string" ? body.currency.toUpperCase() : "USD";
        if (!isSupportedCurrency(currency)) {
          sendJson(response, 400, { error: `Unsupported currency: ${String(body.currency)}` });
          return;
        }
        const validateLimit = (raw: unknown, label: string): number | null => {
          if (raw === null || raw === undefined) return null;
          if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) {
            throw new Error(`Invalid ${label}: must be a non-negative number or null.`);
          }
          return raw;
        };
        const threadLimitUsd = validateLimit(body.threadLimitUsd, "threadLimitUsd");
        const dailyLimitUsd = validateLimit(body.dailyLimitUsd, "dailyLimitUsd");
        await setBudgetPolicy({
          currency: currency as LocalCurrency,
          threadLimitUsd,
          dailyLimitUsd,
          budgetFilePath: paths.budgetFilePath,
        });
        sendJson(response, 200, await buildStatusPayload(paths));
        return;
      }

      if (method === "POST" && pathname === "/api/tucana/mode") {
        const body = await readJsonBody(request);
        const existing = await readTucanaConfig(paths.configFilePath);
        const nextConfig: Record<string, unknown> = { ...existing };
        if (body.system0 !== undefined) {
          if (body.system0 !== "active" && body.system0 !== "dry-run") {
            sendJson(response, 400, { error: "Invalid system0 mode." });
            return;
          }
          nextConfig.system0 = body.system0;
        }
        if (body.profile !== undefined) {
          if (body.profile !== "balanced" && body.profile !== "strict") {
            sendJson(response, 400, { error: "Invalid profile." });
            return;
          }
          nextConfig.profile = body.profile;
        }
        if (typeof body.onboardingCompleted === "boolean") {
          nextConfig.onboardingCompleted = body.onboardingCompleted;
        }
        await writeFileAtomic(paths.configFilePath, JSON.stringify(nextConfig, null, 2) + "\n");
        if (nextConfig.system0 === "active" || nextConfig.system0 === "dry-run") {
          await syncClaudeHookDryRun(paths.claudeSettingsPath, nextConfig.system0);
        }
        sendJson(response, 200, await buildStatusPayload(paths));
        return;
      }

      if (method === "POST" && pathname === "/api/tucana/system1") {
        const body = await readJsonBody(request);
        const preset = typeof body.preset === "string" ? body.preset : undefined;
        if (preset === "offline") {
          await updateTucanaSystem1Config(null, paths.configFilePath);
          sendJson(response, 200, {
            reachable: false,
            detectedModels: [],
            status: await buildStatusPayload(paths),
          });
          return;
        }
        const url = typeof body.url === "string" ? body.url.trim() : undefined;
        const model = typeof body.model === "string" ? body.model.trim() : undefined;
        const result = await connectLocalSystem1({
          ...(preset === "lmstudio" || preset === "ollama" ? { preset } : {}),
          ...(url ? { url } : {}),
          ...(model ? { model } : {}),
          configFilePath: paths.configFilePath,
        });
        sendJson(response, 200, {
          ...result,
          status: await buildStatusPayload(paths),
        });
        return;
      }

      if (method === "POST" && pathname === "/api/tucana/init") {
        const body = await readJsonBody(request);
        const currency =
          typeof body.currency === "string" && isSupportedCurrency(body.currency.toUpperCase())
            ? (body.currency.toUpperCase() as LocalCurrency)
            : undefined;
        await initTucana({
          dryRun: body.dryRun === true,
          ...(currency ? { currency } : {}),
          settingsFilePath: paths.claudeSettingsPath,
          budgetFilePath: paths.budgetFilePath,
          configFilePath: paths.configFilePath,
        });
        sendJson(response, 200, await buildStatusPayload(paths));
        return;
      }

      if (method === "GET" || method === "HEAD") {
        response.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-cache",
        });
        response.end(method === "HEAD" ? undefined : html);
        return;
      }

      sendJson(response, 404, { error: "Not Found" });
    } catch (error) {
      sendJson(response, 400, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  let boundPort: number;
  try {
    boundPort = await listenServer(server, requestedPort, host);
  } catch (error) {
    const errno = error as NodeJS.ErrnoException;
    if (allowPortFallback && errno.code === "EADDRINUSE") {
      boundPort = await listenServer(server, 0, host);
    } else {
      throw error;
    }
  }

  const browserHost = formatHostForUrl(host);
  const url = `http://${browserHost}:${String(boundPort)}`;
  return {
    url,
    port: boundPort,
    host,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err) reject(err);
          else resolve();
        });
      }),
  };
}
