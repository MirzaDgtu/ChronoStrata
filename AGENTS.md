# Repository Guidelines

## Project Structure

The Go module lives in `apps/api`. Its internal packages implement domain transitions, pricing, PostgreSQL migrations and pooling, configuration and HTTP probes. `internal/access` serves sessions, guest links, staff registration and private models under `/api/v1`. `cmd/geometry` and `internal/geometry` build the WASI parser. `internal/shop` implements sandbox commerce. See `doc/backend.md` for the pilot workflow. Reserve `apps/web`, `apps/mobile` and `apps/worker` for clients and a future slicer.

## Build and Development Commands

Run from the repository root with Go 1.27.5+, Docker Compose and Node 22.13+:

- Run `make geometry` before a direct `go -C apps/api run ./cmd/api`. Make dev, api and deploy build the parser automatically. The commerce endpoints require `PILOT_MODE=test`. Use `make drill` for a synthetic HTTP order and restore exercise in two isolated local Compose projects.
- The root `Makefile` supports GNU Make 3.81+. Use `make help`, `make deps`, `make dev`, `make check`, `make integration` and `make stop`. Keep recipes portable across Windows and Unix. Make defaults to `POSTGRES_PORT=55432`.
- `make deploy` runs the local Docker stack, migrations and API readiness check. `make redeploy` also forces API container replacement. The default API port in Docker is 58080. Both commands preserve data volumes.
- `docker compose up -d --wait postgres` starts PostgreSQL. Set `POSTGRES_PORT` and match `DATABASE_URL` if port 5432 is busy.
- `docker compose up -d s3-init` starts MinIO and initializes the private, versioned models bucket. Check `docker compose logs s3-init`.
- Use `TEST_S3=1` together with `TEST_DATABASE_URL` only against local test services. `internal/testdb` isolates schemas. Upload tests create and clean a temporary bucket. Read files by storage key and version ID together.
- `apps/api/internal/postgres/queue.go` implements jobs and transactional outbox delivery. Use the business transaction for outbox inserts. Consumers must tolerate redelivery.
- `go -C apps/api run ./cmd/migrate` applies embedded migrations.
- `go -C apps/api run ./cmd/api` starts the HTTP service. See `apps/api/config.example.env` for `HTTP_ADDR`, `DATABASE_URL` and HTTP timeouts. Export variables before starting.
- Run `go -C apps/api build ./...`, `go -C apps/api test ./...` and `go -C apps/api vet ./...`. Set `TEST_DATABASE_URL` to a local test database to include PostgreSQL tests.
- Run `npm ci`, `npm run api:lint` and `npm run test:api` for the API contract.
- After editing OpenAPI run `npm run api:generate` and commit `packages/api-client/schema.d.ts`. Run `npm run api:check` and `npm run test:client` to verify the shared client.

## Coding Style and Naming

Format changed Go files with `gofmt -w <file.go>`. Let the formatter handle indentation and alignment. Use short, lowercase package names and mixed-case identifiers such as `startTime`. Capitalize the first letter of identifiers that callers outside the package need to access.

## Testing

Place tests beside the code they exercise in files ending in `_test.go`. Use Go’s standard `testing` package and name each test for the behavior it checks. For example, run `go test -run '^TestParseEmptyInput$' .` from the relevant package directory to isolate that case. No coverage threshold is currently defined.

## Commits and Pull Requests

Use a short imperative subject describing the change, such as `Add module manifest`. In a pull request, explain why the change is needed, link a related issue when one exists, and list the checks you ran with their results.

## Agent Skills

Project-scoped skills are stored in `.agents/skills/`. External skills have pinned source revisions in `skills-lock.json`. The project maintains `chronostrata-design` directly in this repository.

- Run `npx skills install` to restore the pinned skills after cloning.
- Run `npx skills list` to inspect the installed skills.
- Run `npx skills update -p -y` to update the project set and lock file.
- Invoke each relevant skill before its task. Start Go implementation with the applicable workflow and Go skills; start Expo/EAS work with `expo-overview`.
- Remote deployments, store submissions, paid provider operations, destructive Docker commands, and other hard-to-reverse actions require an explicit user request.

## ChronoStrata Design

Every agent, including reviewers and delegated agents, must use `$chronostrata-design` before planning, implementing or reviewing user-facing changes to ChronoStrata web, operator, mobile or prototype interfaces and brand assets. Read [.agents/skills/chronostrata-design/SKILL.md](.agents/skills/chronostrata-design/SKILL.md) directly if the skill is missing from the session catalog. Include this path in delegated UI tasks.

Use the skill's visual references and rules for design decisions alongside relevant platform skills. Preserve both themes. For UI changes, report the screens, themes and viewport sizes or devices verified, plus any untested cases. When the user changes the shared style, update the skill and affected references together with the implementation.

## graphify

Graphify writes the project knowledge graph to `graphify-out/`. Run `$graphify .` in Codex to build it once project sources are available. The CLI must be on PATH. To install the version used here, run `pipx install graphifyy==0.9.29`.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:
- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- Dirty graphify-out/ files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
