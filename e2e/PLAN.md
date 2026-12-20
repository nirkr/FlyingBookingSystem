# Test plan

Each behaviour is tested once, at the lowest layer that can prove it. The browser only tests what needs the real stack: live timers, races, SSE, the UI.

| Layer | Where | Runs | Count |
|---|---|---|---|
| Unit | `server/internal/{booking,activities,api,seed}` | `make unit`, no stack | 7 tables |
| Workflow | `server/internal/workflows` (time-skipping) + `testdata` (replay) | `make workflow`, minutes run in ms | 2 tables, ~25 cases; 2 recorded histories |
| API | `e2e/api.sh` | `make api`, stack running, ~5 s | 7 curl checks |
| E2E | `e2e/rules`, `e2e/journeys` | `make e2e`, stack running, seeded | R-01…R-07, J1…J5 |

## E2E: spec rules

One test per business rule; real-time status is proven inside J1. Browser tests open the admin trace panel, so each attempt and timer is on screen. R-01, R-04 and R-07 call the API only. Codes: `00000` waits 1 s then always declines; `99999` hangs until the 3 s attempt timeout.

| ID | Rule | How | Expected |
|---|---|---|---|
| R-01 | 5-digit code | API: 9 bad codes (4/6 digits, letter, empty, spaces, sign, full-width, number), then `12345` | Each 400, order still `SEATS_HELD`; only `12345` reaches `ValidatePaymentCode` |
| R-02 | 3 attempts | Browser, pay `00000` | Attempts 1–3 declined, `failed for good (attempt 3)`; `PAYMENT_FAILED`; seat `AVAILABLE` |
| R-03 | 10 s timeout | Browser, 9 s hold, pay `99999` with ~5 s left | Attempts cut at 3 s (StartToClose), gives up at ~10 s (ScheduleToClose); server clock 9.5–10.8 s. Mid-payment: seat change and cancel get 409; the hold deadline passes with no expiry |
| R-04 | 15% failure | API: 40 orders, pay `12345`, attempts read from each trace | Decline rate per attempt in 2–35%; observed rate printed |
| R-05 | Hold auto-release | Browser, 6 s hold; Bob watches | `EXPIRED`; seat frees live on Bob's map; Bob holds it; paying or re-holding the expired order gets 409 |
| R-06 | Timer refresh | Browser, 8 s hold; change seat halfway | Still held past the first deadline; `EXPIRED` at the new one |
| R-07 | Seat inventory | API: 12 orders race one seat; 9 orders race overlapping seat pairs | One 200, 11 × 409; seat held by the winner. Pairs: one order gets both seats, the rest hold nothing (all or nothing) |

## E2E: journeys

Stories that cross rules or need a real UI. They run on seeded flights (`make seed`).

| ID | Story | Proves |
|---|---|---|
| J1 | Family of 3 books seats side by side | Happy path: countdown ~15:00, total = 3 × fare, confirmation code, seats `BOOKED`; also the real-time status rule: countdown ticks, PAYING, booking over SSE with no reload |
| J2 | Two travellers race for the last window seats | The loser sees "just taken" live and recovers with another seat |
| J3 | Start over with seats held | Keep my seats / Release: `CANCELLED`, seat frees at once on another window |
| J4 | Double-click Pay, a second Pay, then reload | One charge (one 202, then 409); booking survives a reload; cancelling a confirmed order gets 409 |
| J5 | Worker stopped while paying (runs last, alone) | Temporal keeps the order; it confirms after the worker restarts |

## What the unit and workflow layers own

Covered there, so not repeated in the browser:
- Seat conflicts, unknown seats, duplicates, pinned holds, expiry sweep (`booking`).
- Hold expiry and reset, timer frozen while paying, 3 declines, 3 timeouts, double pay, cancel rules, a paid order that can't book (`workflows`, `TestOrderWorkflow`).
- Atomic hold replace, idempotent confirm and release, ContinueAsNew keeps state (`TestFlightWorkflow`).
- Decline threshold, idempotent charge, error typing (`activities`); hold length clamp, trace text (`api`); search and stable fares (`seed`).

## Seed

`make seed` books 15–30% of seats on TLV flights for the next 7 days through the public API, plus a few live holds. Tomorrow's first TLV→LHR is the busy flight for J2: only two window seats left. Reruns only fill gaps. Env: `SEED_DAYS` (7), `SEED_CONCURRENCY` (12), `BASE_URL`.

Short holds: Playwright `page.route` adds `holdSeconds` to the UI's `POST /api/orders`; the app is unchanged.

## Run

| Command | Runs |
|---|---|
| `./test.sh` / `make check` | All four layers, headless |
| `make e2e` | Rules and journeys, headless, 4 workers; then J5 alone |
| `make e2e-headed` | Same, in a visible browser, slowed down, one test at a time |
| `make e2e-rules` / `make e2e-rules-headed` | Rules R-01…R-07 only |
| `make e2e-journeys` / `make e2e-journeys-headed` | Journeys J1…J5 only, J5 last |
| `npx playwright test -g "R-03 ·"` | One test (from `e2e/`) |
| `npm run report` | HTML report with steps, screenshots, Temporal links |

J5 stops the shared worker container, so `e2e/run.sh` runs it after the others, on its own.

In the visible browser a card at the bottom left shows the test, what it checks, and the current action; a cursor glides to each click.

Env: `BASE_URL` (`http://localhost:8080`), `SLOWMO` (400), `DEMO_PAUSE_MS` (800), `PW_CHANNEL=chromium`.

Flakiness: R-04 and the `12345` payments use the real 15% roll. All 3 attempts fail ~0.3% of the time; the tests accept that outcome where it can happen.
