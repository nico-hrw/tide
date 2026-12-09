---
name: tide-docs-nav
description: >-
  Use when locating documentation, architecture specs, API references, database
  schemas, or subsystem guides in Tide so you read only the exact relevant file
  or section instead of scanning the repository.
---

# Tide Documentation Navigator

## Hard Token-Saving Rules

1. **Ignore duplicate/noisy directories** during search and glob:
   - `tide-dev/` (separate `dev` worktree), `.claude/worktrees/`, `.agent_comm/`, `backups/`, `docs/inspo/`, `docs/mockups/`, `node_modules/`, `.next/`.
2. **Never full-read oversized generated docs:**
   - `docs/API.md` (55 KB) is auto-generated from `web/src/lib/apiDocs/content*.ts`. Read the matching modular TypeScript file below or grep `^## ` headings.
   - `web/docs/COMPONENTS.md` is a slim index pointing to 6 thematic files in `web/docs/components/`.
3. **Read only the matching row** from the tables below.

## Web (`web/docs/`)

| Topic | File |
|-------|------|
| Overview, conventions, design system, notes | `web/docs/ARCHITECTURE.md`, `web/docs/CONVENTIONS.md`, `web/docs/DESIGN_SYSTEM.md`, `web/docs/NOTE_SPECIFICATION.md` |
| Component index (slim router) | `web/docs/COMPONENTS.md` |
| Components: Layout, Dashboard, Navigation | `web/docs/components/LAYOUT_AND_NAVIGATION.md` |
| Components: Editor, Canvas, Bundles | `web/docs/components/EDITOR_AND_CANVAS.md` |
| Components: Calendar, Google Sync, Todos | `web/docs/components/CALENDAR_AND_TODOS.md` |
| Components: Smart Island, Mail, Extensions | `web/docs/components/SMART_ISLAND_AND_EXTENSIONS.md` |
| Components: Chat, Social, Sharing, Settings, Auth | `web/docs/components/SOCIAL_SHARING_AND_AUTH.md` |
| Components: Stores, Libs, Offline, Go Handlers | `web/docs/components/STATE_LIBS_AND_BACKEND.md` |
| Calendar (desktop, mobile touch, iCal) | `web/docs/calendar/DESKTOP_CALENDAR_ENGINE.md`, `web/docs/calendar/MOBILE_TOUCH_GESTURES.md`, `web/docs/calendar/RECURRENCE_AND_ICAL.md` |
| Canvas & Pencil ink | `web/docs/canvas/XYFLOW_CANVAS_ARCHITECTURE.md`, `web/docs/canvas/PENCIL_INK_AND_SIDECARS.md` |
| E2EE, keys, sharing, vault/PIN | `web/docs/crypto/E2EE_KEY_HIERARCHY.md`, `web/docs/crypto/COLLABORATIVE_CRDT_E2EE.md`, `web/docs/crypto/SHARING_AND_RE_ENCRYPTION.md`, `web/docs/crypto/VAULT_AND_PIN_SECURITY.md` |
| TipTap editor, blocks, mentions, history | `web/docs/editor/TIPTAP_EXECUTION_MODES.md`, `web/docs/editor/BLOCK_ID_AND_DEEP_LINKING.md`, `web/docs/editor/MENTIONS_AND_REFERENCES.md`, `web/docs/editor/VERSION_HISTORY_DIFFING.md` |
| Extensions (Activity, Jobs, Mail, Smart Island) | `web/docs/extensions/ACTIVITY_FEED.md`, `web/docs/extensions/JOB_PLANNER_AND_SURVEYS.md`, `web/docs/extensions/MAIL_PLUGIN.md`, `web/docs/extensions/SMART_ISLAND_ENGINE.md` |
| State & offline sync queue | `web/docs/state/DATASTORE_ARCHITECTURE.md`, `web/docs/state/OFFLINE_AND_SYNC_QUEUE.md` |
| Bundles, vault export, tasks | `web/docs/schemas/TIDE_BUNDLE_SPECIFICATION.md`, `web/docs/schemas/VAULT_EXPORT_FORMAT.md`, `web/docs/tasks/TASK_HIERARCHY_AND_BATCHING.md` |

