# TIDE Components — Chat, Social, Sharing, Settings & Auth

> Part of [COMPONENTS.md](../COMPONENTS.md).

## Chat

| Component | File | Role |
|-----------|------|------|
| ChatPanel | `web/src/components/Chat/ChatPanel.tsx` | Main chat view (WebSocket-driven) |
| PartnerProfileHeader | `web/src/components/Chat/PartnerProfileHeader.tsx` | Contact header in chat |


## Social & Profile

| Component | File | Role |
|-----------|------|------|
| SocialHub | `web/src/components/Social/SocialHub.tsx` | Social hub / contacts, discover & requests management |
| SocialContactCard | `web/src/components/Social/SocialContactCard.tsx` | Contact card with status, actions, and menu |
| SocialSplitChat | `web/src/components/Social/SocialSplitChat.tsx` | Split chat container with contact list and chat panel |
| ProfilePage | `web/src/components/Profile/ProfilePage.tsx` | User profile view with public calendar integration, public document cards, and direct copy-to-vault actions |
| ProfileWeekCalendar | `web/src/components/Profile/ProfileWeekCalendar.tsx` | Interactive 7-day public calendar view with event adoption support |
| Avatar | `web/src/components/Profile/Avatar.tsx` | User avatar display |


## Sharing

| Component | File | Role |
|-----------|------|------|
| ShareModal | `web/src/components/ShareModal.tsx` | Share a note with another user |
| ShareManagementPanel | `web/src/components/ShareManagementPanel.tsx` | Manage existing shares |
| ShareManagementModal | `web/src/components/Modals/ShareManagementModal.tsx` | Modal wrapper for share mgmt |
| VisibilityBadge / visibilityState | `web/src/components/Visibility/VisibilityBadge.tsx`, `visibilityState.ts` | Small icon (lock = private, people count = shared, globe = public) derived by `getVisibilityState`; used in sidebar `FileItem`, `CalendarEventItem`, `TodoTreeItem`, `SaveStatusMenu` and `CalendarGroupsSection`. Inherits the text colour. Indicator spots pass `hideWhenPrivate`, so private (the default) shows nothing; only `SaveStatusMenu` always shows the state. |
| MentionMenuChrome / mentionGroups | `web/src/components/extensions/MentionMenuChrome.tsx`, `mentionGroups.ts` | Chrome of the `@` menu (filter chips Alle/Notizen/Termine/Personen/…, group headers) and the grouping logic. Contacts appear only for a non-empty query and are not offered in quicknotes. |
| islandSearch / islandEnter | `web/src/components/island/islandSearch.ts`, `islandEnter.ts` | Smart Island is search-first (notes, events, todos), create is secondary. Enter opens only on an explicit pick (arrows/click) or an exact case-insensitive title match, otherwise it creates; Ctrl+Enter always creates. | `buildIslandSearchItems` yields one result per thing from the real store data: a note only as note, an event only as event (recurrence instances collapse to the base id), a todo with an existing calendar entry (`linkedTaskId` found in `tasks`) only as todo, ids that are both event and note count as the event, non-note types (`event`, `index`, `views`, ...) are never notes. No row offers a target that does not exist.
| monthEventOrder | `web/src/components/Calendar/monthEventOrder.ts` | Month view ordering: todos first (no colour bar), then events early to late. |
| MentionShareToast | `web/src/components/Editor/MentionShareToast.tsx` | Hint next to a new @-contact chip: "Mit {Name} geteilt · Ansehen ▾ · Rückgängig", failed (retry) or blocked reason; mounted in `Editor.tsx` |
| ContactMentionChip / ContactProfileCard | `web/src/components/Editor/ContactMentionChip.tsx`, `ContactProfileCard.tsx` | Chip for `@contact` mentions (avatar + live name, grey "nicht geteilt" when `shareable === false`); click opens a card with "Profil öffnen" which dispatches `tide:open-profile` (handled in `useDashboardListeners`). Rendered by `MentionNodeView` for `type === 'contact'`. The card is a `Popover` anchored to the chip button (props `anchor`, `onClose`) |
| mentionShare (lib) | `web/src/lib/mentionShare.ts` | @-contact mention shares the note ("view", owner only), undo/revoke, chip-deletion revoke question; counts in `useMentionShareStore` (`localStorage` `tide_mention_shares`) |
| CalendarShareDialog / CalendarShareForm | `web/src/components/Settings/calendar/CalendarShareDialog.tsx`, `CalendarShareForm.tsx` | Dialog shell (re-reads the rules first, error + retry) and form. | "Kalender „X“ teilen": people with Ansehen/Bearbeiten, "@ Kontakt hinzufügen", "Neue Termine automatisch teilen", status/progress line with retry. Opened by the share button in `CalendarGroupsSection` (which shows a `VisibilityBadge` people count per shared group) |
| EventMentionField | `web/src/components/Calendar/EventMentionField.tsx` (logic: `lib/eventMentions.ts`, `lib/eventMentionShare.ts`) | Description textarea with `@` contact picker (combobox/listbox), "Mit" chip row, share hint via `MentionShareToast` (`onUndo`/`onRetry`/`zIndex` props). A pick shares the event with `view` (owner only, never when `private`). Mentions are stored inline in the description as `[@name](tide://contact/<id>)`; the textarea shows `@name`. Used in `EventPopover` and `MobileEventEditSheet` (not for drafts). Todo-list tasks (`/api/v1/todos`) are not files and cannot be shared |
| SharePeopleList / ShareOriginLabel / shareOrigins | `web/src/components/Share/SharePeopleList.tsx`, `ShareOriginLabel.tsx`, `shareOrigins.ts` | Person list of `ShareModal`: owner row first, per person an origin line (`Über @-Erwähnung` from `useMentionShareStore.origin`, `Aus Kalender „X“` from a calendar rule of a group the event belongs to), rights menu Ansehen/Bearbeiten, `Darf weiterteilen` under "Mehr" (maps to the `share` permission). Only the owner gets controls. Also used for the origin line in `ShareManagementPanel` |
| EventPrivateToggle | `web/src/components/Calendar/EventPrivateToggle.tsx` | Event lock "Privat halten" (`private` on the event) in the options of `EventPopover` (side card) and `MobileEditEventSheet` (popup, via `onSetPrivate`); asks, then revokes group recipients' shares of that event. Own events only |
| VaultExportSection | `web/src/components/Settings/account/VaultExportSection.tsx` | Settings > Account card "Alle Daten exportieren": runs `exportVault` (`web/src/lib/vaultExport/`), shows progress and downloads the ZIP. The report separates "Inhalt fehlt" (loss), "Zusatzdetails fehlen" (partial) and notes without loss, counted per cause (`export.kind.*`, from `manifest.summary`). Counts PIN-locked files on mount (`countPinProtected`) and offers an opt-in toggle (off by default; when on, the export button needs a second click). Format: `web/docs/schemas/VAULT_EXPORT_FORMAT.md` |
| VaultImportRow | `web/src/components/Settings/account/VaultImportRow.tsx` | Import half of the export card: choose ZIP, summary, confirm, progress, report. Runs `importVault` (`web/src/lib/vaultExport/importVault.ts`); resumable via a localStorage journal. Old style sidecars are merged into their note, old canvas images get new keys, PIN-skipped notes are listed as not imported |
| calendarShare / calendarShareActions (lib) | `web/src/lib/calendarShare.ts`, `calendarShareActions.ts` | Pure planner (`planGroupShares`, `applyGroupShares`, `shareNewEvent`, rule parsing) and the network side (owner-only, `performMessengerShare`, sequential with progress). Auto-share runs from `handleEventCreate` / `handleEventSave` when an event enters a group. Rules stored by `useCalendarShareStore` as one encrypted `calendar_shares` file per user |


