.PHONY: test unit workflow vet temporal worker server web dev up down api e2e e2e-headed demo seed journeys check video rules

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

# E2E layer: Playwright rules + journeys, headless (stack running); plan in e2e/PLAN.md.
e2e:
	cd e2e && npm install --silent && npx playwright test

# E2E layer in a visible browser, slowed down, one test at a time (rules, then journeys).
e2e-headed:
	cd e2e && npm install --silent && npm run demo

demo: e2e-headed

# Books a realistic share of seats on the next 7 days' TLV flights via the API; safe to rerun.
seed:
	cd e2e && npm install --silent && npm run seed

# Headed, slowed-down traveller stories (seed first).
journeys:
	cd e2e && npm install --silent && npm run journeys

# Build the stack and run every test layer (unit, workflow, api, e2e); see test.sh flags.
check:
	./test.sh

# Re-records docs/media/demo.mp4 against the running stack (~70 s).
video:
	node e2e/video/record.mts

# Spec business rules R-01..R-08 in a visible browser; holds shortened to seconds.
rules:
	cd e2e && npm install --silent && npm run rules
