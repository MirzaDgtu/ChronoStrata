# GNU Make 3.81+ on Windows and Unix. Keep local ports in sync with Compose.
POSTGRES_PORT ?= 55432
API_PORT ?= 58080
WEB_PORT ?= 3011
export API_PORT WEB_PORT
S3_PORT ?= 59000
MINIO_ROOT_USER ?= chronostrata
MINIO_ROOT_PASSWORD ?= chronostrata-local
export POSTGRES_PORT S3_PORT MINIO_ROOT_USER MINIO_ROOT_PASSWORD

LOCAL_DB := postgres://chronostrata:chronostrata@127.0.0.1:$(POSTGRES_PORT)/chronostrata?sslmode=disable
DATABASE_URL ?= $(LOCAL_DB)
export DATABASE_URL

ifeq ($(origin S3_ENDPOINT),undefined)
export S3_ENDPOINT := 127.0.0.1:$(S3_PORT)
export S3_TLS := false
S3_ACCESS_KEY ?= $(MINIO_ROOT_USER)
S3_SECRET_KEY ?= $(MINIO_ROOT_PASSWORD)
export S3_ACCESS_KEY S3_SECRET_KEY
endif

GO := go -C apps/api
COMPOSE := docker compose

.PHONY: help deps up stop ps logs migrate api dev deploy redeploy build vet test integration generate contract vuln check

help:
	@echo make deps         Install Go and npm dependencies
	@echo make up           Start PostgreSQL and MinIO and initialize the private bucket
	@echo make stop         Stop local services and keep volumes
	@echo make ps           Show service status
	@echo make logs         Follow service logs
	@echo make dev          Start services, migrate and run the API
	@echo make deploy       Build and start the local Docker stack
	@echo make redeploy     Rebuild and replace API and web while keeping data
	@echo make migrate      Apply database migrations
	@echo make api          Run the API with current settings
	@echo make build        Compile Go packages
	@echo make vet          Run go vet
	@echo make test         Run Go tests with current test settings
	@echo make integration  Start local services and run Go tests with race detection
	@echo make geometry     Compile the isolated WASI geometry parser
	@echo make logistics-integration  Verify Logistics with isolated databases and Kafka
	@echo make logistics-drill        Recover delivery projections from staggered backups
	@echo make logistics-generate     Regenerate Protobuf contracts
	@echo make drill        Exercise a local order and restore in separate Docker projects
	@echo make generate     Regenerate TypeScript declarations
	@echo make contract     Lint OpenAPI and verify contract and client
	@echo make vuln         Scan Go dependencies
	@echo make check        Run build, vet, tests, contract and vulnerability checks

deps:
	$(GO) mod download
	npm ci

up:
	$(COMPOSE) up -d --wait postgres s3
	$(COMPOSE) run --rm --no-deps s3-init

stop:
	$(COMPOSE) --profile app stop web api postgres s3

ps:
	$(COMPOSE) --profile app ps -a

logs:
	$(COMPOSE) --profile app logs -f web api postgres s3

migrate:
	$(GO) run ./cmd/migrate

.PHONY: geometry
geometry: export GOOS := wasip1
geometry: export GOARCH := wasm
geometry:
	$(GO) build -trimpath -o bin/geometry.wasm ./cmd/geometry

api: geometry
	$(GO) run ./cmd/api

dev: up geometry
	$(GO) run ./cmd/migrate
	$(GO) run ./cmd/api

redeploy: RECREATE := --force-recreate
deploy redeploy: up
	$(COMPOSE) build api web
	$(COMPOSE) run --rm --no-deps api /app/migrate
	$(COMPOSE) up -d --wait --wait-timeout 90 $(RECREATE) api web
	@echo API ready at http://127.0.0.1:$(API_PORT)
	@echo Web ready at http://127.0.0.1:$(WEB_PORT)

build:
	$(GO) build ./...

vet:
	$(GO) vet ./...

test: geometry
	$(GO) test ./...

# Use the local services even if the shell points at a different deployment.
integration: export TEST_DATABASE_URL := $(LOCAL_DB)
integration: export TEST_S3 := 1
integration: export S3_ENDPOINT := 127.0.0.1:$(S3_PORT)
integration: export S3_TLS := false
integration: export S3_ACCESS_KEY := $(MINIO_ROOT_USER)
integration: export S3_SECRET_KEY := $(MINIO_ROOT_PASSWORD)
integration: up geometry
	$(GO) test -race -count=1 -p 1 ./...

generate:
	npm run api:generate

.PHONY: logistics-drill
logistics-drill:
	node scripts/logistics-drill.mjs

.PHONY: logistics-generate
logistics-generate:
	node scripts/logistics-generate.mjs

.PHONY: logistics-integration
logistics-integration:
	node scripts/logistics-integration.mjs

.PHONY: drill
drill:
	node scripts/drill.mjs

contract:
	npm run api:lint
	npm run test:api
	npm run api:check
	npm run test:client

vuln:
	$(GO) run golang.org/x/vuln/cmd/govulncheck@v1.11.0 ./...
	go -C apps/logistics run golang.org/x/vuln/cmd/govulncheck@v1.11.0 ./...

check: build vet test contract vuln
	$(COMPOSE) config --quiet
