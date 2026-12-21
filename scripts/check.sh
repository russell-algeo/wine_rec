#!/usr/bin/env bash
# Every pass/fail check for this repo in one place. CI runs it
# (.github/workflows/tests.yml), and any session can run it from a fresh clone
# after `npm ci` in main/ and worker/: `bash scripts/check.sh`. No secrets or
# .env are needed. Stops at the first failure with a non-zero exit.
# (main's vercel-build separately runs `npm test` before each Vercel build, so a
# failing test also stops the Production deploy.)
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== main: tests (vitest)"
(cd main && npm test)

echo "== main: typecheck (API and web)"
(cd main && npm run typecheck)

echo "== worker: typecheck"
(cd worker && npm run typecheck)

echo "All checks passed"
