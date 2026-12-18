#!/usr/bin/env bash
# Builds the website from the public app code + the puzzles in this repo.
# Cloudflare Pages: build command "bash build.sh", build output directory "site".
#
#   CODE_REPO  where the app's code is (default below; a local folder works too, for a test)
#   CODE_REF   branch or tag of the code to use (default: main)
#
# Result:
#   site/        the web app with puzzles/ from this repo  -> served by Cloudflare
#   functions/   the site's server functions from the code (sync via /api/gh) -> picked up by Cloudflare
set -euo pipefail
cd "$(dirname "$0")"

CODE_REPO="${CODE_REPO:-https://github.com/barthaak/murdoku-app.git}"
CODE_REF="${CODE_REF:-main}"

echo "Code: $CODE_REPO ($CODE_REF)"
rm -rf .app site functions
git clone --quiet --depth 1 --branch "$CODE_REF" "$CODE_REPO" .app
echo "Code version: $(cd .app && git log -1 --format='%h %s')"

# the app's own build step (bundles the Anthropic SDK for the browser into web/vendor/)
(cd .app && npm ci --no-audit --no-fund && npm run vendor:sdk)

cp -r .app/web site
rm -rf site/puzzles
cp -r puzzles site/puzzles
[ -d .app/functions ] && cp -r .app/functions functions

n=$(node -p "require('./site/puzzles/index.json').puzzles.length")
echo "Klaar: site/ met $n puzzels$( [ -f site/puzzles/chapters.json ] && echo ' en de hoofdstukken')."
