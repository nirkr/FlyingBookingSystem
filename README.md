# Flight Booking System (Go + Temporal)

Seat booking for flights. Users hold seats for 15 minutes (each seat change restarts the timer) and pay with a 5-digit code. Validation fails 15% of the time and is retried up to 3 times within a 10 s budget. The page shows seat map, countdown and order status live.

## For the reviewer

| Step | Command | Then |
|---|---|---|
| 1. Run the app | `docker compose up --build` | Open http://localhost:8080 and book a flight |
| 2. Run all tests | `./test.sh` | PASS/FAIL per layer, ~1.5 min warm |
| 3. Read the design | Open http://localhost:8080/design.html (or open [docs/design.html](docs/design.html) from the clone in a browser) | Decisions, architecture, timers, tests |

Also: [docs/DECISIONS.md](docs/DECISIONS.md) (every decision and why).

| To | You need |
|---|---|
| Run the app | Docker (Docker Desktop, OrbStack or colima) |
| Run the tests | Docker, Go 1.27+, Node 22+, `jq`, Google Chrome |

## 1. Run the app

```bash
docker compose up --build      # stop: docker compose down
```

| URL | What |
|---|---|
| http://localhost:8080 | The app (nginx serves it and proxies `/api` to the Go server) |
| http://localhost:8080/#lab | Lab: live scenarios, and buttons that run the browser tests |
| http://localhost:8233 | Temporal UI: every order's workflow history |

Things to try:
- Book seats, watch the 15:00 countdown, change a seat: it restarts.
- Open the same flight in a second window: seats turn held/booked live.
- Pay with `00000` (always declines: 3 attempts, then failed) or `99999` (never answers: gives up at 10 s).

Settings (copy `.env.example` to `.env`, or inline: `HOLD_DURATION=30s docker compose up --build`):

| Var | Default | Use |
|---|---|---|
| `HOLD_DURATION` | `15m` | `30s` to watch a hold expire |
| `PAYMENT_FAILURE_RATE` | `0.15` | `1` makes every attempt fail |
| `PAYMENT_LATENCY` | `1s` | Simulated gateway time per attempt |

Without Docker: `make dev` starts Temporal, worker, server and Vite on http://localhost:5173 (needs Go 1.27+, Node 22+, Temporal CLI).

## 2. Run the tests

```bash
./test.sh                # builds the stack and runs all four layers
./test.sh --no-build     # stack already built
./test.sh --headed       # watch the e2e tests in a visible browser
```

It checks Docker, runs `docker compose up -d --build`, waits for the API, then runs each layer and prints PASS/FAIL with time per stage. Exits non-zero on any failure.

| Layer | Command | Needs | Proves |
|---|---|---|---|
| Unit | `make unit` | Go | Seat rules, payment code check, idempotent charge, search, HTTP helpers |
| Workflow | `make workflow` | Go | Both workflows on Temporal's time-skipping test env: 15-min expiry and reset, timer frozen while paying, 3 attempts, double pay, cancel; replay of recorded histories |
| API | `make api` | Stack up | One booking and one cancel through nginx, server and Temporal; SSE |
| E2E | `make e2e` | Stack up | Playwright on the live stack: S-01…S-08, one test per spec requirement (below) |

E2E tests, one per spec requirement: browser tests first, API-only tests last. Holds are shortened to seconds; browser tests open the admin trace panel, so every payment attempt and timer is on screen. S-02 and S-03 hold the seat through the API and open straight on the payment step.

| ID | Spec requirement | Shows |
|---|---|---|
| S-01 | Order, success, live status | Family of 3 books seats together; countdown ticks, Processing payment, booked over SSE with no reload; a paid order can't be paid or cancelled again |
| S-02 | 3 retries | Code `00000`: attempts 1, 2, 3 declined in the trace, then PAYMENT_FAILED, seat freed |
| S-03 | 10 s timeout | Code `99999`, with a stopwatch on screen: each attempt cut at 3 s, gives up at 10 s; no expiry, seat change or cancel mid-payment |
| S-04 | 15-min hold, refresh, auto-release | Alice changes seat halfway: the timer restarts, still held past the first deadline; then EXPIRED, and Bob sees the seat free live and takes it |
| S-05 | Seat inventory | Bob picks a seat, Alice holds it first; Bob is told live it was just taken; Alice starts over, the seat frees live, Bob holds it |
| S-06 | 5-digit code (API) | 9 bad codes get 400 and never reach the gateway; `12345` goes through |
| S-07 | 15% failure rate (API) | 10 payments; prints the observed decline rate (expect ~1–2 declines) |
| S-08 | Seat inventory under contention (API) | 50 parallel orders on one seat → one wins; overlapping seat pairs → all or nothing |

