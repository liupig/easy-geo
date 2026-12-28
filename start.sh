#!/bin/sh
set -eu
cd "$(dirname "$0")"
if ! command -v node >/dev/null || ! command -v npm >/dev/null; then
  echo "Install Node.js 22.15+ with npm to start Easy GEO." >&2
  exit 1
fi
if ! node --input-type=module -e "import 'tsx'; import 'sharp'; import 'markdown-it'; import '@js-temporal/polyfill'" >/dev/null 2>&1; then
  npm ci
fi
exec node scripts/start.mjs
