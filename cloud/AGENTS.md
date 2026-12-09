# `cloud/` — Backend Guide

> Go 1.24 HTTP REST API (`chi/v5`), SQLite (`modernc.org/sqlite`, CGO-free), local blob store (`data/blobs/`), SSE + WebSocket, JWT + scoped PATs (`tide_pat_`).

## Build & Verify Commands

```bash
cd cloud && go build ./... && go vet ./...
cd cloud && go test ./...
```

Local dev (PowerShell): `$env:PORT="8081"; $env:DEV_MODE="true"; go run ./cmd/server`

## Directory Map

| Area | Path |
|------|------|
| Entry point, router, hourly GC | `cloud/cmd/server/main.go` |
| HTTP REST handlers (auth, files, external, contacts, passkey) | `cloud/internal/api/` |
| Models & DB query helpers | `cloud/internal/db/` |
| Extension business logic (e.g. finance) | `cloud/internal/extensions/` |
| SQLite schema & migrations | `cloud/internal/store/sqlite.go` |
| Encrypted blob storage | `cloud/internal/store/blob.go` |
| Dev/deploy/verify scripts | `cloud/scripts/` (`deploy.bat`, `windows/`, `linux/`, `verify/`) |

## Rules & Invariants

- **Zero-Knowledge server:** Never store, decrypt, or log plaintext user content, raw PINs/passwords, or unwrapped DEKs. User discovery/uniqueness relies on HMAC-SHA256 blind indexes.
- **Backward-compatible DDL:** `cloud/internal/store/sqlite.go` schema migrations must remain backward compatible. Never break existing columns/tables without explicit instruction.
- **No secrets:** Never commit `.env` or real keys/tokens.

## Known Gotchas

- **`.env` required at startup:** Server refuses to start without `.env` in binary dir or root; copy `cloud/.env.dev` as a template.
- **`JWT_SECRET` mandatory:** `api.ValidateJWTSecret()` fails startup if `JWT_SECRET` is missing.
- **Trash GC:** A background goroutine in `main.go` runs hourly and calls `PurgeOldTrashedFiles()` to permanently delete trashed files older than 7 days.
- **External API & Passkeys:** External PAT routes (`tide_pat_`) live in `cloud/internal/api/` and must stay in sync with `mcp/` and `docs/API.md`; Android Passkey origin hash lives in `cloud/internal/api/passkey.go` (`ANDROID_PASSKEY_ORIGINS`).

## Docs & Skills

- Docs live in `cloud/docs/` (see `tide-docs-nav` skill for topic routing).
- Use `tide-cross-layer-feature` when adding endpoints that affect `web/`, `mcp/`, or `core/`.
