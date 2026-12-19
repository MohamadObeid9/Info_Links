# Info Links — project command hub. Run `make` / `make help` to list targets.
#
# Docker Compose always loads project `.env` for YAML interpolation.
# DATABASE_URL may contain `$` (e.g. `$hAf` in a password); that is not a
# Compose variable. Disable the default `.env` for interpolation — the app
# still gets secrets via env_file format: raw.
export COMPOSE_DISABLE_ENV_FILE := 1

GO_PKGS            := ./cmd/... ./internal/...
GO_CMDS            := ./cmd/server ./cmd/seed ./cmd/seed-activity
MIGRATE_PATH       := db/migrations
LOAD_TEST_DIR      := docs/load_tests
LOCAL_DSN          ?= postgres://postgres:postgres@localhost:5432/infolinks?sslmode=disable
INTEGRATION_DATABASE_URL ?= $(LOCAL_DSN)
MIGRATE_DATABASE   ?= $(INTEGRATION_DATABASE_URL)
SEED_FILE          ?= db/test-data.json
DOCKER_IMAGE       ?= infolinks:local
GOLANGCI_LINT_VERSION ?= v2.14.0

.DEFAULT_GOAL := help

##@ Help

.PHONY: help
help: ## Show this help
	@awk 'BEGIN {FS = ":.*##"; printf "\nUsage:\n  make \033[36m<target>\033[0m\n"} \
		/^##@/ { printf "\n\033[1m%s\033[0m\n", substr($$0, 5) } \
		/^[a-zA-Z0-9_.-]+:.*?##/ { printf "  \033[36m%-22s\033[0m %s\n", $$1, $$2 }' $(MAKEFILE_LIST)

##@ Develop

.PHONY: dev-setup
dev-setup: ## Ensure .env, frontend deps, local Postgres, migrations, and seed data
	@test -f .env || (echo "missing .env — copy .env.example and fill JWT/Supabase keys"; exit 1)
	@test -f "$(SEED_FILE)" || (echo "missing $(SEED_FILE) — export Admin → backup JSON there"; exit 1)
	@if [ ! -x frontend/node_modules/.bin/vite ]; then \
		echo "==> installing frontend deps"; \
		cd frontend && npm ci; \
	fi
	@if [ ! -x frontend-cahier/node_modules/.bin/vite ]; then \
		echo "==> installing frontend-cahier deps"; \
		cd frontend-cahier && npm ci; \
	fi
	@echo "==> starting local Postgres"
	docker compose up -d --wait db
	@echo "==> applying migrations"
	migrate -path $(MIGRATE_PATH) -database "$(LOCAL_DSN)" up
	@echo "==> seeding courses (skipped if programs already exist)"
	go run ./cmd/seed -file "$(SEED_FILE)" -dsn "$(LOCAL_DSN)" -if-empty
	@echo "==> seeding demo students and community services (skipped if already present)"
	go run ./cmd/seed-activity -dsn "$(LOCAL_DSN)" -if-empty

.PHONY: dev
dev: dev-setup ## One-shot: DB + migrate + seed + Air (:8080) + Cahiers Vite (:5173)
	@echo "==> API (Air) on :8080 + frontend-cahier HMR on :5173 — open http://localhost:5173"
	@echo "==> Ctrl+C stops Air and Vite; Postgres keeps running (make docker-down to stop it)"
	@trap 'kill 0' INT TERM EXIT; \
		air & \
		(cd frontend-cahier && npm run dev) & \
		wait

.PHONY: dev-old
dev-old: dev-setup ## Same as make dev, but with the original frontend/ Vite
	@echo "==> API (Air) on :8080 + frontend HMR on :5173 — open http://localhost:5173"
	@echo "==> Ctrl+C stops Air and Vite; Postgres keeps running (make docker-down to stop it)"
	@trap 'kill 0' INT TERM EXIT; \
		air & \
		(cd frontend && npm run dev) & \
		wait

