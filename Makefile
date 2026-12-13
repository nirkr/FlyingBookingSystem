.PHONY: test vet temporal worker server web dev up down e2e

test:
	go test ./...

vet:
	go vet ./...

temporal:
	temporal server start-dev --db-filename temporal.db

worker:
	go run ./cmd/worker

server:
	go run ./cmd/server

web:
	cd web && npm install && npm run dev

# Runs Temporal, worker, server and Vite together; Ctrl-C stops all of them.
dev:
	@trap 'kill 0' EXIT INT TERM; \
	temporal server start-dev --db-filename temporal.db --log-level error & \
	sleep 5; \
	go run ./cmd/worker & \
	go run ./cmd/server & \
	(cd web && npm install --silent && npm run dev); \
	wait

up:
	docker compose up --build

down:
	docker compose down

e2e:
	scripts/e2e.sh
