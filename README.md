# Flight Booking System (Go + Temporal)

Users pick seats on a flight, which holds them for 15 minutes; every seat change restarts the timer. They then pay with a 5-digit code. Validation fails at random 15% of the time and is retried automatically up to 3 times, within 10 seconds in total. The page shows the seat map, the countdown and the order status live.

## Quick start

Requires Docker (Docker Desktop, OrbStack or colima).

```bash
docker compose up --build
```

| Open | What |
|---|---|
| http://localhost:8080 | The booking app |
| http://localhost:8233 | Temporal UI: every order's and flight's workflow history |

`make e2e` runs the end-to-end checks against the running stack: a 20-way race for one seat, rejected inputs, live SSE updates and a full payment.

### Without Docker

Requires Go 1.27+, Node 22+ and the Temporal CLI (`brew install go node temporal`).

```bash
make dev        # Temporal dev server + worker + server + Vite on http://localhost:5173
make test       # Go unit and workflow tests (time-skipping, no server needed)
```

### Settings

| Env var | Default | Use |
|---|---|---|
| `HOLD_DURATION` | `15m` | Set to `30s` to watch a hold expire |
| `PAYMENT_FAILURE_RATE` | `0.15` | Set to `1` to see the 3-retry failure path |
| `PAYMENT_LATENCY` | `1s` | Simulated gateway time for each attempt |
| `TEMPORAL_HOSTPORT` | `localhost:7233` | Temporal frontend |

Example: `HOLD_DURATION=30s PAYMENT_FAILURE_RATE=1 docker compose up --build`, or copy `.env.example` to `.env`.

## Demo script

The UI is a 5-step flow: **Search → Flights → Seats → Review → Payment**.

1. Search a route and a departure date range with a passenger count. Sort the results by cheapest, fastest or earliest, then select a flight.
2. Pick one seat per passenger and continue. The seats are held and the countdown starts in the trip summary.
3. Go back to Seats from the stepper and change them. The countdown restarts at 15:00.
4. Open a second tab on the same flight. The first tab's seats show as taken, live.
5. Pay with any 5 digits. The hold pauses while paying, then the confirmation code shows.
6. Crash recovery: run `docker compose stop worker`, pay, then `docker compose start worker`. The order carries on from where it stopped.

### Lab

Open http://localhost:8080/#lab (or **Lab** in the top bar). Each card runs one scenario against the live stack and checks the result: happy path, 10-way seat race, change to a taken seat, bad input, double pay, declined payment, gateway timeout, hold expiry and timer reset. Each order links to its history in the Temporal UI.

Sandbox payment codes, like a payment provider's test cards: `00000` declines every attempt, `99999` never answers (each attempt times out).

### Live browser tests

`make e2e-ui` runs Playwright against the running stack in headless Chrome; `make demo` runs the same cases in visible windows, slowed down, with two travellers side by side for the seat race and an on-page banner naming each step. `make seed` books a realistic share of seats on the next week's flights through the API, and `make journeys` plays six traveller stories (family of three, seat swap, window-seat race, declined card, walked-away hold, start over) in a visible browser. The cases, journeys and expected results are in [e2e/PLAN.md](e2e/PLAN.md); `cd e2e && npm run report` opens the HTML report.

## Architecture

```mermaid
flowchart LR
  U[Browser<br/>React] -- REST + SSE --> W[web<br/>nginx]
  W -- /api --> S[server<br/>Go net/http]
  S -- start / query / update --> T[temporal<br/>dev server]
  K[worker<br/>Go] -- polls tasks --> T
  K --- O[OrderWorkflow<br/>one per order]
  K --- F[FlightWorkflow<br/>one per flight]
  O -- activities send Updates --> F
```

| Service | Role | Scaling |
|---|---|---|
| `web` | Serves the React build; proxies `/api` with buffering off for SSE | Stateless; scale freely or use a CDN |
| `server` | Turns HTTP into Temporal starts, queries and updates; streams SSE | Stateless; scale on open SSE connections |
| `worker` | Runs all business logic: both workflows and the activities | Stateless; scale on task-queue backlog (KEDA), not CPU |
| `temporal` | Stores workflow history, fires timers, holds task queues | Dev server is one instance; in production use Temporal Cloud or a cluster |

Try it: `docker compose up -d --scale worker=3 --scale server=2`.

## Design

### Workflows

| Workflow | ID | Owns |
|---|---|---|
| `OrderWorkflow` | `order-<uuid>` | The order: states, hold timer, payment, confirmation or release. This is the one workflow covering the whole order that the spec requires. |
| `FlightWorkflow` | `flight-<id>` | The flight's seat map, as a long-running entity workflow. Seat inventory lives in Temporal; there is no database. |

Order states: `CREATED → SEATS_HELD → PAYING → CONFIRMED | PAYMENT_FAILED | EXPIRED`

| Interaction | Temporal feature |
|---|---|
| Read order or seat map | Query (`GetStatus`, `GetSeatMap`) |
| Change seats, pay, cancel | Update with a validator: bad input is rejected before it reaches history |
| Hold timer | `AwaitWithTimeout`, restarted on every seat change |
| Payment budget | Activity `RetryPolicy`: 3 attempts, 3s each, 10s `ScheduleToClose` in total |
| Order → flight | Activities that send Updates to `FlightWorkflow`, with a stable `UpdateID` so retries are deduplicated |
| Long-running flight history | `ContinueAsNew`, carrying the seat map over |

### Why two users can't get the same seat

Every seat change is an Update to that flight's single `FlightWorkflow`. Its handlers never block, and Temporal runs one at a time, so checking and claiming a seat happen as one step. In a race the first request wins and the rest get `409 seats already taken`. A seat change is one atomic `ReplaceHold`: if any new seat is taken, the user keeps their previous seats.

