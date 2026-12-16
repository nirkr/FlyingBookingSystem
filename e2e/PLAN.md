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

Short holds are injected with Playwright `page.route`, which adds `holdSeconds` to the UI's `POST /api/orders`; the app is unchanged. Each test links its orders' Temporal histories in the HTML report.

## Run

| Command | Mode |
|---|---|
| `npm test` (or `make e2e-ui`) | Headless, 4 workers, ~35 s |
| `npm run demo` (or `make demo`) | Headed Chrome, slowMo 400 ms, one test at a time (~3.5 min), on-page banner `E2E-0X · traveller · step` |
| `npm run demo -- -g E2E-02` | One case only |
| `npm run outage` | E2E-09; stops the shared worker, so run it alone |
| `npm run report` | HTML report with steps, screenshots and Temporal links |

Env: `BASE_URL` (default `http://localhost:8080`), `DEMO_SCREEN` (default `1512x982`, for window placement), `SLOWMO` (default 400), `DEMO_PAUSE_MS` (default 800, pause per banner step), `PW_CHANNEL=chromium` to use Playwright's Chromium after `npx playwright install chromium`.

Note: E2E-01/07/08 use the real 15% random decline; all 3 attempts fail about 0.3% of the time.
