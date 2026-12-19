# AGENTS — Operating Manual for AI Contributors

~ commit: true
~ push:   true

> Root router for Tide. Also referenced by `CLAUDE.md`. Read the relevant `<module>/AGENTS.md` when working inside a module.

## Module Map

| Module | Stack | Local Guide | Docs |
|--------|-------|-------------|------|
| `web/` | Next.js 16, React 19, TS, Zustand, TipTap 3, XYFlow | `web/AGENTS.md` | `web/docs/` |
| `cloud/` | Go 1.24, chi/v5, SQLite, Blob Store, SSE/WS | `cloud/AGENTS.md` | `cloud/docs/` |
| `core/` | Rust (`tide-core`, `tide-daemon`), SQLCipher, Stdio MCP | `core/AGENTS.md` | `core/docs/` |
| `mcp/` | TypeScript MCP Server (External API `/api/v1`) | `mcp/AGENTS.md` | `mcp/README.md` |
| `android/` | Kotlin WebView + JS Bridge (`rocks.hrw.tide`) | `android/AGENTS.md` | `android/README.md` |

Note: `sys/android/` is the gitignored native Jetpack Compose client (`com.tide.android`); `tide-dev/` is a separate Git worktree for branch `dev` (see `README-DEV.md`).

## Token-Saving Search & Ignore Rules

- **Never** search, glob, or edit inside `tide-dev/`, `.claude/worktrees/`, `.agent_comm/`, `backups/`, `docs/inspo/`, `docs/mockups/`, `node_modules/`, or `.next/`.
- **Never** full-read `docs/API.md` (55 KB, auto-generated) — read the relevant modular source in `web/src/lib/apiDocs/content*.ts` or grep headings (`^## `). Use `web/docs/COMPONENTS.md` as an index to `web/docs/components/*.md`, or use `tide-docs-nav`.

## Project Skills (`.agents/skills/`)

- `tide-docs-nav` — Topic-to-file documentation routing
- `tide-gotchas` — Known pitfalls & debugging playbooks across all layers
- `tide-doc-maintenance` — Which docs to update after code changes
- `tide-cross-layer-feature` — Multi-layer feature & Zero-Knowledge parity checklist
- `tide-git-branching` — Mandatory branching workflow (always branch off `main` for changes)
- `tide-deploy` — Fast production deploy to `root@hrw.rocks` (merge → WSL/Go build → `scp` → PM2)
- `tide-safe-deploy` — Hardened deploy with tests, disk gate, DB backup & log verification
- `performance-audit` / `performance-audit-html` — Live E2E/bundle/API performance audits

## Quick Verify Commands

```bash
# Web
cd web && npx tsc --noEmit && npm run lint 2>&1 | tail -5 && npm run build
# Cloud
cd cloud && go build ./... && go vet ./... && go test ./...
# Core (Rust)
cd core && cargo check && cargo test
# MCP
cd mcp && npm run build && npm test
# Android (Windows)
cd android && .\gradlew.bat assembleDebug
```

One-liner (Web + Cloud): `cd web && npx tsc --noEmit && cd ../cloud && go build ./... && go vet ./...`

## Rules (enforced — do not break)

1. **Behavior-preserving by default.** No runtime behavior changes unless explicitly requested.
2. **Read before editing.** Always read a file before modifying it.
3. **No new files unless necessary.** Prefer editing existing files.
4. **No secrets committed.** Never commit `.env`, tokens, or credentials.
5. **Typecheck must stay clean.** `tsc --noEmit` must return 0 errors.
6. **`apiFetch` for all HTTP.** Never call `fetch` directly in components.
7. **`designTokens` for all visuals.** Never hardcode colors, blur values, or radii.
8. **Keep files under 500 lines.** If a file grows past this, flag it for splitting.
9. **No `any` in new code.** Existing `any` errors are grandfathered; don't add more.
10. **Update docs when changing components.** `web/docs/COMPONENTS.md` indexes `web/docs/components/*.md`.

## What NOT to touch (without explicit instruction)

- `web/src/lib/crypto.ts` and `cryptoV2.ts` — encryption is load-bearing; any change can silently corrupt user data.
- `cloud/internal/store/sqlite.go` DDL — schema migrations must be backward compatible.
- `web/src/app/layout.tsx` PWA metadata — `apple-mobile-web-app-capable` and `viewport-fit=cover` are required for iOS home-screen mode.
- `web/public/manifest.json` — PWA install manifest.

## Commit style

```
<type>(<scope>): <short imperative description>

Types: feat, fix, refactor, docs, chore, style
Scope: web, cloud, core, mcp, android, docs (optional)

Examples:
  fix(web): clear evDrag before calling onEventUpdate
  docs: update ARCHITECTURE.md to reflect SQLite data layer
  chore: remove committed build artifacts from web/
```
