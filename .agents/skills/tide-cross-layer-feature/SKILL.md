---
name: tide-cross-layer-feature
description: >-
  Use when planning or implementing a feature that spans multiple Tide layers
  (Cloud Go API, Web Next.js/Zustand UI, Rust Core, TypeScript MCP server, or
  Android bridge) to preserve Zero-Knowledge invariants and cross-layer parity.
---

# Tide Cross-Layer Feature Checklist

## 1. Determine Impacted Layers

| Change Type | `cloud/` | `web/` | `mcp/` | `core/` | `android/` |
|-------------|:--------:|:------:|:------:|:-------:|:----------:|
| Internal UI-only tweak | | X | | | |
| New persisted encrypted entity/field | X | X | | (if synced) | |
| External PAT API (`/api/v1`) addition | X | | X | (if MCP parity) | |
| Crypto / framing / key-hierarchy change | X | X | | X | |
| Mobile notification / widget payload | | X | | | X |

## 2. Non-Negotiable Zero-Knowledge Invariants

- **Server (`cloud/`) is Zero-Knowledge:** Never send, store, or log plaintext note/event/todo content or unwrapped DEKs. Use `secured_meta` encrypted blobs and HMAC-SHA256 blind indexes where lookup is needed.
- **Byte-level parity:** Any cryptographic or binary framing change must match `core/docs/integration/CROSS_LAYER_PARITY.md` across `web/`, `cloud/`, and `core/`.

## 3. Recommended Implementation Order

1. **Cloud DB & Models (`cloud/internal/store/sqlite.go`, `cloud/internal/db/`):** Additive, backward-compatible migrations.
2. **Cloud API (`cloud/internal/api/`, `cloud/cmd/server/main.go`):** Handlers, auth/PAT scopes, SSE/WS events if realtime.
3. **Web Types, API & Store (`web/src/types/`, `web/src/lib/api.ts`, `web/src/store/`):** Use `apiFetch` and optimistic updates.
4. **Web UI (`web/src/components/`):** Use `designTokens.ts`, no new `any`, keep files < 500 lines.
5. **External MCP (`mcp/src/client.ts`, `mcp/src/tools/*.ts`, `mcp/src/server.ts`):** Update `zod` schemas and `vitest` tests if `/api/v1` changed.
6. **Rust Core (`core/crates/tide-core/`, `tide-daemon/`):** Sync models, SQLite storage, and `mcp.rs` if offline/daemon parity is required.
7. **Android (`web/src/lib/androidBridge.ts`, `android/.../TideBridge.kt`):** Only if native bridge/widgets/notifications are affected.

## 4. Per-Layer Verification & Docs

Run verification in every touched module (see root `AGENTS.md` Quick Verify Commands), then run the `tide-doc-maintenance` skill to update affected docs.
