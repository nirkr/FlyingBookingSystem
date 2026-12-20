# Design decisions

Each entry: the decision and why. Newest last.

| # | Decision | Why |
|---|---|---|
| 1 | Seat inventory lives in Temporal: one `FlightWorkflow` per flight owns the seat map. No database. | The spec lists seat inventory under "Business Rules Implemented by Temporal". It also covers the spec's "in-memory state with persistence" option: the map is in memory, and the event history makes it durable. |
| 2 | One `OrderWorkflow` per order owns the order: states, hold timer, payment, confirmation. There's no separate seat-reservation workflow. | The spec requires one workflow covering the whole order. The "Seat Reservation Workflow" in the spec is the `SEATS_HELD` stage. |
| 3 | Order states: `CREATED → SEATS_HELD → PAYING → CONFIRMED \| PAYMENT_FAILED \| EXPIRED`. | Every outcome in the spec has one final state. |
| 4 | Every change to the seat map is a non-blocking Update handler. | Temporal runs one handler at a time per workflow, so a check and a claim can't be interleaved. If two users race for a seat, exactly one wins. |
| 5 | Seat changes use one atomic `ReplaceHold`, not release-then-reserve. | If a new seat is taken, the user keeps their old hold. |
| 6 | `OrderWorkflow` reaches `FlightWorkflow` through activities that send Updates. | Workflows can't send Updates to each other directly. |
| 7 | Payment retries are automatic, using an activity RetryPolicy: ScheduleToClose 10s total, StartToClose 3s, 3 attempts, 500ms interval. | The spec's "10 sec timeout" is read as the total budget, and "3 retry attempts" as retries the system makes, not code re-entry. |
| 8 | A code that isn't 5 digits is rejected by the `Pay` validator (400) and doesn't count as an attempt. | Bad input isn't a payment failure. |
| 9 | The hold timer freezes when payment starts. After 3 failed attempts the order ends in `PAYMENT_FAILED` and the seats are released. | Payment takes at most about 10s; letting the timer run out mid-payment would be confusing. |
| 10 | The 15-minute timer starts when the order is created and resets on every seat change. | An order that never picks seats still times out, so nothing is left running. |
| 11 | `FlightWorkflow` keeps its own `holdUntil` (order deadline + 2 min grace) and sweeps expired holds. This replaces the planned `ExtendHold`. | If an order workflow dies, its seats still free up. The grace covers the moment until payment pins the hold (decision 12). |
| 12 | Payment first pins the hold (no deadline), then validates, charges and books. No refund step. | The charge is the last risky step, so nothing needs undoing; seats are never BOOKED before payment succeeds. |
| 13 | Live updates use SSE. The server sends `expiresAt` and a `version`; React counts down locally. | Data only flows server → client, and `EventSource` reconnects on its own. |
| 14 | Go standard `net/http` (1.22+ routing). No framework. | 8 routes; SSE needs only `http.Flusher`. |
| 15 | 4 services: web (nginx), server, worker, temporal (dev server with `--db-filename`). Docker Compose, no k8s. | Matches the spec's diagram; each service scales separately. |
| 16 | Activities that call the flight retry without an attempt limit. Business errors stay non-retryable. | Giving up on a transient failure could leave the flight applying a seat change the order thinks failed, and the two would no longer agree. |
| 17 | `ConfirmSeats` succeeds if the order's seats are already booked. | Temporal only dedupes UpdateIDs within one run, so a retry after ContinueAsNew must not fail a paid order. |
| 18 | The catalog is a generated 60-day schedule; flight workflows start on first use (`USE_EXISTING`). | Hundreds of flights; starting them all at boot would be wasted work. |
| 19 | No baggage step; the order total is fare × held seats, computed in the workflow. | Baggage isn't in the spec; the server, not the browser, owns the total. |
| 20 | The UI is a step wizard; the server keeps the order state, and the browser keeps only the search and the current step. | Refreshing loses the step but not the booking; every step reads the live order over SSE. |
| 21 | Real histories from the stack are kept in `server/internal/workflows/testdata` and replayed in tests. | A code change that would break running workflows fails `make test`, not production. |
| 22 | A Lab page in the app runs scenarios against the live stack; sandbox codes `00000`/`99999` force a decline or a hang; orders may ask for a shorter hold. | Every failure path can be shown live in seconds, without changing env vars or waiting 15 minutes. |
| 23 | Start over sends a `Cancel` Update: `CANCELLED`, seats released before it returns. Allowed only before payment. | Otherwise an abandoned order keeps its seats held for 15 minutes for nobody. |
| 24 | Pay is accepted once per order: the `Pay` validator requires `SEATS_HELD`, so a second Pay (double click, second tab) gets 409 and writes nothing. `ChargeUser` is keyed by the order ID, so a retried charge returns the same charge. | A UI-only guard (disabled button) can't stop a second tab or a retry; the workflow is the one place that sees every Pay. |
