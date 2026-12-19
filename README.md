# Flight Booking System (Go + Temporal)

Seat booking for flights. Users hold seats for 15 minutes (each seat change restarts the timer) and pay with a 5-digit code. Validation fails 15% of the time and is retried up to 3 times within a 10 s budget. The page shows seat map, countdown and order status live.

| Doc | What |
|---|---|
| [docs/design.html](docs/design.html) | Design document |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Every design decision and why |
| [docs/media/demo.mp4](docs/media/demo.mp4) | 53 s demo: search, live seat map, declined payment with retries in the trace, then a booking (`make video` re-records it) |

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

## Quick start

Prerequisites: Docker (Docker Desktop, OrbStack or colima).

```bash
docker compose up --build
```

Open http://localhost:8080. Stop with `docker compose down`.

### Ports

| Port | Service | Exposed to host |
|---|---|---|
| 8080 | `web`: app + `/api` proxy (nginx) | yes |
| 8233 | `temporal`: Temporal UI (workflow histories) | yes |
| 7233 | `temporal`: Temporal gRPC frontend | yes |
| 8081 | `server`: Go REST + SSE, reached only through nginx | no (compose network) |

### Settings

Copy `.env.example` to `.env`, or set inline: `HOLD_DURATION=30s docker compose up --build`.

| Var | Default | Use |
|---|---|---|
| `HOLD_DURATION` | `15m` | Seat hold length; `30s` to watch expiry |
| `PAYMENT_FAILURE_RATE` | `0.15` | `1` forces the 3-retry failure path |
| `PAYMENT_LATENCY` | `1s` | Simulated gateway time per attempt |

Sandbox codes: `00000` always declines, `99999` never answers (times out).

### Without Docker

Requires Go 1.27+, Node 22+, Temporal CLI. `make dev` starts Temporal, worker, server and Vite on http://localhost:5173.

## Tests

Four layers. Unit and workflow need only Go; api and e2e need the stack running.

| Layer | Command | Proves |
|---|---|---|
| Unit | `make unit` | Seat rules, payment code check, idempotent charge, search, HTTP helpers |
| Workflow | `make workflow` | `OrderWorkflow` / `FlightWorkflow` on Temporal's time-skipping test env: 15-min expiry and reset, timer frozen while paying, 3 attempts, double pay, cancel; replay of recorded histories (no breaking changes) |
| API | `make api` (`e2e/api.sh`) | One booking and one cancel through nginx, server and Temporal; SSE |
| E2E | `make e2e` · visible browser: `make e2e-headed` | Playwright on the live stack: spec rules R-01…R-07 (holds shortened to seconds) and journeys J1…J5 (happy path with live status, live race, start over, double pay + reload, worker outage) |

`make test` runs unit + workflow. Lab: http://localhost:8080/#lab runs each scenario live, linked to its Temporal history. Plan and coverage: [e2e/PLAN.md](e2e/PLAN.md).

### Run everything

```bash
./test.sh            # or: make check
```

Checks Docker, runs `docker compose up -d --build`, waits for the API, then runs go vet and the unit, workflow, api and e2e layers (e2e headless). Prints PASS/FAIL and time per stage; exits non-zero on failure. About 1.5 min on a warm build.

| Flag | Effect |
|---|---|
| `--no-build` | Skip the image rebuild |
| `--headed` | Show the browser during e2e tests |

Needs Go 1.27+, Node 22+, `jq` and Google Chrome on the host. Playwright report: `cd e2e && npm run report`.

### E2E tests only

```bash
docker compose up -d --build   # start the stack (skip if already up)
make e2e                       # all e2e tests, headless
make e2e-headed                # same, in a visible browser, slowed down
make e2e-rules                 # spec rules R-01…R-07 only   (add -headed to watch)
make e2e-journeys              # journeys J1…J5 only         (add -headed to watch)
```

In the visible browser a card at the bottom left shows the test, what it checks and the current action. J5 stops the worker container, so it always runs last, on its own. Needs Node 22+ and Google Chrome.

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
| POST | `/api/orders/{id}/pay` `{"code":"12345"}` | `202` started; `400` bad code; `409` wrong state |
| POST | `/api/orders/{id}/cancel` | `200` `CANCELLED`, seats released; `409` paying or final; `404` unknown |

## Repository layout

| Path | Contents | Compose service |
|---|---|---|
| `server/` | Go module: `cmd/server` (REST + SSE), `cmd/worker` (workflows + activities), `internal/{booking,workflows,activities,api,platform,seed}` | `server`, `worker` |
| `web/` | React + Vite client; `nginx.conf` serves it and proxies `/api` | `web` |
| `e2e/` | API layer (`api.sh`); e2e layer: Playwright rules and journeys ([PLAN.md](e2e/PLAN.md)) | |
| `docs/` | Design document, decisions, demo video | |
| `docker-compose.yml` | The four services: `temporal`, `worker`, `server`, `web` | |
| `test.sh` | Build + all four test layers | |

## Production notes

- Temporal Cloud or a self-hosted cluster (Postgres/Cassandra) instead of the dev server.
- `server`, `worker`, `web` are stateless; scale workers on task-queue backlog.
- `workflow.GetVersion` for logic changes while orders are in flight; replay tests guard this.
- One `FlightWorkflow` handles ~tens of seat updates/s; a flash sale would need a DB-backed seat store (replaces only `FlightWorkflow`).
- Real payment gateway: idempotency key per order, refunds for post-charge failures.
