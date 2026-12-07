# Repository Guidelines

## Project Structure

The ChronoStrata workspace currently has no source files, tests, assets, or module manifest. The guidance below assumes Go development based on the workspace path. When adding the first package, update this guide with its purpose and location. If the project becomes an executable, document the command that starts it and any configuration it needs.

## Build and Development Commands

Once a `go.mod` file exists, run these commands from the directory containing it:

- `go build ./...` compiles all packages in the module.
- `go test ./...` runs the full test suite.
- `go vet ./...` checks packages for common mistakes.
- `go run .` starts the application if the root package is `main` and defines a `main` function.

## Coding Style and Naming

Format changed Go files with `gofmt -w <file.go>`. Let the formatter handle indentation and alignment. Use short, lowercase package names and mixed-case identifiers such as `startTime`. Capitalize the first letter of identifiers that callers outside the package need to access.

## Testing

Place tests beside the code they exercise in files ending in `_test.go`. Use Go’s standard `testing` package and name each test for the behavior it checks. For example, run `go test -run '^TestParseEmptyInput$' .` from the relevant package directory to isolate that case. No coverage threshold is currently defined.

## Commits and Pull Requests

This workspace has no Git history from which to infer a commit convention. Use a short imperative subject describing the change, such as `Add module manifest`. In a pull request, explain why the change is needed, link a related issue when one exists, and list the checks you ran with their results.

## graphify

Graphify writes the project knowledge graph to `graphify-out/`. Run `$graphify .` in Codex to build it once project sources are available. The CLI must be on PATH. To install the version used here, run `pipx install graphifyy==0.9.29`.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:
- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- Dirty graphify-out/ files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
