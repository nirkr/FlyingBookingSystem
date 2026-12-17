#!/usr/bin/env bash
# End-to-end checks against a running stack. BASE defaults to the compose web entry point.
set -euo pipefail
BASE=${BASE:-http://localhost:8080}
TODAY=$(date -u +%F)
SEARCH="$BASE/api/flights?from=TLV&to=LHR&dateFrom=$TODAY&dateTo=$TODAY"
FLIGHT=${FLIGHT:-$(curl -sf "$SEARCH" | jq -r '.[0].id')}
RACERS=${RACERS:-20}
fails=0

check() { if [[ "$2" == "$3" ]]; then echo "PASS $1"; else echo "FAIL $1: want $3, got $2"; fails=$((fails + 1)); fi; }
new_order() { curl -sf -X POST "$BASE/api/orders" -d "{\"flightId\":\"$FLIGHT\"}" | jq -r .orderId; }
put_seats() { curl -s -o /dev/null -w '%{http_code}' -X PUT "$BASE/api/orders/$1/seats" -d "{\"seats\":$2}"; }
cancel() { curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/orders/$1/cancel"; }
pay() { curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/orders/$1/pay" -d "{\"code\":\"$2\"}"; }
final_status() {
  for _ in $(seq 60); do
    s=$(curl -sf "$BASE/api/orders/$1" | jq -r .status)
    [[ "$s" == CONFIRMED || "$s" == PAYMENT_FAILED || "$s" == EXPIRED || "$s" == CANCELLED ]] && { echo "$s"; return; }
    sleep 0.5
  done
  echo TIMEOUT
}
export BASE FLIGHT
export -f new_order put_seats

check "search finds today's TLV→LHR flights" "$(curl -sf "$SEARCH" | jq length)" 2
check "search rejects a bad date" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/flights?from=TLV&to=LHR&dateFrom=soon&dateTo=$TODAY")" 400

read -r seat free < <(curl -sf "$BASE/api/flights/$FLIGHT/seats" | jq -r '[.seats | to_entries[] | select(.value.status == "AVAILABLE") | .key] | .[0:2] | join(" ")')
wins=$(seq "$RACERS" | xargs -P "$RACERS" -I{} bash -c "put_seats \$(new_order) '[\"$seat\"]'; echo" | grep -c '^200$' || true)
check "$RACERS orders race for seat $seat, exactly one wins" "$wins" 1

order=$(new_order)
check "pay before picking seats is rejected" "$(pay "$order" 12345)" 409
check "unknown seat is rejected" "$(put_seats "$order" '["99Z"]')" 400
check "taken seat is rejected" "$(put_seats "$order" "[\"$seat\"]")" 409
check "free seat is held" "$(put_seats "$order" "[\"$free\"]")" 200
check "total is the fare per held seat" "$(curl -sf "$BASE/api/orders/$order" | jq '.total == .fare')" true
check "non 5-digit code is rejected" "$(pay "$order" 12a45)" 400
event=$(curl -sN --max-time 2 "$BASE/api/orders/$order/events" | grep -m1 '^event:' || true)
check "SSE pushes the order state" "$event" "event: update"
check "valid code is accepted" "$(pay "$order" 12345)" 202
check "a second pay is rejected" "$(pay "$order" 12345)" 409
status=$(final_status "$order")
check "payment finishes (CONFIRMED, or PAYMENT_FAILED at 0.3% odds)" "$([[ $status == CONFIRMED || $status == PAYMENT_FAILED ]] && echo ok || echo "$status")" ok
want=$([[ $status == CONFIRMED ]] && echo BOOKED || echo AVAILABLE)
check "the flight agrees: seat $free is $want" "$(curl -sf "$BASE/api/flights/$FLIGHT/seats" | jq -r --arg s "$free" '.seats[$s].status')" "$want"
check "a finished order rejects seat changes" "$(put_seats "$order" "[\"$free\"]")" 409

read -r spare < <(curl -sf "$BASE/api/flights/$FLIGHT/seats" | jq -r '[.seats | to_entries[] | select(.value.status == "AVAILABLE") | .key] | .[0]')
order=$(new_order)
put_seats "$order" "[\"$spare\"]" >/dev/null
check "cancel frees the seat: cancel returns CANCELLED" "$(curl -sf -X POST "$BASE/api/orders/$order/cancel" | jq -r .status)" CANCELLED
check "cancel frees the seat: seat $spare is AVAILABLE at once" "$(curl -sf "$BASE/api/flights/$FLIGHT/seats" | jq -r --arg s "$spare" '.seats[$s].status')" AVAILABLE
check "a cancelled order rejects a second cancel" "$(cancel "$order")" 409
check "cancel of an unknown order is 404" "$(cancel 00000000-0000-0000-0000-000000000000)" 404

exit "$fails"