This is the spec's "Temporal Entity Workflow" option, and also its "in-memory state with persistence" option. The seat map is an in-memory Go map, and Temporal's event history makes it durable: the history acts as a write-ahead log, `ContinueAsNew` as a snapshot, and a worker crash recovers by replaying the history. A traditional database alternative (Postgres with a conditional `UPDATE … WHERE status='AVAILABLE'` in a transaction) would scale further per flight. It would replace only `FlightWorkflow`.

### Failure handling

| Case | Result |
|---|---|
| Hold timer runs out | `EXPIRED`; seats released |
| 3 payment attempts fail (or 10s pass) | `PAYMENT_FAILED`; seats released |
| Hold ran out before payment pinned it | `EXPIRED`; nothing charged |
| Seats can't be booked after the charge | Can't happen unless an operator removes a pinned hold; logged for a manual refund |
| Order workflow dies without releasing | `FlightWorkflow` frees the hold itself at the deadline + 2 min grace (pinned holds wait for the order) |
| User cancels (Start over) before paying | `CANCELLED`; seats released at once |
| Pay or seat change after the order ended | `409` or `410` with the reason |

## Assumptions

- Payment retries are made by the system; the user enters the code once.
- The "10-second timeout" is the total payment budget across all attempts.
- The hold timer pauses while payment runs, since payment takes at most about 10s.
- A code that isn't 5 digits is rejected immediately and doesn't use up an attempt.
- The order's 15-minute timer starts when the order is created, so an order that never picks seats also ends.
- Flights come from a generated schedule: 12 daily routes for the next 60 days, times in UTC. There are no user accounts or auth.
- Search is one-way over a departure date range. The total is the flight fare per held seat.
- A flight's workflow starts the first time someone opens its seats or orders on it.

## Tests

| Layer | Command | Proves |
|---|---|---|
| Seat rules (pure functions) | `cd server && go test ./internal/booking` | Conflicts, expiry, pinned holds; input maps never change |
| Workflows (time-skipping) | `cd server && go test ./internal/workflows` | 15-min expiry and reset, frozen timer while paying, 3 attempts, double pay, lost hold charges nothing |
| Replay | `cd server && go test ./internal/workflows -run Replay` | Real histories from the stack still replay, so a change can't break running workflows |
| Lab | http://localhost:8080/#lab | Every scenario above, live, with links to each workflow's history |
| End to end | `make e2e` (stack running) | 20-way race for one seat has one winner, HTTP codes, SSE, flight and order agree |
| Live browser | `make e2e-ui` / `make demo` | Every user-facing case in [e2e/PLAN.md](e2e/PLAN.md), driven through the UI |

## API

| Method | Path | Result |
|---|---|---|
| GET | `/api/airports` | Airports |
| GET | `/api/flights?from=TLV&to=LHR&dateFrom=2027-01-10&dateTo=2027-01-12` | Matching flights, `400` on a bad date |
| GET | `/api/flights/{id}/seats` | Seat map |
| GET | `/api/flights/{id}/seats/events` | SSE: seat map on every change |
| POST | `/api/orders` `{"flightId", "holdSeconds"?}` | `201 {"orderId"}`; `holdSeconds` shortens the hold (Lab), 5 s to the configured maximum |
| GET | `/api/orders/{id}` | Order state |
| GET | `/api/orders/{id}/events` | SSE: order state on every change; closes when the order is final |
| GET | `/api/orders/{id}/trace` | SSE: the order's workflow history in plain words, with each payment attempt seen live (admin trace panel; turn it on in the Lab) |
| PUT | `/api/orders/{id}/seats` `{"seats":["12A"]}` | `200`, `409` taken (with `taken` list), `400` unknown seat, `410` expired |
| POST | `/api/orders/{id}/pay` `{"code":"12345"}` | `202` payment started, `400` bad code, `409` wrong state |
| POST | `/api/orders/{id}/cancel` | `200` order state, `CANCELLED` with seats already released; `409` paying or final, `404` unknown |

## Repository layout

The server (`server/`) and the client (`web/`) are separate, self-contained builds; Docker Compose wires them together.

| Path | Side | Contents | Runs as (compose service) |
|---|---|---|---|
| `server/` | Server | Go module: `cmd/server` (REST + SSE), `cmd/worker` (Temporal workflows and activities), `internal/…` | `server`, `worker` |
| `server/internal/booking` | Server | Shared types, typed errors, pure seat rules | |
| `server/internal/workflows` | Server | `OrderWorkflow`, `FlightWorkflow`, their tests and replay histories | |
| `server/internal/activities` | Server | Payment simulation, flight updates, confirmation | |
| `server/internal/api` | Server | HTTP handlers, SSE, error mapping | |
| `web/` | Client | React + Vite app, nginx config that serves it and proxies `/api` | `web` |
| `e2e/` | Both | `api.sh` (curl checks) and Playwright browser tests ([PLAN.md](e2e/PLAN.md)) | |
| `docker-compose.yml`, `.env.example` | Deploy | The four services and their settings | `temporal` too |
| `docs/` | | `DECISIONS.md` (every design decision) and `system-map.html` (the explainer) | |
| `CLAUDE.md`, `.claude/` | | Project rules and helpers for working on the code with Claude Code | |

## Production notes

- Temporal Cloud, or a self-hosted cluster on Postgres or Cassandra, instead of the dev server.
- Use `workflow.GetVersion` when workflow logic changes while orders are running.
- Seat changes on a single flight are limited to about tens of updates per second. That's plenty for booking, but a flash sale would call for the database variant above.
