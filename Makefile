.PHONY: test unit workflow vet temporal worker server web dev up down api e2e e2e-headed demo seed check runner

# Unit + workflow layers.
test:
	cd server && go test ./...

unit:
	cd server && go test $$(go list ./... | grep -v /internal/workflows)

# Workflows on Temporal's time-skipping test env, plus replay of recorded histories.
workflow:
	cd server && go test ./internal/workflows/...

vet:
	cd server && go vet ./...

temporal:
	temporal server start-dev --db-filename temporal.db

worker:
	cd server && go run ./cmd/worker

server:
	cd server && go run ./cmd/server

web:
	cd web && npm install && npm run dev

# Runs Temporal, worker, server and Vite together; Ctrl-C stops all of them.
dev:
	@trap 'kill 0' EXIT INT TERM; \
	temporal server start-dev --db-filename temporal.db --log-level error & \
	sleep 5; \
	(cd server && go run ./cmd/worker) & \
	(cd server && go run ./cmd/server) & \
	(cd web && npm install --silent && npm run dev); \
	wait

up:
	docker compose up --build

down:
	docker compose down

# API layer: curl checks through nginx, server and Temporal (stack running).
api:
	e2e/api.sh

# E2E layer (stack running): S-01…S-08, one test per spec requirement; plan in e2e/PLAN.md.
e2e:
	e2e/run.sh

# Same, in a visible browser, slowed down, one test at a time.
e2e-headed:
	e2e/run.sh --headed

demo: e2e-headed

# Books a realistic share of seats on the next 7 days' TLV flights via the API; safe to rerun.
seed:
	cd e2e && npm install --silent && npm run seed


# Build the stack and run every test layer (unit, workflow, api, e2e); see test.sh flags.
check:
	./test.sh


# Local runner for the Lab's "Browser tests" card: headed Playwright on this machine (127.0.0.1:9323).
runner:
	cd e2e && npm install --silent && node runner.mts