## Settings

| Component | File | Role |
|-----------|------|------|
| SettingsModal | `web/src/components/Settings/SettingsModal.tsx` | Settings shell: sidebar groups (Persoenlich: Konto, Darstellung; Arbeitsbereich: Workspaces, Kalender, Tags, Notizen, Todos; Erweitert: Erweiterungen, Zugriff) plus separate bottom entry "Ueber Tide" (incl. Debug section). Mobile: list, then page with back. Pages in `Settings/pages/*`, building blocks in `Settings/ui/` (SettingsPage, SettingsSection, SettingsCard, SettingsRow, SettingsLinkRow, Toggle, Segmented, SelectField, ConfirmButton, PaletteDropdown). Nav data and legacy tab mapping: `settingsPages.ts`. Texts: `lib/i18n/settings*.{de,en}.ts` (typed SettingsKey, `useT`). Extensions: `Settings/extensions/` (catalog + search filter, list, subpage shell, `configs/*`; disabling needs a confirm step). Access: `Settings/access/` (scope plain-text mapping, token hooks/form), links to public `/docs/api`. |
| CalendarPage | `web/src/components/Settings/pages/CalendarPage.tsx` | Calendar settings (scroll/overlap mode, `PaletteDropdown` + event preview, week start, holidays, `.ics` import); no longer renders `CalendarGroupsSection` (tag management moved to `TagsPage`). |
| TagsPage | `web/src/components/Settings/pages/TagsPage.tsx` | Dedicated Tags settings page: inherit-calendar-palette toggle, tag color palette selector (`PaletteDropdown`), and expandable tag rows (`TagSettingsRow`; moved from `CalendarPage`). |
| TagSettingsRow | `web/src/components/Settings/tags/TagSettingsRow.tsx` | Expandable tag row with pattern/color picker, explicit visibility (`showInCalendar`, `hiddenByDefault`) and `colorOverride` toggles, share action (with `VisibilityBadge` count), and granular delete checkboxes (todos, events, notes). |
| PaletteDropdown | `web/src/components/Settings/ui/PaletteDropdown.tsx` | Custom dropdown displaying 5-color palette dots for selecting calendar/tag color palettes. |
| WorkspacesPage | `web/src/components/Settings/pages/WorkspacesPage.tsx` | Workspace (`safe`) management page with item counts, create/delete, and icon-only Star (default), Eye/EyeOff (shown), and Trash2 (delete) actions. |
| OfflineStorageSection | `web/src/components/Settings/about/OfflineStorageSection.tsx` | Block "Speicher auf diesem Gerät" in "Über Tide": belegt/Quota (`navigator.storage.estimate`), Status "dauerhaft gesichert" (`persisted`), Zeitpunkt des letzten Offline-Stands, Knopf "Offline-Daten löschen" (2-Schritt, nur aktueller Nutzer). Logik in `lib/offline/store.ts`. |
| AccessPage | `web/src/components/Settings/pages/AccessPage.tsx` | PAT management (Zugriff): plain-language rights (technical scope names unchanged in requests), calm token list, one-time secret copy, two-step revoke, link to `/docs/api`. events:write is marked planned (server has no write endpoints); notes:read/write are implemented. |
| BackupHistory | `web/src/components/BackupHistory.tsx` | Backup/restore UI |
| PasskeySection | `web/src/components/Settings/account/PasskeySection.tsx` (+ `useMailCode.ts`) | Konto → "Passkeys": list (name, added, last used), add (name → mail code → PIN → passkey with PRF envelope), remove (confirm → mail code → key proof). Hints for missing WebAuthn, missing PRF, server without passkey config. |
| RecoverySection | `web/src/components/Settings/account/RecoverySection.tsx` | Konto → "Wiederherstellungsschlüssel": status (`GET /auth/recovery-vault?status=1`), set up / renew via mail code (fresh session, `apiFetch` `keepSessionOn401`) → PIN → new secret → key proof → `PUT /auth/recovery-vault`; shows the secret once. See `docs/crypto/VAULT_AND_PIN_SECURITY.md`. |


