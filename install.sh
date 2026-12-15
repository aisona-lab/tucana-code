#!/usr/bin/env bash
set -euo pipefail

MIN_NODE_MAJOR=22
MIN_NODE_MINOR=16
REPO_SLUG="aisona-lab/tucana-code"

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js >= ${MIN_NODE_MAJOR}.${MIN_NODE_MINOR}.0 is required. Install Node.js first: https://nodejs.org/" >&2
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "Error: npm is required alongside Node.js >= ${MIN_NODE_MAJOR}.${MIN_NODE_MINOR}.0." >&2
  exit 1
fi

NODE_VERSION="$(node -p "process.versions.node")"
NODE_MAJOR="${NODE_VERSION%%.*}"
NODE_REST="${NODE_VERSION#*.}"
NODE_MINOR="${NODE_REST%%.*}"

if [ "${NODE_MAJOR}" -lt "${MIN_NODE_MAJOR}" ] || { [ "${NODE_MAJOR}" -eq "${MIN_NODE_MAJOR}" ] && [ "${NODE_MINOR}" -lt "${MIN_NODE_MINOR}" ]; }; then
  echo "Error: Node.js >= ${MIN_NODE_MAJOR}.${MIN_NODE_MINOR}.0 is required (found v${NODE_VERSION})." >&2
  exit 1
fi

install_from_local_tarball() {
  local tgz_path="$1"
  if npm install -g "${tgz_path}"; then
    return 0
  fi
  echo "" >&2
  echo "Global npm install failed (check npm prefix permissions, e.g. retry with sudo or install into ~/.local):" >&2
  echo "  curl -fsSL https://github.com/${REPO_SLUG}/releases/latest/download/tucana-code.tgz -o /tmp/tucana-code.tgz && npm install -g --prefix \"\$HOME/.local\" /tmp/tucana-code.tgz" >&2
  return 1
}

if npm view tucana-code version >/dev/null 2>&1; then
  echo "Installing tucana-code globally from npm..."
  npm install -g tucana-code
else
  if ! command -v curl >/dev/null 2>&1; then
    echo "Error: curl is required to download the release tarball from GitHub Releases." >&2
    exit 1
  fi

  TMP_DIR="$(mktemp -d)"
  trap 'rm -rf "${TMP_DIR}"' EXIT
  TARBALL_PATH="${TMP_DIR}/tucana-code.tgz"
  LATEST_TGZ_URL="https://github.com/${REPO_SLUG}/releases/latest/download/tucana-code.tgz"

  echo "Installing tucana-code globally from GitHub Releases..."
  if ! curl -fsSL "${LATEST_TGZ_URL}" -o "${TARBALL_PATH}" 2>/dev/null; then
    ASSET_URL="$(
      curl -fsSL "https://api.github.com/repos/${REPO_SLUG}/releases/latest" \
        | node -e '
            const fs = require("node:fs");
            const data = JSON.parse(fs.readFileSync(0, "utf8"));
            const asset = Array.isArray(data.assets)
              ? data.assets.find((a) => typeof a.name === "string" && a.name.endsWith(".tgz") && typeof a.browser_download_url === "string")
              : null;
            if (!asset) process.exit(1);
            process.stdout.write(asset.browser_download_url);
          '
    )"
    curl -fsSL "${ASSET_URL}" -o "${TARBALL_PATH}"
  fi

  install_from_local_tarball "${TARBALL_PATH}"
fi

echo ""
echo "Tucana Code installed successfully!"
echo ""
echo "Quickstart (1-click Control Tower, zero telemetry):"
echo "  tucana-code                 # Opens local Control Tower on http://localhost:5733"
echo "  tucana-code init            # 1-command terminal setup (auto-detects currency, hooks & local AI)"
echo "  tucana-code status          # Check shield status, daily spend & Big 4 agents"
echo "  tucana-code run -- <cmd>    # Guard and execute an individual shell command"
echo "  tucana-code pause | resume  # Pause blocking (observe only) or re-arm protection"
