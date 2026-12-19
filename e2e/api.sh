#!/usr/bin/env bash
# API layer: one booking and one cancel through nginx, the server and Temporal. Rules live in the unit, workflow and e2e layers.
set -euo pipefail
BASE=${BASE:-http://localhost:8080}
TODAY=$(date -u +%F)
FLIGHT=${FLIGHT:-$(curl -sf "$BASE/api/flights?from=TLV&to=LHR&dateFrom=$TODAY&dateTo=$TODAY" | jq -r '.[0].id')}
fails=0

check() { if [[ "$2" == "$3" ]]; then echo "PASS $1"; else echo "FAIL $1: want $3, got $2"; fails=$((fails + 1)); fi; }
new_order() { curl -sf -X POST "$BASE/api/orders" -d "{\"flightId\":\"$FLIGHT\"}" | jq -r .orderId; }
put_seats() { curl -s -o /dev/null -w '%{http_code}' -X PUT "$BASE/api/orders/$1/seats" -d "{\"seats\":[\"$2\"]}"; }
seat_status() { curl -sf "$BASE/api/flights/$FLIGHT/seats" | jq -r --arg s "$1" '.seats[$s].status'; }
final_status() {
  for _ in $(seq 60); do
    s=$(curl -sf "$BASE/api/orders/$1" | jq -r .status)
    [[ "$s" == CONFIRMED || "$s" == PAYMENT_FAILED ]] && { echo "$s"; return; }
    sleep 0.5
  done
  echo TIMEOUT
}

check "search returns today's flight" "$([[ $FLIGHT != null ]] && echo ok)" ok
read -r seat spare < <(curl -sf "$BASE/api/flights/$FLIGHT/seats" | jq -r '[.seats | to_entries[] | select(.value.status == "AVAILABLE") | .key] | .[0:2] | join(" ")')

order=$(new_order)
check "hold a free seat" "$(put_seats "$order" "$seat")" 200
event=$(curl -sN --max-time 2 "$BASE/api/orders/$order/events" | grep -m1 '^event:' || true)
check "SSE streams through nginx" "$event" "event: update"
check "pay is accepted" "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/orders/$order/pay" -d '{"code":"12345"}')" 202
status=$(final_status "$order")
check "payment finishes (PAYMENT_FAILED at 0.3% odds)" "$([[ $status == CONFIRMED || $status == PAYMENT_FAILED ]] && echo ok || echo "$status")" ok
check "the flight agrees" "$(seat_status "$seat")" "$([[ $status == CONFIRMED ]] && echo BOOKED || echo AVAILABLE)"

order=$(new_order)
put_seats "$order" "$spare" >/dev/null
check "cancel returns CANCELLED" "$(curl -sf -X POST "$BASE/api/orders/$order/cancel" | jq -r .status)" CANCELLED
check "cancel frees the seat at once" "$(seat_status "$spare")" AVAILABLE

exit "$fails"
