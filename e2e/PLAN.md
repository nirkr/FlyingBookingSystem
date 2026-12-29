# Test plan

Each behaviour is tested once, at the lowest layer that can prove it. The browser only tests what needs the real stack: live timers, races, SSE, the UI.

| Layer | Where | Runs | Count |
|---|---|---|---|
| Unit | `server/internal/{booking,activities,api,seed}` | `make unit`, no stack | 7 tables |
| Workflow | `server/internal/workflows` (time-skipping) + `testdata` (replay) | `make workflow`, minutes run in ms | 2 tables, ~25 cases; 2 recorded histories |
| API | `e2e/api.sh` | `make api`, stack running, ~5 s | 7 curl checks |
| E2E | `e2e/spec` | `make e2e`, stack running | S-01…S-08 |

## E2E: one test per spec requirement

Browser tests first, API-only tests last (S-06…S-08, no browser). Browser tests open the admin trace panel, so each attempt and timer is on screen. Codes: `00000` waits 1 s then always declines; `99999` hangs until the 3 s attempt timeout.

| ID | Requirement | How | Expected |
|---|---|---|---|
| S-01 | Order, success, real-time status | Browser, family of 3 on a partly booked flight (seeded by the test) | Countdown ~15:00 and ticking; total = 3 × fare; Processing payment; confirmation code, seats `BOOKED`, over SSE with no reload. Then a second Pay or a cancel gets 409 |
| S-02 | 3 retries | Seat held via API, browser opens on the payment step, pay `00000` | Trace shows attempts 1–3 declined, `failed for good (attempt 3)`; `PAYMENT_FAILED`; seat `AVAILABLE` |
| S-03 | 10 s timeout | 9 s hold via API, browser opens on the payment step, pay `99999` with ~5 s left; a stopwatch card runs from the Pay click and stamps each attempt in server time | Attempts cut at 3 s (StartToClose), gives up at ~10 s (ScheduleToClose); server clock 9.5–10.8 s. Mid-payment: seat change and cancel get 409; the hold deadline passes with no expiry |
| S-04 | 15-min hold, refresh, auto-release | Browser, 8 s hold; Alice changes seat halfway; Bob watches | Timer restarts; still held past the first deadline; `EXPIRED` at the new one; the seat frees live on Bob's map and he holds it; paying the expired order gets 409 |
| S-05 | Seat inventory | Browser: Bob picks a seat; Alice holds it first, then starts over | Bob sees "just taken" live and can't hold it; after Start over (`CANCELLED`) the seat frees live, his pick comes back, he holds it |
| S-06 | 5-digit code | API: 9 bad codes (4/6 digits, letter, empty, spaces, sign, full-width, number), then `12345` | Each 400, order still `SEATS_HELD`; only `12345` reaches `ValidatePaymentCode` |
| S-07 | 15% failure rate | API: 10 orders, pay `12345`, attempts read from each trace | Each order `CONFIRMED` or `PAYMENT_FAILED` to match its trace; observed rate printed. Fails only above 50%: with 10 orders, 0 declines is normal (~20% of runs). The exact threshold is unit tested |
| S-08 | Seat inventory under contention | API: 50 orders race one seat; 9 orders race overlapping pairs | One 200, 49 × 409; pairs all or nothing |

Not in the browser: double Pay and a worker outage. The workflow tests cover a second Pay (rejected while paying) and replay of recorded histories; the design doc's restart table covers outages.

## What the unit and workflow layers own

Covered there, so not repeated in the browser:
- Seat conflicts, unknown seats, duplicates, pinned holds, expiry sweep (`booking`).
- Hold expiry and reset, timer frozen while paying, 3 declines, 3 timeouts, double pay, cancel rules, a paid order that can't book (`workflows`, `TestOrderWorkflow`).
- Atomic hold replace, idempotent confirm and release, ContinueAsNew keeps state (`TestFlightWorkflow`).
- Decline threshold, idempotent charge, error typing (`activities`); hold length clamp, trace text (`api`); search and stable fares (`seed`).

## Seed

`make seed` books 15–30% of seats on TLV flights for the next 7 days through the public API, plus a few live holds, for a realistic demo. S-01 seeds its own flight first, so the tests don't need it. Env: `SEED_DAYS` (7), `SEED_CONCURRENCY` (12), `BASE_URL`.

Short holds: Playwright `page.route` adds `holdSeconds` to the UI's `POST /api/orders`.

S-02 and S-03 skip the booking screens: the kit holds the seat through the API and stores the order in `sessionStorage` (`e2e-resume`); the app's test-only entry (`web/src/e2eResume.ts`) then opens it on the payment step. Users never set it, so a refresh still starts at search.

## Run

| Command | Runs |
|---|---|
| `./test.sh` / `make check` | All four layers, headless |
| `make e2e` | S-01…S-08, headless, 4 workers |
| `make e2e-headed` | Same, in a visible browser, slowed down, one test at a time |
| `e2e/run.sh [--headed] S-04 S-05` | Chosen tests only |
| `make runner` | Lab page buttons that run them in a visible browser |
| `npm run report` | HTML report with steps, screenshots, Temporal links (from `e2e/`) |

In the visible browser a card at the bottom left shows the test, what it checks, and the current step; it moves above the trace panel when they'd overlap. A cursor glides to each click.

Env: `BASE_URL` (`http://localhost:8080`), `SLOWMO` (0), `DEMO_PAUSE_MS` (800), `PW_CHANNEL=chromium`.

Flakiness: S-07 and the `12345` payments use the real 15% roll. All 3 attempts fail ~0.3% of the time; the tests accept that outcome where it can happen.