.PHONY: run
run: dev-setup ## One-shot local stack, then go run only (no hot reload)
	go run ./cmd/server

.PHONY: frontend-dev
frontend-dev: ## Start Cahiers Vite alone on :5173 (proxies API/SEO to :8080)
	cd frontend-cahier && npm run dev

##@ Build

.PHONY: build
build: ## Build server and seed binaries
	go build $(GO_CMDS)

.PHONY: frontend-build
frontend-build: ## Build frontend into frontend/dist
	cd frontend && npm run build

.PHONY: frontend-install
frontend-install: ## Install frontend deps (npm ci)
	cd frontend && npm ci

##@ Test

.PHONY: test
test: ## Unit tests
	go test $(GO_PKGS)

.PHONY: test-race
test-race: ## Unit tests with race detector
	go test -race $(GO_PKGS)

.PHONY: test-cover
test-cover: ## Unit tests with coverage profile + summary
	go test -race -coverprofile=coverage.out $(GO_PKGS)
	go tool cover -func=coverage.out

.PHONY: test-integration
test-integration: ## Integration tests (needs migrated Postgres)
	INTEGRATION_DATABASE_URL="$(INTEGRATION_DATABASE_URL)" go test -tags=integration -race ./internal/integration/...

.PHONY: test-all
test-all: test test-integration ## Unit + integration tests

.PHONY: frontend-test
frontend-test: ## Frontend unit tests (vitest)
	cd frontend && npm test

.PHONY: frontend-lint
frontend-lint: ## Frontend eslint
	cd frontend && npm run lint

##@ Go modules & tools

.PHONY: mod-tidy
mod-tidy: ## go mod tidy
	go mod tidy

.PHONY: mod-download
mod-download: ## Download module dependencies
	go mod download

.PHONY: mod-verify
mod-verify: ## Verify go.sum checksums
	go mod verify

.PHONY: fmt
fmt: ## Format Go sources
	go fmt $(GO_PKGS)

.PHONY: vet
vet: ## go vet
	go vet $(GO_PKGS)

.PHONY: tools
tools: ## Install/reinstall Air, golangci-lint, govulncheck for the current Go
	@echo "==> Go $$(go version)"
	go install github.com/air-verse/air@latest
	go install github.com/golangci/golangci-lint/v2/cmd/golangci-lint@$(GOLANGCI_LINT_VERSION)
	go install golang.org/x/vuln/cmd/govulncheck@latest
	@echo "==> installed: $$(command -v air) $$(command -v golangci-lint) $$(command -v govulncheck)"

##@ Lint & security

.PHONY: lint
lint: ## golangci-lint (same packages as CI)
	golangci-lint run $(GO_PKGS)

.PHONY: vuln
vuln: ## govulncheck
	govulncheck $(GO_PKGS)

##@ Database

.PHONY: migrate-up
migrate-up: ## Apply all pending migrations
	migrate -path $(MIGRATE_PATH) -database "$(MIGRATE_DATABASE)" up

.PHONY: migrate-down
migrate-down: ## Roll back one migration
	migrate -path $(MIGRATE_PATH) -database "$(MIGRATE_DATABASE)" down 1

.PHONY: migrate-version
migrate-version: ## Print current migration version
	migrate -path $(MIGRATE_PATH) -database "$(MIGRATE_DATABASE)" version

.PHONY: migrate-create
migrate-create: ## Create a new migration (NAME=add_something)
	@test -n "$(NAME)" || (echo "usage: make migrate-create NAME=add_something"; exit 1)
	migrate create -ext sql -dir $(MIGRATE_PATH) -seq $(NAME)

.PHONY: seed
seed: ## Load course content from SEED_FILE into local Postgres
	go run ./cmd/seed -file "$(SEED_FILE)" -dsn "$(LOCAL_DSN)"

