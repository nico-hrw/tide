# `core/` — Rust Core & Daemon Guide

> Rust workspace (`crates/tide-core`, `crates/tide-daemon`), `rusqlite` (bundled SQLCipher), `tokio`, `aes-gcm`, `rsa`, `pbkdf2`, `sha2`, `clap`, Stdio MCP server.

## Build & Verify Commands

```bash
cd core && cargo check
cd core && cargo test
cd core && cargo build
```

## Directory Map

| Crate / File | Responsibility |
|--------------|----------------|
| `core/Cargo.toml` | Workspace definition & shared crypto/SQLite/async deps |
| `core/crates/tide-core/src/lib.rs` | Core library entry & exports |
| `core/crates/tide-core/src/crypto.rs` | PBKDF2, AES-256-GCM, RSA-OAEP, blind-index primitives |
| `core/crates/tide-core/src/db.rs` | Local SQLite/SQLCipher storage, FTS5, `sync_queue` |
| `core/crates/tide-core/src/sync.rs` | Cloud sync engine & reconciliation |
| `core/crates/tide-daemon/src/main.rs` | CLI & daemon entry point |
| `core/crates/tide-daemon/src/mcp.rs` | Stdio MCP 2.0 server |

## Rules & Invariants

- **Byte-level crypto parity:** All framing, KEK derivation (PBKDF2 SHA-256, 600k/100k), AEAD (AES-256-GCM 12B IV + 16B tag + AAD), and RSA-OAEP (4096-bit SHA-256) must stay byte-identical with `web/` and `cloud/`. See `core/docs/integration/CROSS_LAYER_PARITY.md`.
- **Stdio MCP stdout purity:** `tide-daemon` speaks JSON-RPC over `stdout`. **All** logs, tracing, and diagnostics MUST go to `stderr` or `~/.tide/logs/daemon.log` — never `println!` to `stdout`.

## Known Gotchas

- **Local storage paths:** `~/.tide/local.db` (plus `-wal` and `-shm` in WAL mode) and `~/.tide/session.json`.
- **SQLite / Sync diagnostics:** Use `PRAGMA integrity_check;`, `PRAGMA quick_check;`, `PRAGMA foreign_key_check;`, and inspect `sync_queue`. Full playbook: `core/docs/guides/TROUBLESHOOTING.md`.

## Docs & Skills

- Docs live in `core/docs/` (`specs/`, `integration/`, `guides/`, `crates/`). Use `tide-docs-nav` for routing and `tide-gotchas` for troubleshooting.
