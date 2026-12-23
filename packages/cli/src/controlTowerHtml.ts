// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Zero-Effect pure Node/TS module.

export function renderStandaloneControlTowerHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Tucana Code - Safe Turbo Mode &amp; Control Tower</title>
  <style>
    :root, :root[data-theme="light"] {
      color-scheme: light;
      --bg-canvas: #F4EEE3;
      --bg-surface: #FAF6EE;
      --bg-track: #D5CEC0;
      --border-subtle: #E1D9CA;
      --text-primary: #16191F;
      --text-secondary: #635E55;
      --accent-constellation: #131C2E;
      --accent-star: #E5C56B;
      --accent-focus: #6A93B8;
      --accent-focus-bg: rgba(106, 147, 184, 0.08);
      --status-safe: #1D8A5B;
      --status-uncertain: #B87D14;
      --status-block: #C43E35;
      --text-on-accent: #FAF6EE;
      --status-safe-bg: rgba(29, 138, 91, 0.12);
      --status-safe-border: rgba(29, 138, 91, 0.35);
      --status-uncertain-bg: rgba(184, 125, 20, 0.12);
      --status-uncertain-border: rgba(184, 125, 20, 0.35);
      --status-block-bg: rgba(196, 62, 53, 0.11);
      --status-block-border: rgba(196, 62, 53, 0.35);
      --halo-star: rgba(229, 197, 107, 0.18);
    }
    :root[data-theme="dark"], :root[data-theme="space"] {
      color-scheme: dark;
      --bg-canvas: #0B101B;
      --bg-surface: #131B2B;
      --bg-track: #1E293E;
      --border-subtle: #25324A;
      --text-primary: #F3EDE2;
      --text-secondary: #94A0B5;
      --accent-constellation: #E8C55A;
      --accent-star: #E8C55A;
      --accent-focus: #73A2CC;
      --accent-focus-bg: rgba(115, 162, 204, 0.12);
      --status-safe: #34C785;
      --status-uncertain: #E8B84B;
      --status-block: #E05A4F;
      --text-on-accent: #0B101B;
      --status-safe-bg: rgba(52, 199, 133, 0.14);
      --status-safe-border: rgba(52, 199, 133, 0.38);
      --status-uncertain-bg: rgba(232, 184, 75, 0.14);
      --status-uncertain-border: rgba(232, 184, 75, 0.38);
      --status-block-bg: rgba(224, 90, 79, 0.16);
      --status-block-border: rgba(224, 90, 79, 0.42);
      --halo-star: rgba(232, 197, 90, 0.14);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, sans-serif;
      background: var(--bg-canvas);
      color: var(--text-primary);
      min-height: 100vh;
      line-height: 1.45;
      transition: background-color 140ms ease, color 140ms ease;
    }
    code, kbd, .mono, .badge, .mini-stat-val, .metric-value, #card-budget {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-variant-numeric: tabular-nums;
    }
    .shell {
      max-width: 1180px;
      margin: 0 auto;
      padding: 20px 24px 48px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    /* Subtle golden radial halo matching Tucana Lab topbar */
    .topbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 14px 18px;
      border-radius: 12px;
      border: 1px solid var(--border-subtle);
      background:
        radial-gradient(ellipse 58% 130% at 6% 0%, var(--halo-star) 0%, transparent 66%),
        var(--bg-surface);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
      flex: 1 1 320px;
      min-width: 0;
    }
    .logo-mark {
      width: 36px;
      height: 24px;
      flex-shrink: 0;
    }
    h1 {
      font-size: 20px;
      margin: 0;
      letter-spacing: -0.02em;
      color: var(--text-primary);
    }
    h2 { font-size: 16px; margin: 0 0 6px; letter-spacing: -0.01em; }
    h3 { font-size: 14px; margin: 0 0 6px; }
    p.muted, div.muted { color: var(--text-secondary); margin: 2px 0 8px; font-size: 12px; }
    .brand .muted { margin: 2px 0 0; font-size: 12px; }
    .brand-title-row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .version-pill {
      cursor: pointer;
      min-block-size: 24px;
      transition: border-color 120ms ease, color 120ms ease, background-color 120ms ease;
    }
    .version-pill:hover {
      border-color: var(--accent-focus);
      color: var(--accent-focus);
    }
    .visually-hidden:where(:not(:focus-within, :active)) {
      position: absolute !important;
      clip-path: inset(50%) !important;
      overflow: hidden !important;
      width: 1px !important;
      height: 1px !important;
      margin: -1px !important;
      padding: 0 !important;
      border: 0 !important;
      white-space: nowrap !important;
    }
    :where(.version-pill, .btn, a.btn):focus-visible {
      outline: 2px solid var(--accent-focus);
      outline-offset: 2px;
    }
    .header-actions {
      display: flex;
      gap: 10px;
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
      border: 1px solid var(--border-subtle);
      background: var(--bg-canvas);
    }
    .seg-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: none;
      background: transparent;
      color: var(--text-secondary);
      padding: 5px 11px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      transition: background-color 120ms ease, color 120ms ease;
    }
    .seg-btn:hover { color: var(--text-primary); }
    .seg-btn[aria-pressed="true"] {
      background: var(--accent-constellation);
      color: var(--text-on-accent);
      font-weight: 600;
    }
    .seg-btn-icon {
      padding: 5px 9px;
      line-height: 0;
    }
    .flag-icon {
      display: block;
      width: 18px;
      height: 12px;
      border-radius: 2px;
      flex-shrink: 0;
    }
    .theme-icon {
      display: block;
      width: 14px;
      height: 14px;
      flex-shrink: 0;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 3px 9px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.01em;
      border: 1px solid var(--border-subtle);
      background: var(--bg-canvas);
      color: var(--text-primary);
      white-space: nowrap;
    }
    .pill-ok { background: var(--status-safe-bg); color: var(--status-safe); border-color: transparent; }
    .pill-warn { background: var(--status-uncertain-bg); color: var(--status-uncertain); border-color: transparent; }
    .pill-bad { background: var(--status-block-bg); color: var(--status-block); border-color: transparent; }
    .pill-info { background: var(--accent-focus-bg); color: var(--accent-focus); border-color: var(--border-subtle); }
    .pill-muted { background: var(--bg-canvas); color: var(--text-secondary); border-color: var(--border-subtle); }
    .card {
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: 12px;
      padding: 16px;
    }
    .wizard-card {
      border: 1px solid var(--accent-star);
      background:
        radial-gradient(ellipse 46% 120% at 96% 0%, var(--halo-star) 0%, transparent 65%),
        var(--bg-surface);
    }
    .bento-grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.08fr);
      gap: 16px;
      align-items: stretch;
    }
    .bento-stack {
      display: flex;
      flex-direction: column;
      gap: 16px;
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
      gap: 10px;
      margin-top: 12px;
    }
    .mini-stat {
      border: 1px solid var(--border-subtle);
      background: var(--bg-canvas);
      border-radius: 9px;
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .mini-stat-label {
      font-size: 11px;
      font-weight: 500;
      color: var(--text-secondary);
    }
    .mini-stat-val {
      font-size: 17px;
      font-weight: 700;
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
      border: 1px solid var(--border-subtle);
      border-radius: 8px;
      padding: 8px 10px;
      background: var(--bg-canvas);
      color: var(--text-primary);
      cursor: pointer;
      text-align: left;
      font-size: 13px;
      font-weight: 600;
      transition: border-color 120ms ease, background-color 120ms ease, color 120ms ease;
    }
    .chip-btn:hover { border-color: var(--accent-focus); }
    .chip-btn[data-active="true"] {
      background: var(--accent-constellation);
      color: var(--text-on-accent);
      border-color: var(--accent-constellation);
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
      border: 1px solid var(--border-subtle);
      border-radius: 10px;
      padding: 12px 13px;
      cursor: pointer;
      background: var(--bg-canvas);
      text-align: left;
      color: inherit;
      transition: border-color 120ms ease, background-color 120ms ease;
    }
    .option-card:hover { border-color: var(--accent-focus); }
    .option-card strong { display: block; font-size: 13px; margin-bottom: 3px; }
    .option-card span { font-size: 12px; color: var(--text-secondary); display: block; }
    .option-card[data-active="true"] {
      border-color: var(--accent-focus);
      background: var(--accent-focus-bg);
      box-shadow: 0 0 0 1px var(--accent-focus);
    }
    .section-label {
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-secondary);
      margin: 14px 0 8px;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    .field { flex: 1 1 180px; }
    label { display: block; font-size: 12px; font-weight: 600; margin-bottom: 5px; color: var(--text-secondary); }
    input, select {
      width: 100%;
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-canvas);
      color: var(--text-primary);
      font-size: 13px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    input:focus, select:focus {
      outline: none;
      border-color: var(--accent-focus);
      box-shadow: 0 0 0 3px var(--accent-focus-bg);
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 7px 12px;
      border-radius: 8px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      color: var(--text-primary);
      font-weight: 500;
      font-size: 13px;
      cursor: pointer;
      transition: border-color 120ms ease, background-color 120ms ease, color 120ms ease;
    }
    .btn:hover:not(:disabled) { border-color: var(--accent-focus); }
    .btn-primary {
      background: var(--accent-constellation);
      color: var(--text-on-accent);
      border-color: var(--accent-constellation);
      padding: 8px 16px;
      font-size: 13px;
      font-weight: 600;
    }
    .btn-sm { padding: 5px 10px; font-size: 12px; border-radius: 8px; }
    .btn-xs { padding: 4px 8px; font-size: 11px; border-radius: 7px; }
    .btn-always {
      border-color: var(--status-safe);
      background: var(--bg-surface);
      color: var(--status-safe);
      font-weight: 600;
      white-space: nowrap;
    }
    .btn-always:hover:not(:disabled) { background: var(--status-safe-bg); }
    .btn-active {
      border-color: var(--accent-constellation);
      color: var(--accent-constellation);
      background: var(--accent-focus-bg);
      font-weight: 600;
    }
    .btn:disabled { opacity: 0.45; cursor: not-allowed; }
    .progress-track {
      width: 100%;
      height: 8px;
      border-radius: 999px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-track);
      overflow: hidden;
      margin: 10px 0 8px;
    }
    .progress-fill {
      height: 100%;
      border-radius: 999px;
      background: var(--status-safe);
      transition: width 0.2s ease;
    }
    .agent-list { display: flex; flex-direction: column; gap: 8px; margin-top: 8px; }
    .agent-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 9px 12px;
      border-radius: 9px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-canvas);
      font-size: 12px;
    }
    .agent-meta { min-width: 0; }
    .agent-name { font-weight: 600; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .agent-sub { font-size: 11px; color: var(--text-secondary); margin-top: 2px; word-break: break-word; }
    .check-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .check-pill {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 7px 11px;
      border-radius: 8px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-canvas);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: border-color 120ms ease;
    }
    .check-pill:hover { border-color: var(--accent-focus); }
    .check-pill input { width: auto; margin: 0; }
    .metrics-strip {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 10px;
      margin-top: 10px;
    }
    .metric-cell {
      border: 1px solid var(--border-subtle);
      border-radius: 9px;
      padding: 12px 14px;
      background: var(--bg-canvas);
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .metric-label {
      font-size: 12px;
      color: var(--text-secondary);
    }
    .metric-value {
      font-size: 16px;
      font-weight: 700;
      margin-top: 2px;
    }
    .metric-sub {
      font-size: 12px;
      color: var(--text-secondary);
      font-variant-numeric: tabular-nums;
      margin-top: 2px;
    }
    code {
      font-size: 0.9em;
      background: var(--bg-track);
      padding: 2px 6px;
      border-radius: 5px;
      border: 1px solid var(--border-subtle);
    }
    .btn code {
      background: var(--bg-canvas);
      font-size: 11px;
      padding: 1px 5px;
    }
    .banner {
      padding: 10px 14px;
      border-radius: 8px;
      font-size: 13px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-canvas);
      color: var(--text-primary);
    }
    .feedback-banner-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }
    .policy-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
      margin-bottom: 10px;
    }
    .policy-meta-badges {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .policy-relax-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      margin-bottom: 10px;
    }
    .banner.ok {
      background: var(--status-safe-bg);
      border-color: var(--status-safe-border);
    }
    .banner.warn {
      background: var(--status-uncertain-bg);
      border-color: var(--status-uncertain-border);
    }
    .banner.bad {
      background: var(--status-block-bg);
      border-color: var(--status-block-border);
    }
    .update-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      flex-wrap: wrap;
      background: var(--accent-focus-bg);
      border: 1px solid var(--accent-focus);
      border-radius: 10px;
      padding: 12px 16px;
    }
    .update-banner-meta {
      display: flex;
      flex-direction: column;
      gap: 4px;
      flex: 1 1 320px;
      min-width: 0;
    }
    .update-banner-title {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      font-size: 13px;
    }
    .update-banner-sub {
      margin: 0;
      font-size: 12px;
      color: var(--text-secondary);
    }
    .update-banner-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .update-fallback-row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      margin-top: 4px;
      font-size: 12px;
      color: var(--text-secondary);
    }
    a.btn {
      text-decoration: none;
      min-block-size: 28px;
    }
    .try-cli-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      margin-top: 8px;
      padding-top: 8px;
      border-top: 1px solid var(--border-subtle);
      font-size: 12px;
      color: var(--text-secondary);
    }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { text-align: left; padding: 9px 10px; border-bottom: 1px solid var(--border-subtle); vertical-align: middle; }
    th { color: var(--text-secondary); font-weight: 600; font-size: 12px; }
    .empty-cell {
      text-align: center;
      padding: 24px;
      border-radius: 10px;
      background: radial-gradient(circle at 50% 40%, var(--halo-star) 0%, transparent 65%);
    }
    .col-nowrap { white-space: nowrap; }
    .review-cell { white-space: nowrap; }
    .feedback-actions {
      display: inline-flex;
      gap: 6px;
      align-items: center;
      flex-wrap: nowrap;
      white-space: nowrap;
    }
    .feedback-actions .btn {
      white-space: nowrap;
      flex-shrink: 0;
    }
    .telemetry-indicator {
      color: var(--text-secondary);
      font-size: 11px;
      font-weight: 500;
      white-space: nowrap;
      opacity: 0.85;
    }
    .cmd-cell {
      max-width: 460px;
      min-width: 220px;
    }
    .cmd-toggle {
      display: block;
      width: 100%;
      max-width: 100%;
      padding: 4px 8px;
      border-radius: 6px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-track);
      color: var(--text-primary);
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12px;
      line-height: 1.4;
      text-align: left;
      cursor: pointer;
      transition: border-color 120ms ease, background-color 120ms ease;
    }
    .cmd-toggle:hover {
      border-color: var(--accent-focus);
      background: var(--accent-focus-bg);
    }
    .cmd-toggle:focus-visible {
      outline: none;
      border-color: var(--accent-focus);
      box-shadow: 0 0 0 2px var(--accent-focus-bg);
    }
    .cmd-clamp {
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      word-break: break-word;
      overflow-wrap: anywhere;
      white-space: pre-wrap;
      background: transparent;
      border: none;
      padding: 0;
      border-radius: 0;
      font-size: inherit;
    }
    .cmd-toggle[data-expanded="true"] .cmd-clamp {
      display: block;
      -webkit-line-clamp: unset;
      overflow: visible;
    }
    .ok { color: var(--status-safe); }
    .warn { color: var(--status-uncertain); }
    .bad { color: var(--status-block); }
    .banner.ok, .banner.warn, .banner.bad { color: var(--text-primary); }
    .post-activate-card {
      border-color: var(--status-safe-border);
      background:
        radial-gradient(ellipse 46% 120% at 4% 0%, var(--status-safe-bg) 0%, transparent 65%),
        var(--bg-surface);
    }
    .ide-tip-box {
      margin-top: 8px;
      padding: 9px 12px;
      border-radius: 8px;
      border: 1px solid var(--border-subtle);
      border-left: 3px solid var(--accent-focus);
      background: var(--accent-focus-bg);
      color: var(--text-primary);
      font-size: 12px;
      line-height: 1.45;
    }
    .risky-model-warn {
      margin-top: 8px;
      padding: 9px 12px;
      border-radius: 8px;
      border: 1px solid var(--status-uncertain-border);
      background: var(--status-uncertain-bg);
      color: var(--text-primary);
      font-size: 12px;
      line-height: 1.45;
    }
    .card.spotlight {
      border-color: var(--accent-star);
      box-shadow: 0 0 0 2px var(--accent-star), 0 10px 26px var(--halo-star);
      transition: border-color 160ms ease, box-shadow 160ms ease;
    }
    .hidden { display: none !important; }
    details summary {
      cursor: pointer;
      font-weight: 600;
      font-size: 14px;
      list-style: none;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    details summary::before {
      content: "▸";
      font-size: 12px;
      color: var(--text-secondary);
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
    <header class="topbar">
      <div class="brand">
        <svg class="logo-mark" viewBox="0 0 120 80" width="36" height="24" fill="none" aria-label="Tucana Constellation">
          <polyline points="16,44 62,14 98,35 84,65" stroke="var(--accent-constellation)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0.85" />
          <polyline points="16,44 26,60 40,62 62,14" stroke="var(--accent-constellation)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0.85" />
          <circle cx="16" cy="44" r="2.8" fill="var(--accent-constellation)" stroke="var(--bg-surface)" stroke-width="0.75" />
          <circle cx="26" cy="60" r="2.4" fill="var(--accent-constellation)" stroke="var(--bg-surface)" stroke-width="0.75" />
          <circle cx="40" cy="62" r="2.8" fill="var(--accent-constellation)" stroke="var(--bg-surface)" stroke-width="0.75" />
          <circle cx="62" cy="14" r="3.4" fill="var(--accent-constellation)" stroke="var(--bg-surface)" stroke-width="0.75" />
          <circle cx="98" cy="35" r="4.2" fill="var(--accent-star)" stroke="var(--accent-constellation)" stroke-width="1.1" />
          <circle cx="84" cy="65" r="2.8" fill="var(--accent-constellation)" stroke="var(--bg-surface)" stroke-width="0.75" />
        </svg>
        <div>
          <div class="brand-title-row">
            <h1>Tucana Code</h1>
            <button type="button" class="badge version-pill" id="app-version-pill" title="Check for updates">v0.4.0</button>
          </div>
          <div class="muted" id="brand-tagline">Safe Turbo mode that learns your repo across Antigravity, Claude, Codex, Gemini &amp; Grok</div>
        </div>
      </div>

      <div class="header-actions">
        <button class="btn btn-sm" id="pause-resume-btn" type="button">Pause Shield</button>
        <div class="seg-switch" id="lang-switch-group" role="group" aria-label="Language">
          <button class="seg-btn seg-btn-icon" data-lang-switch="en" aria-pressed="true" aria-label="English" title="English" type="button">
            <svg class="flag-icon" viewBox="0 0 24 16" aria-hidden="true">
              <rect width="24" height="16" rx="2" fill="#FFFFFF" />
              <rect y="0" width="24" height="1.33" fill="#B22234" />
              <rect y="2.67" width="24" height="1.33" fill="#B22234" />
              <rect y="5.33" width="24" height="1.33" fill="#B22234" />
              <rect y="8" width="24" height="1.33" fill="#B22234" />
              <rect y="10.67" width="24" height="1.33" fill="#B22234" />
              <rect y="13.33" width="24" height="1.34" fill="#B22234" />
              <rect width="10.5" height="9.33" rx="1" fill="#3C3B6E" />
              <circle cx="2.5" cy="2.3" r="0.6" fill="#FFFFFF" />
              <circle cx="5.2" cy="2.3" r="0.6" fill="#FFFFFF" />
              <circle cx="7.9" cy="2.3" r="0.6" fill="#FFFFFF" />
              <circle cx="3.85" cy="4.6" r="0.6" fill="#FFFFFF" />
              <circle cx="6.55" cy="4.6" r="0.6" fill="#FFFFFF" />
              <circle cx="2.5" cy="6.9" r="0.6" fill="#FFFFFF" />
              <circle cx="5.2" cy="6.9" r="0.6" fill="#FFFFFF" />
              <circle cx="7.9" cy="6.9" r="0.6" fill="#FFFFFF" />
              <rect x="0.25" y="0.25" width="23.5" height="15.5" rx="1.75" fill="none" stroke="rgba(128,128,128,0.28)" stroke-width="0.5" />
            </svg>
          </button>
          <button class="seg-btn seg-btn-icon" data-lang-switch="es" aria-pressed="false" aria-label="Español" title="Español" type="button">
            <svg class="flag-icon" viewBox="0 0 24 16" aria-hidden="true">
              <rect width="24" height="16" rx="2" fill="#AA151B" />
              <rect y="4" width="24" height="8" fill="#F1BF00" />
              <rect x="5.5" y="6.1" width="2.4" height="3.6" rx="0.8" fill="#AA151B" />
              <rect x="6.1" y="5.4" width="1.2" height="0.8" rx="0.3" fill="#C99800" />
              <rect x="0.25" y="0.25" width="23.5" height="15.5" rx="1.75" fill="none" stroke="rgba(128,128,128,0.28)" stroke-width="0.5" />
            </svg>
          </button>
        </div>
        <div class="seg-switch" id="theme-switch-group" role="group" aria-label="Theme">
          <button class="seg-btn seg-btn-icon" data-theme-switch="light" aria-pressed="true" aria-label="Tucana Light (Paper)" title="Tucana Light (Paper)" type="button">
            <svg class="theme-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2" /><path d="M12 20v2" />
              <path d="m4.93 4.93 1.41 1.41" /><path d="m17.66 17.66 1.41 1.41" />
              <path d="M2 12h2" /><path d="M20 12h2" />
              <path d="m6.34 17.66-1.41 1.41" /><path d="m19.07 4.93-1.41 1.41" />
            </svg>
          </button>
          <button class="seg-btn seg-btn-icon" data-theme-switch="space" aria-pressed="false" aria-label="Tucana Space (Dark)" title="Tucana Space (Dark)" type="button">
            <svg class="theme-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
            </svg>
          </button>
        </div>
        <span class="badge" id="status-pill">Loading...</span>
        <button class="btn btn-sm" id="reopen-wizard-btn" type="button">Setup</button>
      </div>
    </header>

    <div class="banner update-banner hidden" id="update-banner" role="region" aria-label="Software update">
      <div class="update-banner-meta">
        <div class="update-banner-title">
          <span class="badge pill-info" id="update-badge">New Release</span>
          <strong id="update-headline"></strong>
        </div>
        <div class="update-banner-sub" id="update-sub"></div>
        <div class="update-fallback-row hidden" id="update-fallback-row">
          <span id="update-fallback-label"></span>
          <code id="update-fallback-cmd"></code>
          <button class="btn btn-xs" id="update-copy-cmd-btn" type="button">Copy</button>
        </div>
      </div>
      <div class="update-banner-actions">
        <a class="btn btn-sm hidden" id="update-notes-link" target="_blank" rel="noopener noreferrer">Release notes</a>
        <button class="btn btn-sm hidden" id="update-force-global-btn" type="button">Install release globally</button>
        <button class="btn btn-primary btn-sm" id="update-now-btn" type="button">Update Now</button>
        <button class="btn btn-sm" id="update-dismiss-btn" type="button">Later</button>
      </div>
    </div>
    <span class="visually-hidden" id="update-live-announcer" role="status" aria-live="polite"></span>

    <div class="banner hidden" id="global-feedback" role="status" aria-live="polite"></div>

    <!-- 1-Screen, 1-Click First-Run Card -->
    <section class="card wizard-card" id="onboarding-wizard">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
        <div>
          <h2 id="wiz-title">Activate Your Shield in 1 Click</h2>
          <p class="muted" id="wiz-subtitle">Protect Antigravity App and terminal CLIs while tracking saved tokens &amp; shadow API value.</p>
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
      <div class="ide-tip-box" id="wiz-ide-mode-tip">IDE / Agent mode: After activating, switch your IDE/agent from Request Review to Auto / Turbo so Tucana governs shell commands without duplicate manual prompts.</div>
      <div class="section-label" id="wiz-label-s1">4. Gray-Zone Guard (Offline $0 Recommended)</div>
      <div class="check-row" id="wiz-s1-row"></div>
      <div class="risky-model-warn hidden" id="wiz-s1-warning" role="alert"></div>

      <div class="row" style="justify-content:space-between;margin-top:16px;">
        <span class="muted" id="wiz-footnote" style="margin:0;">Full protection offline ($0): System 0 (&lt;1 ms blocks), Loop Guard, and SHA-256 ledger are 100% active without local AI.</span>
        <div class="row">
          <button class="btn" id="wiz-dismiss-btn" type="button">Skip for now</button>
          <button class="btn btn-primary" id="activate-btn" type="button">Activate Protection</button>
        </div>
      </div>
    </section>

    <!-- Post-Activation 10-Second Guided Bar -->
    <section class="card post-activate-card hidden" id="post-activate-bar" role="region" aria-label="Post-activation guide">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
        <div style="flex:1 1 320px;min-width:0;">
          <strong id="post-activate-title" style="display:block;font-size:14px;margin-bottom:3px;">Shield armed! Run a 10-second safe test:</strong>
          <div class="muted" id="post-activate-ide-tip" style="margin:0;">Reminder: switch your IDE/agent from Request Review to Auto / Turbo mode.</div>
        </div>
        <div class="row">
          <button class="btn btn-primary btn-sm" id="post-activate-try-danger-btn" type="button">Test rm -rf / safely</button>
          <button class="btn btn-sm" id="post-activate-dismiss-btn" type="button">Dismiss</button>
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
          <div id="edit-cap-form" class="hidden" style="border-top:1px solid var(--border-subtle);padding-top:10px;margin-top:12px;">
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
          <div id="card-system1" style="font-size:17px;font-weight:700;margin-top:4px;">Offline Shield ($0 · Recommended)</div>
          <p class="muted" id="card-s1-detail">System 0 (&lt;1 ms), Loop Guard &amp; SHA-256 ledger active. Gray-zone commands ask you.</p>
          <div class="check-row" id="live-s1-presets" style="margin-top:8px;gap:6px;"></div>
          <div class="risky-model-warn hidden" id="live-s1-warning" role="alert"></div>
          <div style="margin-top:12px;border-top:1px solid var(--border-subtle);padding-top:10px;">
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
          <span class="badge pill-info" id="ct-feedback-pill">Feedback: 0</span>
          <button class="btn btn-sm" id="refresh-btn" type="button">Refresh</button>
        </div>
      </div>
      <div class="table-wrap">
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
            <tr><td colspan="5" class="muted empty-cell">No activity recorded yet. Click a simulator button above to test your shield.</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- Learned Rules & Safety Ratchet -->
    <section class="card" id="policy-ratchet-card">
      <div class="policy-header">
        <div>
          <h2 id="policy-title" style="margin:0;">Learned Rules &amp; Safety Ratchet</h2>
          <p class="muted" id="policy-subtitle" style="margin:2px 0 0;">Exact System 0 promotions (30d TTL, repo-scoped) &amp; threshold ratchet. Deny always vetoes.</p>
        </div>
        <div class="policy-meta-badges">
          <span class="badge pill-info" id="policy-mode-badge">Asymmetric Ratchet</span>
          <span class="badge pill-muted" id="policy-thresholds-badge">allow &gt;= 0.95 · block &lt;= 0.25</span>
          <button class="btn btn-xs hidden" id="policy-rollback-btn" type="button">Rollback</button>
        </div>
      </div>
      <div class="banner ok policy-relax-bar hidden" id="policy-relax-bar" role="status">
        <span id="policy-relax-text"></span>
        <button class="btn btn-primary btn-xs" id="policy-apply-thresholds-btn" type="button">Apply</button>
      </div>
      <div class="muted hidden" id="policy-shadow-note"></div>
      <div class="agent-list" id="policy-rules-list">
        <div class="muted" id="policy-empty-note">No active learned rules yet. Click Always Allow or approve a safe command 3x.</div>
      </div>
    </section>

    <!-- Collapsible Advanced Control Tower Metrics -->
    <section class="card" id="control-tower-strip">
      <details>
        <summary id="ct-summary-title">Control Tower Metrics (Advanced Engineering Telemetry)</summary>
        <p class="muted" id="ct-summary-subtitle" style="margin-top:6px;">Observed local traces only (never synthetic). Compatible with Tucana Lab calibration contracts.</p>
        <div class="metrics-strip">
          <div class="metric-cell">
            <div class="metric-label" id="ct-lbl-cache">Cache &amp; Compaction</div>
            <div class="metric-value" id="ct-cache-val">No traces yet</div>
            <div class="metric-sub" id="ct-cache-sub">0 evals</div>
          </div>
          <div class="metric-cell">
            <div class="metric-label" id="ct-lbl-loop">Noul Loop Cuts</div>
            <div class="metric-value" id="ct-loop-val">No traces yet</div>
            <div class="metric-sub" id="ct-loop-sub">0 evals</div>
          </div>
          <div class="metric-cell">
            <div class="metric-label" id="ct-lbl-verifier">Verifiers</div>
            <div class="metric-value" id="ct-verifier-val">No traces yet</div>
            <div class="metric-sub" id="ct-verifier-sub">0 runs</div>
          </div>
          <div class="metric-cell">
            <div class="metric-label" id="ct-lbl-router">Choice Router</div>
            <div class="metric-value" id="ct-router-val">No traces yet</div>
            <div class="metric-sub" id="ct-router-sub">0 routes</div>
          </div>
          <div class="metric-cell">
            <div class="metric-label" id="ct-lbl-s1-sandbox">System 1 &amp; Sandbox</div>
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
    const DISMISSED_UPDATE_KEY = "tucana_dismissed_update_version";
    const JUST_UPDATED_SESSION_KEY = "tucana_just_updated_version";
    const UPDATE_RECHECK_INTERVAL_MS = 15 * 60 * 1000;

    const I18N = {
      en: {
        updateBadge: "New Release",
        updateRegionLabel: "Software update",
        updateHeadlineTpl: "Tucana Code v{latest} is available (current: v{current})",
        updateDefaultSub: "Verified with SHA-256 checksums from GitHub Releases.",
        updateNowBtn: "Update Now",
        updateUpdatingBtn: "Updating...",
        updateRestartingBtn: "Restarting...",
        updateNotesBtn: "Release notes",
        updateLaterBtn: "Later",
        updateForceGlobalBtn: "Install release globally",
        updateCheckTitle: "Check for updates",
        updateCheckingMsg: "Checking GitHub Releases...",
        updateUpToDateMsg: "Tucana Code is up to date (v{current}).",
        updateOfflineMsg: "Unable to reach GitHub Releases right now (offline).",
        updateDisabledMsg: "Automatic update checks are disabled (TUCANA_NO_UPDATE_CHECK).",
        updateDownloadingSub: "Downloading asset and verifying SHA-256 checksum...",
        updateRestartingSub: "Update installed. Restarting Control Tower on this port...",
        updateRestartTimeoutMsg: "Update installed, waiting for Control Tower restart. Refresh this tab in a few seconds.",
        updateDevLinkHint: "Local git workspace detected. Update via git or install release globally.",
        updateDevLinkCmdLabel: "Workspace update:",
        updateHomebrewHint: "Homebrew install detected. Upgrade via Homebrew CLI.",
        updateUnknownHint: "Manual install command:",
        updateFallbackCmdLabel: "Manual command:",
        updateSuccessToast: "Updated Control Tower to",
        copyBtn: "Copy",
        copiedBtn: "Copied ✓",
        tagline: "Safe Turbo mode that learns your repo across Antigravity, Claude, Codex, Gemini & Grok",
        langGroupLabel: "Language",
        themeGroupLabel: "Theme",
        themeLightTitle: "Tucana Light (Paper)",
        themeSpaceTitle: "Tucana Space (Dark)",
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
        wizIdeModeTip: "IDE / Agent mode: After activating, switch your IDE/agent from Request Review to Auto / Turbo so Tucana governs shell commands without duplicate manual prompts.",
        wizLabelS1: "4. Gray-Zone Guard (Offline $0 Recommended)",
        wizFootnote: "Full protection offline ($0): System 0 (<1 ms blocks), Loop Guard, and SHA-256 ledger are 100% active without local AI.",
        wizS1OfflineChip: "Offline Shield ($0 · Recommended)",
        wizDismiss: "Skip for now",
        activateBtn: "Activate Protection",
        activateToastSub: "Protection active! Hooks and Offline Shield ($0) are armed (Subscription Mode).",
        activateToastApi: "Protection active! Hooks and local spend caps are armed.",
        postActivateTitle: "Shield armed! Run a 10-second safe test:",
        postActivateIdeTip: "Reminder: switch your IDE/agent from Request Review to Auto / Turbo mode.",
        postActivateTryDangerBtn: "Test rm -rf / safely",
        postActivateDismissBtn: "Dismiss",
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
        s1OfflineHeading: "Offline Shield ($0 · Recommended)",
        s1OfflineDetail: "System 0 (<1 ms), Loop Guard & SHA-256 ledger active. Gray-zone commands ask you.",
        s1OfflineBtn: "Offline ($0)",
        grokTooltip: "Grok uses shell guard + xAI rate cards (no native CLI hook)",
        statAgy: "Antigravity",
        statTokens: "Est. Tok Saved",
        statTokensActual: "Cached Tokens",
        statShadow: "Est. API Saved",
        statShadowActual: "Cache Value",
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
        dryRunBadge: "DRY-RUN",
        dryRunBadgeTitle: "Observed only (dry-run): logged without blocking or prompting",
        noTraces: "No activity recorded yet. Click a simulator button above or run commands in Antigravity.",
        simulatorNote: "Simulated safely: command was NOT executed.",
        ctSummaryTitle: "Control Tower Metrics (Advanced Engineering Telemetry)",
        ctSummarySubtitle: "Observed local traces only (never synthetic). Compatible with Tucana Lab calibration contracts.",
        ctLblCache: "Cache & Compaction",
        ctLblLoop: "Noul Loop Cuts",
        ctLblVerifier: "Verifiers",
        ctLblRouter: "Choice Router",
        ctLblS1Sandbox: "System 1 & Sandbox",
        noTracesYet: "No traces yet",
        approveBtn: "Approve",
        approveAlwaysBtn: "Always Allow",
        approveAlwaysTitle: "Approve and save exact command to policy-calibration.json",
        overrideBtn: "Override",
        promotedMsg: "Always-allow exact rule saved: ",
        schemaCacheTelemetry: "Cache Telemetry",
        telemetryOnlyLabel: "Telemetry",
        expandCmdTitle: "Click to expand full command / detail",
        collapseCmdTitle: "Click to collapse to 2 lines",
        subSavingsEstimated: "Savings estimated",
        subSavingsActualPrefix: "Actual cache hits",
        subSavingsMixedSuffix: "+ shield est.",
        subSavingsActualTelemetry: "Actual transcript telemetry · Shield est.",
        policyTitle: "Learned Rules & Safety Ratchet",
        policySubtitle: "Exact System 0 promotions (30d TTL, repo-scoped) & threshold ratchet. Deny always vetoes.",
        policyModeShadow: "Shadow",
        policyModeRatchet: "Asymmetric Ratchet",
        policyRollbackBtn: "Rollback",
        policyApplyBtn: "Apply",
        policyUndoBtn: "Undo",
        policyScopeRepo: "Repo",
        policyScopeGlobal: "Global",
        policyTtlDaysSuffix: "d left",
        policyNoTtl: "No TTL",
        policyEmpty: "No active learned rules yet. Click Always Allow or approve a safe command 3x.",
        policyRelaxTpl: "Threshold relaxation ready: allow >= {cur} -> {next} ({count} clean samples, ECE {ece})",
        policyUndoneMsg: "Undid exact rule: ",
        policyRollbackMsg: "Policy rolled back to snapshot ",
        policyAppliedMsg: "Thresholds relaxed: allow >= ",
        revokedMsg: "Rule vetoed & revoked: ",
        policyShadowNoteTpl: "Shadow mode: {count} candidate(s) staged (active policy untouched).",
      },
      es: {
        updateBadge: "Nueva Versión",
        updateRegionLabel: "Actualización de software",
        updateHeadlineTpl: "Tucana Code v{latest} disponible (instalada: v{current})",
        updateDefaultSub: "Verificada con suma SHA-256 oficial desde GitHub Releases.",
        updateNowBtn: "Actualizar ahora",
        updateUpdatingBtn: "Actualizando...",
        updateRestartingBtn: "Reiniciando...",
        updateNotesBtn: "Ver cambios",
        updateLaterBtn: "Más tarde",
        updateForceGlobalBtn: "Instalar release global igualmente",
        updateCheckTitle: "Buscar actualizaciones",
        updateCheckingMsg: "Consultando GitHub Releases...",
        updateUpToDateMsg: "Tucana Code está al día (v{current}).",
        updateOfflineMsg: "No se pudo consultar GitHub Releases ahora mismo (sin conexión).",
        updateDisabledMsg: "La comprobación automática está desactivada (TUCANA_NO_UPDATE_CHECK).",
        updateDownloadingSub: "Descargando paquete y verificando suma SHA-256...",
        updateRestartingSub: "Actualización instalada. Reiniciando Control Tower en este puerto...",
        updateRestartTimeoutMsg: "Actualización instalada, esperando reinicio del servidor. Recarga esta pestaña en unos segundos.",
        updateDevLinkHint: "Se detectó un enlace local a repo Git. Actualiza vía git o instala la release globalmente.",
        updateDevLinkCmdLabel: "Actualizar workspace:",
        updateHomebrewHint: "Instalación vía Homebrew detectada. Actualiza desde terminal:",
        updateUnknownHint: "Comando manual:",
        updateFallbackCmdLabel: "Comando manual:",
        updateSuccessToast: "Control Tower actualizado a",
        copyBtn: "Copiar",
        copiedBtn: "Copiado ✓",
        tagline: "Modo Turbo seguro que aprende tu repo en Antigravity, Claude, Codex, Gemini y Grok",
        langGroupLabel: "Idioma",
        themeGroupLabel: "Tema",
        themeLightTitle: "Tucana Light (Papel)",
        themeSpaceTitle: "Tucana Space (Oscuro)",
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
        wizIdeModeTip: "Modo IDE / Agente: Tras activar, cambia tu IDE/agente de Request Review a Auto / Turbo para que Tucana gobierne los comandos sin doble confirmación manual.",
        wizLabelS1: "4. Guardia Zona Gris (Offline $0 Recomendado)",
        wizFootnote: "Protección completa offline ($0): Sistema 0 (bloqueos <1 ms), Loop Guard y ledger SHA-256 están 100% activos sin IA local.",
        wizS1OfflineChip: "Escudo Offline ($0 · Recomendado)",
        wizDismiss: "Omitir por ahora",
        activateBtn: "Activar Protección",
        activateToastSub: "¡Escudo activado! Hooks y Escudo Offline ($0) listos (Modo Suscripción).",
        activateToastApi: "¡Escudo activado! Tus hooks y límites locales ya están listos.",
        postActivateTitle: "¡Escudo activo! Haz una prueba segura en 10 segundos:",
        postActivateIdeTip: "Recuerda: cambia tu IDE/agente de Request Review a modo Auto / Turbo.",
        postActivateTryDangerBtn: "Probar rm -rf / sin riesgo",
        postActivateDismissBtn: "Cerrar",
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
        s1OfflineHeading: "Escudo Offline ($0 · Recomendado)",
        s1OfflineDetail: "Sistema 0 (<1 ms), Loop Guard y ledger SHA-256 activos. Zona gris pregunta.",
        s1OfflineBtn: "Sin red ($0)",
        grokTooltip: "Grok usa shell guard + tarifas xAI (sin hook CLI nativo)",
        statAgy: "Antigravity",
        statTokens: "Tok. Ahorrados (est.)",
        statTokensActual: "Tokens en caché",
        statShadow: "API Evitado (est.)",
        statShadowActual: "Valor en caché",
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
        dryRunBadge: "OBSERVACIÓN",
        dryRunBadgeTitle: "Solo observación (dry-run): registrado sin bloquear ni pedir confirmación",
        noTraces: "Sin actividad aún: prueba el simulador arriba o usa Antigravity App.",
        simulatorNote: "Simulado de forma segura: el comando NO se ejecutó.",
        ctSummaryTitle: "Control Tower Metrics (Telemetría Avanzada)",
        ctSummarySubtitle: "Solo trazas locales observadas (nunca sintéticas). Compatible con los contratos de calibración de Tucana Lab.",
        ctLblCache: "Caché y Compactación",
        ctLblLoop: "Cortes de Bucle Noul",
        ctLblVerifier: "Verificadores",
        ctLblRouter: "Router Choice",
        ctLblS1Sandbox: "Sistema 1 y Sandbox",
        noTracesYet: "Sin trazas aún",
        approveBtn: "Aprobar",
        approveAlwaysBtn: "Permitir siempre",
        approveAlwaysTitle: "Aprobar y guardar el comando exacto en policy-calibration.json",
        overrideBtn: "Corregir",
        promotedMsg: "Regla exacta guardada: ",
        schemaCacheTelemetry: "Telemetría caché",
        telemetryOnlyLabel: "Telemetría",
        expandCmdTitle: "Clic para expandir el comando o detalle completo",
        collapseCmdTitle: "Clic para contraer a 2 líneas",
        subSavingsEstimated: "Ahorros estimados",
        subSavingsActualPrefix: "Caché real",
        subSavingsMixedSuffix: "+ est. escudo",
        subSavingsActualTelemetry: "Telemetría real · Est. escudo",
        policyTitle: "Reglas Aprendidas y Trinquete",
        policySubtitle: "Promociones exactas Sistema 0 (TTL 30d, por repo) y trinquete. Denegar siempre veta.",
        policyModeShadow: "Shadow",
        policyModeRatchet: "Trinquete Asimétrico",
        policyRollbackBtn: "Revertir",
        policyApplyBtn: "Aplicar",
        policyUndoBtn: "Deshacer",
        policyScopeRepo: "Repo",
        policyScopeGlobal: "Global",
        policyTtlDaysSuffix: "d restantes",
        policyNoTtl: "Sin TTL",
        policyEmpty: "Sin reglas aprendidas aún. Usa Permitir siempre o aprueba un comando seguro 3 veces.",
        policyRelaxTpl: "Relajación de umbral lista: allow >= {cur} -> {next} ({count} muestras limpias, ECE {ece})",
        policyUndoneMsg: "Regla exacta deshecha: ",
        policyRollbackMsg: "Política revertida al snapshot ",
        policyAppliedMsg: "Umbrales actualizados: allow >= ",
        revokedMsg: "Regla vetada y revocada: ",
        policyShadowNoteTpl: "Modo Shadow: {count} candidato(s) en espera (política activa intacta).",
      }
    };

    const CURRENCY_PREFIX = {
      USD: "$", MXN: "MX$", COP: "COL$", ARS: "ARS$", BRL: "R$", CLP: "CLP$", PEN: "S/", EUR: "€"
    };

    const RISKY_MODEL_RE = /uncensored|heretic|abliterat|dolphin|josiefied|lorablated|roleplay/i;

    let statusCache = null;
    let telemetryCache = null;
    let policyCache = null;
    let updateCache = null;
    let isUpdating = false;
    let lastUpdateCheckMs = 0;
    let updateFallbackOverride = null;
    let lastAnnouncedUpdateMsg = "";
    const expandedTraceIds = new Set();
    let currentLang = localStorage.getItem(LANG_KEY) || ((navigator.language || "").toLowerCase().startsWith("es") ? "es" : "en");
    let wizCurrency = "USD";
    let wizBillingMode = "subscription";
    let wizMode = "active";
    let wizS1Preset = "offline";
    let wizAgents = { antigravity: false, claude: false, codex: false, gemini: false };
    let threadEditedManually = false;

    function t(key) {
      return (I18N[currentLang] && I18N[currentLang][key]) || I18N.en[key] || key;
    }

    function collectRiskyModels(runtimes, extraModel) {
      const seen = new Set();
      const found = [];
      const addModel = (modelId, forceInclude) => {
        if (typeof modelId !== "string") return;
        const trimmed = modelId.trim();
        if (!trimmed || seen.has(trimmed)) return;
        if (forceInclude || RISKY_MODEL_RE.test(trimmed)) {
          seen.add(trimmed);
          found.push(trimmed);
        }
      };
      for (const rt of runtimes || []) {
        if (!rt) continue;
        for (const m of rt.riskyModels || []) addModel(m, true);
        for (const m of rt.models || []) addModel(m, false);
      }
      if (Array.isArray(extraModel)) {
        for (const m of extraModel) addModel(m, false);
      } else {
        addModel(extraModel, false);
      }
      return found;
    }

    function collectRiskyFromS1Response(res, extraModel) {
      const seen = new Set();
      const found = [];
      const push = (m, force) => {
        if (typeof m !== "string") return;
        const trimmed = m.trim();
        if (!trimmed || seen.has(trimmed)) return;
        if (force || RISKY_MODEL_RE.test(trimmed)) {
          seen.add(trimmed);
          found.push(trimmed);
        }
      };
      for (const m of (res && res.riskyModels) || []) push(m, true);
      for (const m of (res && res.detectedModels) || []) push(m, false);
      push(res && res.system1 && res.system1.model, false);
      push(extraModel, false);
      return found;
    }

    function formatRiskyModelsWarning(riskyModels, fallbackWarning) {
      if (Array.isArray(riskyModels) && riskyModels.length > 0) {
        const list = riskyModels.join(", ");
        return currentLang === "es"
          ? "Aviso de seguridad: modelo local sin censura/abliterado detectado (" + list + "). Puede aprobar comandos peligrosos. Usa Offline ($0) o un modelo instruct alineado."
          : "Safety warning: uncensored/abliterated local model detected (" + list + "). It may misjudge risky commands. Use Offline ($0) or a safety-aligned instruct model.";
      }
      return fallbackWarning || "";
    }

    function updateWarningBox(el, riskyModels, fallbackWarning) {
      if (!el) return;
      const msg = formatRiskyModelsWarning(riskyModels, fallbackWarning);
      if (!msg) {
        el.textContent = "";
        el.classList.add("hidden");
      } else {
        el.textContent = msg;
        el.classList.remove("hidden");
      }
    }

    function resolveActiveS1Preset(s1) {
      if (!s1 || !s1.baseUrl) return "offline";
      if (s1.runtimePreference === "api" || (s1.baseUrl && s1.baseUrl.includes("api.x.ai"))) {
        return "xai";
      }
      if (s1.runtimePreference) return s1.runtimePreference;
      if (s1.adapter === "local-ollama") return "ollama";
      if (s1.baseUrl && s1.baseUrl.includes(":8080")) return "mlx";
      return "lmstudio";
    }

    function applyTheme(nextTheme) {
      const normalized = nextTheme === "space" || nextTheme === "dark" ? "space" : "light";
      document.documentElement.dataset.theme = normalized;
      localStorage.setItem(THEME_KEY, normalized);
      document.querySelectorAll("[data-theme-switch]").forEach((btn) => {
        btn.setAttribute("aria-pressed", String(btn.dataset.themeSwitch === normalized));
      });
    }

    function syncOnboardingVisibility(wizardOpen) {
      document.getElementById("onboarding-wizard").classList.toggle("hidden", !wizardOpen);
      document.getElementById("reopen-wizard-btn").classList.toggle("hidden", wizardOpen);
      document.getElementById("pause-resume-btn").classList.toggle("hidden", wizardOpen);
      document.getElementById("dashboard-bento").classList.toggle("hidden", wizardOpen);
      const tryCard = document.getElementById("try-shield-card");
      tryCard.classList.toggle("hidden", wizardOpen);
      document.getElementById("recent-activity-card").classList.toggle("hidden", wizardOpen);
      const policyCard = document.getElementById("policy-ratchet-card");
      if (policyCard) policyCard.classList.toggle("hidden", wizardOpen);
      document.getElementById("control-tower-strip").classList.toggle("hidden", wizardOpen);
      if (wizardOpen) {
        tryCard.classList.remove("spotlight");
        document.getElementById("post-activate-bar").classList.add("hidden");
      }
    }

    function applyLanguage(nextLang) {
      currentLang = nextLang === "es" ? "es" : "en";
      localStorage.setItem(LANG_KEY, currentLang);
      document.documentElement.lang = currentLang;
      document.querySelectorAll("[data-lang-switch]").forEach((btn) => {
        btn.setAttribute("aria-pressed", String(btn.dataset.langSwitch === currentLang));
      });
      const langGroup = document.getElementById("lang-switch-group");
      if (langGroup) langGroup.setAttribute("aria-label", t("langGroupLabel"));
      const themeGroup = document.getElementById("theme-switch-group");
      if (themeGroup) themeGroup.setAttribute("aria-label", t("themeGroupLabel"));
      const lightBtn = document.querySelector('[data-theme-switch="light"]');
      if (lightBtn) {
        lightBtn.setAttribute("aria-label", t("themeLightTitle"));
        lightBtn.setAttribute("title", t("themeLightTitle"));
      }
      const spaceBtn = document.querySelector('[data-theme-switch="space"]');
      if (spaceBtn) {
        spaceBtn.setAttribute("aria-label", t("themeSpaceTitle"));
        spaceBtn.setAttribute("title", t("themeSpaceTitle"));
      }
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
      document.getElementById("wiz-ide-mode-tip").textContent = t("wizIdeModeTip");
      document.getElementById("wiz-label-s1").textContent = t("wizLabelS1");
      document.getElementById("wiz-footnote").textContent = t("wizFootnote");
      document.getElementById("wiz-dismiss-btn").textContent = t("wizDismiss");
      document.getElementById("activate-btn").textContent = t("activateBtn");
      document.getElementById("post-activate-title").textContent = t("postActivateTitle");
      document.getElementById("post-activate-ide-tip").textContent = t("postActivateIdeTip");
      document.getElementById("post-activate-try-danger-btn").textContent = t("postActivateTryDangerBtn");
      document.getElementById("post-activate-dismiss-btn").textContent = t("postActivateDismissBtn");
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
      document.getElementById("ct-lbl-cache").textContent = t("ctLblCache");
      document.getElementById("ct-lbl-loop").textContent = t("ctLblLoop");
      document.getElementById("ct-lbl-verifier").textContent = t("ctLblVerifier");
      document.getElementById("ct-lbl-router").textContent = t("ctLblRouter");
      document.getElementById("ct-lbl-s1-sandbox").textContent = t("ctLblS1Sandbox");
      const policyTitleEl = document.getElementById("policy-title");
      if (policyTitleEl) policyTitleEl.textContent = t("policyTitle");
      const policySubEl = document.getElementById("policy-subtitle");
      if (policySubEl) policySubEl.textContent = t("policySubtitle");
      const policyRbEl = document.getElementById("policy-rollback-btn");
      if (policyRbEl) policyRbEl.textContent = t("policyRollbackBtn");
      const policyApplyEl = document.getElementById("policy-apply-thresholds-btn");
      if (policyApplyEl) policyApplyEl.textContent = t("policyApplyBtn");
      if (statusCache) {
        renderStatus(statusCache);
      }
      if (telemetryCache) {
        renderTelemetry(telemetryCache);
      }
      if (policyCache) {
        renderPolicyStatus(policyCache);
      }
      if (updateCache) {
        renderUpdateState(updateCache);
      }
    }

    function safeSessionGet(key) {
      try {
        return typeof sessionStorage !== "undefined" ? sessionStorage.getItem(key) : null;
      } catch {
        return null;
      }
    }

    function safeSessionSet(key, value) {
      try {
        if (typeof sessionStorage !== "undefined") sessionStorage.setItem(key, value);
      } catch {}
    }

    function safeSessionRemove(key) {
      try {
        if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(key);
      } catch {}
    }

    function announceUpdate(message) {
      const el = document.getElementById("update-live-announcer");
      if (!el || !message) return;
      let nextMsg = message;
      if (nextMsg === lastAnnouncedUpdateMsg) nextMsg += "\u00A0";
      lastAnnouncedUpdateMsg = nextMsg;
      el.textContent = nextMsg;
    }

    function setUpdateActionButtonsDisabled(disabled) {
      const nowBtn = document.getElementById("update-now-btn");
      const forceBtn = document.getElementById("update-force-global-btn");
      const dismissBtn = document.getElementById("update-dismiss-btn");
      if (nowBtn) nowBtn.disabled = disabled;
      if (forceBtn) forceBtn.disabled = disabled;
      if (dismissBtn) dismissBtn.disabled = disabled;
    }

    function renderUpdateState(data, revealDismissed = false) {
      updateCache = data || null;
      const banner = document.getElementById("update-banner");
      const badgeEl = document.getElementById("update-badge");
      const headlineEl = document.getElementById("update-headline");
      const subEl = document.getElementById("update-sub");
      const fallbackRow = document.getElementById("update-fallback-row");
      const fallbackLbl = document.getElementById("update-fallback-label");
      const fallbackCmd = document.getElementById("update-fallback-cmd");
      const copyBtn = document.getElementById("update-copy-cmd-btn");
      const notesLink = document.getElementById("update-notes-link");
      const forceGlobalBtn = document.getElementById("update-force-global-btn");
      const nowBtn = document.getElementById("update-now-btn");
      const dismissBtn = document.getElementById("update-dismiss-btn");
      const versionPill = document.getElementById("app-version-pill");

      if (versionPill) {
        versionPill.title = t("updateCheckTitle");
      }
      if (!banner) return;
      banner.setAttribute("aria-label", t("updateRegionLabel"));
      if (badgeEl) badgeEl.textContent = t("updateBadge");
      if (notesLink) notesLink.textContent = t("updateNotesBtn");
      if (forceGlobalBtn) forceGlobalBtn.textContent = t("updateForceGlobalBtn");
      if (dismissBtn) dismissBtn.textContent = t("updateLaterBtn");
      if (copyBtn) copyBtn.textContent = t("copyBtn");
      if (nowBtn && !isUpdating) nowBtn.textContent = t("updateNowBtn");

      if (!data || !data.updateAvailable || !data.latestVersion) {
        banner.classList.add("hidden");
        return;
      }

      const dismissedVersion = localStorage.getItem(DISMISSED_UPDATE_KEY);
      if (!revealDismissed && !isUpdating && !updateFallbackOverride && dismissedVersion === data.latestVersion) {
        banner.classList.add("hidden");
        return;
      }

      banner.classList.remove("hidden");
      if (headlineEl) {
        headlineEl.textContent = t("updateHeadlineTpl")
          .replace("{latest}", String(data.latestVersion))
          .replace("{current}", String(data.currentVersion || ""));
      }

      if (notesLink) {
        if (typeof data.releaseUrl === "string" && data.releaseUrl.startsWith("https://github.com/")) {
          notesLink.href = data.releaseUrl;
          notesLink.classList.remove("hidden");
        } else {
          notesLink.classList.add("hidden");
        }
      }

      if (isUpdating) return;

      const isDevLink = data.installMethod === "git-dev-link";
      const isHomebrew = data.installMethod === "homebrew";
      const canSelf = Boolean(data.canSelfUpdate);

      if (updateFallbackOverride) {
        if (subEl) subEl.textContent = updateFallbackOverride.error;
        if (updateFallbackOverride.fallbackCommand && fallbackRow && fallbackLbl && fallbackCmd) {
          fallbackLbl.textContent = t("updateFallbackCmdLabel");
          fallbackCmd.textContent = updateFallbackOverride.fallbackCommand;
          fallbackRow.classList.remove("hidden");
        } else if (fallbackRow) {
          fallbackRow.classList.add("hidden");
        }
        if (nowBtn) nowBtn.classList.toggle("hidden", !canSelf);
        if (forceGlobalBtn) forceGlobalBtn.classList.toggle("hidden", !isDevLink);
        return;
      }

      const notesSuffix = data.releaseNotesSummary ? " · " + data.releaseNotesSummary : "";
      if (isDevLink) {
        if (subEl) subEl.textContent = t("updateDevLinkHint") + notesSuffix;
        if (fallbackRow && fallbackLbl && fallbackCmd) {
          fallbackLbl.textContent = t("updateDevLinkCmdLabel");
          fallbackCmd.textContent = data.fallbackCommand || "";
          fallbackRow.classList.toggle("hidden", !data.fallbackCommand);
        }
        if (nowBtn) nowBtn.classList.add("hidden");
        if (forceGlobalBtn) forceGlobalBtn.classList.remove("hidden");
      } else if (!canSelf) {
        if (subEl) {
          subEl.textContent = (isHomebrew ? t("updateHomebrewHint") : t("updateUnknownHint")) + notesSuffix;
        }
        if (fallbackRow && fallbackLbl && fallbackCmd) {
          fallbackLbl.textContent = t("updateFallbackCmdLabel");
          fallbackCmd.textContent = data.fallbackCommand || "";
          fallbackRow.classList.toggle("hidden", !data.fallbackCommand);
        }
        if (nowBtn) nowBtn.classList.add("hidden");
        if (forceGlobalBtn) forceGlobalBtn.classList.add("hidden");
      } else {
        if (subEl) {
          subEl.textContent = data.releaseNotesSummary
            ? data.releaseNotesSummary + " · " + t("updateDefaultSub")
            : t("updateDefaultSub");
        }
        if (fallbackRow) fallbackRow.classList.add("hidden");
        if (nowBtn) nowBtn.classList.remove("hidden");
        if (forceGlobalBtn) forceGlobalBtn.classList.add("hidden");
      }
    }

    function showFeedback(message, tone = false) {
      const el = document.getElementById("global-feedback");
      const cls = tone === true || tone === "bad" ? "bad" : tone === "warn" ? "warn" : "ok";
      el.textContent = message;
      el.classList.remove("hidden", "ok", "warn", "bad");
      el.classList.add(cls);
    }

    function showPromotedFeedback(command, ruleId) {
      const el = document.getElementById("global-feedback");
      el.innerHTML = "";
      el.classList.remove("hidden", "ok", "warn", "bad");
      el.classList.add("ok");
      const row = document.createElement("div");
      row.className = "feedback-banner-row";
      const msgSpan = document.createElement("span");
      msgSpan.textContent = t("promotedMsg") + command;
      const undoBtn = document.createElement("button");
      undoBtn.type = "button";
      undoBtn.id = "feedback-undo-btn";
      undoBtn.className = "btn btn-xs";
      undoBtn.dataset.undoCommand = command;
      if (ruleId) undoBtn.dataset.undoRuleId = ruleId;
      undoBtn.textContent = t("policyUndoBtn");
      undoBtn.addEventListener("click", () => {
        undoBtn.disabled = true;
        void undoLearnedRule({ ...(ruleId ? { ruleId } : {}), command });
      });
      row.append(msgSpan, undoBtn);
      el.appendChild(row);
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
          span.title = t("grokTooltip");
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
        { id: "offline", label: t("wizS1OfflineChip") },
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

      const wizRisky = collectRiskyModels(runtimes, status.system1 && status.system1.model);
      const wizWarnRt = runtimes.find((r) => r && r.warning);
      updateWarningBox(document.getElementById("wiz-s1-warning"), wizRisky, wizWarnRt && wizWarnRt.warning);
    }

    function renderStatus(status) {
      statusCache = status;
      const versionPill = document.getElementById("app-version-pill");
      if (versionPill) {
        versionPill.textContent = status.version ? "v" + status.version : "";
      }
      const justUpdatedVer = safeSessionGet(JUST_UPDATED_SESSION_KEY);
      if (justUpdatedVer && status.version && justUpdatedVer === status.version) {
        safeSessionRemove(JUST_UPDATED_SESSION_KEY);
        showFeedback(t("updateSuccessToast") + " v" + status.version);
      }
      const modeKey = status.system0 === "dry-run" ? "dry-run" : (status.profile === "strict" ? "strict" : "active");

      const pauseBtn = document.getElementById("pause-resume-btn");
      pauseBtn.textContent = modeKey === "dry-run" ? t("resumeBtn") : t("pauseBtn");
      pauseBtn.dataset.nextMode = modeKey === "dry-run" ? "active" : "dry-run";

      const pill = document.getElementById("status-pill");
      const activeProtectedAgentCount = (status.agents || []).filter(
        (a) =>
          a &&
          a.hookSupported &&
          Boolean(a.installed) &&
          (a.status === "protected" || a.status === "observing"),
      ).length;
      const hasNativeHook = activeProtectedAgentCount > 0;
      pill.dataset.activeAgents = String(activeProtectedAgentCount);
      const count = status.recentTraceCount || 0;
      const unit = currentLang === "es" ? (count === 1 ? "traza" : "trazas") : (count === 1 ? "trace" : "traces");
      if (!hasNativeHook) {
        pill.textContent = currentLang === "es"
          ? "CONFIGURACIÓN PENDIENTE / SIN HOOKS"
          : "SETUP REQUIRED / NO HOOKS";
        pill.className = "badge pill-warn";
      } else {
        const modeText =
          modeKey === "dry-run"
            ? (currentLang === "es" ? "OBSERVANDO" : "OBSERVING")
            : modeKey === "strict"
              ? (currentLang === "es" ? "ESTRICTO" : "STRICT")
              : (currentLang === "es" ? "ESCUDO ACTIVO" : "ACTIVE SHIELD");
        pill.textContent = modeText + " · " + count + " " + unit;
        pill.className = "badge " + (modeKey === "dry-run" ? "pill-warn" : "pill-ok");
      }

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
        document.getElementById("card-limits").textContent =
          formatSubscriptionLimitsSubtitle(status, telemetryCache);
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
        bar.style.background = pct >= 90 ? "var(--status-block)" : pct >= 70 ? "var(--status-uncertain)" : "var(--status-safe)";
      }

      // Big 4 Agents List
      const agentList = document.getElementById("big4-agent-list");
      agentList.innerHTML = "";
      for (const agent of status.agents || []) {
        const row = document.createElement("div");
        row.className = "agent-row";
        row.dataset.agentId = agent.id || "";
        row.title = agent.detail || "";

        const isGrok = agent.id === "grok";
        const isStaleHook = !isGrok && (agent.status === "stale_hook" || (!agent.installed && Boolean(agent.hookConfigured)));
        const isProtected = !isGrok && Boolean(agent.installed) && agent.status === "protected";
        const isObserving = !isGrok && Boolean(agent.installed) && agent.status === "observing";
        const isDisabledInAgent = !isGrok && !isStaleHook && agent.status === "disabled_in_agent";

        const meta = document.createElement("div");
        meta.className = "agent-meta";
        const nameLine = document.createElement("div");
        nameLine.className = "agent-name";
        const nameText = document.createElement("span");
        nameText.textContent = agent.label;
        const statusBadge = document.createElement("span");
        statusBadge.className = "badge " + (
          isProtected ? "pill-ok"
          : (isObserving || isDisabledInAgent || isStaleHook) ? "pill-warn"
          : ""
        );
        statusBadge.dataset.agentStatus =
          isProtected ? "protected"
          : isObserving ? "observing"
          : isStaleHook ? "stale_hook"
          : isDisabledInAgent ? "disabled_in_agent"
          : agent.status === "shell_guard_byok" ? "shell_guard_byok"
          : "not_configured";
        statusBadge.style.padding = "1px 7px";
        statusBadge.style.fontSize = "11px";
        statusBadge.textContent =
          isProtected ? (currentLang === "es" ? "Protegido" : "Protected")
          : isObserving ? (currentLang === "es" ? "Observando" : "Observing")
          : isStaleHook ? (currentLang === "es" ? "No instalado (hook obsoleto)" : "Not installed (stale hook)")
          : isDisabledInAgent ? (currentLang === "es" ? "Hooks desactivados" : "Hooks Disabled")
          : agent.status === "shell_guard_byok" ? "Shell Guard / BYOK"
          : (currentLang === "es" ? "Sin hook" : "Not hooked");
        nameLine.append(nameText, statusBadge);

      const sub = document.createElement("div");
      sub.className = "agent-sub";
      if (isGrok) {
        sub.textContent = currentLang === "es"
          ? "Comandos individuales: tucana-code run -- <cmd>"
          : "Individual shell commands: tucana-code run -- <cmd>";
      } else if (agent.id === "antigravity") {
        if (isStaleHook) {
          sub.textContent = currentLang === "es"
            ? "App no detectada · Hook obsoleto en disco"
            : "App not detected · Stale hook on disk";
        } else {
          const appTag = agent.installed
            ? (currentLang === "es" ? "App detectada" : "App detected")
            : (currentLang === "es" ? "Hook ~/.gemini/config" : "~/.gemini/config hook");
          const hookMsg =
            isProtected
              ? (currentLang === "es" ? "PreToolUse + Loop Guard activos" : "PreToolUse + Loop Guard active")
              : isObserving
                ? (currentLang === "es" ? "Solo observando (dry-run)" : "Observing only (dry-run)")
                : isDisabledInAgent
                  ? (currentLang === "es" ? "Hook desactivado en hooks.json" : "Hook disabled in hooks.json")
                  : (currentLang === "es" ? "Listo para proteger en 1 clic" : "Ready for 1-click hook");
          sub.textContent = appTag + " · " + hookMsg;
        }
      } else if (isStaleHook) {
        sub.textContent = currentLang === "es"
          ? "CLI no instalado · Hook obsoleto en disco"
          : "CLI not installed · Stale hook on disk";
      } else {
        const cliTag = agent.installed
          ? (currentLang === "es" ? "CLI detectado" : "CLI detected")
          : (currentLang === "es" ? "CLI no detectado" : "CLI not on PATH");
        const hookMsg =
          isProtected
            ? (currentLang === "es" ? "Hook activo (<1 ms)" : "Auto-hook active (<1 ms)")
            : isObserving
              ? (currentLang === "es" ? "Solo observando (dry-run)" : "Observing only (dry-run)")
              : isDisabledInAgent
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
      const activeS1Preset = resolveActiveS1Preset(s1);
      document.getElementById("card-system1").textContent = s1?.baseUrl
        ? (activeS1Preset.toUpperCase() + (s1.model ? " · " + s1.model : ""))
        : t("s1OfflineHeading");
      document.getElementById("card-s1-detail").textContent = s1?.baseUrl
        ? s1.baseUrl
        : t("s1OfflineDetail");
      document.getElementById("s1-url-input").value = s1?.baseUrl || status.defaults.lmstudioUrl;
      document.getElementById("s1-model-input").value = s1?.model || "";

      const runtimes = (status.detectedLocalModels && status.detectedLocalModels.runtimes) || [];
      const liveS1Row = document.getElementById("live-s1-presets");
      liveS1Row.innerHTML = "";
      const liveChoices = [
        { id: "offline", label: t("s1OfflineBtn") },
        { id: "ollama", label: "Ollama" },
        { id: "lmstudio", label: "LM Studio" },
      ];
      if (runtimes.some((r) => r && r.runtime === "mlx") || activeS1Preset === "mlx") {
        liveChoices.push({ id: "mlx", label: "Apple Silicon MLX" });
      }
      liveChoices.push({ id: "xai", label: "xAI Grok" });
      for (const ch of liveChoices) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-xs" + (activeS1Preset === ch.id ? " btn-active" : "");
        b.dataset.liveS1 = ch.id;
        b.textContent = ch.label;
        b.addEventListener("click", async () => {
          try {
            const payload = ch.id === "offline"
              ? { preset: "offline" }
              : ch.id === "xai"
                ? { preset: "xai" }
                : ch.id === "mlx"
                  ? { preset: "mlx", url: (status.defaults && status.defaults.mlxUrl) || "http://127.0.0.1:8080/v1" }
                  : ch.id === "ollama"
                    ? { preset: "ollama", url: status.defaults.ollamaUrl }
                    : { preset: "lmstudio", url: status.defaults.lmstudioUrl };
            const res = await apiJson("/api/tucana/system1", {
              method: "POST",
              body: JSON.stringify(payload),
            });
            await loadStatus(false);
            const risky = collectRiskyFromS1Response(res);
            if (ch.id !== "offline" && (risky.length > 0 || res.warning)) {
              const warnMsg = formatRiskyModelsWarning(risky, res.warning);
              showFeedback(warnMsg, "warn");
              updateWarningBox(document.getElementById("live-s1-warning"), risky, res.warning);
            } else {
              showFeedback(
                ch.id === "offline"
                  ? (currentLang === "es" ? "Escudo en modo Offline ($0)." : "Gray-zone helper set to Offline Shield ($0).")
                  : res.reachable
                    ? (currentLang === "es" ? "Conectado " : "Connected ") + ch.label + ": " + (res.detectedModels.join(", ") || (currentLang === "es" ? "listo" : "ready"))
                    : (currentLang === "es" ? "Guardado " + ch.label + " (servidor apagado o falta API key)." : "Saved " + ch.label + " (server currently offline or missing key).")
              );
            }
          } catch (err) {
            showFeedback(err.message, true);
          }
        });
        liveS1Row.appendChild(b);
      }
      const liveRisky = collectRiskyModels(runtimes, s1 && s1.model);
      const liveWarnRt = runtimes.find((r) => r && r.warning);
      updateWarningBox(document.getElementById("live-s1-warning"), liveRisky, liveWarnRt && liveWarnRt.warning);

      const completedLocally = localStorage.getItem(ONBOARDING_KEY) === "true";
      const completed = completedLocally || status.onboardingCompleted === true;
      syncOnboardingVisibility(!completed);

      renderWizardCurrencyAndPresets(status);
      renderWizardAgentsAndS1(status);
    }

    function translateSchemaLabel(schemaName) {
      if (schemaName === "prompt_cache_preservation") return t("schemaCacheTelemetry");
      if (currentLang === "es") {
        if (schemaName === "bash_command_safety") return "Comando";
        if (schemaName === "budget_kill_switch_guard") return "Corte Presupuesto";
        if (schemaName === "loop_breaker") return "Bucle";
        if (schemaName === "sandbox_execution") return "Sandbox";
        if (schemaName === "sensitive_path_write_guard") return "Escritura Sensible";
        return schemaName;
      }
      if (schemaName === "bash_command_safety") return "Command Check";
      if (schemaName === "budget_kill_switch_guard") return "Spend Cap Stop";
      if (schemaName === "loop_breaker") return "Loop Breaker";
      if (schemaName === "sandbox_execution") return "OS Sandbox";
      if (schemaName === "sensitive_path_write_guard") return "Sensitive Write";
      return schemaName;
    }

    function isTelemetryOnlyTrace(item) {
      if (!item) return false;
      if (item.isTelemetryOnly === true) return true;
      const schema = String(item.schemaName || "");
      const verdict = String(item.verdict || "").toLowerCase();
      return schema === "prompt_cache_preservation" || verdict === "hit" || verdict === "miss";
    }

    function formatCompactTokens(n, isActual) {
      if (!Number.isFinite(n) || n <= 0) return isActual ? "0" : "~0";
      const prefix = isActual ? "" : "~";
      if (n >= 1000000) {
        const scaledM = (n / 1000000).toFixed(1);
        return prefix + (scaledM.endsWith(".0") ? scaledM.slice(0, -2) : scaledM) + "M";
      }
      if (n >= 1000) {
        const scaled = (n / 1000).toFixed(1);
        return prefix + (scaled.endsWith(".0") ? scaled.slice(0, -2) : scaled) + "k";
      }
      return prefix + String(Math.round(n));
    }

    function formatSubscriptionLimitsSubtitle(status, telemetry) {
      const planText = status.budget.formattedSubscriptionMonthly
        ? "Plan: " + status.budget.formattedSubscriptionMonthly + t("planUnit")
        : (currentLang === "es" ? "Solo suscripción" : "Flat subscription mode");
      const subMetrics = (telemetry && telemetry.subscriptionShowcase) || {};
      const pc = (telemetry && telemetry.promptCache) || {};
      const modelText = subMetrics.dominantObservedModel
        ? " · " + subMetrics.dominantObservedModel
        : "";
      const measuredCacheTok =
        typeof subMetrics.measuredCacheTokensSaved === "number"
          ? subMetrics.measuredCacheTokensSaved
          : (subMetrics.measuredCachedTokens || 0);
      const heuristicTok = typeof subMetrics.heuristicTokensSaved === "number"
        ? subMetrics.heuristicTokensSaved
        : 0;
      const hasActual = Boolean(subMetrics.hasActualTranscriptTelemetry) || pc.source === "actual" || pc.source === "mixed";
      const savingsSource = subMetrics.savingsSource || (
        hasActual && measuredCacheTok > 0
          ? (heuristicTok > 0 ? "mixed" : "actual")
          : (hasActual ? "actual" : "estimated")
      );

      let sourceText = " · " + t("subSavingsEstimated");
      if (hasActual && measuredCacheTok > 0) {
        const measuredLabel = t("subSavingsActualPrefix") + " (" + formatCompactTokens(measuredCacheTok, true) + " tok)";
        sourceText = savingsSource === "mixed"
          ? " · " + measuredLabel + " " + t("subSavingsMixedSuffix")
          : " · " + measuredLabel;
      } else if (hasActual) {
        sourceText = " · " + t("subSavingsActualTelemetry");
      }
      return planText + modelText + sourceText;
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
      const measuredCacheTok =
        typeof subMetrics.measuredCacheTokensSaved === "number"
          ? subMetrics.measuredCacheTokensSaved
          : (subMetrics.measuredCachedTokens || 0);
      const heuristicTok = typeof subMetrics.heuristicTokensSaved === "number"
        ? subMetrics.heuristicTokensSaved
        : 0;
      const hasActualSavings =
        (Boolean(subMetrics.hasActualTranscriptTelemetry) || pc.source === "actual" || pc.source === "mixed") &&
        measuredCacheTok > 0;
      const savingsSource = subMetrics.savingsSource || (
        hasActualSavings ? (heuristicTok > 0 ? "mixed" : "actual") : "estimated"
      );
      const totalSavedTokens =
        typeof subMetrics.totalTokensSaved === "number"
          ? subMetrics.totalTokensSaved
          : (subMetrics.estimatedTokensSaved || 0);
      const formattedApiSaved =
        subMetrics.formattedTotalApiValueSaved ||
        subMetrics.formattedEstimatedApiValueSaved ||
        "$0.00";

      document.getElementById("stat-tokens-lbl").textContent =
        hasActualSavings ? t("statTokensActual") : t("statTokens");
      document.getElementById("stat-shadow-lbl").textContent =
        hasActualSavings ? t("statShadowActual") : t("statShadow");
      document.getElementById("stat-agy-val").textContent =
        String(agyCount) + (currentLang === "es" ? (agyCount === 1 ? " chequeo" : " chequeos") : (agyCount === 1 ? " check" : " checks"));

      const statTokensEl = document.getElementById("stat-tokens-val");
      statTokensEl.textContent = formatCompactTokens(totalSavedTokens, savingsSource === "actual");
      if (hasActualSavings) {
        statTokensEl.title = currentLang === "es"
          ? "Caché real medida: " + measuredCacheTok.toLocaleString("en-US") + " tok" + (heuristicTok > 0 ? " · Est. escudo/bucles: " + heuristicTok.toLocaleString("en-US") + " tok" : "")
          : "Measured cache hits: " + measuredCacheTok.toLocaleString("en-US") + " tok" + (heuristicTok > 0 ? " · Shield/loop est.: " + heuristicTok.toLocaleString("en-US") + " tok" : "");
      } else {
        statTokensEl.removeAttribute("title");
      }

      const statShadowEl = document.getElementById("stat-shadow-val");
      statShadowEl.textContent = formattedApiSaved;
      if (hasActualSavings && subMetrics.formattedMeasuredCacheApiValueSaved) {
        statShadowEl.title = currentLang === "es"
          ? "Valor API caché real: " + subMetrics.formattedMeasuredCacheApiValueSaved
          : "Measured cache API avoided: " + subMetrics.formattedMeasuredCacheApiValueSaved;
      } else {
        statShadowEl.removeAttribute("title");
      }

      document.getElementById("stat-allowed-val").textContent = String(trMetrics.autoApproved ?? trMetrics.allowed ?? 0);
      document.getElementById("stat-blocked-val").textContent = String((trMetrics.blocked || 0) + (trMetrics.killSwitchStops || 0));
      document.getElementById("stat-loops-val").textContent = String(subMetrics.loopsCaught || 0);
      if (statusCache) {
        const billingMode = statusCache.budget.billingMode === "api" ? "api" : "subscription";
        if (billingMode === "subscription") {
          document.getElementById("card-limits").textContent =
            formatSubscriptionLimitsSubtitle(statusCache, telemetry);
        }
      }

      const tbody = document.getElementById("traces-body");
      tbody.innerHTML = "";
      if (!telemetry.recentTraces || telemetry.recentTraces.length === 0) {
        const tr = document.createElement("tr");
        const td = document.createElement("td");
        td.colSpan = 5;
        td.className = "muted empty-cell";
        td.textContent = t("noTraces");
        tr.appendChild(td);
        tbody.appendChild(tr);
        return;
      }

      const visibleTraceIds = new Set(
        telemetry.recentTraces.map((entry) => entry && entry.traceId).filter(Boolean),
      );
      for (const existingId of Array.from(expandedTraceIds)) {
        if (!visibleTraceIds.has(existingId)) expandedTraceIds.delete(existingId);
      }

      const byTraceId = telemetry.feedbackByTraceId || {};
      for (const item of telemetry.recentTraces) {
        const tr = document.createElement("tr");
        const tags = Array.isArray(item.tags) ? item.tags : [];
        const isSim = tags.includes("simulator");

        const timeTd = document.createElement("td");
        timeTd.className = "col-nowrap";
        timeTd.textContent = formatTraceLocalTime(item.timestamp);

        const checkTd = document.createElement("td");
        checkTd.className = "col-nowrap";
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
          srcBadge.className = "badge pill-info";
          srcBadge.style.marginLeft = "6px";
          srcBadge.style.padding = "1px 6px";
          srcBadge.style.fontSize = "10px";
          srcBadge.textContent = srcTag;
          checkTd.appendChild(srcBadge);
        }

        const decTd = document.createElement("td");
        decTd.className = "col-nowrap";
        const decBadge = document.createElement("span");
        const v = String(item.verdict || "");
        const vNorm = v.toLowerCase();
        decBadge.className = "badge " + (
          vNorm === "allow" || vNorm === "pass" || vNorm === "hit" ? "pill-ok"
          : vNorm === "block" || vNorm === "fail" || vNorm === "halt" ? "pill-bad"
          : vNorm === "escalate" || vNorm === "reorient" ? "pill-warn"
          : ""
        );
        decBadge.style.padding = "2px 8px";
        decBadge.textContent = v.toUpperCase();
        decTd.appendChild(decBadge);
        if (tags.includes("dry_run")) {
          const dryBadge = document.createElement("span");
          dryBadge.className = "badge pill-muted";
          dryBadge.dataset.dryRun = "true";
          dryBadge.style.marginLeft = "6px";
          dryBadge.style.padding = "1px 6px";
          dryBadge.style.fontSize = "10px";
          dryBadge.textContent = t("dryRunBadge");
          dryBadge.title = t("dryRunBadgeTitle");
          decTd.appendChild(dryBadge);
        }

        const sumTd = document.createElement("td");
        sumTd.className = "cmd-cell";
        const cmdBtn = document.createElement("button");
        cmdBtn.type = "button";
        cmdBtn.className = "cmd-toggle";
        const isExpanded = expandedTraceIds.has(item.traceId);
        cmdBtn.dataset.expanded = String(isExpanded);
        cmdBtn.setAttribute("aria-expanded", String(isExpanded));
        cmdBtn.title = isExpanded ? t("collapseCmdTitle") : t("expandCmdTitle");
        const code = document.createElement("code");
        code.className = "cmd-clamp";
        code.textContent = item.summary || "";
        cmdBtn.appendChild(code);
        cmdBtn.addEventListener("click", () => {
          const nextExpanded = !expandedTraceIds.has(item.traceId);
          if (nextExpanded) expandedTraceIds.add(item.traceId);
          else expandedTraceIds.delete(item.traceId);
          cmdBtn.dataset.expanded = String(nextExpanded);
          cmdBtn.setAttribute("aria-expanded", String(nextExpanded));
          cmdBtn.title = nextExpanded ? t("collapseCmdTitle") : t("expandCmdTitle");
        });
        sumTd.appendChild(cmdBtn);

        const fbTd = document.createElement("td");
        fbTd.className = "review-cell";
        if (isTelemetryOnlyTrace(item)) {
          const indicator = document.createElement("span");
          indicator.className = "telemetry-indicator";
          indicator.dataset.telemetryOnly = "true";
          indicator.textContent = t("telemetryOnlyLabel");
          fbTd.appendChild(indicator);
        } else {
          const wrap = document.createElement("div");
          wrap.className = "feedback-actions";
          const currentFb = byTraceId[item.traceId];
          if (currentFb) {
            const tag = document.createElement("span");
            tag.className = "badge " + (currentFb === "approved" ? "pill-ok" : currentFb === "overridden" ? "pill-bad" : "pill-info");
            tag.textContent = currentFb;
            wrap.appendChild(tag);
          }
          const approveBtn = document.createElement("button");
          approveBtn.type = "button";
          approveBtn.className = "btn btn-xs";
          approveBtn.textContent = t("approveBtn");
          approveBtn.addEventListener("click", () => submitTraceFeedback(item.traceId, "approved"));
          wrap.appendChild(approveBtn);

          const overrideBtn = document.createElement("button");
          overrideBtn.type = "button";
          overrideBtn.className = "btn btn-xs";
          overrideBtn.textContent = t("overrideBtn");
          overrideBtn.addEventListener("click", () => submitTraceFeedback(item.traceId, "overridden"));
          wrap.appendChild(overrideBtn);

          if (item.schemaName === "bash_command_safety" && vNorm === "escalate" && item.summary) {
            const alwaysBtn = document.createElement("button");
            alwaysBtn.type = "button";
            alwaysBtn.className = "btn btn-xs btn-always";
            alwaysBtn.dataset.promoteExact = "true";
            alwaysBtn.textContent = t("approveAlwaysBtn");
            alwaysBtn.title = t("approveAlwaysTitle");
            alwaysBtn.addEventListener("click", () =>
              submitTraceFeedback(item.traceId, "approved", {
                promoteExactRule: true,
                command: item.summary,
              }),
            );
            wrap.appendChild(alwaysBtn);
          }
          fbTd.appendChild(wrap);
        }

        tr.append(timeTd, checkTd, decTd, sumTd, fbTd);
        tbody.appendChild(tr);
      }
    }

    async function loadStatus(runProbe = false, initializeWizard = false) {
      const qs = (runProbe ? "probe=1" : "probe=0") + "&acceptLang=" + encodeURIComponent(navigator.language || "");
      const status = await apiJson("/api/tucana/status?" + qs);
      if (initializeWizard) {
        wizCurrency = status.budgetConfigured === true
          ? (status.budget.currency || "USD")
          : (status.detectedLocale?.currency || status.budget.currency || "USD");
        wizBillingMode = status.budget.billingMode === "api" ? "api" : "subscription";
        syncWizBillingModeUi();
        wizMode = status.system0 === "dry-run" ? "dry-run" : (status.profile === "strict" ? "strict" : "active");
        document.querySelectorAll("[data-wiz-mode]").forEach((b) => {
          b.dataset.active = String(b.dataset.wizMode === wizMode);
        });
        const agents = status.agents || [];
        const agy = agents.find((a) => a.id === "antigravity");
        const claude = agents.find((a) => a.id === "claude");
        const codex = agents.find((a) => a.id === "codex");
        const gemini = agents.find((a) => a.id === "gemini");
        wizAgents = {
          antigravity: Boolean(agy && agy.installed),
          claude: Boolean(claude && claude.installed),
          codex: Boolean(codex && codex.installed),
          gemini: Boolean(gemini && gemini.installed),
        };
        wizS1Preset = status.system1 && status.system1.baseUrl
          ? resolveActiveS1Preset(status.system1)
          : "offline";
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

    function formatRuleTtlLabel(expiresAt) {
      if (!expiresAt) return t("policyNoTtl");
      const expMs = Date.parse(expiresAt);
      if (!Number.isFinite(expMs)) return t("policyNoTtl");
      const daysLeft = Math.max(0, Math.ceil((expMs - Date.now()) / 86400000));
      return String(daysLeft) + t("policyTtlDaysSuffix");
    }

    function renderPolicyStatus(policy) {
      policyCache = policy || null;
      const modeBadge = document.getElementById("policy-mode-badge");
      const threshBadge = document.getElementById("policy-thresholds-badge");
      const rollbackBtn = document.getElementById("policy-rollback-btn");
      const relaxBar = document.getElementById("policy-relax-bar");
      const relaxText = document.getElementById("policy-relax-text");
      const applyBtn = document.getElementById("policy-apply-thresholds-btn");
      const shadowNote = document.getElementById("policy-shadow-note");
      const list = document.getElementById("policy-rules-list");
      if (!modeBadge || !threshBadge || !list) return;

      const isShadow = Boolean(policy && policy.calibrationMode === "shadow");
      modeBadge.textContent = isShadow ? t("policyModeShadow") : t("policyModeRatchet");
      modeBadge.className = "badge " + (isShadow ? "pill-warn" : "pill-info");

      const eff = (policy && policy.effective) || {};
      const allowMin = typeof eff.autoAllowMin === "number" ? eff.autoAllowMin : 0.95;
      const blockMax = typeof eff.autoBlockMax === "number" ? eff.autoBlockMax : 0.25;
      threshBadge.textContent = "allow >= " + allowMin + " · block <= " + blockMax;

      const snapshots = Array.isArray(policy && policy.snapshots) ? policy.snapshots : [];
      if (rollbackBtn) {
        rollbackBtn.textContent = t("policyRollbackBtn");
        rollbackBtn.classList.toggle("hidden", snapshots.length === 0);
      }

      const suggestion = policy && policy.pendingThresholdSuggestion;
      if (relaxBar && relaxText) {
        if (suggestion) {
          relaxText.textContent = t("policyRelaxTpl")
            .replace("{cur}", String(suggestion.currentAutoAllowMin))
            .replace("{next}", String(suggestion.suggestedAutoAllowMin))
            .replace("{count}", String(suggestion.reviewedCount))
            .replace("{ece}", Number(suggestion.ece || 0).toFixed(3));
          if (applyBtn) applyBtn.textContent = t("policyApplyBtn");
          relaxBar.classList.remove("hidden");
        } else {
          relaxText.textContent = "";
          relaxBar.classList.add("hidden");
        }
      }

      if (shadowNote) {
        const shadow = policy && policy.shadow;
        if (isShadow && shadow && shadow.exists) {
          shadowNote.textContent = t("policyShadowNoteTpl").replace(
            "{count}",
            String(shadow.candidateCount || 0),
          );
          shadowNote.classList.remove("hidden");
        } else {
          shadowNote.textContent = "";
          shadowNote.classList.add("hidden");
        }
      }

      const rawRules = Array.isArray(policy && policy.rules) ? policy.rules : [];
      const activeRules = rawRules.filter(
        (rule) =>
          rule &&
          rule.approved === true &&
          !rule.undone &&
          !rule.expired &&
          (rule.action === "block" || !rule.vetoed),
      );

      list.innerHTML = "";
      if (activeRules.length === 0) {
        const empty = document.createElement("div");
        empty.className = "muted";
        empty.id = "policy-empty-note";
        empty.textContent = t("policyEmpty");
        list.appendChild(empty);
        return;
      }

      for (const rule of activeRules) {
        const row = document.createElement("div");
        row.className = "agent-row";
        row.dataset.ruleId = rule.id || "";
        row.dataset.ruleCommand = rule.command || "";

        const meta = document.createElement("div");
        meta.className = "agent-meta";
        const topLine = document.createElement("div");
        topLine.className = "agent-name";

        const cmdCode = document.createElement("code");
        cmdCode.textContent = rule.command || "";

        const actBadge = document.createElement("span");
        actBadge.className = "badge " + (rule.action === "block" ? "pill-bad" : "pill-ok");
        actBadge.textContent = String(rule.action || "allow").toUpperCase();

        const scopeBadge = document.createElement("span");
        scopeBadge.className = "badge pill-info";
        scopeBadge.textContent =
          rule.scope === "global" ? t("policyScopeGlobal") : t("policyScopeRepo");

        const ttlBadge = document.createElement("span");
        ttlBadge.className = "badge pill-muted";
        ttlBadge.textContent = formatRuleTtlLabel(rule.expiresAt);

        topLine.append(cmdCode, actBadge, scopeBadge, ttlBadge);
        meta.appendChild(topLine);
        row.appendChild(meta);

        const undoBtn = document.createElement("button");
        undoBtn.type = "button";
        undoBtn.className = "btn btn-xs";
        undoBtn.dataset.policyUndo = "true";
        undoBtn.textContent = t("policyUndoBtn");
        undoBtn.addEventListener("click", () => {
          undoBtn.disabled = true;
          void undoLearnedRule({
            ...(rule.id ? { ruleId: rule.id } : {}),
            ...(rule.command ? { command: rule.command } : {}),
            ...(rule.scope ? { scope: rule.scope } : {}),
          }).finally(() => {
            undoBtn.disabled = false;
          });
        });
        row.appendChild(undoBtn);
        list.appendChild(row);
      }
    }

    async function loadPolicyStatus() {
      try {
        const policy = await apiJson("/api/tucana/policy");
        renderPolicyStatus(policy);
      } catch {
        // Keep existing UI state if policy endpoint is temporarily unavailable
      }
    }

    async function undoLearnedRule(payload) {
      try {
        const res = await apiJson("/api/tucana/policy/undo", {
          method: "POST",
          body: JSON.stringify(payload || {}),
        });
        if (res.policyStatus) renderPolicyStatus(res.policyStatus);
        else await loadPolicyStatus();
        if (res.telemetry) renderTelemetry(res.telemetry);
        const undoneCmd =
          (res.undone && res.undone.undoneRule && res.undone.undoneRule.command) ||
          (payload && payload.command) ||
          "";
        showFeedback(t("policyUndoneMsg") + undoneCmd);
      } catch (err) {
        showFeedback(err.message, true);
      }
    }

    async function loadUpdateInfo(force = false, userInitiated = false) {
      lastUpdateCheckMs = Date.now();
      try {
        const data = await apiJson("/api/tucana/update" + (force ? "?force=1" : ""));
        if (userInitiated) {
          localStorage.removeItem(DISMISSED_UPDATE_KEY);
          updateFallbackOverride = null;
        }
        renderUpdateState(data, userInitiated);
        if (userInitiated) {
          if (data.status === "disabled") {
            showFeedback(t("updateDisabledMsg"));
          } else if (data.status === "offline") {
            showFeedback(t("updateOfflineMsg"), true);
          } else if (!data.updateAvailable) {
            showFeedback(t("updateUpToDateMsg").replace("{current}", String(data.currentVersion || "")));
          } else {
            announceUpdate(
              t("updateHeadlineTpl")
                .replace("{latest}", String(data.latestVersion))
                .replace("{current}", String(data.currentVersion || "")),
            );
          }
        } else if (
          data &&
          data.updateAvailable &&
          data.latestVersion &&
          localStorage.getItem(DISMISSED_UPDATE_KEY) !== data.latestVersion
        ) {
          announceUpdate(
            t("updateHeadlineTpl")
              .replace("{latest}", String(data.latestVersion))
              .replace("{current}", String(data.currentVersion || "")),
          );
        }
      } catch (err) {
        if (userInitiated) {
          showFeedback(err.message, true);
        }
      }
    }

    async function waitForRestartAndReload(fromVersion, toVersion) {
      for (let attempt = 0; attempt < 40; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 600));
        try {
          const res = await fetch("/api/tucana/health", { cache: "no-store" });
          if (!res.ok) continue;
          const health = await res.json();
          if (
            health &&
            health.ok &&
            typeof health.version === "string" &&
            (health.version === toVersion || (fromVersion && health.version !== fromVersion))
          ) {
            safeSessionSet(JUST_UPDATED_SESSION_KEY, health.version);
            if (typeof window !== "undefined" && window.location && typeof window.location.reload === "function") {
              window.location.reload();
              return true;
            }
            await Promise.all([loadStatus(false), loadTelemetry(), loadUpdateInfo(false, false)]);
            return true;
          }
        } catch {
          // Server is restarting; keep polling until it comes back online.
        }
      }
      return false;
    }

    async function triggerSelfUpdate(forceGlobal = false) {
      if (isUpdating) return;
      isUpdating = true;
      updateFallbackOverride = null;
      setUpdateActionButtonsDisabled(true);
      const nowBtn = document.getElementById("update-now-btn");
      const subEl = document.getElementById("update-sub");
      const fallbackRow = document.getElementById("update-fallback-row");
      if (fallbackRow) fallbackRow.classList.add("hidden");
      if (nowBtn) nowBtn.textContent = t("updateUpdatingBtn");
      if (subEl) subEl.textContent = t("updateDownloadingSub");

      try {
        const res = await fetch("/api/tucana/update", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ forceGlobal }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          isUpdating = false;
          setUpdateActionButtonsDisabled(false);
          const errMsg = data.error || ("HTTP " + res.status);
          updateFallbackOverride = {
            error: errMsg,
            fallbackCommand: data.fallbackCommand || (updateCache && updateCache.fallbackCommand) || "",
          };
          renderUpdateState(updateCache, true);
          showFeedback(errMsg, true);
          return;
        }

        if (!data.updated) {
          isUpdating = false;
          setUpdateActionButtonsDisabled(false);
          await loadUpdateInfo(false, false);
          showFeedback(t("updateUpToDateMsg").replace("{current}", String(data.fromVersion || "")));
          return;
        }

        if (nowBtn) nowBtn.textContent = t("updateRestartingBtn");
        if (subEl) subEl.textContent = t("updateRestartingSub");
        const reloaded = await waitForRestartAndReload(data.fromVersion, data.toVersion);
        if (!reloaded) {
          isUpdating = false;
          setUpdateActionButtonsDisabled(false);
          if (nowBtn) nowBtn.textContent = t("updateNowBtn");
          if (subEl) subEl.textContent = t("updateRestartTimeoutMsg");
          showFeedback(t("updateRestartTimeoutMsg"), true);
        }
      } catch (err) {
        isUpdating = false;
        setUpdateActionButtonsDisabled(false);
        const msg = err instanceof Error ? err.message : String(err);
        updateFallbackOverride = {
          error: msg,
          fallbackCommand: (updateCache && updateCache.fallbackCommand) || "",
        };
        renderUpdateState(updateCache, true);
        showFeedback(msg, true);
      }
    }

    async function submitTraceFeedback(traceId, status, extra) {
      try {
        const res = await apiJson("/api/tucana/feedback", {
          method: "POST",
          body: JSON.stringify({ traceId, status, ...(extra || {}) }),
        });
        if (res.telemetry) {
          renderTelemetry(res.telemetry);
        } else {
          await loadTelemetry();
        }
        if (res.policyStatus) {
          renderPolicyStatus(res.policyStatus);
        } else {
          await loadPolicyStatus();
        }
        const promotedCmd =
          (res.promotedRule && res.promotedRule.command) ||
          (res.calibration &&
            Array.isArray(res.calibration.promotedCommands) &&
            res.calibration.promotedCommands.length > 0 &&
            res.calibration.promotedCommands[0]) ||
          "";
        const promotedRuleId = (res.promotedRule && res.promotedRule.id) || "";
        if (promotedCmd) {
          showPromotedFeedback(promotedCmd, promotedRuleId);
        } else if (
          res.calibration &&
          Array.isArray(res.calibration.revokedCommands) &&
          res.calibration.revokedCommands.length > 0
        ) {
          showFeedback(t("revokedMsg") + res.calibration.revokedCommands.join(", "), "warn");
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
        const postBar = document.getElementById("post-activate-bar");
        if (postBar) postBar.classList.remove("hidden");
        const effectiveBilling = (res.status && res.status.budget && res.status.budget.billingMode) || wizBillingMode;
        showFeedback(effectiveBilling === "subscription" ? t("activateToastSub") : t("activateToastApi"));
      } catch (err) {
        showFeedback(err.message, true);
      } finally {
        btn.disabled = false;
      }
    });

    document.getElementById("post-activate-try-danger-btn").addEventListener("click", () => {
      const tryCard = document.getElementById("try-shield-card");
      if (tryCard) {
        tryCard.classList.add("spotlight");
        if (typeof tryCard.scrollIntoView === "function") {
          tryCard.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }
      void runTrySimulator("dangerous");
    });

    document.getElementById("post-activate-dismiss-btn").addEventListener("click", () => {
      const postBar = document.getElementById("post-activate-bar");
      if (postBar) postBar.classList.add("hidden");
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
        const risky = collectRiskyFromS1Response(res, model);
        if (risky.length > 0 || res.warning) {
          const warnMsg = formatRiskyModelsWarning(risky, res.warning);
          showFeedback(warnMsg, "warn");
          updateWarningBox(document.getElementById("live-s1-warning"), risky, res.warning);
        } else {
          showFeedback(
            res.reachable
              ? (currentLang === "es" ? "¡Conectado! Modelos: " : "Connected! Models: ") + (res.detectedModels.join(", ") || (currentLang === "es" ? "listo" : "ready"))
              : (currentLang === "es" ? "Configuración guardada (servidor apagado o falta API key): " : "Saved config (endpoint unreachable or requires key): ") + (res.probeError || "offline"),
            !res.reachable
          );
        }
      } catch (err) {
        showFeedback(err.message, true);
      }
    });

    document.getElementById("scan-local-ai-btn").addEventListener("click", async () => {
      try {
        await loadStatus(true);
        const runtimes = (statusCache && statusCache.detectedLocalModels && statusCache.detectedLocalModels.runtimes) || [];
        const riskyModels = collectRiskyModels(runtimes, statusCache && statusCache.system1 && statusCache.system1.model);
        const warnRt = runtimes.find((r) => r && r.warning);
        if (riskyModels.length > 0 || (warnRt && warnRt.warning)) {
          showFeedback(formatRiskyModelsWarning(riskyModels, warnRt && warnRt.warning), "warn");
          return;
        }
        const reachableRuntimes = runtimes.filter((r) => r && r.reachable);
        if (reachableRuntimes.length === 0) {
          showFeedback(
            currentLang === "es"
              ? "Escaneo finalizado: sin runtimes locales activos. Escudo Offline ($0) activo."
              : "Local AI scan finished: no active runtimes detected. Offline Shield ($0) active."
          );
          return;
        }
        const summary = reachableRuntimes
          .map((r) => r.label + (r.models && r.models.length > 0 ? " (" + r.models.join(", ") + ")" : " (online)"))
          .join("; ");
        showFeedback(
          (currentLang === "es" ? "IA local detectada: " : "Local AI detected: ") + summary
        );
      } catch (err) {
        showFeedback(err.message, true);
      }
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

    document.getElementById("app-version-pill").addEventListener("click", () => {
      showFeedback(t("updateCheckingMsg"));
      void loadUpdateInfo(true, true);
    });

    document.getElementById("update-now-btn").addEventListener("click", () => {
      void triggerSelfUpdate(false);
    });

    document.getElementById("update-force-global-btn").addEventListener("click", () => {
      void triggerSelfUpdate(true);
    });

    document.getElementById("update-dismiss-btn").addEventListener("click", () => {
      if (updateCache && updateCache.latestVersion) {
        localStorage.setItem(DISMISSED_UPDATE_KEY, updateCache.latestVersion);
      }
      updateFallbackOverride = null;
      const banner = document.getElementById("update-banner");
      if (banner) banner.classList.add("hidden");
    });

    document.getElementById("update-copy-cmd-btn").addEventListener("click", () => {
      const cmdText = (document.getElementById("update-fallback-cmd").textContent || "").trim();
      if (!cmdText) return;
      if (navigator.clipboard) {
        navigator.clipboard.writeText(cmdText).catch(() => {});
      }
      const btn = document.getElementById("update-copy-cmd-btn");
      btn.textContent = t("copiedBtn");
      if (typeof setTimeout === "function") {
        setTimeout(() => {
          btn.textContent = t("copyBtn");
        }, 1800);
      }
    });

    if (typeof document.addEventListener === "function") {
      document.addEventListener("visibilitychange", () => {
        if (
          document.visibilityState === "visible" &&
          !isUpdating &&
          Date.now() - lastUpdateCheckMs > UPDATE_RECHECK_INTERVAL_MS
        ) {
          void loadUpdateInfo(false, false);
        }
      });
    }

    document.getElementById("refresh-btn").addEventListener("click", () => {
      void Promise.all([loadStatus(true), loadTelemetry(), loadPolicyStatus()]);
    });

    const policyRollbackBtn = document.getElementById("policy-rollback-btn");
    if (policyRollbackBtn) {
      policyRollbackBtn.addEventListener("click", async () => {
        policyRollbackBtn.disabled = true;
        try {
          const res = await apiJson("/api/tucana/policy/rollback", {
            method: "POST",
            body: JSON.stringify({}),
          });
          if (res.policyStatus) renderPolicyStatus(res.policyStatus);
          else await loadPolicyStatus();
          if (res.telemetry) renderTelemetry(res.telemetry);
          showFeedback(
            t("policyRollbackMsg") + String((res.rollback && res.rollback.snapshotId) || ""),
          );
        } catch (err) {
          showFeedback(err.message, true);
        } finally {
          policyRollbackBtn.disabled = false;
        }
      });
    }

    const policyApplyBtn = document.getElementById("policy-apply-thresholds-btn");
    if (policyApplyBtn) {
      policyApplyBtn.addEventListener("click", async () => {
        policyApplyBtn.disabled = true;
        try {
          const res = await apiJson("/api/tucana/policy/apply-thresholds", {
            method: "POST",
            body: JSON.stringify({}),
          });
          if (res.policyStatus) renderPolicyStatus(res.policyStatus);
          else await loadPolicyStatus();
          const newAllow =
            res.applied && res.applied.thresholds ? res.applied.thresholds.auto_allow_min : "";
          showFeedback(t("policyAppliedMsg") + String(newAllow));
        } catch (err) {
          showFeedback(err.message, true);
        } finally {
          policyApplyBtn.disabled = false;
        }
      });
    }

    applyTheme(localStorage.getItem(THEME_KEY) || "light");
    applyLanguage(currentLang);
    Promise.all([loadStatus(true, true), loadTelemetry(), loadPolicyStatus(), loadUpdateInfo(false, false)]).catch((err) =>
      showFeedback(err.message, true),
    );
    window.setInterval(() => {
      if (document.visibilityState === "hidden" || isUpdating) return;
      void loadStatus(false);
      void loadTelemetry();
      void loadPolicyStatus();
    }, 4000);
  </script>
</body>
</html>
`;
}
