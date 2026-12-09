---
name: tide-doc-maintenance
description: >-
  Use after implementing code changes or when auditing documentation drift in
  Tide to identify exactly which documentation files must be updated without
  scanning the whole repository.
---

# Tide Documentation Maintenance

## Workflow (Diff-First)

1. Run `git status --short` and `git diff --name-only` to list changed files.
2. Map each changed code path using the table below — **do not** audit unrelated docs.
3. For `web/docs/COMPONENTS.md`, follow its index to edit only the matching `web/docs/components/*.md` file. For `docs/API.md`, **never** edit by hand — edit `web/src/lib/apiDocs/content*.ts` and regenerate via `UPDATE_API_MD=1 npx vitest run apiDocsFile` in `web/`.
4. Keep all `AGENTS.md` files concise (under ~120 lines); put detailed specs in `*/docs/`, not in `AGENTS.md`.

## Code-to-Doc Mapping

| Changed Code Path | Docs to Check / Update |
|-------------------|------------------------|
| `web/src/components/**`, `web/src/hooks/**` | Matching module in `web/docs/components/*.md` (see `web/docs/COMPONENTS.md` index) |
| `web/src/store/**` | `web/docs/state/DATASTORE_ARCHITECTURE.md`, `web/docs/state/OFFLINE_AND_SYNC_QUEUE.md` |
| `web/src/lib/crypto*`, `e2eeFraming*` | `web/docs/crypto/*`, `core/docs/integration/CROSS_LAYER_PARITY.md` |
| `web/src/app/**`, `web/src/lib/designTokens.ts` | `web/docs/ARCHITECTURE.md`, `web/docs/DESIGN_SYSTEM.md` |
| `cloud/internal/api/**` | External `/api/v1`: edit `web/src/lib/apiDocs/content*.ts` + regenerate `docs/API.md`; internal: `cloud/docs/api/01-rest-api-specification.md`, `cloud/docs/API.md` |
| `cloud/internal/store/sqlite.go`, `cloud/internal/db/**` | `cloud/docs/database/01-schema-reference.md`, `cloud/docs/DATABASE.md` |
| `cloud/internal/store/blob.go` | `cloud/docs/storage/01-blob-storage-engine.md` |
| `core/crates/tide-core/**`, `core/crates/tide-daemon/**` | `core/docs/crates/TIDE_CORE.md`, `core/docs/crates/TIDE_DAEMON.md`, `core/docs/specs/*` |
| `mcp/src/tools/**` | `mcp/README.md` (tool count & names) |
| `android/app/**`, `web/src/lib/androidBridge.ts` | `android/README.md` (bridge API & behavior) |

## Verification

- Confirm no broken relative paths in modified docs.
- Confirm no `AGENTS.md` grew bloated or duplicated full specs.
