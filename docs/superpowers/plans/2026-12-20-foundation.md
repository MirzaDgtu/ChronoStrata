# ChronoStrata Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a tested Go service foundation with domain lifecycles, manual-input pricing, PostgreSQL migrations, a draft OpenAPI contract, and reproducible local startup in a monorepository with separate application directories.

**Architecture:** The Go module lives in `apps/api`; future web, mobile, and model-processing applications live in `apps/web`, `apps/mobile`, and `apps/worker`. Shared API contracts live in `packages/contracts`. Only health endpoints are served in this iteration, while OpenAPI and `doc/domain.md` define the next application slices.

**Tech Stack:** Go 1.25, chi v5, pgx v5, goose v3, PostgreSQL 17, Docker Compose, OpenAPI 3.1, Node.js/Redocly for contract validation.

**Spec:** `docs/superpowers/specs/2026-12-20-foundation-design.md`

## Global Constraints

- Application code is separated into `apps/api`, `apps/web`, `apps/mobile`, and `apps/worker`; shared contracts are in `packages/contracts`.
- The Go module root is `apps/api`; all Go dependency, build, test, vet, and run commands use `go -C apps/api` from the repository root.
- Future application directories receive `.gitkeep` placeholders only in this iteration; their frameworks and dependencies are installed in their own implementation iterations.
- Money is `int64` in currency minor units; currency is an uppercase three-letter ISO 4217 code.
- Material quantities are integer milligrams, durations are integer seconds, and rates are integer minor units per kilogram or hour.
- Percentages are integer basis points (`10000 = 100%`); pricing rounds upward at every specified step.
- Confirmed quotes are immutable; order, job, attempt, payment, and shipment states remain separate.
- Every side-effect POST in OpenAPI requires `Idempotency-Key`; errors use `application/problem+json`.
- Logs use `slog` with request IDs and exclude secrets and private file contents.
- Use `gofmt` on changed Go files and keep tests beside the code they exercise.
- Do not commit changes unless the user explicitly requests a commit.

## Verification record

2026-12-21. Checkboxes record verified deliverables. Domain and pricing tests predated this continuation. PostgreSQL 17 ran on loopback port 55432 because 5432 was occupied. Migration replay, integration tests, HTTP outage and recovery, build, vet and all 34 contract tests passed. Redocly reported only the missing API license. See README.md for local setup.

## Review Focus

- Maximum and negative monetary inputs must return explicit errors instead of wrapping or producing negative prices; covered by Task 2 overflow and validation tests.
- A readiness probe whose database call hangs must return 503 after its one-second deadline; covered by Task 4.
- Reapplying migrations to an initialized database must be harmless, while invalid states and quantities must be rejected; covered by Task 3 integration tests.
- Repeated or unauthorized lifecycle transitions must return deterministic domain errors and preserve required reasons; covered by Task 1 table tests.
- A new side-effect POST without idempotency, authorization, or a problem response must fail contract checks even when OpenAPI syntax is valid; covered by Task 5 structural tests.

---

### Task 1: Domain Lifecycles and Transition Rules

**Files:**
- Create: `apps/api/go.mod`
- Create: `doc/domain.md`
- Create: `apps/api/internal/domain/state.go`
- Create: `apps/api/internal/domain/transition.go`
- Test: `apps/api/internal/domain/transition_test.go`

**Interfaces:**
- Consumes: lifecycle decisions in the spec.
- Produces: `ValidateTransition(kind EntityKind, actor Actor, from, to State, reason string) error`; `ErrInvalidTransition`, `ErrForbiddenActor`, `ErrReasonRequired`; typed entity, actor, and state constants.

- [x] **Step 1: Write failing lifecycle table tests**

Create the API module directory and test file, initialize with `go -C apps/api mod init github.com/MirzaDgtu/ChronoStrata`, then table-test every allowed edge for model, quote, order, payment, refund, job, attempt, shipment, and reservation. Include:

- customer accepts `QuoteOffered → QuoteAccepted`: success;
- worker confirms the same edge: `ErrForbiddenActor`;
- operator moves `OrderAwaitingPayment → OrderQueued`: `ErrForbiddenActor`;
- provider reports `PaymentPending → PaymentSucceeded`: success;
- `PaymentSucceeded → PaymentSucceeded`: `ErrInvalidTransition`;
- operator cancels `JobPrinting → JobCancelled` without reason: `ErrReasonRequired`;
- operator records `AttemptRunning → AttemptFailed` with `print detached`: success;
- customer moves `ShipmentPending → ShipmentDelivered`: `ErrForbiddenActor`;
- unknown entity/state and no-op transitions: `ErrInvalidTransition`.

