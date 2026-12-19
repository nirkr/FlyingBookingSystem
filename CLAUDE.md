# CLAUDE.md

Flight seat booking on Temporal: Go REST server, Go worker, React web app. Spec: hold seats for 15 min, pay with a 5-digit code. See `docs/DECISIONS.md` for every design decision; don't reopen them without the user.

## Commands
| Task | Command |
|---|---|
| Unit + workflow tests | `make test` (or `make unit`, `make workflow`) |
| API / e2e tests (stack running) | `make api`, `make e2e` |
| All four layers | `./test.sh` |
| Run everything locally | `make dev` (Temporal dev server, worker, server, Vite) |
| Run with Docker | `docker compose up --build` → http://localhost:8080 |
| Temporal UI | http://localhost:8233 |

## Layout
| Path | Owns |
|---|---|
| `server/internal/booking` | Shared types, names, typed errors, pure seat rules |
| `server/internal/workflows` | `OrderWorkflow`, `FlightWorkflow` |
| `server/internal/activities` | Payment simulation, calls into FlightWorkflow, confirmation |
| `server/internal/api` | HTTP handlers, SSE, Temporal-error → HTTP mapping |
| `server/internal/platform` | Config from env, Temporal client dial |
| `server/internal/seed` | Generated flight schedule and search |
| `server/cmd/server`, `server/cmd/worker` | Entry points |
| `web` | React app, the client (see `web/CLAUDE.md`) |
| `e2e` | API layer `api.sh` (curl) and e2e layer: Playwright browser tests (`PLAN.md`) |

## Temporal rules
- Workflow code: no `time.Now`, `rand`, goroutines, channels, I/O or env reads. Use `workflow.Now`, `workflow.Go`, `workflow.Await` and activities.
- Never range over a map in workflow code when the order matters; use `slices.Sorted(maps.Keys(m))`.
- `FlightWorkflow` update handlers never block. Each one runs as a single step, which is what stops double booking.
- Only clients can send Updates. A workflow reaches another workflow through an activity.
- Validation errors are non-retryable `ApplicationError`s with a type from `server/internal/booking/errors.go`.
- Every workflow change needs a test using the time-skipping `testsuite`.

## Code practices
1. Reuse existing helpers; one SSE helper, one error mapper, one client factory.
2. One job per function, typed structs (no `map[string]any`), early returns.
3. Business rules are pure functions (`server/internal/booking/seats.go`); use `slices` / `maps`.
4. Wrap errors with `%w`, check them with `errors.As`, and handle them only in the layer that can act on them. Never discard an error.
5. Pass `context` everywhere; no fire-and-forget goroutines.
6. Doc comments are 1 line; comments only for a non-obvious why. No comment paragraphs.
7. Table-driven tests; add cases to existing tables instead of new tests.

Before each commit, run `make vet test`, and use the `temporal-reviewer` agent on changed workflow code.
