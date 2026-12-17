# E2E plan: live browser tests

Each row is one Playwright test; its title starts with the ID. Every test picks a random future flight and random free seats, so reruns don't collide.

| ID | Case | What the browser shows | Expected result | Spec |
|---|---|---|---|---|
| E2E-01 | Happy path | Search → Select flight → pick 2 seats → Review (countdown ~15:00) → Pay `12345` | "You're booked!" with a confirmation code; both seats `BOOKED` | `tests/01-happy-path.spec.ts` |
| E2E-02 | Seat race | Alice (left) and Bob (right) pick the same seat and press Continue at the same instant | One reaches Review; the other sees "just taken" / "already taken", the seat locked, then holds another seat | `tests/02-seat-race.spec.ts` |
| E2E-07 | Invalid code (form) | Type `1234`, then `12a45` | Pay stays disabled, letters stripped; `12345` then confirms (server side: R-01) | `tests/07-invalid-code.spec.ts` |
| E2E-08 | Double pay / refresh | Double-click Pay; a second Pay from another client; reload and reopen the flight | Exactly one `202`, second gets `409`; stepper locked; after reload the seat shows booked, order `CONFIRMED` | `tests/08-double-pay.spec.ts` |
| E2E-09 | Worker outage (opt-in) | `docker compose stop worker`, Pay, wait 5 s, `docker compose start worker` | Order resumes and confirms | `tests/09-worker-outage.spec.ts` |

E2E-03/04/05/06 became R-06/R-05/R-02/R-03 below, now in seconds and with the trace panel.

## Spec rules

