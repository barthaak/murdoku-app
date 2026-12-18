#!/usr/bin/env bash
# Start the web app locally on http://localhost:8765 (macOS/Linux). Needs Node 22+ (see docs/installatie.md).
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
cd "$repo"
[ -d node_modules ] || npm install
npm run vendor:sdk # (the Anthropic SDK, needed to scan photos)
(sleep 1 && (open http://localhost:8765 2>/dev/null || xdg-open http://localhost:8765)) &
node scripts/serve.mjs 8765
