#!/usr/bin/env bash
# Runs the e2e layer against the running stack: e2e/run.sh [all|rules|journeys] [--headed]
# --headed: visible browser, slowed down, one test at a time.
# J5 stops the shared worker container, so it runs last and alone, after the other journeys.
set -uo pipefail
cd "$(dirname "$0")"

group=${1:-all}
[[ "${2:-}" == --headed ]] && export DEMO=1
case $group in
  all) proj=() ;;
  rules) proj=(--project=rules) ;;
  journeys) proj=(--project=journeys) ;;
  *) echo "usage: e2e/run.sh [all|rules|journeys] [--headed]" >&2; exit 2 ;;
esac

[[ -d node_modules/@playwright/test ]] || npm ci --silent
rc=0
npx playwright test ${proj[@]+"${proj[@]}"} --grep-invert "J5 ·" || rc=1
if [[ $group != rules ]]; then
  echo; echo "==> J5: worker outage (stops and restarts the worker container)"
  E2E_WORKER_OUTAGE=1 npx playwright test --project=journeys --grep "J5 ·" --reporter=list --output=test-results-j5 || rc=1
fi
exit $rc
