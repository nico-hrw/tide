# TIDE Components — Stores, Libs, Offline & Backend Handlers

> Part of [COMPONENTS.md](../COMPONENTS.md).

## Stores (Zustand)

| Store | File | State |
|-------|------|-------|
| useDataStore | `web/src/store/useDataStore.ts` | Notes, events, tasks, activeNoteId, crypto keys, lazy dir loading. GCal event metaData includes `gcal_calendar_id` (from `public_meta.gcal_calendar_id`) so the field is accessible on event objects for filtering. |
| useDragGhost | `web/src/store/useDragGhost.ts` | Calendar drag ghost position |
| useSocialStore | `web/src/store/useSocialStore.ts` | Contacts, messages |
| useActivityStore | `web/src/store/useActivityStore.ts` | Home activity feed: loaded page (cursor paging), sources, active tab (`all` / `source:<id>` / `local:<kind>`), unread count; optimistic read/archive/delete; `applyRealtime` for the SSE events `activity_created/updated/deleted` (wired in `useRealtimeSync`). |
| useLinkStore | `web/src/store/useLinkStore.ts` | Graph link cache |
| useReferenceStore | `web/src/store/useReferenceStore.ts` | Backlink reference tracking |
| useJobPlannerStore | `web/src/store/useJobPlannerStore.ts` | Job & Study planner module state |
| useIslandStore | `web/src/components/extensions/smart_island/useIslandStore.tsx` | Smart island state |


## Lib Utilities

| Module | File | Role |
|--------|------|------|
| tagFilter | `web/src/lib/tagFilter.ts` | Todo tag filter (`TagFilter`, `matchesTagFilter` OR semantics, `pruneTagFilter` drops deleted ids). State lives in ui slice `todoTagFilter`. |
| TodoTagFilterPanel | `web/src/components/Todo/TodoTagFilterPanel.tsx` | Multi-select tag filter + "Ohne Tag" in the todo filter popover. |
| TagPicker | `web/src/components/Tags/TagPicker.tsx` (+ `TagPickerPanel.tsx`) | Compact tag field: selected tags as removable chips (selection order) plus a `+ Tag` button opening a searchable `role=listbox` panel (portaled, fixed-positioned, flips upward near the viewport bottom so overflow-hidden ancestors cannot clip it). Rows toggle tags and keep the panel open; a `Neu anlegen »query«` row appears when `canCreateTag` (trimmed, double-submit guarded, returned id appended; input kept if creation returns nothing). Keyboard: arrows, Enter, Escape; outside mousedown closes. Props `tags`, `value`, `onChange`, `onCreate`, `compact` (spacing only). Helpers `filterTagsByQuery`/`canCreateTag` in `lib/tags.ts`. No "Ohne Tag" chip. |
| NoTagConfirm | `web/src/components/Tags/NoTagConfirm.tsx` | Inline row "Ohne Tag speichern?" with buttons "Ohne Tag speichern" (`onConfirm`) and "Tag wählen" (`onChoose`). |
| useTagCreate | `web/src/components/Tags/useTagCreate.tsx` | `useTagCreate()` returns a creator over `useTagRegistry(...).ensureTag` (reuses same normalized name, dedupes in-flight) backed by `TagCreateProvider`, mounted in `app/page.tsx` with `handleCreateEventGroup`. Pass the result as `TagPicker.onCreate`. |
| useTodoTags | `web/src/components/Todo/useTodoTags.ts` | Tag registry hook for todos (`tags`, `resolve`, `ensureTag` reuses by normalized name and dedupes in-flight creations). |
| designTokens | `web/src/lib/designTokens.ts` | Global visual constants — import `DT` for glass, chip, radius, blur, accent, cardBg, mutedText, primaryText. Always use this instead of inline values. |
| apiFetch / getApiBase | `web/src/lib/api.ts` | All HTTP calls to Go backend |
| crypto (v1) | `web/src/lib/crypto.ts` | AES-GCM + RSA E2E encryption |
| cryptoV2 | `web/src/lib/cryptoV2.ts` | Newer crypto primitives |
| idb | `web/src/lib/idb.ts` | IndexedDB wrapper (offline cache) |
| searchIndex | `web/src/lib/searchIndex.ts` | Client-side full-text search |
| shareLogic | `web/src/lib/shareLogic.ts` | Share key wrapping logic |
| calendarUtils | `web/src/lib/calendarUtils.ts` | Date/time helpers for calendar |
| icsParser | `web/src/lib/icsParser.ts` | RFC 5545 `.ics` calendar file parser for event import |
| calendarImporter | `web/src/lib/calendarImporter.ts` | Batch encryption and upload utility for imported calendar events |
| dateParser | `web/src/lib/dateParser.ts` | Natural language date parsing |
| timeParser | `web/src/lib/timeParser.ts` | Time string parsing |
| i18n | `web/src/lib/i18n.ts` | Localisation |
| diff | `web/src/lib/diff.ts` | 4-stage Myers diff + semantic cleanup + rich TipTap plain-text extraction |
| noteBackupCascade | `web/src/lib/noteBackupCascade.ts` | GFS rolling 6-tier snapshot cascade with deduplication |