Use `errors.Is`. Run `go -C apps/api test ./internal/domain` and verify failure because the validator is undefined.

- [x] **Step 2: Define typed states**

Set the Go directive to the compatible Go 1.25 baseline. In `state.go` define `type EntityKind string`, `type State string`, and `type Actor string`. Add constants for all entity kinds, actors (`ActorSystem`, `ActorCustomer`, `ActorOperator`, `ActorAdministrator`, `ActorWorker`, `ActorProvider`), and prefixed states such as `ModelUploaded`, `QuoteOffered`, `OrderQueued`, and `ReservationActive`. Administrator inherits operator permissions.

- [x] **Step 3: Implement the transition table and validator**

In `transition.go`, use a static rule table keyed by entity kind, source, and destination. Each rule contains allowed actors and whether a trimmed reason is required. Return sentinel errors without exposing mutable rule slices.

Document every rule in `doc/domain.md` with initiator, guards, effects, and repeat behavior. Include quote versions, late payments, reservations, multi-bed jobs, reprints, full-only pilot shipments, and state history.

- [x] **Step 4: Run domain tests and formatting**

Run `gofmt -w apps/api/internal/domain/*.go && go -C apps/api test ./internal/domain`. Expected: all lifecycle tables pass.

### Task 2: Manual-Input Pricing Calculator

**Files:**
- Create: `apps/api/internal/pricing/types.go`
- Create: `apps/api/internal/pricing/calculate.go`
- Test: `apps/api/internal/pricing/calculate_test.go`
- Modify: `doc/domain.md`

**Interfaces:**
- Consumes: exact pricing formula in the spec.
- Produces: `Calculate(in Input) (Breakdown, error)`, `Input`, `MaterialInput`, `Breakdown`, `Money`, `ErrInvalidInput`, and `ErrOverflow`.

- [x] **Step 1: Write failing pricing tables**

Cover:

- Spec example: material `10000`, machine `5000`, labor `3000`, packaging `2000`, defect `1000` bps, fixed fee `100`, margin `2000` bps, payment `300` bps, tax `500` bps, minimum `25000`, delivery `5000` produces production cost `22000`, party price `30695`, grand total `35695`, payment percentage `921`, tax `1535`, and residual margin `6139`.
- All party-price lines sum exactly; a higher minimum preserves the invariant.
- Fractional material/time costs round upward.
- Negative input, malformed currency, basis points above `10000`, and combined margin/payment/tax at least `10000` return `ErrInvalidInput`.
- Inputs near `math.MaxInt64` return `ErrOverflow`.
- Empty materials and zero durations are valid when other inputs are valid.

Run `go -C apps/api test ./internal/pricing` and verify failure because `Calculate` is undefined.

- [x] **Step 2: Define calculator types**

```go
type Money int64

type MaterialInput struct {
    ID string
    Milligrams int64
    PricePerKilogram Money
}

type Input struct {
    Currency string
    Materials []MaterialInput
    MachineSeconds int64
    MachineHourlyRate Money
    LaborSeconds int64
    LaborHourlyRate Money
    Packaging Money
    DefectBasisPoints int64
    MinimumPartyPrice Money
    MarginBasisPoints int64
    PaymentBasisPoints int64
    FixedPaymentFee Money
    TaxBasisPoints int64
    Delivery Money
}

type Breakdown struct {
    Currency string
    MaterialCost Money
    MachineCost Money
    LaborCost Money
    Packaging Money
    DefectReserve Money
    ProductionCost Money
    Margin Money
    PaymentFee Money
    Tax Money
    PartyPrice Money
    Delivery Money
    GrandTotal Money
}

func Calculate(in Input) (Breakdown, error)
```

- [x] **Step 3: Implement checked ceiling arithmetic and the formula**

Use checked arithmetic or `math/big`. Implement the spec's ten formula steps literally. Payment fee includes percentage and fixed components; margin is the residual after costs, fees, and tax. Reject overflow, negative values, and a negative residual. Add the formula, units, rounding, and worked example to `doc/domain.md`.

- [x] **Step 4: Run pricing tests**

Run `gofmt -w apps/api/internal/pricing/*.go && go -C apps/api test ./internal/pricing`. Expected: all calculation and error tables pass.

### Task 3: PostgreSQL Schema and Embedded Migrations

**Files:**
- Create: `apps/api/internal/postgres/migrate.go`
- Create: `apps/api/internal/postgres/migrations/00001_foundation.sql`
- Create: `apps/api/internal/postgres/pool.go`
- Create: `apps/api/cmd/migrate/main.go`
- Create: `docker-compose.yml`
- Test: `apps/api/internal/postgres/migrate_test.go`
- Modify: `doc/domain.md`