## Cloud (`cloud/docs/`)

| Topic | File |
|-------|------|
| Overview, system flow, API module | `cloud/docs/ARCHITECTURE.md`, `cloud/docs/SYSTEM_FLOW.md`, `cloud/docs/API.md`, `cloud/docs/API_MODULE.md`, `cloud/docs/DATABASE.md` |
| REST API & system architecture | `cloud/docs/api/01-rest-api-specification.md`, `cloud/docs/architecture/01-system-overview.md`, `cloud/docs/architecture/02-database-concurrency.md`, `cloud/docs/architecture/03-zero-knowledge-cryptography.md` |
| Auth, sessions, PATs, ACL, rate limits | `cloud/docs/auth/01-authentication-and-sessions.md`, `cloud/docs/auth/02-personal-access-tokens.md`, `cloud/docs/auth/03-access-control-and-sharing.md`, `cloud/docs/auth/04-rate-limiting-and-protection.md` |
| SQLite schema, migrations, indexes | `cloud/docs/database/01-schema-reference.md`, `cloud/docs/database/02-deterministic-migrations.md`, `cloud/docs/database/03-indexes-and-query-patterns.md` |
| Blobs, trash GC, backups | `cloud/docs/storage/01-blob-storage-engine.md`, `cloud/docs/storage/02-trash-retention-and-gc.md`, `cloud/docs/storage/03-backup-and-versioning.md` |
| Yjs CRDT, WAL, Quicknotes, SSE | `cloud/docs/sync/01-yjs-crdt-protocol.md`, `cloud/docs/sync/02-wal-and-compaction.md`, `cloud/docs/sync/03-quicknotes-engine.md`, `cloud/docs/sync/04-sse-event-stream.md` |
| Deployment, verification, push | `cloud/docs/operations/01-deployment-and-verification.md`, `cloud/docs/operations/push-notifications.md` |

## Core (`core/docs/`)

| Topic | File |
|-------|------|
| Architecture, CLI, session, build | `core/docs/ARCHITECTURE.md`, `core/docs/CLI_REFERENCE.md`, `core/docs/SESSION_MANAGEMENT.md`, `core/docs/BUILD_AND_DISTRIBUTION.md` |
| Crates (`tide-core`, `tide-daemon`) | `core/docs/crates/TIDE_CORE.md`, `core/docs/crates/TIDE_DAEMON.md` |
| Guides (testing & troubleshooting) | `core/docs/guides/TESTING_STRATEGY.md`, `core/docs/guides/TROUBLESHOOTING.md` |
| Cross-layer parity, offline, agent MCP | `core/docs/integration/CROSS_LAYER_PARITY.md`, `core/docs/integration/OFFLINE_FIRST.md`, `core/docs/integration/AGENT_INTEGRATION.md` |
| Specs (blocks, crypto, models, FTS, MCP, SQLite, sync) | `core/docs/specs/BLOCK_PROTOCOL.md`, `core/docs/specs/CRYPTO_SPECIFICATION.md`, `core/docs/specs/DATA_MODELS.md`, `core/docs/specs/FTS_AND_GRAPH.md`, `core/docs/specs/MCP_TOOLS.md`, `core/docs/specs/SQLITE_STORAGE.md`, `core/docs/specs/SYNC_PROTOCOL.md` |

## Cross-Repo & Other Modules

- **Full API Registry (`docs/API.md`, 55 KB — auto-generated, do not full-read):** Read the modular source under `web/src/lib/apiDocs/`:
  - Overview, Auth, Rights, Errors, Limits, Encryption: `web/src/lib/apiDocs/content.ts`
  - Notes: `web/src/lib/apiDocs/contentNotes.ts`
  - Events: `web/src/lib/apiDocs/contentEvents.ts`
  - Todos: `web/src/lib/apiDocs/contentTodos.ts`
  - Folders, Tags, Workspaces: `web/src/lib/apiDocs/contentOrganization.ts`
  - Settings & Token Info: `web/src/lib/apiDocs/contentSettings.ts`
- **Local Dev / Docker / Worktrees:** `README-DEV.md`
- **MCP Server Tools:** `mcp/README.md`
- **Android WebView & JS Bridge:** `android/README.md`
