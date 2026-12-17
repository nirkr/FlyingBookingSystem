# E2E plan: live browser tests

Each row is one Playwright test; its title starts with the ID. Every test picks a random future flight and random free seats, so reruns don't collide.

| ID | Case | What the browser shows | Expected result | Spec |
|---|---|---|---|---|
| E2E-01 | Happy path | Search → Select flight → pick 2 seats → Review (countdown ~15:00) → Pay `12345` | "You're booked!" with a confirmation code; both seats `BOOKED` | `tests/01-happy-path.spec.ts` |
| E2E-02 | Seat race | Alice (left) and Bob (right) pick the same seat and press Continue at the same instant | One reaches Review; the other sees "just taken" / "already taken", the seat locked, then holds another seat | `tests/02-seat-race.spec.ts` |
| E2E-03 | Seat change resets the timer | 20 s hold injected; at ~0:10 go back to Seats and change seat | Countdown back to ~0:20; still held past the first deadline; `EXPIRED` only at the new one | `tests/03-timer-reset.spec.ts` |
| E2E-04 | Hold expires | Alice holds a seat (20 s hold); Bob watches the same seat map | Bob sees it on hold; Alice gets "Your hold expired"; seat frees live on Bob's map and Bob takes it | `tests/04-hold-expiry.spec.ts` |
| E2E-05 | Declined payment | Pay with `00000` | "Payment failed" mentioning 3 attempts; seat `AVAILABLE` again | `tests/05-payment-declined.spec.ts` |
| E2E-06 | Gateway timeout | Pay with `99999`; "Processing payment", hold paused | "Payment failed" within the 10 s budget (7–15 s wall clock) | `tests/06-gateway-timeout.spec.ts` |
| E2E-07 | Invalid code | Type `1234`, then `12a45` | Pay stays disabled, letters stripped; API returns 400 and order stays `SEATS_HELD`; `12345` then confirms | `tests/07-invalid-code.spec.ts` |
| E2E-08 | Double pay / refresh | Double-click Pay; a second Pay from another client; reload and reopen the flight | Exactly one `202`, second gets `409`; stepper locked; after reload the seat shows booked, order `CONFIRMED` | `tests/08-double-pay.spec.ts` |
| E2E-09 | Worker outage (opt-in) | `docker compose stop worker`, Pay, wait 5 s, `docker compose start worker` | Order resumes and confirms | `tests/09-worker-outage.spec.ts` |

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
| `npm test` (or `make e2e-ui`) | Cases and journeys, headless, 4 workers |
| `npm run demo` (or `make demo`) | Cases, headed Chrome, slowMo 400 ms, one test at a time (~3.5 min), on-page banner `E2E-0X · traveller · step` |
| `npm run journeys` (or `make journeys`) | Journeys, headed, slowMo, one at a time, banner `J1 · traveller · step` |
| `npm run demo -- -g E2E-02` | One case only |
| `npm run outage` | E2E-09; stops the shared worker, so run it alone |
| `npm run report` | HTML report with steps, screenshots and Temporal links |

Env: `BASE_URL` (default `http://localhost:8080`), `DEMO_SCREEN` (default `1512x982`, for window placement), `SLOWMO` (default 400), `DEMO_PAUSE_MS` (default 800, pause per banner step), `PW_CHANNEL=chromium` to use Playwright's Chromium after `npx playwright install chromium`.

Note: E2E-01/07/08 use the real 15% random decline; all 3 attempts fail about 0.3% of the time.