.PHONY: seed-if-empty
seed-if-empty: ## Seed only when programs table is empty
	go run ./cmd/seed -file "$(SEED_FILE)" -dsn "$(LOCAL_DSN)" -if-empty

.PHONY: seed-activity
seed-activity: ## Seed Lebanese demo students + simulated site activity (-replace wipes prior registered users)
	go run ./cmd/seed-activity -dsn "$(LOCAL_DSN)" -replace

##@ Load tests (k6; server must be running on :8080)

.PHONY: load-test
load-test: ## Baseline k6 script (docs/load_tests/load-test.js)
	k6 run $(LOAD_TEST_DIR)/load-test.js

.PHONY: load-test-normal
load-test-normal: ## 50 VU ramp / hold (unique XFF per VU)
	k6 run $(LOAD_TEST_DIR)/load-test-normal.js

.PHONY: load-test-burst
load-test-burst: ## Burst / rate-limiter stress (30 VUs, 10s)
	k6 run $(LOAD_TEST_DIR)/load-test-burst.js

##@ Docker Compose

.PHONY: docker-up
docker-up: ## Compose up (Postgres + migrate + seed + app)
	docker compose up

.PHONY: docker-watch
docker-watch: ## Compose up with rebuild-on-change watch
	docker compose up --watch

.PHONY: docker-build
docker-build: ## Build Compose service images
	docker compose build

.PHONY: docker-rebuild
docker-rebuild: ## Compose up --build
	docker compose up --build

.PHONY: docker-down
docker-down: ## Stop Compose stack
	docker compose down

.PHONY: docker-reset
docker-reset: ## Wipe volumes and bring the stack back up (re-seed)
	docker compose down -v
	docker compose up --build

.PHONY: docker-db
docker-db: ## Start only Postgres and wait until healthy
	docker compose up -d --wait db

.PHONY: docker-logs
docker-logs: ## Tail Compose logs
	docker compose logs -f

.PHONY: docker-image
docker-image: ## Build production Docker image (same as CI)
	docker build -t $(DOCKER_IMAGE) .

##@ CI (local parity with .github/workflows/ci.yml)

.PHONY: ci
ci: ## Run the same checks GitHub Actions runs (needs Postgres on :5432)
	@echo "==> backend: build"
	go build $(GO_CMDS)
	@echo "==> backend: unit tests + coverage"
	go test -race -coverprofile=coverage.out $(GO_PKGS)
	@echo "==> backend: migrations"
	migrate -path $(MIGRATE_PATH) -database "$(INTEGRATION_DATABASE_URL)" up
	@echo "==> backend: integration tests"
	INTEGRATION_DATABASE_URL="$(INTEGRATION_DATABASE_URL)" go test -tags=integration -race ./internal/integration/...
	@echo "==> backend: coverage summary"
	go tool cover -func=coverage.out
	@echo "==> backend: lint"
	golangci-lint run $(GO_PKGS)
	@echo "==> backend: vuln"
	govulncheck $(GO_PKGS)
	@echo "==> frontend: install / lint / test / build"
	cd frontend && npm ci && npm run lint && npm test && npm run build
	@echo "==> docker: production image"
	docker build -t infolinks:ci .
	@echo "==> CI checks passed"

.PHONY: ci-backend
ci-backend: ## Backend half of CI only
	go build $(GO_CMDS)
	go test -race -coverprofile=coverage.out $(GO_PKGS)
	migrate -path $(MIGRATE_PATH) -database "$(INTEGRATION_DATABASE_URL)" up
	INTEGRATION_DATABASE_URL="$(INTEGRATION_DATABASE_URL)" go test -tags=integration -race ./internal/integration/...
	go tool cover -func=coverage.out
	golangci-lint run $(GO_PKGS)
	govulncheck $(GO_PKGS)

.PHONY: ci-frontend
ci-frontend: ## Frontend half of CI only
	cd frontend && npm ci && npm run lint && npm test && npm run build
