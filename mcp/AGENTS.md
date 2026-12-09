# `mcp/` — External API MCP Server Guide

> TypeScript (ESM) MCP server wrapping the Tide External API (`/api/v1`) using `@modelcontextprotocol/sdk`, `zod`, and `vitest`.

## Build & Verify Commands

```bash
cd mcp && npm run build
cd mcp && npm test
```

## Directory Map

| Path | Responsibility |
|------|----------------|
| `mcp/src/index.ts` | Entry point & stdio transport |
| `mcp/src/server.ts` | MCP server registration (33 tools) |
| `mcp/src/client.ts` | HTTP client for `TIDE_API_URL` (default `https://hrw.rocks/api/v1`) |
| `mcp/src/tools/` | Tool modules: `me`, `notes`, `events`, `todos`, `folders`, `tags`, `workspaces`, `settings`, `helpers` |
| `mcp/tests/` | `client.test.ts`, `server.test.ts` (Vitest) |

## Rules & Gotchas

- **Auth:** Requires `TIDE_API_TOKEN` (`tide_pat_...`). Never commit tokens.
- **API Parity:** Keep `zod` input schemas and `client.ts` endpoints strictly aligned with `cloud/internal/api/` external handlers and `docs/API.md`.
- **Docs:** Update `mcp/README.md` if tools are added, renamed, or removed.
