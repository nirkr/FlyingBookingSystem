.PHONY: test vet temporal worker server web dev up down e2e e2e-ui demo seed journeys check video rules

test:
	cd server && go test ./...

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

e2e:
	e2e/api.sh

# Live browser tests (Playwright, installed Chrome); plan in e2e/PLAN.md.
e2e-ui:
	cd e2e && npm install --silent && npx playwright test

# Headed, slowed-down run of every browser test (rules, then journeys).
demo:
	cd e2e && npm install --silent && npm run demo

# Books a realistic share of seats on the next 7 days' TLV flights via the API; safe to rerun.
seed:
	cd e2e && npm install --silent && npm run seed

# Headed, slowed-down traveller stories (seed first).
journeys:
	cd e2e && npm install --silent && npm run journeys

# Build the stack and run every test layer (Go, api.sh smoke, Playwright); see test.sh flags.
check:
	./test.sh

# Re-records docs/media/demo.mp4 against the running stack (~70 s).
video:
	node e2e/video/record.mts

# Spec business rules R-01..R-08 in a visible browser; holds shortened to seconds.
rules:
	cd e2e && npm install --silent && npm run rules
