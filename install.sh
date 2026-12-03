#!/usr/bin/env bash
set -euo pipefail

MIN_NODE_MAJOR=22
MIN_NODE_MINOR=16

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

echo "Installing tucana-code globally with npm..."
npm install -g tucana-code

echo ""
echo "Tucana Code installed successfully!"
echo "Next steps:"
echo "  tucana-code --help                # Inspect CLI commands"
echo "  tucana-code init --dry-run        # Hook Claude Code safely in observation mode"
echo "  tucana-code                       # Launch the local safety cockpit"
