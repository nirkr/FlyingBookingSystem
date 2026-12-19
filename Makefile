.PHONY: test unit workflow vet temporal worker server web dev up down api e2e e2e-headed e2e-rules e2e-rules-headed e2e-journeys e2e-journeys-headed demo seed journeys check video rules runner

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

# E2E layer (stack running): Playwright rules + journeys, J5 last; plan in e2e/PLAN.md.
e2e:
	e2e/run.sh all

# Same, in a visible browser, slowed down, one test at a time.
e2e-headed:
	e2e/run.sh all --headed

# One group only: spec rules R-01..R-07, or journeys J1..J5.
e2e-rules:
	e2e/run.sh rules

e2e-rules-headed:
	e2e/run.sh rules --headed

e2e-journeys:
	e2e/run.sh journeys

e2e-journeys-headed:
	e2e/run.sh journeys --headed

# Old names.
demo: e2e-headed
rules: e2e-rules-headed
journeys: e2e-journeys-headed

# Books a realistic share of seats on the next 7 days' TLV flights via the API; safe to rerun.
seed:
	cd e2e && npm install --silent && npm run seed


# Build the stack and run every test layer (unit, workflow, api, e2e); see test.sh flags.
check:
	./test.sh

# Re-records docs/media/demo.mp4 against the running stack (~70 s).
video:
	node e2e/video/record.mts


# Local runner for the Lab's "Browser tests" card: headed Playwright on this machine (127.0.0.1:9323).
runner:
	cd e2e && npm install --silent && node runner.mts
