---
name: tide-gotchas
description: >-
  Use when debugging non-obvious failures, or before modifying E2EE crypto,
  mobile touch/drag gestures, mobile UI/back-navigation/mockups, SQLite/WAL,
  Yjs CRDT sync, Rust MCP stdio, or Android WebView/Passkeys in Tide.
---

# Tide Gotchas & Debugging Playbooks

## 1. Web & Mobile Touch

| Symptom | Cause | Fix |
|---------|-------|-----|
| Ghost calendar events remain after mobile drag | `setEvDrag(null)` batched asynchronously | Wrap `setEvDrag(null)` in `flushSync(() => setEvDrag(null))` inside `touchend` handlers |
| Changing `touchAction` during drag has no effect | Browser evaluates `touchAction` once at `touchstart` | Set final `touchAction` before/at `touchstart` |
| iOS scroll freezes after drag `preventDefault()` | `UIScrollView` stays locked after cancelled touch | Jiggle `scrollRef.scrollTop ± 1` on `touchend` |
| 3-slide infinite carousel snaps visibly | State update and `scrollLeft` reset out of sync | Check `flushSync(() => setActiveDate(...))` before resetting `scrollLeft` in `handleInfScroll` |
| `npm run lint` reports 557 errors | Grandfathered `any`/unused-var errors (exits 0) | Do not "fix" unrelated files; ensure 0 *new* `any` types in your diff |

## 2. E2EE & Cross-Layer Crypto Parity

- **Dual web crypto libs:** Both `web/src/lib/crypto.ts` (v1 helpers) and `web/src/lib/cryptoV2.ts` (DEK wrap/unwrap) are in active use. Never delete either.
- **Exact parity invariants** (`web/` ↔ `cloud/` ↔ `core/` — see `core/docs/integration/CROSS_LAYER_PARITY.md`):
  - **PBKDF2:** SHA-256, `600,000` iterations (`100,000` legacy fallback), 32-byte key, 16–32 byte salt.
  - **AES-256-GCM:** 12-byte IV, 16-byte appended auth tag, AAD = `UTF8(fileId) || msgType (1B) || keyEpoch (4B uint32 BE)`.
  - **Minimum WebSocket frame:** `33` bytes (`MIN_ENCRYPTED_FRAME_LEN` = 17B header + 16B tag). Reject shorter frames immediately.
  - **RSA-OAEP:** 4096-bit, `F4` (65537), SHA-256, empty label.
  - **Blind indexing:** HMAC-SHA256 on normalized lowercased trimmed identifiers.

## 3. Cloud (`cloud/`) & SQLite

| Symptom | Cause | Fix |
|---------|-------|-----|
| Server exits immediately on startup | Missing `.env` or `JWT_SECRET` | Copy `cloud/.env.dev` to `cloud/.env` and set `JWT_SECRET` |
| Old trashed files vanish | Hourly GC worker in `main.go` | Expected: `PurgeOldTrashedFiles()` deletes trash older than 7 days |
| Dev quick-login missing or active | Controlled by `DEV_MODE=true` + `NEXT_PUBLIC_DEV_MODE=true` | Verify env vars in Docker/PowerShell (`README-DEV.md`) |
| Schema mismatch on existing DB | Non-backward-compatible DDL edit | Keep `cloud/internal/store/sqlite.go` migrations strictly additive/compatible |

## 4. Core (`core/`) & MCP

- **MCP stdio hangs / JSON parse errors:** `tide-daemon` uses `stdout` exclusively for JSON-RPC. Any `println!` or stdout log corrupts the stream — route all logs to `stderr` or `~/.tide/logs/daemon.log`.
- **SQLite corruption / lock / sync stall (`~/.tide/local.db`):**
  1. Run `PRAGMA integrity_check;`, `PRAGMA quick_check;`, and `PRAGMA foreign_key_check;`.
  2. Inspect `sync_queue` and `session.json`.
  3. Follow `core/docs/guides/TROUBLESHOOTING.md`.

## 5. Android (`android/` vs `sys/android/`)

- **Wrong Android folder:** `android/` is the git-tracked Kotlin WebView wrapper (`rocks.hrw.tide`). `sys/android/` is the gitignored native Jetpack Compose app (`com.tide.android`).
- **Passkeys fail in Android WebView:** Signing cert SHA-256 must match both `web/public/.well-known/assetlinks.json` and `cloud/internal/api/passkey.go` (`ANDROID_PASSKEY_ORIGINS`).
- **In-app APK update rejected:** Must be signed with the exact same keystore (`~/.android/debug.keystore`) and update both `web/public/tide.apk` and `web/public/android-version.json`.

## 6. Mobile UI, Mockups & Refactoring Principles (Do / Don't)

- **Verify capabilities before mocking UI:** Always scout backend/API capabilities before putting action buttons in a mockup. Never invent unsupported actions (e.g. SMTP send/reply when the layer is IMAP read/manage-only).
- **Mockup first for visual changes, iterate incrementally:** For non-trivial mobile redesigns, build a self-contained interactive HTML mockup in `docs/mockups/` (Light/Dark toggle + real sample data) first. When refining it, use targeted edits instead of full-file overwrites.
- **Wire every mobile overlay & sub-view into `useBackLayer`:** Every drawer, sheet, modal, and in-tab detail view must register a `useBackLayer` hook **unconditionally before early returns** (gated via `isActive && open`), so edge-swipe / hardware Back steps back one level at a time instead of jumping to a start page.
- **Protect shared Desktop/Mobile components:** Use explicit opt-in props (e.g. `compactMobile`) when redesigning mobile views inside shared components like `MailReader`, leaving desktop rendering untouched.
- **Check the whole file before pruning imports & unify color resolution:** In multi-component files, verify symbol usage across the entire file before removing imports. Resolve preview and picker colors through the exact same palette helper (`paletteFor` / `resolveCategoryForPalette`) so initial states match.
- **Match Tide mobile geometry & keep content breathable:** Align floating mobile action bars to `MobileBottomNav` proportions (`h-[62px] rounded-[24px]` + `52×52` side button), avoid redundant double headers, and keep side padding minimal on mobile content readers.
