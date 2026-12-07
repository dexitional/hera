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

# Health check: PM2 reports workers "online" as soon as they start, even if
# none of them ends up accepting connections on the port. Poll the app
# directly and roll back automatically if it doesn't answer.
# Wait past kill_timeout (10s) first so the old workers are gone and only
# the new build can answer.
sleep 12
for _ in $(seq 1 20); do
  if curl -fs -o /dev/null -m 5 http://127.0.0.1:5005/manifest.json; then
    echo "deploy OK: app is answering on :5005"
    exit 0
  fi
  sleep 3
done

echo "app not answering on :5005 after reload -- rolling back to .output.prev" >&2
rm -rf .output.failed
mv .output .output.failed
mv .output.prev .output
pm2 reload ecosystem.config.cjs --update-env
exit 1