One test per business rule in `rules/` (project `rules`), title starts with the ID. Browser tests open the admin trace panel (Lab's `trace` flag) so each payment attempt and timer is on screen; R-01/04/07 are API only. Codes: `00000` waits 1 s then always declines; `99999` hangs until the 3 s attempt timeout.

| ID | Rule | How | Expected | Spec |
|---|---|---|---|---|
| R-01 | 5-digit code | API: 9 bad codes (4/6 digits, letter, empty, spaces, sign, full-width, number), then `12345` | Each 400 (`InvalidCode`/`InvalidRequest`), order `SEATS_HELD`; trace: one `Update Pay accepted`, no `ValidatePaymentCode` before it | `rules/r01-five-digit-code.spec.ts` |
| R-02 | 3 retry attempts | Browser, trace open, pay `00000` | Trace: attempts 1, 2 declined, `failed for good (attempt 3)`; exactly attempts 1–3 ran; "3 attempts"; `PAYMENT_FAILED`; seat `AVAILABLE` (~4 s of payment) | `rules/r02-three-attempts.spec.ts` |
| R-03 | 10 s timeout | Browser, trace open, pay `99999` | Attempts 1, 2 `timed out (StartToClose)`, `gave up after attempt 3: timed out (ScheduleToClose)`; server clock: attempts 3–4.2 s apart, 9.5–10.8 s total; wall clock 9–12 s; `PAYMENT_FAILED`, seat `AVAILABLE` | `rules/r03-ten-second-budget.spec.ts` |
| R-04 | 15% failure | API: 40 orders over 8 flights, 10 at a time (more starves the browser tests), pay `12345`; attempts read from each trace | Every order `CONFIRMED` or `PAYMENT_FAILED`; per-attempt decline rate in 2–35%; observed rate printed and annotated (~19 s alone) | `rules/r04-failure-rate.spec.ts` |
| R-05 | Hold auto-release | Browser, 6 s hold, trace open; Bob watches | Trace `Hold timer set for 6s` → `Hold timer fired`; `EXPIRED`; seat `AVAILABLE`, frees live on Bob's map, Bob holds it | `rules/r05-hold-auto-release.spec.ts` |
| R-06 | Timer refresh | Browser, 8 s hold; at ~0:04 change seat | Countdown back up, 2 × `Update UpdateSeats accepted`, old seat `AVAILABLE`; still `SEATS_HELD` past the first deadline; `EXPIRED` at the new one | `rules/r06-timer-refresh.spec.ts` |
| R-07 | Seat inventory | API: 12 orders race one seat | Exactly one 200, 11 × 409; seat `HELD` by the winner; losers stay `CREATED` with no seats | `rules/r07-seat-inventory.spec.ts` |
| R-08 | Real-time status | Browser, pay `12345` | Countdown ticks; "Processing payment" + "Hold paused"; final status appears without reload, over `/api/orders/{id}/events` | `rules/r08-real-time-status.spec.ts` |

## Spec coverage

| Spec line | Tests | Simulated as |
|---|---|---|
| "Manages seat inventory" / "Seat inventory management" | R-07, E2E-02, J3 | 12-way API race; 2-window browser race |
| "15-minute seat holds" / "15-minute seat reservation with auto-release" | R-05, J5 | 15 min → 6 s via `holdSeconds` |
| "refreshable timers when user updates selection" / "Timer refresh on seat updates" | R-06, J2 | 15 min → 8 s via `holdSeconds` |
| "Processes 5-digit payment codes" | R-01, E2E-07 | API bad codes; form filtering |
| "10-second timeout" / "System checks code within 10 seconds" | R-03 | `99999` hangs; real 3 s per attempt, 10 s budget |
| "3 retry attempts" / "After 3 failures, order fails with indicative message" | R-02, J4 | `00000` always declines; real retries |
| "15% failure rate simulation" | R-04 | Real 15% roll, 40 orders, loose band |
| "Success (85%): Charge user → … → Confirmation message" | E2E-01, J1 | Real payment, `12345` |
| "Real-time Updates: User always sees seat timer and order status" | R-08, R-05 (Bob's live map) | SSE, no reload |
| "Graceful failure handling with user feedback" | R-02, R-03, R-05 | "Payment failed" / "Your hold expired" screens |

## User journeys

Full stories from a traveller's point of view, in `journeys/` (Playwright project `journeys`). They run on seeded flights (`make seed` from the repo root), so seat maps look lived-in.

| ID | Persona | Story | Expected | Spec |
|---|---|---|---|---|
| J1 | The Cohens, family of 3 | Search with 3 passengers on a seeded flight, pick 3 seats side by side, review, pay `12345` | Review shows 3 adults and total = 3 × fare; "You're booked!" with code; all 3 seats `BOOKED` | `journeys/j1-family-together.spec.ts` |
| J2 | Dana, undecided | Holds a seat (60 s hold), lingers on Review, goes back to Seats and swaps, then pays | Countdown back to ~1:00; old seat `AVAILABLE`; booked on the new seat | `journeys/j2-change-mind.spec.ts` |
| J3 | Alice and Bob, window lovers | Busy seeded flight (~83% full, two window seats left); both press Continue on the same window seat | One wins; the other sees "just taken" and grabs the last window seat; no window seat left on the map | `journeys/j3-last-window-seats.spec.ts` |
| J4 | Omer, card declined | Pays with `00000`, sees Payment failed, searches again, books the same seat with `12345` | `PAYMENT_FAILED` frees the seat; a new order is `CONFIRMED` on it | `journeys/j4-declined-then-retry.spec.ts` |
| J5 | Noa, walks away | Holds a seat (20 s hold) and leaves; comes back and searches again | "Your hold expired", order `EXPIRED`; the seat shows Available again | `journeys/j5-walks-away.spec.ts` |
| J6 | Alice, starts over; Bob watching | With a seat held, Start over → Keep my seats, then Start over → Release and start over | Keep: still held on Review. Release: order `CANCELLED`, seat `AVAILABLE` at once, frees live on Bob's map, Bob holds it | `journeys/j6-start-over.spec.ts` |

## Seed

`make seed` from the repo root (or `npm run seed` inside `e2e/`) books seats through the public API on TLV→LHR/CDG/ATH/JFK/BKK for the next 7 days (49 flights): parties of 1–4 seated together, 15–30% of each flight, paid with `12345` (a fully declined payment starts a new order), plus 2–4 live 15-min holds per flight. Tomorrow's first TLV→LHR is the busy flight for J3: 75% full plus every window seat but two. Seats come from a fixed RNG seed, so reruns only fill gaps and top up expired holds. First run ~3.5 min, reruns seconds. Env: `SEED_DAYS` (7), `SEED_CONCURRENCY` (12), `BASE_URL`.

Short holds are injected with Playwright `page.route`, which adds `holdSeconds` to the UI's `POST /api/orders`; the app is unchanged. Each test links its orders' Temporal histories in the HTML report.

## Run

| Command | Mode |
|---|---|
| `make seed` (repo root) or `npm run seed` (in `e2e/`) | Seed upcoming flights; run once before the journeys |
| `npm test` (or `make e2e-ui`) | Cases, rules and journeys, headless, 4 workers |
| `npm run demo` (or `make demo`) | Cases, headed Chrome, slowMo 400 ms, one test at a time, on-page banner `E2E-0X · traveller · step` |
| `npm run rules` | Spec rules R-01…R-08, headed, slowMo, one at a time, banner `R-0X · traveller · step`; longer holds (R-05 10 s, R-06 16 s) leave room for the pauses |
| `npm run journeys` (or `make journeys`) | Journeys, headed, slowMo, one at a time, banner `J1 · traveller · step` |
| `npm run demo -- -g E2E-02`, `npm run rules -- -g R-03` | One case / rule only |
| `npm run outage` | E2E-09; stops the shared worker, so run it alone |
| `npm run report` | HTML report with steps, screenshots and Temporal links |

Env: `BASE_URL` (default `http://localhost:8080`), `DEMO_SCREEN` (default `1512x982`, for window placement), `SLOWMO` (default 400), `DEMO_PAUSE_MS` (default 800, pause per banner step), `PW_CHANNEL=chromium` to use Playwright's Chromium after `npx playwright install chromium`.

Note: E2E-01/07/08 and R-08 use the real 15% random decline; all 3 attempts fail about 0.3% of the time. R-04 fails only if 0 of ~47 attempts decline (~0.05%).
