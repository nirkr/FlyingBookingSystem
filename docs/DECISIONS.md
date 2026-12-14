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
| 11 | `FlightWorkflow` keeps its own `holdUntil` (order deadline + 2 min grace) and sweeps expired holds. This replaces the planned `ExtendHold`. | If an order workflow dies, its seats still free up. The grace period covers the longest possible payment, so a separate update isn't needed. |
| 12 | After charging, if confirming the seats fails, the charge is refunded (saga compensation). | No order is left "charged but not booked". |
| 13 | Live updates use SSE. The server sends `expiresAt` and a `version`; React counts down locally. | Data only flows server → client, and `EventSource` reconnects on its own. |
| 14 | Go standard `net/http` (1.22+ routing). No framework. | 8 routes; SSE needs only `http.Flusher`. |
| 15 | 4 services: web (nginx), server, worker, temporal (dev server with `--db-filename`). Docker Compose, no k8s. | Matches the spec's diagram; each service scales separately. |
| 16 | Activities that call the flight retry without an attempt limit. Business errors stay non-retryable. | Giving up on a transient failure could leave the flight applying a seat change the order thinks failed, and the two would no longer agree. |
| 17 | `ConfirmSeats` succeeds if the order's seats are already booked. | Temporal only dedupes UpdateIDs within one run, so a retry after ContinueAsNew must not fail and trigger a wrong refund. |
| 18 | The catalog is a generated 60-day schedule; flight workflows start on first use (`USE_EXISTING`). | Hundreds of flights; starting them all at boot would be wasted work. |
| 19 | Baggage is its own order Update and doesn't restart the hold. The workflow prices the order (`booking.Quote`). | The spec resets the timer on seat changes only; the server, not the browser, owns the total. |
| 20 | The UI is a step wizard; the server keeps the order state, and the browser keeps only the search and the current step. | Refreshing loses the step but not the booking; every step reads the live order over SSE. |
