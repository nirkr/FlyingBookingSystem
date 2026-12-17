.PHONY: test vet temporal worker server web dev up down e2e e2e-ui demo

test:
	cd backend && go test ./...

vet:
	cd backend && go vet ./...

temporal:
	temporal server start-dev --db-filename temporal.db

worker:
	cd backend && go run ./cmd/worker

server:
	cd backend && go run ./cmd/server

web:
	cd frontend && npm install && npm run dev

# Runs Temporal, worker, server and Vite together; Ctrl-C stops all of them.
dev:
	@trap 'kill 0' EXIT INT TERM; \
	temporal server start-dev --db-filename temporal.db --log-level error & \
	sleep 5; \
	(cd backend && go run ./cmd/worker) & \
	(cd backend && go run ./cmd/server) & \
	(cd frontend && npm install --silent && npm run dev); \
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

# Headed, slowed-down run with two side-by-side windows for the race cases.
demo:
	cd e2e && npm install --silent && DEMO=1 npx playwright test