## Offline-Spiegel (lib/offline)

`apiFetch` spiegelt erfolgreiche GET-Antworten (so wie der Server sie liefert, zusätzlich mit dem gerätelokalen Cache-Key aus `offlineCacheCrypto` versiegelt) in IndexedDB unter `api_cache_u:<userId>:<endpoint>`; Wert enthält Zeitstempel. Fällt der Abruf aus (Netzfehler oder 502/503/504), liefert `serveFromMirror` den Stand desselben Nutzers (Header `X-Tide-Offline`, `X-Tide-Cached-At`) und feuert `tide-offline` mit `{ cachedAt }`; `CloudStatusBanner` zeigt "Offline – Stand von ...". Nie gespiegelt: Mutationen, Auth-Endpunkte, URLs mit `token=`. Ohne Nutzer-ID wird weder gespiegelt noch ausgeliefert. `clearAllSessionData` löscht den Spiegel aller Nutzer. `CloudStatusBanner` fordert still `navigator.storage.persist()` an. Schreiben offline: unverändert die bestehende `syncQueue` (keine neue Warteschlange).

**Live-only (`offline: 'never'`):** Teilen, Entziehen, Share-Listen, Kontaktliste im Teilen-Dialog und die Regeldatei der Kalenderfreigaben (`createEncryptedSingletonStorage` mit `liveOnly`) rufen `apiFetch` mit `{ offline: 'never' }` auf: keine Spiegel-Antwort (auch nicht bei 502-504), keine Warteschlange mit erfundener 200-Antwort; bei Netzfehler wird der echte Fehler geworfen. Ein nicht gesendeter Revoke bleibt dadurch in `pendingRevoke` bzw. im Mention-Eintrag und wird beim nächsten Online-Lauf wiederholt.


## Go Backend Handlers

| Handler | File | Endpoints |
|---------|------|-----------|
| Auth | `cloud/internal/api/auth.go` | POST /api/auth/* |
| Passkeys | `cloud/internal/api/passkey.go`, `passkey_handlers.go`, `passkey_login.go` | GET /api/v1/auth/passkeys, POST /api/v1/auth/passkey/{register/options,register/finish,delete,login/options,login/verify} via go-webauthn. Store: `cloud/internal/store/sqlite_webauthn.go`. |
| Vault recovery | `cloud/internal/api/auth_recovery.go`, `auth_challenge.go`, `auth_notify.go` | GET/PUT /api/v1/auth/recovery-vault, POST /api/v1/auth/key-challenge, POST /api/v1/auth/replace-vault (fresh session ≤ 10 min + key proof, 24 h replace cooldown, notice mail). Store: `cloud/internal/store/sqlite_recovery.go`. |
| Files | `cloud/internal/api/files.go` | GET/POST/PUT/DELETE /api/files — 50 MB cap |
| Links | `cloud/internal/api/links.go` | GET/POST/DELETE /api/links |
| Events | `cloud/internal/api/events.go` | Calendar events |
| Tasks | `cloud/internal/api/tasks.go` | Task CRUD |
| Messages | `cloud/internal/api/messages.go` | Chat messages |
| WebSocket | `cloud/internal/api/websocket.go` | Real-time WS hub |
| Contacts | `cloud/internal/api/contacts.go` | Social contacts |
| Profiles | `cloud/internal/api/profiles.go` | Public profiles |
| Finance | `cloud/internal/api/finance.go` | Finance extension |
| Tabs | `cloud/internal/api/tabs.go` | Browser-style tabs state |
| Extensions | `cloud/internal/api/extensions.go` | Extension toggle |
| Middleware | `cloud/internal/api/middleware.go` | Auth middleware (JWT) |