With the stack up (`docker compose up -d`):

```bash
make test                # unit + workflow, no stack needed
make e2e                 # all e2e tests, headless
make e2e-headed          # same, in a visible browser, slowed down
e2e/run.sh --headed S-05 # one test (or several IDs)
```

In the visible browser a card at the bottom left shows the test, what it checks and the current step; it moves above the trace panel when they'd overlap. To start tests from the Lab page instead, run `make runner` and use its Browser tests card. Report: `cd e2e && npm run report`. Plan: [e2e/PLAN.md](e2e/PLAN.md).

## Scope

| Spec requirement | Where |
|---|---|
| One workflow for the whole order | `OrderWorkflow` in `server/internal/workflows/order.go` |
| Seat inventory, no double booking | `FlightWorkflow` (entity workflow, one per flight) in `server/internal/workflows/flight.go`; rules in `server/internal/booking/seats.go` |
| 15-min hold, auto-release | `OrderWorkflow` timer; `FlightWorkflow` sweeps orphaned holds |
| Timer refresh on seat change | `PUT /api/orders/{id}/seats` → `UpdateSeats` Update restarts the timer |
| 5-digit code, 10 s timeout, 3 retries, 15% failure | `server/internal/activities/payment.go` + activity `RetryPolicy` in `order.go` |
| Order status, failure handling, confirmation | Order states `CREATED → SEATS_HELD → PAYING → CONFIRMED \| PAYMENT_FAILED \| EXPIRED \| CANCELLED` |
| Real-time updates | SSE in `server/internal/api/sse.go`; React in `web/` |
| Go REST server | `server/cmd/server`, handlers in `server/internal/api` |
| Go Temporal workers | `server/cmd/worker`, activities in `server/internal/activities` |
| Web app | `web/` (React + Vite, served by nginx) |

## API

| Method | Path | Result |
|---|---|---|
| GET | `/api/airports` | Airports |
| GET | `/api/flights?from=TLV&to=LHR&dateFrom=2027-01-10&dateTo=2027-01-12` | Matching flights; `400` on a bad date |
| GET | `/api/flights/{id}/seats` | Seat map |
| GET | `/api/flights/{id}/seats/events` | SSE: seat map on every change |
| POST | `/api/orders` `{"flightId", "holdSeconds"?}` | `201 {"orderId"}`; `holdSeconds` shortens the hold (Lab, tests) |
| GET | `/api/orders/{id}` | Order state |
| GET | `/api/orders/{id}/events` | SSE: order state on every change; closes when final |
| GET | `/api/orders/{id}/trace` | SSE: the order's workflow history in plain words (admin trace) |
| PUT | `/api/orders/{id}/seats` `{"seats":["12A"]}` | `200`; `409` taken (with `taken` list); `400` unknown seat; `410` expired |
| POST | `/api/orders/{id}/pay` `{"code":"12345"}` | `202` started; `400` bad code; `409` wrong state; `410` expired |
| POST | `/api/orders/{id}/cancel` | `200` `CANCELLED`, seats released; `409` paying or final; `404` unknown |

## Repository layout

| Path | Contents | Compose service |
|---|---|---|
| `server/` | Go module: `cmd/server` (REST + SSE), `cmd/worker` (workflows + activities), `internal/{booking,workflows,activities,api,platform,seed}` | `server`, `worker` |
| `web/` | React + Vite client; `nginx.conf` serves it and proxies `/api` | `web` |
| `e2e/` | API layer (`api.sh`); e2e layer: Playwright tests S-01…S-08 in `e2e/spec` ([PLAN.md](e2e/PLAN.md)) | |
| `docs/` | Design document, decisions | |
| `docker-compose.yml` | The four services: `temporal`, `worker`, `server`, `web` | |
| `test.sh` | Build + all four test layers | |

## Production notes

- Temporal Cloud or a self-hosted cluster (Postgres/Cassandra) instead of the dev server.
- `server`, `worker`, `web` are stateless; scale workers on task-queue backlog.
- `workflow.GetVersion` for logic changes while orders are in flight; replay tests guard this.
- One `FlightWorkflow` handles ~tens of seat updates/s; a flash sale would need a DB-backed seat store (replaces only `FlightWorkflow`).
- Real payment gateway: idempotency key per order, refunds for post-charge failures.