## Auth (sign-up, unlock, vault recovery)

| Component | File | Role |
|-----------|------|------|
| Auth page | `web/src/app/auth/page.tsx` | Steps identifier → code → pin / details → recovery-key, plus pin-recovery. Over 500 lines (pre-existing), flagged for splitting. |
| AuthInputs | `web/src/components/Auth/AuthInputs.tsx` | `SegmentedDigitInput` (OTP/PIN boxes) and `ActionButton`, moved unchanged from the auth page. |
| RecoverySecretCard | `web/src/components/Auth/RecoverySecretCard.tsx` | Shows a recovery secret with "An mich selbst mailen" (`mailto:` draft, Tide sends nothing), copy, download (.txt). Optional translated labels. Secret only in props/state. |
| RecoveryKeyStep | `web/src/components/Auth/RecoveryKeyStep.tsx` | Step after sign-up; continue needs a confirmation, skip needs a second click after a loss warning. Only shown when the server answers `recovery_saved: true`. |
| PasskeyLoginButton | `web/src/components/Auth/PasskeyLoginButton.tsx` | "Mit Passkey anmelden" on the identifier step (only with WebAuthn, detected via `useSyncExternalStore` so SSR stays stable). Assertion + PRF → `login/verify` → envelope → `completeLogin`; failures fall back to mail code + PIN. |
| PinRecovery / VaultReplacedNotice | `web/src/components/Auth/PinRecovery.tsx` | "PIN vergessen?": recovery secret + new PIN twice → `recoverWithSecret` (local verify, key proof, `replace-vault`) → normal unlock. Accounts without recovery vault get an explanation (no reset). Notice shows `vault_replaced_at` (≤ 30 days) on the unlock step. |
| Recovery lib | `web/src/lib/recovery/` | `recoverySecret` (160-bit Crockford-Base32, tolerant input), `recoveryVault` (envelope list `{v:1, envelopes:[{kind:'mail-secret',…}]}`, PBKDF2 200k), `recoveryFlow` (PIN re-wrap, recover, settings set-up), `keyProof` (RSA-OAEP challenge), `recoveryApi`, `recoveryMail`. Uses `crypto.ts` exports only. Vitest: `lib/recovery/__tests__/`. |
| Passkey lib | `web/src/lib/passkey/` | `webauthnJson` (base64url conversion, never forwards extension results), `passkeySupport` (feature detection, PRF input/result), `passkeyEnvelope` (HKDF → AES-GCM envelope with key + e-mail), `passkeyFlow` (register, sign in, open vault for recovery), `passkeyApi`. Vitest: `lib/passkey/__tests__/`. |


