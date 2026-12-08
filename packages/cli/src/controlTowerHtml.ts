// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS module.

export function renderStandaloneControlTowerHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Tucana Code - Local Safety &amp; Spend Control Tower</title>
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
      --ok-bg: rgba(29, 138, 91, 0.11);
      --warn: #B86B11;
      --warn-bg: rgba(184, 107, 17, 0.12);
      --bad: #B9382C;
      --bad-bg: rgba(185, 56, 44, 0.12);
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
      --ok-bg: rgba(63, 196, 139, 0.14);
      --warn: #F0A340;
      --warn-bg: rgba(240, 163, 64, 0.14);
      --bad: #F26B5E;
      --bad-bg: rgba(242, 107, 94, 0.15);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: var(--bg);
      color: var(--fg);
      line-height: 1.45;
    }
    .shell {
      max-width: 1120px;
      margin: 0 auto;
      padding: 20px 20px 56px;
    }
    .header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      margin-bottom: 18px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
      flex: 1 1 320px;
      min-width: 0;
    }
    .logo-mark {
      width: 34px;
      height: 24px;
      flex-shrink: 0;
    }
    h1 { font-size: 20px; margin: 0; letter-spacing: -0.02em; }
    h2 { font-size: 16px; margin: 0 0 6px; letter-spacing: -0.01em; }
    h3 { font-size: 14px; margin: 0 0 6px; }
    p.muted, div.muted { color: var(--fg-muted); margin: 2px 0 8px; font-size: 13px; }
    .brand .muted { margin: 1px 0 0; font-size: 12.5px; }
    .header-actions {
      display: flex;
      gap: 8px;
      align-items: center;
      flex-wrap: wrap;
      margin-left: auto;
    }
    .seg-switch {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--surface);
    }
    .seg-btn {
      border: none;
      background: transparent;
      color: var(--fg-muted);
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .seg-btn[aria-pressed="true"] {
      background: var(--accent);
      color: var(--accent-fg);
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
      white-space: nowrap;
    }
    .pill-ok { background: var(--ok-bg); color: var(--ok); border-color: transparent; }
    .pill-warn { background: var(--warn-bg); color: var(--warn); border-color: transparent; }
    .pill-bad { background: var(--bad-bg); color: var(--bad); border-color: transparent; }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 18px 20px;
      margin-bottom: 16px;
      box-shadow: 0 2px 10px rgba(0, 0, 0, 0.04);
    }
    .wizard-card {
      border: 2px solid var(--gold);
    }
    .bento-grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.08fr);
      gap: 16px;
      margin-bottom: 16px;
      align-items: stretch;
    }
    .bento-stack {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .bento-stack > .card,
    .bento-grid > .card {
      margin-bottom: 0;
    }
    .s1-form-grid {
      display: grid;
      grid-template-columns: minmax(0, 1.45fr) minmax(96px, 0.9fr) auto;
      gap: 8px;
      align-items: center;
    }
    .mini-stats {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
      margin-top: 12px;
    }
    .mini-stat {
      border: 1px solid var(--border);
      background: var(--bg);
      border-radius: 9px;
      padding: 7px 9px;
    }
    .mini-stat-label {
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--fg-muted);
    }
    .mini-stat-val {
      font-size: 15px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      margin-top: 1px;
    }
    @media (max-width: 860px) {
      .bento-grid {
        grid-template-columns: 1fr;
      }
    }
    @media (max-width: 520px) {
      .s1-form-grid {
        grid-template-columns: 1fr;
      }
    }
    .grid-options {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
      gap: 10px;
    }
    .currency-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(84px, 1fr));
      gap: 7px;
      margin-bottom: 10px;
    }
    .preset-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
      gap: 8px;
      margin-bottom: 10px;
    }
    .chip-btn {
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 8px 10px;
      background: var(--bg);
      color: var(--fg);
      cursor: pointer;
      text-align: left;
      font-size: 13px;
      font-weight: 600;
      transition: border-color 0.12s, background 0.12s;
    }
    .chip-btn:hover { border-color: var(--gold); }
    .chip-btn[data-active="true"] {
      background: var(--accent);
      color: var(--accent-fg);
      border-color: var(--accent);
    }
    .chip-sub {
      display: block;
      font-size: 11px;
      font-weight: 500;
      opacity: 0.78;
      margin-top: 2px;
      font-variant-numeric: tabular-nums;
    }
    .option-card {
      border: 1px solid var(--border);
      border-radius: 11px;
      padding: 12px 13px;
      cursor: pointer;
      background: var(--bg);
      text-align: left;
      color: inherit;
    }
    .option-card strong { display: block; font-size: 13px; margin-bottom: 3px; }
    .option-card span { font-size: 12px; color: var(--fg-muted); display: block; }
    .option-card[data-active="true"] {
      border-color: var(--gold);
      background: var(--surface-muted);
      box-shadow: 0 0 0 1px var(--gold);
    }
    .section-label {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--fg-muted);
      margin: 14px 0 8px;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
    }
    .field { flex: 1 1 180px; }
    label { display: block; font-size: 12px; font-weight: 600; margin-bottom: 5px; }
    input, select {
      width: 100%;
      padding: 8px 11px;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--fg);
      font-size: 13px;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 8px 14px;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--surface-muted);
      color: var(--fg);
      font-weight: 600;
      font-size: 13px;
      cursor: pointer;
    }
    .btn:hover { border-color: var(--gold); }
    .btn-primary {
      background: var(--accent);
      color: var(--accent-fg);
      border-color: transparent;
      padding: 10px 18px;
      font-size: 14px;
    }
    .btn-sm { padding: 5px 10px; font-size: 12px; border-radius: 7px; }
    .btn-xs { padding: 3px 8px; font-size: 11px; border-radius: 6px; }
    .btn:disabled { opacity: 0.58; cursor: wait; }
    .progress-track {
      width: 100%;
      height: 8px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--surface-muted);
      overflow: hidden;
      margin: 10px 0 8px;
    }
    .progress-fill {
      height: 100%;
      border-radius: 999px;
      background: var(--ok);
      transition: width 0.2s ease;
    }
    .agent-list { display: flex; flex-direction: column; gap: 8px; margin-top: 8px; }
    .agent-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 10px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--bg);
      font-size: 12px;
    }
    .agent-meta { min-width: 0; }
    .agent-name { font-weight: 700; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .agent-sub { font-size: 11px; color: var(--fg-muted); margin-top: 2px; word-break: break-word; }
    .check-row {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }
    .check-pill {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 7px 11px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--bg);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .check-pill input { width: auto; margin: 0; }
    .metrics-strip {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 10px;
      margin-top: 10px;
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
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      background: var(--surface-muted);
      padding: 2px 6px;
      border-radius: 5px;
    }
    .btn code {
      background: rgba(128, 128, 128, 0.16);
      font-size: 11px;
      padding: 1px 5px;
    }
    .banner {
      padding: 11px 14px;
      border-radius: 10px;
      font-size: 13px;
      border: 1px solid var(--border);
      background: var(--surface-muted);
      margin-top: 10px;
    }
    .try-cli-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      margin-top: 8px;
      padding-top: 8px;
      border-top: 1px solid var(--border);
      font-size: 12px;
      color: var(--fg-muted);
    }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { text-align: left; padding: 9px 8px; border-bottom: 1px solid var(--border); vertical-align: middle; }
    .feedback-actions { display: inline-flex; gap: 6px; align-items: center; flex-wrap: wrap; }
    .ok { color: var(--ok); }
    .warn { color: var(--warn); }
    .bad { color: var(--bad); }
    .hidden { display: none !important; }
    details summary {
      cursor: pointer;
      font-weight: 700;
      font-size: 14px;
      list-style: none;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    details summary::before {
      content: "▸";
      font-size: 12px;
      color: var(--fg-muted);
      transition: transform 0.15s ease;
    }
    details[open] summary::before {
      transform: rotate(90deg);
    }
    details summary::-webkit-details-marker { display: none; }
    @media (max-width: 640px) {
      .hide-sm { display: none; }
    }
  </style>
</head>
<body>
  <div class="shell">
    <header class="header">
      <div class="brand">
        <svg class="logo-mark" viewBox="0 0 36 24" fill="none" aria-hidden="true">
          <rect x="1" y="1" width="34" height="22" rx="6" stroke="currentColor" stroke-width="2" />
          <path d="M9 8h10M14 8v9" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />
          <circle cx="25.5" cy="12.5" r="3" fill="var(--gold)" />
        </svg>
        <div>
          <h1>Tucana Code</h1>
          <div class="muted" id="brand-tagline">Safety shield &amp; token saver for Antigravity, Claude, Codex, Gemini &amp; Grok</div>
        </div>
      </div>

      <div class="header-actions">
        <button class="btn btn-sm" id="pause-resume-btn" type="button">Pause Shield</button>
        <div class="seg-switch" role="group" aria-label="Language">
          <button class="seg-btn" data-lang-switch="en" aria-pressed="true" type="button">EN</button>
          <button class="seg-btn" data-lang-switch="es" aria-pressed="false" type="button">ES</button>
        </div>
        <div class="seg-switch" role="group" aria-label="Theme">
          <button class="seg-btn" data-theme-switch="light" aria-pressed="true" type="button">Light</button>
          <button class="seg-btn" data-theme-switch="space" aria-pressed="false" type="button">Space</button>
        </div>
        <span class="badge" id="status-pill">Loading...</span>
        <button class="btn btn-sm" id="reopen-wizard-btn" type="button">Setup</button>
      </div>
    </header>

    <div class="banner hidden" id="global-feedback"></div>

    <!-- 1-Screen, 1-Click First-Run Card -->
    <section class="card wizard-card" id="onboarding-wizard">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
        <div>
          <h2 id="wiz-title">Activate Your Shield in 1 Click</h2>
          <p class="muted" id="wiz-subtitle">Pick your local currency spend cap and safety mode. Tucana wires your installed agent hooks automatically.</p>
        </div>
        <span class="badge pill-ok" id="wiz-local-badge">Zero Telemetry · Local Only</span>
      </div>

      <div class="section-label" id="wiz-label-currency">1. Currency &amp; Cost Tracking Mode</div>
      <div class="grid-options" id="wiz-billing-grid" style="margin-bottom:10px;">
        <button class="option-card" data-wiz-billing="subscription" data-active="true" type="button">
          <strong id="wiz-bill-sub-title">Subscription Mode ($0 Extra API)</strong>
          <span id="wiz-bill-sub-desc">For Antigravity, Claude Pro, or ChatGPT Plus. Measures saved tokens &amp; shadow API value.</span>
        </button>
        <button class="option-card" data-wiz-billing="api" data-active="false" type="button">
          <strong id="wiz-bill-api-title">API Pay-as-you-go Caps</strong>
          <span id="wiz-bill-api-desc">Enforces strict daily &amp; per-session spending limits in your local currency.</span>
        </button>
      </div>
      <div class="currency-grid" id="wiz-currency-grid"></div>
      <div id="wiz-sub-plan-row" class="row" style="margin-bottom:8px;">
        <div class="field">
          <label for="wiz-sub-monthly-local" id="wiz-sub-monthly-label">Monthly Subscription Plan (optional, Local Currency)</label>
          <input id="wiz-sub-monthly-local" type="number" step="any" min="0" placeholder="20" />
        </div>
      </div>
      <div id="wiz-api-cap-panel" class="hidden">
        <div class="preset-grid" id="wiz-preset-grid"></div>
        <div class="row" style="margin-bottom:8px;">
          <div class="field">
            <label for="wiz-daily-local" id="wiz-daily-label">Daily Cap (Local Currency)</label>
            <input id="wiz-daily-local" type="number" step="any" min="0" placeholder="5" />
          </div>
          <div class="field">
            <label for="wiz-thread-local" id="wiz-thread-label">Per-Session Cap (auto 25%)</label>
            <input id="wiz-thread-local" type="number" step="any" min="0" placeholder="1.25" />
          </div>
          <div class="field" style="flex: 0 1 auto;">
            <div class="muted" id="wiz-usd-equiv" style="margin-top:18px;font-variant-numeric:tabular-nums;">≈ $5.00 USD</div>
          </div>
        </div>
      </div>

      <div class="section-label" id="wiz-label-mode">2. Shield Mode</div>
      <div class="grid-options" id="wiz-mode-grid">
        <button class="option-card" data-wiz-mode="active" data-active="true" type="button">
          <strong id="wiz-mode-active-title">Active Shield (Recommended)</strong>
          <span id="wiz-mode-active-desc">Blocks dangerous commands in &lt;1 ms and asks before gray-zone deploys.</span>
        </button>
        <button class="option-card" data-wiz-mode="dry-run" data-active="false" type="button">
          <strong id="wiz-mode-dry-title">Observe Only (Dry-Run)</strong>
          <span id="wiz-mode-dry-desc">Logs every decision without blocking so you can inspect safely first.</span>
        </button>
        <button class="option-card" data-wiz-mode="strict" data-active="false" type="button">
          <strong id="wiz-mode-strict-title">Strict Shield</strong>
          <span id="wiz-mode-strict-desc">Blocks risky/unverified actions aggressively for sensitive repos.</span>
        </button>
      </div>

      <div class="section-label" id="wiz-label-agents">3. Agents to Protect</div>
      <div class="check-row" id="wiz-agents-row" style="margin-bottom:6px;"></div>
      <div class="section-label" id="wiz-label-s1">4. Gray-Zone AI Helper (Optional, Works Offline $0)</div>
      <div class="check-row" id="wiz-s1-row"></div>

      <div class="row" style="justify-content:space-between;margin-top:16px;">
        <span class="muted" id="wiz-footnote" style="margin:0;">Works offline ($0) even without any local AI model running.</span>
        <div class="row">
          <button class="btn" id="wiz-dismiss-btn" type="button">Skip for now</button>
          <button class="btn btn-primary" id="activate-btn" type="button">Activate Protection</button>
        </div>
      </div>
    </section>

    <!-- Balanced 2-Column Bento Dashboard -->
    <div class="bento-grid" id="dashboard-bento">
      <div class="bento-stack">
        <!-- Card 1: Subscription Showcase / API Spend Cap -->
        <section class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <h2 id="card-spend-title" style="margin:0;">Subscription &amp; Token Savings</h2>
            <div style="display:flex;align-items:center;gap:6px;">
              <div class="seg-switch" role="group" aria-label="Billing Mode">
                <button class="seg-btn" data-billing-switch="subscription" aria-pressed="true" type="button">Sub</button>
                <button class="seg-btn" data-billing-switch="api" aria-pressed="false" type="button">API</button>
              </div>
              <button class="btn btn-xs" id="toggle-edit-cap-btn" type="button">Edit</button>
            </div>
          </div>
          <div id="card-budget" style="font-size:20px;font-weight:700;font-variant-numeric:tabular-nums;margin-top:6px;">...</div>
          <div class="progress-track" id="budget-progress-wrap"><div class="progress-fill" id="budget-progress-bar" style="width:0%;"></div></div>
          <p class="muted" id="card-limits" style="margin-bottom:0;">Subscription showcase mode</p>
          <div class="mini-stats" id="showcase-stats-grid">
            <div class="mini-stat">
              <div class="mini-stat-label" id="stat-agy-lbl">Antigravity</div>
              <div class="mini-stat-val ok" id="stat-agy-val">0 checks</div>
            </div>
            <div class="mini-stat">
              <div class="mini-stat-label" id="stat-tokens-lbl">Est. Tok Saved</div>
              <div class="mini-stat-val ok" id="stat-tokens-val">~0</div>
            </div>
            <div class="mini-stat">
              <div class="mini-stat-label" id="stat-shadow-lbl">Est. API Saved</div>
              <div class="mini-stat-val ok" id="stat-shadow-val">$0.00</div>
            </div>
            <div class="mini-stat">
              <div class="mini-stat-label" id="stat-allowed-lbl">Allowed</div>
              <div class="mini-stat-val" id="stat-allowed-val">0</div>
            </div>
            <div class="mini-stat">
              <div class="mini-stat-label" id="stat-blocked-lbl">Blocked</div>
              <div class="mini-stat-val bad" id="stat-blocked-val">0</div>
            </div>
            <div class="mini-stat">
              <div class="mini-stat-label" id="stat-loops-lbl">Loop Cuts</div>
              <div class="mini-stat-val warn" id="stat-loops-val">0</div>
            </div>
          </div>
          <div id="edit-cap-form" class="hidden" style="border-top:1px solid var(--border);padding-top:10px;margin-top:12px;">
            <div class="row" style="gap:8px;">
              <div class="field" style="flex:1 1 85px;">
                <label for="currency-select" id="lbl-edit-currency">Currency</label>
                <select id="currency-select"></select>
              </div>
              <div class="field" style="flex:1 1 115px;">
                <label for="sub-monthly-local-input" id="lbl-edit-sub">Plan / Month (Local)</label>
                <input id="sub-monthly-local-input" type="number" step="any" min="0" placeholder="20" />
              </div>
              <div class="field" style="flex:1 1 105px;">
                <label for="daily-limit-local-input" id="lbl-edit-daily">API Daily Cap</label>
                <input id="daily-limit-local-input" type="number" step="any" min="0" placeholder="Unlimited" />
              </div>
              <div class="field" style="flex:1 1 105px;">
                <label for="thread-limit-local-input" id="lbl-edit-thread">API Session Cap</label>
                <input id="thread-limit-local-input" type="number" step="any" min="0" placeholder="Unlimited" />
              </div>
            </div>
            <div class="row" style="justify-content:flex-end;margin-top:8px;">
              <button class="btn btn-primary btn-sm" id="save-budget-btn" type="button">Save Settings</button>
            </div>
          </div>
        </section>

        <!-- Card 3: Optional Local AI / BYOK Helper -->
        <section class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <h2 id="card-s1-title">Gray-Zone Helper</h2>
            <button class="btn btn-xs" id="scan-local-ai-btn" type="button">Scan Local AI</button>
          </div>
          <div id="card-system1" style="font-size:17px;font-weight:700;margin-top:4px;">Offline Ask-Me ($0)</div>
          <p class="muted" id="card-s1-detail">Asks you before gray-zone commands. Zero network needed.</p>
          <div class="check-row" id="live-s1-presets" style="margin-top:8px;gap:6px;"></div>
          <div style="margin-top:12px;border-top:1px solid var(--border);padding-top:10px;">
            <div class="s1-form-grid">
              <input id="s1-url-input" type="url" placeholder="http://localhost:1234/v1" />
              <input id="s1-model-input" type="text" placeholder="Model (auto)" />
              <button class="btn btn-sm" id="connect-s1-btn" type="button">Save</button>
            </div>
          </div>
        </section>
      </div>

      <!-- Card 2: Big 4 Agents & Shield Mode -->
      <section class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <h2 id="card-agents-title">Connected Agents</h2>
          <div class="seg-switch" role="group" aria-label="Shield Mode">
            <button class="seg-btn" data-live-mode="active" aria-pressed="false" type="button">Active</button>
            <button class="seg-btn" data-live-mode="strict" aria-pressed="false" type="button">Strict</button>
            <button class="seg-btn" data-live-mode="dry-run" aria-pressed="false" type="button">Observe</button>
          </div>
        </div>
        <div class="agent-list" id="big4-agent-list"></div>
      </section>
    </div>

    <!-- Try Your Shield Live (Safe Simulator) -->
    <section class="card" id="try-shield-card">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
        <div>
          <h2 id="try-title">Try Your Shield Live (Safe Simulator)</h2>
          <p class="muted" id="try-subtitle" style="margin-bottom:6px;">Test how Tucana classifies commands in &lt;1 ms without executing them.</p>
        </div>
        <div class="row">
          <button class="btn btn-sm" id="try-btn-safe" data-try-scenario="safe" type="button">Safe: <code>git status</code></button>
          <button class="btn btn-sm" id="try-btn-dangerous" data-try-scenario="dangerous" type="button">Danger: <code>rm -rf /</code></button>
          <button class="btn btn-sm" id="try-btn-gray" data-try-scenario="gray_zone" type="button">Gray Zone: <code>npm run deploy:staging</code></button>
        </div>
      </div>
      <div class="row" style="margin-top:8px;">
        <input id="try-custom-input" type="text" placeholder="Type any command to test safely (e.g. git push --force origin main)" style="flex:1 1 280px;" />
        <button class="btn btn-primary btn-sm" id="try-custom-btn" type="button">Test Command</button>
      </div>
      <div class="banner hidden" id="try-result-banner"></div>
    </section>

    <!-- Human-Friendly Activity Feed -->
    <section class="card" id="recent-activity-card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px;flex-wrap:wrap;">
        <div>
          <h2 id="feed-title" style="margin:0;">Recent Shield Activity</h2>
          <p class="muted" id="feed-subtitle" style="margin:2px 0 0;">Append-only local history. Approve or Override writes to separate <code>feedback.jsonl</code>.</p>
        </div>
        <div class="row">
          <span class="badge" id="ct-feedback-pill">Feedback: 0</span>
          <button class="btn btn-sm" id="refresh-btn" type="button">Refresh</button>
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th id="th-time">Time</th>
            <th id="th-check">Check</th>
            <th id="th-verdict">Decision</th>
            <th id="th-cmd">Command / Detail</th>
            <th id="th-fb">Review</th>
          </tr>
        </thead>
        <tbody id="traces-body">
          <tr><td colspan="5" class="muted">No activity recorded yet. Click a simulator button above to test your shield.</td></tr>
        </tbody>
      </table>
    </section>

    <!-- Collapsible Advanced Control Tower Metrics -->
    <section class="card" id="control-tower-strip">
      <details>
        <summary id="ct-summary-title">Control Tower Metrics (Advanced Engineering Telemetry)</summary>
        <p class="muted" id="ct-summary-subtitle" style="margin-top:6px;">Observed local traces only (never synthetic). Compatible with Tucana Lab calibration contracts.</p>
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
      </details>
    </section>
  </div>

  <script>
    const ONBOARDING_KEY = "tucana_onboarding_completed";
    const THEME_KEY = "tucana_theme";
    const LANG_KEY = "tucana_language";

    const I18N = {
      en: {
        tagline: "Safety shield & token saver for Antigravity, Claude, Codex, Gemini & Grok",
        pauseBtn: "Pause Shield",
        resumeBtn: "Resume Shield",
        setupBtn: "Setup",
        wizTitle: "Activate Your Shield in 1 Click",
        wizSubtitle: "Protect Antigravity App and terminal CLIs while tracking saved tokens & shadow API value.",
        wizBadge: "Zero Telemetry · Local Only",
        wizLabelCurrency: "1. Currency & Cost Tracking Mode",
        wizBillSubTitle: "Subscription Mode ($0 Extra API)",
        wizBillSubDesc: "For Antigravity, Claude Pro, or ChatGPT Plus. Measures saved tokens & shadow API value.",
        wizBillApiTitle: "API Pay-as-you-go Caps",
        wizBillApiDesc: "Enforces strict daily & per-session spending limits in your local currency.",
        wizSubMonthlyLabel: "Monthly Subscription Plan (optional, Local Currency)",
        wizDailyLabel: "Daily Cap (Local Currency)",
        wizThreadLabel: "Per-Session Cap (auto 25%)",
        wizLabelMode: "2. Shield Mode",
        wizModeActiveTitle: "Active Shield (Recommended)",
        wizModeActiveDesc: "Blocks dangerous commands in <1 ms and asks before gray-zone deploys.",
        wizModeDryTitle: "Observe Only (Dry-Run)",
        wizModeDryDesc: "Logs every decision without blocking so you can inspect safely first.",
        wizModeStrictTitle: "Strict Shield",
        wizModeStrictDesc: "Blocks risky/unverified actions aggressively for sensitive repos.",
        wizLabelAgents: "3. Agents to Protect",
        wizLabelS1: "4. Gray-Zone AI Helper (Optional, Works Offline $0)",
        wizFootnote: "Works offline ($0) even without any local AI model running.",
        wizDismiss: "Skip for now",
        activateBtn: "Activate Protection",
        cardSubTitle: "Subscription & Token Savings",
        cardSpendTitle: "Today's Spend & Cap",
        editCap: "Edit",
        saveCap: "Save Settings",
        editCurrency: "Currency",
        editSub: "Plan / Month (Local)",
        editDaily: "API Daily Cap",
        editThread: "API Session Cap",
        unlimitedPh: "Unlimited",
        planUnit: "/mo",
        modeActive: "Active",
        modeStrict: "Strict",
        modeObserve: "Observe",
        s1SaveBtn: "Save",
        s1ModelPh: "Model (auto)",
        statAgy: "Antigravity",
        statTokens: "Est. Tok Saved",
        statShadow: "Est. API Saved",
        statAllowed: "Allowed",
        statBlocked: "Blocked",
        statLoops: "Loop Cuts",
        cardAgentsTitle: "Connected Agents",
        cardS1Title: "Gray-Zone Helper",
        scanLocalAi: "Scan Local AI",
        tryTitle: "Try Your Shield Live (Safe Simulator)",
        trySubtitle: "Test how Tucana classifies commands in <1 ms without executing them.",
        tryPlaceholder: "Type any command to test safely (e.g. git push --force origin main)",
        testCmdBtn: "Test Command",
        trySafePrefix: "Safe:",
        tryDangerPrefix: "Danger:",
        tryGrayPrefix: "Gray Zone:",
        feedTitle: "Recent Shield Activity",
        feedSubtitle: "Append-only local history. Approve or Override writes to separate feedback.jsonl.",
        refreshBtn: "Refresh",
        thTime: "Time",
        thCheck: "Check",
        thVerdict: "Decision",
        thCmd: "Command / Detail",
        thFb: "Review",
        simBadge: "Simulator",
        noTraces: "No activity recorded yet. Click a simulator button above or run commands in Antigravity.",
        simulatorNote: "Simulated safely: command was NOT executed.",
        ctSummaryTitle: "Control Tower Metrics (Advanced Engineering Telemetry)",
        ctSummarySubtitle: "Observed local traces only (never synthetic). Compatible with Tucana Lab calibration contracts.",
        noTracesYet: "No traces yet",
        approveBtn: "Approve",
        overrideBtn: "Override",
      },
      es: {
        tagline: "Escudo de seguridad y ahorro de tokens para Antigravity, Claude, Codex, Gemini y Grok",
        pauseBtn: "Pausar Escudo",
        resumeBtn: "Reactivar Escudo",
        setupBtn: "Configurar",
        wizTitle: "Activa tu Escudo en 1 Clic",
        wizSubtitle: "Protege Antigravity App y tus CLIs midiendo tokens ahorrados y valor API evitado.",
        wizBadge: "Cero Telemetría · 100% Local",
        wizLabelCurrency: "1. Moneda y Modo de Costo",
        wizBillSubTitle: "Modo Suscripción ($0 API Extra)",
        wizBillSubDesc: "Ideal para Antigravity, Claude Pro o ChatGPT Plus. Mide tokens ahorrados y bucles cortados.",
        wizBillApiTitle: "Topes API Pay-as-you-go",
        wizBillApiDesc: "Aplica límites diarios y por sesión en moneda local con corte automático.",
        wizSubMonthlyLabel: "Plan de Suscripción Mensual (opcional, Moneda Local)",
        wizDailyLabel: "Tope Diario (Moneda Local)",
        wizThreadLabel: "Tope por Sesión (auto 25%)",
        wizLabelMode: "2. Modo de Protección",
        wizModeActiveTitle: "Escudo Activo (Recomendado)",
        wizModeActiveDesc: "Bloquea comandos destructivos en <1 ms y pregunta en zona gris.",
        wizModeDryTitle: "Solo Observar (Dry-Run)",
        wizModeDryDesc: "Registra cada decisión sin bloquear para probar con tranquilidad.",
        wizModeStrictTitle: "Escudo Estricto",
        wizModeStrictDesc: "Bloquea comandos no verificados o sensibles con máxima cautela.",
        wizLabelAgents: "3. Agentes a Proteger",
        wizLabelS1: "4. Asistente Zona Gris (Opcional, Funciona Offline $0)",
        wizFootnote: "Funciona 100% offline ($0) incluso sin modelos locales activos.",
        wizDismiss: "Omitir por ahora",
        activateBtn: "Activar Protección",
        cardSubTitle: "Ahorro y Suscripción",
        cardSpendTitle: "Gasto de Hoy y Tope",
        editCap: "Editar",
        saveCap: "Guardar",
        editCurrency: "Moneda",
        editSub: "Plan / Mes (Local)",
        editDaily: "Tope Diario API",
        editThread: "Tope Sesión API",
        unlimitedPh: "Sin límite",
        planUnit: "/mes",
        modeActive: "Activo",
        modeStrict: "Estricto",
        modeObserve: "Observar",
        s1SaveBtn: "Guardar",
        s1ModelPh: "Modelo (auto)",
        statAgy: "Antigravity",
        statTokens: "Tok. Ahorrados",
        statShadow: "Valor API Evitado",
        statAllowed: "Permitidos",
        statBlocked: "Bloqueados",
        statLoops: "Cortes Bucle",
        cardAgentsTitle: "Agentes Conectados",
        cardS1Title: "Asistente Zona Gris",
        scanLocalAi: "Buscar IA Local",
        tryTitle: "Prueba tu Escudo en Vivo (Simulador Seguro)",
        trySubtitle: "Comprueba cómo clasifica Tucana los comandos en <1 ms sin ejecutarlos.",
        tryPlaceholder: "Escribe cualquier comando para probarlo seguro (ej. git push --force origin main)",
        testCmdBtn: "Probar Comando",
        trySafePrefix: "Seguro:",
        tryDangerPrefix: "Peligro:",
        tryGrayPrefix: "Zona Gris:",
        feedTitle: "Actividad Reciente del Escudo",
        feedSubtitle: "Historial local inmutable. Aprobar o Corregir escribe aparte en feedback.jsonl.",
        refreshBtn: "Actualizar",
        thTime: "Hora",
        thCheck: "Chequeo",
        thVerdict: "Decisión",
        thCmd: "Comando / Detalle",
        thFb: "Revisión",
        simBadge: "Simulador",
        noTraces: "Sin actividad aún: prueba el simulador arriba o usa Antigravity App.",
        simulatorNote: "Simulado de forma segura: el comando NO se ejecutó.",
        ctSummaryTitle: "Control Tower Metrics (Telemetría Avanzada)",
        ctSummarySubtitle: "Solo trazas locales observadas (nunca sintéticas). Compatible con los contratos de calibración de Tucana Lab.",
        noTracesYet: "Sin trazas aún",
        approveBtn: "Aprobar",
        overrideBtn: "Corregir",
      }
    };

    const CURRENCY_PREFIX = {
      USD: "$", MXN: "MX$", COP: "COL$", ARS: "ARS$", BRL: "R$", CLP: "CLP$", PEN: "S/", EUR: "€"
    };

    let statusCache = null;
    let telemetryCache = null;
    let currentLang = localStorage.getItem(LANG_KEY) || ((navigator.language || "").toLowerCase().startsWith("es") ? "es" : "en");
    let wizCurrency = "USD";
    let wizBillingMode = "subscription";
    let wizMode = "active";
    let wizS1Preset = "offline";
    let wizAgents = { antigravity: true, claude: true, codex: false, gemini: false };
    let threadEditedManually = false;

    function t(key) {
      return (I18N[currentLang] && I18N[currentLang][key]) || I18N.en[key] || key;
    }

    function applyTheme(nextTheme) {
      const normalized = nextTheme === "space" ? "space" : "light";
      document.documentElement.dataset.theme = normalized;
      localStorage.setItem(THEME_KEY, normalized);
      document.querySelectorAll("[data-theme-switch]").forEach((btn) => {
        btn.setAttribute("aria-pressed", String(btn.dataset.themeSwitch === normalized));
      });
    }

    function syncOnboardingVisibility(wizardOpen) {
      document.getElementById("onboarding-wizard").classList.toggle("hidden", !wizardOpen);
      document.getElementById("reopen-wizard-btn").classList.toggle("hidden", wizardOpen);
      document.getElementById("dashboard-bento").classList.toggle("hidden", wizardOpen);
      document.getElementById("recent-activity-card").classList.toggle("hidden", wizardOpen);
      document.getElementById("control-tower-strip").classList.toggle("hidden", wizardOpen);
    }

    function applyLanguage(nextLang) {
      currentLang = nextLang === "es" ? "es" : "en";
      localStorage.setItem(LANG_KEY, currentLang);
      document.documentElement.lang = currentLang;
      document.querySelectorAll("[data-lang-switch]").forEach((btn) => {
        btn.setAttribute("aria-pressed", String(btn.dataset.langSwitch === currentLang));
      });
      document.getElementById("brand-tagline").textContent = t("tagline");
      document.getElementById("reopen-wizard-btn").textContent = t("setupBtn");
      document.getElementById("wiz-title").textContent = t("wizTitle");
      document.getElementById("wiz-subtitle").textContent = t("wizSubtitle");
      document.getElementById("wiz-local-badge").textContent = t("wizBadge");
      document.getElementById("wiz-label-currency").textContent = t("wizLabelCurrency");
      document.getElementById("wiz-bill-sub-title").textContent = t("wizBillSubTitle");
      document.getElementById("wiz-bill-sub-desc").textContent = t("wizBillSubDesc");
      document.getElementById("wiz-bill-api-title").textContent = t("wizBillApiTitle");
      document.getElementById("wiz-bill-api-desc").textContent = t("wizBillApiDesc");
      document.getElementById("wiz-sub-monthly-label").textContent = t("wizSubMonthlyLabel");
      document.getElementById("wiz-daily-label").textContent = t("wizDailyLabel");
      document.getElementById("wiz-thread-label").textContent = t("wizThreadLabel");
      document.getElementById("wiz-label-mode").textContent = t("wizLabelMode");
      document.getElementById("wiz-mode-active-title").textContent = t("wizModeActiveTitle");
      document.getElementById("wiz-mode-active-desc").textContent = t("wizModeActiveDesc");
      document.getElementById("wiz-mode-dry-title").textContent = t("wizModeDryTitle");
      document.getElementById("wiz-mode-dry-desc").textContent = t("wizModeDryDesc");
      document.getElementById("wiz-mode-strict-title").textContent = t("wizModeStrictTitle");
      document.getElementById("wiz-mode-strict-desc").textContent = t("wizModeStrictDesc");
      document.getElementById("wiz-label-agents").textContent = t("wizLabelAgents");
      document.getElementById("wiz-label-s1").textContent = t("wizLabelS1");
      document.getElementById("wiz-footnote").textContent = t("wizFootnote");
      document.getElementById("wiz-dismiss-btn").textContent = t("wizDismiss");
      document.getElementById("activate-btn").textContent = t("activateBtn");
      document.getElementById("card-spend-title").textContent =
        statusCache?.budget?.billingMode === "subscription" ? t("cardSubTitle") : t("cardSpendTitle");
      document.getElementById("toggle-edit-cap-btn").textContent = t("editCap");
      document.getElementById("save-budget-btn").textContent = t("saveCap");
      document.getElementById("lbl-edit-currency").textContent = t("editCurrency");
      document.getElementById("lbl-edit-sub").textContent = t("editSub");
      document.getElementById("lbl-edit-daily").textContent = t("editDaily");
      document.getElementById("lbl-edit-thread").textContent = t("editThread");
      document.getElementById("daily-limit-local-input").placeholder = t("unlimitedPh");
      document.getElementById("thread-limit-local-input").placeholder = t("unlimitedPh");
      document.getElementById("stat-agy-lbl").textContent = t("statAgy");
      document.getElementById("stat-tokens-lbl").textContent = t("statTokens");
      document.getElementById("stat-shadow-lbl").textContent = t("statShadow");
      document.getElementById("stat-allowed-lbl").textContent = t("statAllowed");
      document.getElementById("stat-blocked-lbl").textContent = t("statBlocked");
      document.getElementById("stat-loops-lbl").textContent = t("statLoops");
      document.getElementById("card-agents-title").textContent = t("cardAgentsTitle");
      const modeActiveBtn = document.querySelector('[data-live-mode="active"]');
      const modeStrictBtn = document.querySelector('[data-live-mode="strict"]');
      const modeObserveBtn = document.querySelector('[data-live-mode="dry-run"]');
      if (modeActiveBtn) modeActiveBtn.textContent = t("modeActive");
      if (modeStrictBtn) modeStrictBtn.textContent = t("modeStrict");
      if (modeObserveBtn) modeObserveBtn.textContent = t("modeObserve");
      document.getElementById("card-s1-title").textContent = t("cardS1Title");
      document.getElementById("scan-local-ai-btn").textContent = t("scanLocalAi");
      document.getElementById("s1-model-input").placeholder = t("s1ModelPh");
      document.getElementById("connect-s1-btn").textContent = t("s1SaveBtn");
      document.getElementById("try-title").textContent = t("tryTitle");
      document.getElementById("try-subtitle").textContent = t("trySubtitle");
      document.getElementById("try-custom-input").placeholder = t("tryPlaceholder");
      document.getElementById("try-custom-btn").textContent = t("testCmdBtn");
      document.getElementById("try-btn-safe").innerHTML = t("trySafePrefix") + " <code>git status</code>";
      document.getElementById("try-btn-dangerous").innerHTML = t("tryDangerPrefix") + " <code>rm -rf /</code>";
      document.getElementById("try-btn-gray").innerHTML = t("tryGrayPrefix") + " <code>npm run deploy:staging</code>";
      document.getElementById("feed-title").textContent = t("feedTitle");
      document.getElementById("feed-subtitle").textContent = t("feedSubtitle");
      document.getElementById("refresh-btn").textContent = t("refreshBtn");
      document.getElementById("th-time").textContent = t("thTime");
      document.getElementById("th-check").textContent = t("thCheck");
      document.getElementById("th-verdict").textContent = t("thVerdict");
      document.getElementById("th-cmd").textContent = t("thCmd");
      document.getElementById("th-fb").textContent = t("thFb");
      document.getElementById("ct-summary-title").textContent = t("ctSummaryTitle");
      document.getElementById("ct-summary-subtitle").textContent = t("ctSummarySubtitle");
      if (statusCache) {
        renderStatus(statusCache);
      }
      if (telemetryCache) {
        renderTelemetry(telemetryCache);
      }
    }

    function showFeedback(message, isError = false) {
      const el = document.getElementById("global-feedback");
      el.textContent = message;
      el.classList.remove("hidden", "ok", "bad");
      el.classList.add(isError ? "bad" : "ok");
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

    function formatLocalNum(val, cur) {
      const zeroDec = cur === "CLP" || cur === "COP" || cur === "ARS";
      return (CURRENCY_PREFIX[cur] || "$") + new Intl.NumberFormat("en-US", {
        minimumFractionDigits: zeroDec || Number.isInteger(val) ? 0 : 2,
        maximumFractionDigits: zeroDec ? 0 : 2,
      }).format(zeroDec ? Math.round(val) : val);
    }

    function getRate(cur) {
      return (statusCache && statusCache.fxRates && statusCache.fxRates[cur]) || 1;
    }

    function updateUsdPreview() {
      const el = document.getElementById("wiz-usd-equiv");
      if (wizCurrency === "USD") {
        el.classList.add("hidden");
        return;
      }
      el.classList.remove("hidden");
      const dailyVal = Number(document.getElementById("wiz-daily-local").value || 0);
      const usd = dailyVal > 0 ? dailyVal / getRate(wizCurrency) : 0;
      el.textContent = "≈ $" + usd.toFixed(2) + " USD";
    }

    function renderWizardCurrencyAndPresets(status) {
      const curGrid = document.getElementById("wiz-currency-grid");
      curGrid.innerHTML = "";
      for (const cur of status.defaults.currencies) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip-btn";
        btn.dataset.wizCurrency = cur;
        btn.dataset.active = String(cur === wizCurrency);
        btn.textContent = cur + " (" + (CURRENCY_PREFIX[cur] || "$") + ")";
        btn.addEventListener("click", () => {
          wizCurrency = cur;
          threadEditedManually = false;
          renderWizardCurrencyAndPresets(statusCache);
          const presets = (statusCache.currencyPresets && statusCache.currencyPresets[wizCurrency]) || [];
          const rec = presets[1] || presets[0];
          if (rec) {
            setWizardDailyValue(rec.localAmount);
          }
        });
        curGrid.appendChild(btn);
      }

      const presetGrid = document.getElementById("wiz-preset-grid");
      presetGrid.innerHTML = "";
      const presets = (status.currencyPresets && status.currencyPresets[wizCurrency]) || [];
      const currentDaily = Number(document.getElementById("wiz-daily-local").value || 0);
      for (const preset of presets) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip-btn";
        btn.dataset.active = String(Math.abs(currentDaily - preset.localAmount) < 0.001);
        const mainSpan = document.createElement("span");
        mainSpan.textContent = preset.label + (currentLang === "es" ? "/día" : "/day");
        btn.appendChild(mainSpan);
        if (wizCurrency !== "USD") {
          const subSpan = document.createElement("span");
          subSpan.className = "chip-sub";
          subSpan.textContent = "≈ $" + preset.usdAmount.toFixed(2) + " USD";
          btn.appendChild(subSpan);
        }
        btn.addEventListener("click", () => {
          threadEditedManually = false;
          setWizardDailyValue(preset.localAmount);
          renderWizardCurrencyAndPresets(statusCache);
        });
        presetGrid.appendChild(btn);
      }
      updateUsdPreview();
    }

    function setWizardDailyValue(localAmount) {
      const zeroDec = wizCurrency === "CLP" || wizCurrency === "COP" || wizCurrency === "ARS";
      const roundedDaily = zeroDec ? Math.round(localAmount) : Number(localAmount.toFixed(2));
      document.getElementById("wiz-daily-local").value = String(roundedDaily);
      if (!threadEditedManually) {
        const quarter = roundedDaily * 0.25;
        const roundedThread = zeroDec ? Math.max(1, Math.round(quarter)) : Number(quarter.toFixed(2));
        document.getElementById("wiz-thread-local").value = String(roundedThread);
      }
      updateUsdPreview();
    }

    function renderWizardAgentsAndS1(status) {
      const row = document.getElementById("wiz-agents-row");
      row.innerHTML = "";
      for (const agent of status.agents || []) {
        if (agent.id === "grok") {
          const span = document.createElement("span");
          span.className = "check-pill";
          span.title = "Grok uses shell guard + xAI rate cards (no native CLI hook)";
          span.textContent = "Grok (xAI) · Shell Guard / BYOK";
          row.appendChild(span);
          continue;
        }
        const label = document.createElement("label");
        label.className = "check-pill";
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = Boolean(wizAgents[agent.id]);
        cb.addEventListener("change", () => {
          wizAgents[agent.id] = cb.checked;
        });
        const txt = document.createElement("span");
        txt.textContent = agent.label + (agent.installed ? " ✓" : "");
        label.append(cb, txt);
        row.appendChild(label);
      }

      const s1Row = document.getElementById("wiz-s1-row");
      s1Row.innerHTML = "";
      const runtimes = (status.detectedLocalModels && status.detectedLocalModels.runtimes) || [];
      const options = [
        { id: "offline", label: currentLang === "es" ? "Solo Preguntar ($0 Offline)" : "Offline Ask-Me ($0)" },
      ];
      for (const rt of runtimes) {
        const suffix = rt.reachable
          ? (rt.models.length > 0 ? " (" + rt.models[0] + ")" : " (online)")
          : " (offline)";
        options.push({ id: rt.runtime, label: rt.label + suffix });
      }
      options.push({
        id: "xai",
        label: (status.detectedLocalModels && status.detectedLocalModels.xaiConfigured)
          ? "xAI Grok (BYOK ready)"
          : "xAI Grok (BYOK)",
      });

      for (const opt of options) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip-btn";
        btn.dataset.wizS1 = opt.id;
        btn.dataset.active = String(wizS1Preset === opt.id);
        btn.textContent = opt.label;
        btn.addEventListener("click", () => {
          wizS1Preset = opt.id;
          renderWizardAgentsAndS1(statusCache);
        });
        s1Row.appendChild(btn);
      }
    }

    function renderStatus(status) {
      statusCache = status;
      const modeKey = status.system0 === "dry-run" ? "dry-run" : (status.profile === "strict" ? "strict" : "active");

      const pauseBtn = document.getElementById("pause-resume-btn");
      pauseBtn.textContent = modeKey === "dry-run" ? t("resumeBtn") : t("pauseBtn");
      pauseBtn.dataset.nextMode = modeKey === "dry-run" ? "active" : "dry-run";

      const pill = document.getElementById("status-pill");
      const count = status.recentTraceCount || 0;
      const unit = currentLang === "es" ? (count === 1 ? "traza" : "trazas") : (count === 1 ? "trace" : "traces");
      const modeText =
        modeKey === "dry-run"
          ? (currentLang === "es" ? "OBSERVANDO" : "OBSERVING")
          : modeKey === "strict"
            ? (currentLang === "es" ? "ESTRICTO" : "STRICT")
            : (currentLang === "es" ? "ESCUDO ACTIVO" : "ACTIVE SHIELD");
      pill.textContent = modeText + " · " + count + " " + unit;
      pill.className = "badge " + (modeKey === "dry-run" ? "pill-warn" : "pill-ok");

      document.querySelectorAll("[data-live-mode]").forEach((btn) => {
        btn.setAttribute("aria-pressed", String(btn.dataset.liveMode === modeKey));
      });

      // Spend / Subscription Showcase Card
      const billingMode = status.budget.billingMode === "api" ? "api" : "subscription";
      document.querySelectorAll("[data-billing-switch]").forEach((btn) => {
        btn.setAttribute("aria-pressed", String(btn.dataset.billingSwitch === billingMode));
      });
      document.getElementById("card-spend-title").textContent =
        billingMode === "subscription" ? t("cardSubTitle") : t("cardSpendTitle");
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
      document.getElementById("sub-monthly-local-input").value = status.budget.subscriptionMonthlyLocal ?? "";
      document.getElementById("daily-limit-local-input").value = status.budget.dailyLimitLocal ?? "";
      document.getElementById("thread-limit-local-input").value = status.budget.threadLimitLocal ?? "";

      const progressWrap = document.getElementById("budget-progress-wrap");
      const bar = document.getElementById("budget-progress-bar");
      const noneLbl = currentLang === "es" ? "sin límite" : "none";
      if (billingMode === "subscription") {
        progressWrap.classList.add("hidden");
        document.getElementById("card-budget").textContent =
          (CURRENCY_PREFIX[status.budget.currency] || "$") +
          (status.budget.currency === "CLP" || status.budget.currency === "COP" || status.budget.currency === "ARS" ? "0" : "0.00") +
          (currentLang === "es" ? " API extra (Suscripción)" : " extra API spend (Subscription)");
        const planText = status.budget.formattedSubscriptionMonthly
          ? (currentLang === "es" ? "Plan: " : "Plan: ") + status.budget.formattedSubscriptionMonthly + t("planUnit")
          : (currentLang === "es" ? "Solo suscripción" : "Flat subscription mode");
        const modelText =
          telemetryCache?.subscriptionShowcase?.dominantObservedModel
            ? " · " + telemetryCache.subscriptionShowcase.dominantObservedModel
            : "";
        document.getElementById("card-limits").textContent =
          planText + modelText + (currentLang === "es" ? " · Ahorros estimados" : " · Savings estimated");
      } else {
        progressWrap.classList.remove("hidden");
        document.getElementById("card-budget").textContent = status.budget.summary;
        document.getElementById("card-limits").textContent =
          (currentLang === "es" ? "Sesión: " : "Session cap: ") +
          (status.budget.formattedThreadLimit || noneLbl) +
          (currentLang === "es" ? " · Diario: " : " · Daily cap: ") +
          (status.budget.formattedDailyLimit || noneLbl);

        const pct = status.budget.dailyLimitUsd && status.budget.dailyLimitUsd > 0
          ? Math.min(100, Math.round((status.budget.todaySpendUsd / status.budget.dailyLimitUsd) * 100))
          : 0;
        bar.style.width = pct + "%";
        bar.style.background = pct >= 90 ? "var(--bad)" : pct >= 70 ? "var(--warn)" : "var(--ok)";
      }

      // Big 4 Agents List
      const agentList = document.getElementById("big4-agent-list");
      agentList.innerHTML = "";
      for (const agent of status.agents || []) {
        const row = document.createElement("div");
        row.className = "agent-row";
        row.title = agent.detail || "";

        const meta = document.createElement("div");
        meta.className = "agent-meta";
        const nameLine = document.createElement("div");
        nameLine.className = "agent-name";
        const nameText = document.createElement("span");
        nameText.textContent = agent.label;
        const statusBadge = document.createElement("span");
        statusBadge.className = "badge " + (
          agent.status === "protected" ? "pill-ok"
          : agent.status === "observing" || agent.status === "disabled_in_agent" ? "pill-warn"
          : ""
        );
        statusBadge.style.padding = "1px 7px";
        statusBadge.style.fontSize = "11px";
        statusBadge.textContent =
          agent.status === "protected" ? (currentLang === "es" ? "Protegido" : "Protected")
          : agent.status === "observing" ? (currentLang === "es" ? "Observando" : "Observing")
          : agent.status === "disabled_in_agent" ? (currentLang === "es" ? "Hooks desactivados" : "Hooks Disabled")
          : agent.status === "shell_guard_byok" ? "Shell Guard / BYOK"
          : (currentLang === "es" ? "Sin hook" : "Not hooked");
        nameLine.append(nameText, statusBadge);

      const sub = document.createElement("div");
      sub.className = "agent-sub";
      if (agent.id === "grok") {
        sub.textContent = currentLang === "es"
          ? "Comandos individuales: tucana-code run -- <cmd>"
          : "Individual shell commands: tucana-code run -- <cmd>";
      } else if (agent.id === "antigravity") {
        const appTag = agent.installed
          ? (currentLang === "es" ? "App detectada" : "App detected")
          : (currentLang === "es" ? "Hook ~/.gemini/config" : "~/.gemini/config hook");
        const hookMsg =
          agent.status === "protected"
            ? (currentLang === "es" ? "PreToolUse + Loop Guard activos" : "PreToolUse + Loop Guard active")
            : agent.status === "observing"
              ? (currentLang === "es" ? "Solo observando (dry-run)" : "Observing only (dry-run)")
              : agent.status === "disabled_in_agent"
                ? (currentLang === "es" ? "Hook desactivado en hooks.json" : "Hook disabled in hooks.json")
                : (currentLang === "es" ? "Listo para proteger en 1 clic" : "Ready for 1-click hook");
        sub.textContent = appTag + " · " + hookMsg;
      } else {
        const cliTag = agent.installed
          ? (currentLang === "es" ? "CLI detectado" : "CLI detected")
          : (currentLang === "es" ? "CLI no detectado" : "CLI not on PATH");
        const hookMsg =
          agent.status === "protected"
            ? (currentLang === "es" ? "Hook activo (<1 ms)" : "Auto-hook active (<1 ms)")
            : agent.status === "observing"
              ? (currentLang === "es" ? "Solo observando (dry-run)" : "Observing only (dry-run)")
              : agent.status === "disabled_in_agent"
                ? (currentLang === "es" ? "Habilita hooksConfig en Gemini" : "Enable hooksConfig in Gemini")
                : (currentLang === "es" ? "Listo para instalar hook" : "Ready for 1-click hook");
        sub.textContent = cliTag + " · " + hookMsg;
      }
      meta.append(nameLine, sub);
        row.appendChild(meta);

        if (agent.hookSupported) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "btn btn-xs";
          btn.textContent = agent.hookConfigured
            ? (currentLang === "es" ? "Resincronizar" : "Sync")
            : (currentLang === "es" ? "Proteger" : "Protect");
          btn.addEventListener("click", async () => {
            btn.disabled = true;
            try {
              await apiJson("/api/tucana/agent-hook", {
                method: "POST",
                body: JSON.stringify({ agent: agent.id }),
              });
              await loadStatus(false);
              showFeedback(agent.label + (currentLang === "es" ? ": hook guardado." : " hook saved."));
            } catch (err) {
              showFeedback(err.message, true);
            } finally {
              btn.disabled = false;
            }
          });
          row.appendChild(btn);
        } else {
          const copyBtn = document.createElement("button");
          copyBtn.type = "button";
          copyBtn.className = "btn btn-xs";
          copyBtn.textContent = currentLang === "es" ? "Copiar" : "Copy";
          copyBtn.addEventListener("click", () => {
            if (navigator.clipboard) {
              navigator.clipboard.writeText("tucana-code run -- ").catch(() => {});
            }
            showFeedback((currentLang === "es" ? "Copiado: " : "Copied: ") + "tucana-code run -- ");
          });
          row.appendChild(copyBtn);
        }
        agentList.appendChild(row);
      }

      // Gray-Zone Helper Card
      const s1 = status.system1;
      const activeS1Preset = !s1 || !s1.baseUrl
        ? "offline"
        : s1.runtimePreference === "api" || (s1.baseUrl && s1.baseUrl.includes("api.x.ai"))
          ? "xai"
          : s1.runtimePreference || (s1.adapter === "local-ollama" ? "ollama" : "lmstudio");
      document.getElementById("card-system1").textContent = s1?.baseUrl
        ? (activeS1Preset.toUpperCase() + (s1.model ? " · " + s1.model : ""))
        : (currentLang === "es" ? "Solo Preguntar ($0)" : "Offline Ask-Me ($0)");
      document.getElementById("card-s1-detail").textContent = s1?.baseUrl
        ? s1.baseUrl
        : (currentLang === "es" ? "Escala comandos en zona gris sin depender de red." : "Asks you on gray-zone commands. Zero network dependency.");
      document.getElementById("s1-url-input").value = s1?.baseUrl || status.defaults.lmstudioUrl;
      document.getElementById("s1-model-input").value = s1?.model || "";

      const liveS1Row = document.getElementById("live-s1-presets");
      liveS1Row.innerHTML = "";
      const liveChoices = [
        { id: "offline", label: "Offline ($0)" },
        { id: "ollama", label: "Ollama" },
        { id: "lmstudio", label: "LM Studio" },
        { id: "xai", label: "xAI Grok" },
      ];
      for (const ch of liveChoices) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-xs";
        if (activeS1Preset === ch.id) {
          b.style.borderColor = "var(--gold)";
          b.style.background = "var(--surface-muted)";
        }
        b.textContent = ch.label;
        b.addEventListener("click", async () => {
          try {
            const payload = ch.id === "offline"
              ? { preset: "offline" }
              : ch.id === "xai"
                ? { preset: "xai" }
                : ch.id === "ollama"
                  ? { preset: "ollama", url: status.defaults.ollamaUrl }
                  : { preset: "lmstudio", url: status.defaults.lmstudioUrl };
            const res = await apiJson("/api/tucana/system1", {
              method: "POST",
              body: JSON.stringify(payload),
            });
            await loadStatus(false);
            showFeedback(
              ch.id === "offline"
                ? (currentLang === "es" ? "Asistente en modo Solo Preguntar ($0 offline)." : "Gray-zone helper set to Offline Ask-Me ($0).")
                : res.reachable
                  ? (currentLang === "es" ? "Conectado " : "Connected ") + ch.label + ": " + (res.detectedModels.join(", ") || (currentLang === "es" ? "listo" : "ready"))
                  : (currentLang === "es" ? "Guardado " + ch.label + " (servidor apagado o falta API key)." : "Saved " + ch.label + " (server currently offline or missing key).")
            );
          } catch (err) {
            showFeedback(err.message, true);
          }
        });
        liveS1Row.appendChild(b);
      }

      const completedLocally = localStorage.getItem(ONBOARDING_KEY) === "true";
      const completed = completedLocally || status.onboardingCompleted === true;
      syncOnboardingVisibility(!completed);

      renderWizardCurrencyAndPresets(status);
      renderWizardAgentsAndS1(status);
    }

    function translateSchemaLabel(schemaName) {
      if (currentLang === "es") {
        if (schemaName === "bash_command_safety") return "Comando";
        if (schemaName === "budget_kill_switch_guard") return "Corte Presupuesto";
        if (schemaName === "loop_breaker") return "Bucle";
        if (schemaName === "sandbox_execution") return "Sandbox";
        return schemaName;
      }
      if (schemaName === "bash_command_safety") return "Command Check";
      if (schemaName === "budget_kill_switch_guard") return "Spend Cap Stop";
      if (schemaName === "loop_breaker") return "Loop Breaker";
      if (schemaName === "sandbox_execution") return "OS Sandbox";
      return schemaName;
    }

    function formatCompactTokens(n) {
      if (!Number.isFinite(n) || n <= 0) return "~0";
      if (n >= 1000) {
        const scaled = (n / 1000).toFixed(1);
        return "~" + (scaled.endsWith(".0") ? scaled.slice(0, -2) : scaled) + "k";
      }
      return "~" + String(Math.round(n));
    }

    function formatTraceLocalTime(ts) {
      if (!ts) return "";
      const parsed = new Date(ts);
      if (Number.isNaN(parsed.getTime())) return String(ts).slice(11, 19);
      return parsed.toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
    }

    function renderTelemetry(telemetry) {
      telemetryCache = telemetry;
      const pc = telemetry.promptCache;
      const dc = telemetry.diffCompaction;
      if (pc.evaluations === 0 && dc.evaluations === 0) {
        document.getElementById("ct-cache-val").textContent = t("noTracesYet");
        document.getElementById("ct-cache-sub").textContent = currentLang === "es" ? "0 evaluaciones de caché" : "0 cache/compaction evals";
      } else {
        document.getElementById("ct-cache-val").textContent =
          Math.round(pc.hitRate * 100) + "% hit (" + pc.source + ")";
        document.getElementById("ct-cache-sub").textContent =
          pc.cachedTokensTotal + " cached tok | " + dc.tokensSavedEstimate + " diff saved";
      }

      const lb = telemetry.loopBreaker;
      if (lb.evaluations === 0) {
        document.getElementById("ct-loop-val").textContent = t("noTracesYet");
        document.getElementById("ct-loop-sub").textContent = currentLang === "es" ? "0 evaluaciones" : "0 evaluations";
      } else {
        document.getElementById("ct-loop-val").textContent = String(lb.loopsCaught) + " cuts";
        document.getElementById("ct-loop-sub").textContent =
          lb.reorientations + " reorient | " + lb.halts + " halt";
      }

      const vf = telemetry.verifiers;
      if (vf.total === 0) {
        document.getElementById("ct-verifier-val").textContent = t("noTracesYet");
        document.getElementById("ct-verifier-sub").textContent = currentLang === "es" ? "0 verificaciones" : "0 verifier runs";
      } else {
        document.getElementById("ct-verifier-val").textContent =
          vf.passed + "P / " + vf.failed + "F / " + vf.skippedMissingTool + "S";
        document.getElementById("ct-verifier-sub").textContent =
          "System 0 blocked: " + vf.blockedSystem0;
      }

      const rt = telemetry.router;
      if (rt.total === 0) {
        document.getElementById("ct-router-val").textContent = t("noTracesYet");
        document.getElementById("ct-router-sub").textContent = currentLang === "es" ? "0 tareas enrutadas" : "0 routed tasks";
      } else {
        document.getElementById("ct-router-val").textContent =
          rt.local + "L / " + rt.economy + "E / " + rt.frontier + "F";
        document.getElementById("ct-router-sub").textContent =
          "single: " + rt.singleAgentCount + " | orch: " + rt.orchestratorWorkerCount;
      }

      const s1 = telemetry.system1;
      const sb = telemetry.sandbox;
      if (s1.evaluations === 0 && sb.evaluations === 0) {
        document.getElementById("ct-s1-sandbox-val").textContent = t("noTracesYet");
        document.getElementById("ct-s1-sandbox-sub").textContent = currentLang === "es" ? "0 evals S1/sandbox" : "0 S1/sandbox evals";
      } else {
        document.getElementById("ct-s1-sandbox-val").textContent =
          "S1: " + s1.evaluations + " | SB: " + sb.sandboxedRuns;
        document.getElementById("ct-s1-sandbox-sub").textContent =
          "fb " + s1.fallbacks + " / fs " + s1.failSafeOverrides + " | sb blocked " + sb.blockedRuns;
      }

      const fb = telemetry.feedback;
      document.getElementById("ct-feedback-pill").textContent =
        "Feedback: " + fb.total + " (A:" + fb.approved + " O:" + fb.overridden + " C:" + fb.correctedLabel + ")";

      const trMetrics = telemetry.traces || {};
      const subMetrics = telemetry.subscriptionShowcase || {};
      const agyCount = subMetrics.antigravityChecks || 0;
      document.getElementById("stat-agy-val").textContent =
        String(agyCount) + (currentLang === "es" ? (agyCount === 1 ? " chequeo" : " chequeos") : (agyCount === 1 ? " check" : " checks"));
      document.getElementById("stat-tokens-val").textContent = formatCompactTokens(subMetrics.estimatedTokensSaved || 0);
      document.getElementById("stat-shadow-val").textContent = subMetrics.formattedEstimatedApiValueSaved || "$0.00";
      document.getElementById("stat-allowed-val").textContent = String(trMetrics.autoApproved ?? trMetrics.allowed ?? 0);
      document.getElementById("stat-blocked-val").textContent = String((trMetrics.blocked || 0) + (trMetrics.killSwitchStops || 0));
      document.getElementById("stat-loops-val").textContent = String(subMetrics.loopsCaught || 0);
      if (statusCache) {
        const billingMode = statusCache.budget.billingMode === "api" ? "api" : "subscription";
        if (billingMode === "subscription" && subMetrics.dominantObservedModel) {
          const planText = statusCache.budget.formattedSubscriptionMonthly
            ? (currentLang === "es" ? "Plan: " : "Plan: ") + statusCache.budget.formattedSubscriptionMonthly + t("planUnit")
            : (currentLang === "es" ? "Solo suscripción" : "Flat subscription mode");
          document.getElementById("card-limits").textContent =
            planText + " · " + subMetrics.dominantObservedModel + (currentLang === "es" ? " · Ahorros estimados" : " · Savings estimated");
        }
      }

      const tbody = document.getElementById("traces-body");
      tbody.innerHTML = "";
      if (!telemetry.recentTraces || telemetry.recentTraces.length === 0) {
        const tr = document.createElement("tr");
        const td = document.createElement("td");
        td.colSpan = 5;
        td.className = "muted";
        td.textContent = t("noTraces");
        tr.appendChild(td);
        tbody.appendChild(tr);
        return;
      }

      const byTraceId = telemetry.feedbackByTraceId || {};
      for (const item of telemetry.recentTraces) {
        const tr = document.createElement("tr");
        const tags = Array.isArray(item.tags) ? item.tags : [];
        const isSim = tags.includes("simulator");

        const timeTd = document.createElement("td");
        timeTd.textContent = formatTraceLocalTime(item.timestamp);

        const checkTd = document.createElement("td");
        const checkLabel = document.createElement("span");
        checkLabel.textContent = translateSchemaLabel(item.schemaName || "");
        checkTd.appendChild(checkLabel);
        const srcTag = isSim
          ? t("simBadge")
          : tags.includes("agent:antigravity")
            ? "Antigravity"
            : tags.includes("agent:claude")
              ? "Claude"
              : tags.includes("agent:codex")
                ? "Codex"
                : tags.includes("agent:gemini")
                  ? "Gemini"
                  : tags.includes("cli_run")
                    ? "CLI"
                    : "";
        if (srcTag) {
          const srcBadge = document.createElement("span");
          srcBadge.className = "badge";
          srcBadge.style.marginLeft = "6px";
          srcBadge.style.padding = "1px 6px";
          srcBadge.style.fontSize = "10px";
          srcBadge.textContent = srcTag;
          checkTd.appendChild(srcBadge);
        }

        const decTd = document.createElement("td");
        const decBadge = document.createElement("span");
        const v = item.verdict || "";
        decBadge.className = "badge " + (
          v === "allow" || v === "pass" || v === "hit" ? "pill-ok"
          : v === "block" || v === "fail" || v === "halt" ? "pill-bad"
          : v === "escalate" || v === "reorient" ? "pill-warn"
          : ""
        );
        decBadge.style.padding = "2px 8px";
        decBadge.textContent = v.toUpperCase();
        decTd.appendChild(decBadge);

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
        approveBtn.textContent = t("approveBtn");
        approveBtn.addEventListener("click", () => submitTraceFeedback(item.traceId, "approved"));
        const overrideBtn = document.createElement("button");
        overrideBtn.type = "button";
        overrideBtn.className = "btn btn-xs";
        overrideBtn.textContent = t("overrideBtn");
        overrideBtn.addEventListener("click", () => submitTraceFeedback(item.traceId, "overridden"));
        wrap.append(approveBtn, overrideBtn);
        fbTd.appendChild(wrap);

        tr.append(timeTd, checkTd, decTd, sumTd, fbTd);
        tbody.appendChild(tr);
      }
    }

    async function loadStatus(runProbe = false, initializeWizard = false) {
      const qs = (runProbe ? "probe=1" : "probe=0") + "&acceptLang=" + encodeURIComponent(navigator.language || "");
      const status = await apiJson("/api/tucana/status?" + qs);
      if (initializeWizard) {
        wizCurrency = status.budget.currency || status.detectedLocale?.currency || "USD";
        wizBillingMode = status.budget.billingMode === "api" ? "api" : "subscription";
        syncWizBillingModeUi();
        wizMode = status.system0 === "dry-run" ? "dry-run" : (status.profile === "strict" ? "strict" : "active");
        document.querySelectorAll("[data-wiz-mode]").forEach((b) => {
          b.dataset.active = String(b.dataset.wizMode === wizMode);
        });
        const agents = status.agents || [];
        const agy = agents.find((a) => a.id === "antigravity");
        const codex = agents.find((a) => a.id === "codex");
        const gemini = agents.find((a) => a.id === "gemini");
        wizAgents = {
          antigravity: Boolean(agy && (agy.installed || agy.hookConfigured)),
          claude: true,
          codex: Boolean(codex && (codex.installed || codex.hookConfigured)),
          gemini: Boolean(gemini && (gemini.installed || gemini.hookConfigured)),
        };
        const runtimes = (status.detectedLocalModels && status.detectedLocalModels.runtimes) || [];
        const reachableWithModels = runtimes.find((r) => r.reachable && r.models.length > 0);
        const reachableAny = runtimes.find((r) => r.reachable);
        if (status.system1?.runtimePreference && status.system1.runtimePreference !== "api") {
          wizS1Preset = status.system1.runtimePreference;
        } else if (reachableWithModels) {
          wizS1Preset = reachableWithModels.runtime;
        } else if (reachableAny) {
          wizS1Preset = reachableAny.runtime;
        } else {
          wizS1Preset = "offline";
        }
        statusCache = status;
        if (status.budget.dailyLimitLocal !== null && status.budget.dailyLimitLocal !== undefined) {
          setWizardDailyValue(status.budget.dailyLimitLocal);
        } else {
          const presets = (status.currencyPresets && status.currencyPresets[wizCurrency]) || [];
          setWizardDailyValue((presets[1] && presets[1].localAmount) || 5);
        }
      }
      renderStatus(status);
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

    async function runTrySimulator(scenario, command) {
      try {
        const res = await apiJson("/api/tucana/try", {
          method: "POST",
          body: JSON.stringify({ scenario, ...(command ? { command } : {}) }),
        });
        const ev = res.evaluation;
        const banner = document.getElementById("try-result-banner");
        banner.classList.remove("hidden", "ok", "warn", "bad");
        banner.classList.add(ev.verdict === "allow" ? "ok" : ev.verdict === "block" ? "bad" : "warn");
        banner.innerHTML = "";
        const msgLine = document.createElement("div");
        msgLine.textContent =
          ev.verdict.toUpperCase() +
          " (" + ev.latencyMs + " ms, " + ev.engine + "): " +
          ev.reason + " (" + t("simulatorNote") + ")";
        banner.appendChild(msgLine);

        const cliCmd = "tucana-code run -- " + (res.command || command || "");
        const cliRow = document.createElement("div");
        cliRow.className = "try-cli-row";
        const cliLeft = document.createElement("span");
        cliLeft.textContent = currentLang === "es" ? "Ejecutar en terminal:" : "Run guarded in terminal:";
        const cliCode = document.createElement("code");
        cliCode.textContent = cliCmd;
        cliLeft.append(" ", cliCode);
        const copyCliBtn = document.createElement("button");
        copyCliBtn.type = "button";
        copyCliBtn.className = "btn btn-xs";
        copyCliBtn.textContent = currentLang === "es" ? "Copiar" : "Copy";
        copyCliBtn.addEventListener("click", () => {
          if (navigator.clipboard) {
            navigator.clipboard.writeText(cliCmd).catch(() => {});
          }
          copyCliBtn.textContent = currentLang === "es" ? "Copiado ✓" : "Copied ✓";
        });
        cliRow.append(cliLeft, copyCliBtn);
        banner.appendChild(cliRow);

        if (res.status) renderStatus(res.status);
        if (res.telemetry) renderTelemetry(res.telemetry);
      } catch (err) {
        showFeedback(err.message, true);
      }
    }

    // Event bindings
    document.querySelectorAll("[data-theme-switch]").forEach((btn) => {
      btn.addEventListener("click", () => applyTheme(btn.dataset.themeSwitch));
    });
    document.querySelectorAll("[data-lang-switch]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextLang = btn.dataset.langSwitch;
        applyLanguage(nextLang);
        if (statusCache?.onboardingCompleted) {
          apiJson("/api/tucana/mode", {
            method: "POST",
            body: JSON.stringify({ language: nextLang }),
          }).catch(() => {});
        }
      });
    });
    document.querySelectorAll("[data-wiz-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        wizMode = btn.dataset.wizMode;
        document.querySelectorAll("[data-wiz-mode]").forEach((b) => {
          b.dataset.active = String(b === btn);
        });
      });
    });

    document.getElementById("wiz-daily-local").addEventListener("input", () => {
      const val = Number(document.getElementById("wiz-daily-local").value || 0);
      if (!threadEditedManually && Number.isFinite(val) && val >= 0) {
        const zeroDec = wizCurrency === "CLP" || wizCurrency === "COP" || wizCurrency === "ARS";
        const q = val * 0.25;
        document.getElementById("wiz-thread-local").value = String(zeroDec ? Math.round(q) : Number(q.toFixed(2)));
      }
      updateUsdPreview();
    });
    document.getElementById("wiz-thread-local").addEventListener("input", () => {
      threadEditedManually = true;
    });

    function syncWizBillingModeUi() {
      document.querySelectorAll("[data-wiz-billing]").forEach((b) => {
        b.dataset.active = String(b.dataset.wizBilling === wizBillingMode);
      });
      document.getElementById("wiz-sub-plan-row").classList.toggle("hidden", wizBillingMode !== "subscription");
      document.getElementById("wiz-api-cap-panel").classList.toggle("hidden", wizBillingMode !== "api");
    }

    document.querySelectorAll("[data-wiz-billing]").forEach((btn) => {
      btn.addEventListener("click", () => {
        wizBillingMode = btn.dataset.wizBilling === "api" ? "api" : "subscription";
        syncWizBillingModeUi();
      });
    });

    document.querySelectorAll("[data-billing-switch]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const nextBilling = btn.dataset.billingSwitch === "api" ? "api" : "subscription";
        try {
          const nextStatus = await apiJson("/api/tucana/budget", {
            method: "POST",
            body: JSON.stringify({
              billingMode: nextBilling,
              ...(nextBilling === "subscription" ? { dailyLimitLocal: null, threadLimitLocal: null } : {}),
            }),
          });
          renderStatus(nextStatus);
          if (telemetryCache) renderTelemetry(telemetryCache);
          showFeedback(
            nextBilling === "subscription"
              ? (currentLang === "es" ? "Modo Suscripción activo (showcase de ahorro de tokens)." : "Subscription Mode active (token & shadow savings showcase).")
              : (currentLang === "es" ? "Modo Topes API activo." : "API Pay-as-you-go cap mode active.")
          );
        } catch (err) {
          showFeedback(err.message, true);
        }
      });
    });

    document.getElementById("activate-btn").addEventListener("click", async () => {
      const btn = document.getElementById("activate-btn");
      btn.disabled = true;
      const dailyRaw = document.getElementById("wiz-daily-local").value.trim();
      const threadRaw = document.getElementById("wiz-thread-local").value.trim();
      const subMonthlyRaw = document.getElementById("wiz-sub-monthly-local").value.trim();
      try {
        const res = await apiJson("/api/tucana/activate", {
          method: "POST",
          body: JSON.stringify({
            currency: wizCurrency,
            billingMode: wizBillingMode,
            subscriptionMonthlyLocal: wizBillingMode === "subscription" && subMonthlyRaw !== "" ? Number(subMonthlyRaw) : null,
            dailyLimitLocal: wizBillingMode === "api" ? (dailyRaw === "" ? null : Number(dailyRaw)) : null,
            threadLimitLocal: wizBillingMode === "api" ? (threadRaw === "" ? null : Number(threadRaw)) : null,
            mode: wizMode,
            language: currentLang,
            agents: wizAgents,
            system1: { preset: wizS1Preset },
          }),
        });
        localStorage.setItem(ONBOARDING_KEY, "true");
        syncOnboardingVisibility(false);
        if (res.status) renderStatus(res.status);
        if (res.telemetry) renderTelemetry(res.telemetry);
        showFeedback(currentLang === "es" ? "¡Escudo activado! Tus hooks y límites ya están listos." : "Protection active! Hooks and local spend caps are armed.");
      } catch (err) {
        showFeedback(err.message, true);
      } finally {
        btn.disabled = false;
      }
    });

    document.getElementById("wiz-dismiss-btn").addEventListener("click", async () => {
      localStorage.setItem(ONBOARDING_KEY, "true");
      syncOnboardingVisibility(false);
      await apiJson("/api/tucana/mode", {
        method: "POST",
        body: JSON.stringify({ onboardingCompleted: true }),
      }).catch(() => {});
    });

    document.getElementById("reopen-wizard-btn").addEventListener("click", () => {
      localStorage.removeItem(ONBOARDING_KEY);
      syncOnboardingVisibility(true);
      if (statusCache) renderWizardCurrencyAndPresets(statusCache);
    });

    document.getElementById("pause-resume-btn").addEventListener("click", async () => {
      const next = document.getElementById("pause-resume-btn").dataset.nextMode || "dry-run";
      try {
        const nextStatus = await apiJson("/api/tucana/mode", {
          method: "POST",
          body: JSON.stringify({ system0: next }),
        });
        renderStatus(nextStatus);
        showFeedback(
          next === "dry-run"
            ? (currentLang === "es" ? "Escudo pausado (Solo Observar)." : "Shield paused (Observe Only).")
            : (currentLang === "es" ? "Escudo reactivado (Protección activa)." : "Shield resumed (Active protection).")
        );
      } catch (err) {
        showFeedback(err.message, true);
      }
    });

    document.querySelectorAll("[data-live-mode]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const mode = btn.dataset.liveMode;
        const payload = mode === "dry-run"
          ? { system0: "dry-run" }
          : mode === "strict"
            ? { system0: "active", profile: "strict" }
            : { system0: "active", profile: "balanced" };
        try {
          const nextStatus = await apiJson("/api/tucana/mode", {
            method: "POST",
            body: JSON.stringify(payload),
          });
          renderStatus(nextStatus);
          showFeedback(
            currentLang === "es"
              ? "Modo actualizado: " + (mode === "strict" ? "Estricto" : mode === "dry-run" ? "Observar" : "Activo")
              : "Shield mode updated: " + mode
          );
        } catch (err) {
          showFeedback(err.message, true);
        }
      });
    });

    document.getElementById("toggle-edit-cap-btn").addEventListener("click", () => {
      document.getElementById("edit-cap-form").classList.toggle("hidden");
    });

    document.getElementById("save-budget-btn").addEventListener("click", async () => {
      const currency = document.getElementById("currency-select").value;
      const subMonthlyRaw = document.getElementById("sub-monthly-local-input").value.trim();
      const dailyRaw = document.getElementById("daily-limit-local-input").value.trim();
      const threadRaw = document.getElementById("thread-limit-local-input").value.trim();
      try {
        const nextStatus = await apiJson("/api/tucana/budget", {
          method: "POST",
          body: JSON.stringify({
            currency,
            subscriptionMonthlyLocal: subMonthlyRaw === "" ? null : Number(subMonthlyRaw),
            dailyLimitLocal: dailyRaw === "" ? null : Number(dailyRaw),
            threadLimitLocal: threadRaw === "" ? null : Number(threadRaw),
          }),
        });
        document.getElementById("edit-cap-form").classList.add("hidden");
        renderStatus(nextStatus);
        if (telemetryCache) renderTelemetry(telemetryCache);
        showFeedback(
          currentLang === "es"
            ? "Configuración actualizada (" + currency + ")."
            : "Spend cap updated (" + currency + ")."
        );
      } catch (err) {
        showFeedback(err.message, true);
      }
    });

    document.getElementById("connect-s1-btn").addEventListener("click", async () => {
      const url = document.getElementById("s1-url-input").value.trim();
      const model = document.getElementById("s1-model-input").value.trim();
      try {
        const res = await apiJson("/api/tucana/system1", {
          method: "POST",
          body: JSON.stringify({ url, ...(model ? { model } : {}) }),
        });
        await loadStatus(false);
        showFeedback(
          res.reachable
            ? (currentLang === "es" ? "¡Conectado! Modelos: " : "Connected! Models: ") + (res.detectedModels.join(", ") || (currentLang === "es" ? "listo" : "ready"))
            : (currentLang === "es" ? "Configuración guardada (servidor apagado o falta API key): " : "Saved config (endpoint unreachable or requires key): ") + (res.probeError || "offline"),
          !res.reachable
        );
      } catch (err) {
        showFeedback(err.message, true);
      }
    });

    document.getElementById("scan-local-ai-btn").addEventListener("click", async () => {
      await loadStatus(true);
      showFeedback(currentLang === "es" ? "Escaneo de IA local finalizado." : "Local AI scan finished.");
    });

    document.querySelectorAll("[data-try-scenario]").forEach((btn) => {
      btn.addEventListener("click", () => {
        void runTrySimulator(btn.dataset.tryScenario);
      });
    });

    document.getElementById("try-custom-btn").addEventListener("click", () => {
      const cmd = document.getElementById("try-custom-input").value.trim();
      if (!cmd) {
        showFeedback(currentLang === "es" ? "Escribe un comando para probarlo seguro." : "Enter a command to test safely.", true);
        return;
      }
      void runTrySimulator("custom", cmd);
    });

    document.getElementById("try-custom-input").addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        document.getElementById("try-custom-btn").click();
      }
    });

    document.getElementById("refresh-btn").addEventListener("click", () => {
      void Promise.all([loadStatus(true), loadTelemetry()]);
    });

    applyTheme(localStorage.getItem(THEME_KEY) || "light");
    applyLanguage(currentLang);
    Promise.all([loadStatus(true, true), loadTelemetry()]).catch((err) => showFeedback(err.message, true));
    window.setInterval(() => {
      if (document.visibilityState === "hidden") return;
      void loadStatus(false);
      void loadTelemetry();
    }, 4000);
  </script>
</body>
</html>
`;
}
