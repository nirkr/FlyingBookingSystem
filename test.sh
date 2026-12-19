#!/usr/bin/env bash
# Builds the stack and runs every test layer (unit, workflow, api, e2e); prints PASS/FAIL per stage.
# Usage: ./test.sh [--no-build] [--headed]
set -euo pipefail
cd "$(dirname "$0")"

BASE=${BASE:-http://localhost:8080}
build=1
pw_args=()
for arg in "$@"; do
  case "$arg" in
    --no-build) build=0 ;;
    --headed) pw_args+=(--headed) ;;
    -h|--help) sed -n '2,3p' "$0"; exit 0 ;;
    *) echo "unknown flag: $arg" >&2; exit 2 ;;
  esac
done

names=() results=() times=()
failed=0

# stage NAME CMD...: runs CMD, records PASS/FAIL and duration; never aborts the script.
stage() {
  local name=$1; shift
  local start=$SECONDS rc=0
  printf '\n==> %s\n' "$name"
  "$@" || rc=$?
  names+=("$name"); times+=($((SECONDS - start)))
  if [[ $rc -eq 0 ]]; then results+=(PASS); else results+=(FAIL); failed=1; fi
  return $rc
}

skip() { names+=("$1"); results+=(SKIP); times+=(0); }

summary() {
  printf '\n%-22s %-6s %s\n' STAGE RESULT TIME
  for i in "${!names[@]}"; do printf '%-22s %-6s %ss\n' "${names[$i]}" "${results[$i]}" "${times[$i]}"; done
  if [[ $failed -eq 0 ]]; then echo "ALL PASSED"; else echo "FAILED"; fi
}
trap summary EXIT

docker_up() { docker info >/dev/null 2>&1 || { echo "docker is not running" >&2; return 1; }; }

compose_up() {
  if [[ $build -eq 1 ]]; then docker compose up -d --build; else docker compose up -d; fi
}

wait_ready() {
  for _ in $(seq 90); do
    curl -sf "$BASE/api/airports" >/dev/null && { echo "ready: $BASE"; return 0; }
    sleep 2
  done
  echo "timed out waiting for $BASE/api/airports" >&2; return 1
}

e2e_deps() { [[ -d e2e/node_modules/@playwright/test ]] || (cd e2e && npm ci); }

browser_tests() { (cd e2e && BASE_URL=$BASE npx playwright test ${pw_args[@]+"${pw_args[@]}"}); }

stage "docker running" docker_up || exit 1
stage "compose up" compose_up || exit 1
stage "stack ready" wait_ready || exit 1
stage "go vet" make vet || true
stage "unit" make unit || true
stage "workflow" make workflow || true
stage "api" env BASE="$BASE" bash e2e/api.sh || true
if stage "e2e deps" e2e_deps; then
  stage "e2e" browser_tests || true
else
  skip "e2e"
fi
exit $failed