**Interfaces:**
- Consumes: `DATABASE_URL` and states from Task 1.
- Produces: `Migrate(ctx context.Context, db *sql.DB) error`, `NewPool(ctx context.Context, databaseURL string) (*pgxpool.Pool, error)`, and idempotent migrations via `go -C apps/api run ./cmd/migrate`.

- [x] **Step 1: Write integration tests for a clean database**

Gate on `TEST_DATABASE_URL`, skipping when absent. Against real PostgreSQL verify expected tables after one migration, success after a second, rejection of invalid states/negative money/nonpositive quantities, and foreign keys for order/quote, attempt/job, and shipment/order. Isolate tests with randomly named schemas or explicit cleanup.

- [x] **Step 2: Add migration and connection dependencies**

Run `go -C apps/api get github.com/jackc/pgx/v5 github.com/pressly/goose/v3`. Use pgx stdlib for `database/sql` migrations and `pgxpool` for the API. Embed `migrations/*.sql`, construct a goose PostgreSQL provider, and apply pending migrations with context. `cmd/migrate` reads `DATABASE_URL` and exits nonzero on failure.

- [x] **Step 3: Create the foundation schema**

Create tariff profiles, model files/versions, quotes/items, orders, payments, refunds, printers, spools, reservations/items, production jobs/items, print attempts/items, shipments, state events, and idempotency records.

Use UUID keys, `timestamptz`, `bigint` money, `char(3)` currency, `jsonb` quote snapshots, state checks matching Task 1, positive quantity checks, and unique constraints for quote versions, provider events/operations, idempotency scope/key, and external shipment identifiers. Document entity/table mapping and the active-reservation locking or exclusion strategy in `doc/domain.md`.

- [x] **Step 4: Add local PostgreSQL**

Create Compose service `postgres` using `postgres:17-alpine`, local database/user/password `chronostrata`, port `5432`, named volume, and `pg_isready` healthcheck.

- [x] **Step 5: Verify migrations on real PostgreSQL**

```bash
gofmt -w apps/api/internal/postgres/*.go apps/api/cmd/migrate/*.go
go -C apps/api test ./internal/postgres
docker compose config --quiet
docker compose up -d postgres
DATABASE_URL='postgres://chronostrata:chronostrata@localhost:5432/chronostrata?sslmode=disable' go -C apps/api run ./cmd/migrate
TEST_DATABASE_URL='postgres://chronostrata:chronostrata@localhost:5432/chronostrata?sslmode=disable' go -C apps/api test ./internal/postgres -count=1
```

Expected: Compose config, migration, and integration tests pass; tests without `TEST_DATABASE_URL` skip only integration cases.

### Task 4: Configured chi API with Health and Readiness

**Files:**
- Create: `apps/api/internal/config/config.go`
- Create: `apps/api/internal/httpapi/router.go`
- Create: `apps/api/internal/httpapi/health.go`
- Create: `apps/api/cmd/api/main.go`
- Create: `apps/api/config.example.env`
- Test: `apps/api/internal/config/config_test.go`
- Test: `apps/api/internal/httpapi/router_test.go`

**Interfaces:**
- Consumes: `NewPool` from Task 3.
- Produces: `config.Load(lookup func(string) (string, bool)) (Config, error)`, `httpapi.NewRouter(db Pinger, logger *slog.Logger) http.Handler`, and executable `cmd/api`.

- [x] **Step 1: Write failing config tests**

Cover defaults, overrides, malformed durations, nonpositive timeouts, and malformed HTTP address. Defaults: `HTTP_ADDR=:8080`, local `DATABASE_URL`, read header 5s, read 15s, write 30s, idle 60s, shutdown 10s. Run `go -C apps/api test ./internal/config` and verify failure.

- [x] **Step 2: Implement environment configuration**

Define exported `Config` with address, database URL, and five timeout durations. `Load` uses the supplied lookup, parses values, and returns descriptive errors. `apps/api/config.example.env` contains local examples only.

- [x] **Step 3: Write failing HTTP tests**

Use fake `Pinger`: `/livez` returns 200 without DB; `/readyz` returns 200 or 503 according to ping; a ping blocked until context cancellation returns 503 after one second; responses have `X-Request-Id`; unknown routes return 404. Run `go -C apps/api test ./internal/httpapi` and verify failure.

- [x] **Step 4: Implement router, middleware, and handlers**

