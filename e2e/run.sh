#!/usr/bin/env bash
# Runs the e2e tests (S-01…S-08) against the running stack: e2e/run.sh [--headed] [ID…]
# --headed: visible browser, slowed down, one test at a time. IDs pick tests, e.g. e2e/run.sh --headed S-04 S-05.
set -uo pipefail
cd "$(dirname "$0")"

ids=()
for a in "$@"; do
  case $a in
    --headed) export DEMO=1 ;;
    S-0[1-9]) ids+=("$a ·") ;;
    *) echo "usage: e2e/run.sh [--headed] [S-01…S-08]" >&2; exit 2 ;;
  esac
done

[[ -d node_modules/@playwright/test ]] || npm ci --silent
if (( ${#ids[@]} )); then
  npx playwright test --grep "$(IFS='|'; echo "${ids[*]}")"
else
  npx playwright test
fi