## Security

| Area | File | Notes |
|------|------|-------|
| HTTP security headers | `web/next.config.ts` | `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `X-XSS-Protection`, **`Strict-Transport-Security`** (1y + preload), **`Content-Security-Policy`** on all Next.js routes. Go API also sets `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` via middleware. |
| Upload size limit | `cloud/internal/api/files.go` | `http.MaxBytesReader` caps file uploads at 50 MB; `CreateFile`/`UpdateFile` JSON bodies capped at 2 MB; auth endpoints capped at 4–512 KB. |
| SERVER_MASTER_KEY | `cloud/cmd/server/main.go` | Missing key = `log.Fatal` unless `TIDE_DEV_MODE=1`. Must be exactly 32 bytes. |
| JWT_SECRET | `cloud/internal/api/middleware.go` | `ValidateJWTSecret()` at startup — fatal if unset |
| Cookie security | `cloud/internal/api/auth.go` | `HttpOnly: true`; `Secure: true` when `X-Forwarded-Proto: https` header present or `HTTPS_MODE=1` env set |
| Rate limiting | `cloud/internal/api/auth.go` | In-memory per-IP/per-email token bucket: `/register` — 5 req/hr; `/request-otp` — 5 req/10 min (per email + per IP); `/verify-otp` — 10 req/5 min. Cleanup goroutine runs every 5 min. |
| OTP security | `cloud/internal/api/auth.go` | 6-digit numeric OTP (`crypto/rand`); 5-min expiry; never returned in HTTP response when `RESEND_API_KEY` is set; case-sensitive exact-match comparison; cleanup goroutine removes expired entries |
| Visibility validation | `cloud/internal/api/files.go` | `SetVisibility` rejects values other than `"public"` / `"private"` |
| Permission validation | `cloud/internal/api/files.go` + `store` | `UpdateSharePermission` validates `"view"` / `"edit"` / `"share"` at both handler and store layers |
| Error message sanitization | `cloud/internal/api/*.go` | All HTTP error responses use generic messages; internal details (UUIDs, emails, err.Error()) only go to server logs |
| GCal sync scope | `cloud/internal/gcal/gcal.go` | OAuth scope: `https://www.googleapis.com/auth/calendar` (full access required — narrower scopes cause some calendars to be omitted) |
| GCal HTTP client | `cloud/internal/gcal/gcal.go` | Custom `http.Client{Timeout: 30s}` — no unbounded hangs on Google API |