Run `go -C apps/api get github.com/go-chi/chi/v5`. Define:

```go
type Pinger interface {
    Ping(context.Context) error
}

func NewRouter(db Pinger, logger *slog.Logger) http.Handler
```

Use chi request ID and a `slog` request logger with method, path, status, duration, and request ID. `/readyz` has a one-second ping deadline. Do not log database URLs or headers.

- [x] **Step 5: Implement executable startup and graceful shutdown**

`cmd/api` loads config, creates a pool without startup ping, handles signals, configures server timeouts, and shuts down gracefully. Liveness remains available when PostgreSQL is down; readiness reports the outage.

- [x] **Step 6: Run service tests and real startup checks**

Run `gofmt -w apps/api/internal/config/*.go apps/api/internal/httpapi/*.go apps/api/cmd/api/*.go && go -C apps/api test ./internal/config ./internal/httpapi`. Start `go -C apps/api run ./cmd/api` in the background, query both health endpoints with `curl`, stop PostgreSQL and verify live 200/ready 503, restart PostgreSQL and verify ready 200, then terminate the API process.

### Task 5: Draft OpenAPI and Structural Contract Checks

**Files:**
- Create: `packages/contracts/openapi.yaml`
- Create: `package.json`
- Create: `package-lock.json`
- Create: `scripts/openapi.test.mjs`

**Interfaces:**
- Consumes: states/actors from Task 1 and pricing fields from Task 2.
- Produces: OpenAPI 3.1 contract `0.1.0`, reusable problem schemas, guest/staff/webhook security schemes, npm commands `api:lint` and `test:api`.

- [x] **Step 1: Add failing structural tests**

Create a private Node manifest with dev dependencies `@redocly/cli` and `yaml`; install to create the lockfile. The Node test parses `packages/contracts/openapi.yaml` and asserts required idempotency on every side-effect POST, explicit security on non-webhook operations, no guest security on `/operator` paths, applicable problem responses, `integer/int64` money, uppercase currency, integer basis points, domain enums, and signed webhook/replay rules.

Run `npm run test:api` and verify failure before the contract exists.

- [x] **Step 2: Write the OpenAPI operation catalog**

Cover guest sessions; model upload/versions/confirmation; quote creation/review/versions/acceptance; checkout/orders/cancellation; payment webhook, refunds/reconciliation; reservations; tariffs/printers/spools; jobs/attempts/quality; and shipments/manual tracking.

Use `/api/v1`, stable operation IDs, role-specific `/operator` paths, `202` for asynchronous processing, and separate preliminary estimates from accepted totals with delivery and expiration.

- [x] **Step 3: Validate syntax and structural rules**

Run `npm run api:lint && npm run test:api`. Expected: no lint errors and all structural checks pass. Document intentional warnings without globally disabling rules.

### Task 6: Application Placeholders, Repository Guidance, and Full Verification

**Files:**
- Create: `apps/web/.gitkeep`
- Create: `apps/mobile/.gitkeep`
- Create: `apps/worker/.gitkeep`
- Create: `README.md`
- Modify: `AGENTS.md`

**Interfaces:**
- Consumes: all commands and paths from Tasks 1–5.
- Produces: tracked separate application directories and reproducible setup, test, migration, startup, health-check, and OpenAPI instructions.

- [x] **Step 1: Create application placeholders and document the monorepository**

Create `.gitkeep` files for web, mobile, and worker without installing framework dependencies. README explains each application directory and lists prerequisites, dependency installation, Compose startup, migration, API startup, health checks, tests including `TEST_DATABASE_URL`, OpenAPI checks, and the contract-only boundary for application endpoints.

Update `AGENTS.md` with the monorepository layout, Go module location, commands using `go -C apps/api`, configuration variables, migrations, and Node API checks. Replace statements that the workspace has no source files or manifest.

- [x] **Step 2: Run all standard checks on the delivered tree**

```bash
go -C apps/api fmt ./...
go -C apps/api build ./...
go -C apps/api test ./...
go -C apps/api vet ./...
npm run api:lint
npm run test:api
docker compose config --quiet
```

Run the real PostgreSQL integration check from Task 3 and verify `/livez` and `/readyz` through HTTP. Update the knowledge graph with `graphify update .`; if no graph exists, create it with `graphify extract . --code-only` first. Expected: every available check exits zero; report any unavailable capability and its unexecuted check.

- [x] **Step 3: Inspect generated and unrelated files**

Run `git status --short`. Keep source, lockfiles, design, plan, placeholders, and configuration; remove only temporary files created by this implementation. Report pre-existing unrelated changes without modifying or deleting them.
