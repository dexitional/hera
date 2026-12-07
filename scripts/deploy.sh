#!/usr/bin/env bash
# Build and roll out a new version on the server with no broken window.
#
# Building straight into .output (plain `npm run build`) deletes the live
# build while the PM2 workers are still serving it: requests during the build
# fail with ENOENT (missing /assets chunks, manifest.json) and
# ERR_MODULE_NOT_FOUND (lazy-loaded server chunks). Instead, build into
# .output.next, swap it in with renames, then reload. The previous build is
# kept as .output.prev for a quick rollback:
#   mv .output .output.bad && mv .output.prev .output && pm2 reload ecosystem.config.cjs --update-env
set -euo pipefail
cd "$(dirname "$0")/.."

rm -rf .output.next
BUILD_OUTPUT_DIR=.output.next npx vite build

test -f .output.next/server/index.mjs || { echo "build produced no server entry; aborting" >&2; exit 1; }

rm -rf .output.prev
if [ -d .output ]; then mv .output .output.prev; fi
mv .output.next .output

pm2 reload ecosystem.config.cjs --update-env
