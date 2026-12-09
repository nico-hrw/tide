# TIDE Components — Calendar, Google Sync & Todos

> Part of [COMPONENTS.md](../COMPONENTS.md).

## Calendar

| Component | File | Role |
|-----------|------|------|
| CalendarView | `web/src/components/Calendar/CalendarView.tsx` | Main month/week view + global drag state |
| useWeekWindow | `web/src/components/Calendar/useWeekWindow.ts` | Virtual week window for the infinite week view: renders visible weeks ± 2 between spacer divs, scrolls on programmatic `date` changes, reports the center day after 150 ms scroll rest (no feedback loop), re-anchors beyond 26 weeks. Week math in `web/src/lib/calendarWeeks.ts`. |
| useFixedWeekNavigation | `web/src/components/Calendar/useFixedWeekNavigation.ts` | Fixed one-week mode (`calendarScrollMode === 'fixed'`): ←/→ (not in text fields) and horizontal wheel/touch gestures move `date` by ±7 days, one week per gesture via `swipeGate.ts` (80 px, 400 ms lock); disabled while an event is dragged. `CalendarView` renders one fluid-width week (`DayColumn fluid`), `useWeekWindow` is `enabled: false`. |
| CalendarToolbar | `web/src/components/Calendar/CalendarToolbar.tsx` | Title row, view-mode pills, import button and group chips extracted from `CalendarView`; shows prev / next / today buttons when `fixedWeekNav` is given. |
| ImportTagSettings | `web/src/components/Calendar/ImportTagSettings.tsx` | Vorschau-Schritt von `CalendarImportModal`: Pflicht-Haupt-Tag (bestehend oder neu, Vorbelegung Dateiname) und Filterregeln (`lib/importRules.ts`: Titel/Beschreibung beginnt mit/enthaelt -> Neben-Tag, `Vorschlag aus Titeln` aus `X:`-Praefixen; Regeln in localStorage `tide_calendar_import_rules`). Importer setzt `groupIds` (Haupt-Tag zuerst) und `parent_id`. |
| Tag-Farb-Override | `web/src/lib/tagColorOverride.ts` | Neben-Tags mit Schalter `Ueberschreibt Farbe des Haupt-Tags` (Einstellungen > Kalender > Tags, Store `calendarTagColorOverrideIds`, localStorage) ersetzen die Terminfarbe; angewandt in `useTagCalendarView`. |
| Termine eines Tags loeschen | `web/src/lib/deleteTagEvents.ts` | `Termine loeschen` im Tag-Stil-Panel: loescht alle eigenen Termine mit dem Tag (Haupt- oder Neben-Tag), der Tag bleibt. Verdrahtet in `Dashboard/DashboardModals`. |
| RecurrenceScopeDialog | `web/src/components/Calendar/RecurrenceScopeDialog.tsx` | Abfrage `Nur dieser Termin / Alle Wiederholungen / Abbrechen` fuer wiederholende Termine, einmal in `app/page.tsx` gemountet; angesprochen ueber `askRecurrenceScope` (`lib/recurrenceScopePrompt.ts`, null = abgebrochen oder kein Dialog). `handleEventSave` fragt beim Verschieben einer Wiederholung (`lib/recurrence.ts`): `Nur dieser` nimmt das Datum in `exdates` und legt eine eigene Kopie an, `Alle` verschiebt den Serienstart (und `exdates`/`recurrence_end`) um denselben Betrag. `handleDeleteEvent` fragt bei der ersten Wiederholung ebenso (absagen oder Serie loeschen). Mobile blendet `exdates` aus. |
| CalendarTagFilter | `web/src/components/Calendar/CalendarTagFilter.tsx` | Desktop toolbar tag filter: one `Tags` button (count of active filters) opening a searchable multi-select list incl. `Ohne Tag` and reset, plus removable chips for the active tags. Replaces the row of `CalendarTagPills` on desktop (mobile keeps the pills). |
| EventPopover (Termin-Popup) | `web/src/components/Calendar/EventPopover.tsx` | Coloured header (date button, ⋯, title, close ring in a notch), `ColorDrop`, Ganztägig/Uhrzeit switch + `DayBar`, one box with Workspace / tags / series, note. Beside it the `SideCard` shows options, date choice or time choice. Saves by itself; date and time save at once (not on occurrences). |
| PluginsMenu | `web/src/components/Layout/PluginsMenu.tsx` | `Plugins` button of the top bar with a panel of tiles (palette-coloured icon, title, hint, open-marker) and a footer for Variablen / Einstellungen. Used by `TabList`. |
| NoteIcon | `web/src/components/Icons/NoteIcon.tsx` | Tide's note icon (rounded card, three lines), same props as lucide icons; used for notes in the sidebar, tabs, @ menu, inline search and island. |
| useTextCollector | `web/src/hooks/useTextCollector.ts` | Type anywhere (no input focused, no dialog): the first printable key opens the island's quick capture via `smartIslandState` with the text so far; only while an island is on screen (`[data-island-state]`), otherwise the key is left alone. |
| CalendarTagPills | `web/src/components/Calendar/CalendarTagPills.tsx` | Multi-select tag filter pills (OR) with `Ohne Tag` and a reset chip, bound to the store `calendarTagFilter`; used by `CalendarToolbar` (desktop) and `MobileCalendarTab`. |
| CalendarViewsMenu | `web/src/components/Calendar/CalendarViewsMenu.tsx` | `Ansichten` dropdown: saved views (tag filter + mode; click applies via `lib/applyView.ts`), inline rename, two-click delete, `Aktuellen Filter speichern` (name only) and `Todos zu diesen Tags` (copies the pruned calendar filter to `todoTagFilter` and opens the todo list via the optional `onOpenTodos`; desktop dispatches `tide:navigate` with `{ tab: 'todos' }`, mobile switches tab). Used by `CalendarToolbar` and `MobileCalendarTab`. |
| useCalendarScroll | `web/src/components/Calendar/useCalendarScroll.ts` | Popover state + dismissal, `calendar:scroll-to` / `editingEventId` navigation, day-view initial scroll, `tide_calendar_scroll_y` persistence, visible range, directional "Today" button |
| WeekView | `web/src/components/Calendar/WeekView.tsx` | Week grid |
| DayColumn | `web/src/components/Calendar/DayColumn.tsx` | Single-day column (pure reflector, no drag logic) |
| DayEventsSkeleton | `web/src/components/Calendar/DayEventsSkeleton.tsx` | Three pulsing grey bars (fixed positions, `--hover-bg`) shown by `DayColumn` while `eventsLoaded` is false and the day has no events. `eventsLoaded` is set by `fetchDirectory(root)` / `loadAllMetadata` after the first response or on error. |
| CalendarEventItem | `web/src/components/Calendar/CalendarEventItem.tsx` | Event pill rendering. **Z-index overlap**: `zIndex = 10 + startMinutes` so later-starting events render on top of earlier ones when they overlap. |
| useSlotCreateGesture | `web/src/hooks/useSlotCreateGesture.ts` (+ `Calendar/slotResolvers.ts`) | **Touch create gesture** for the desktop calendar views used on tablets: double tap (2 taps within 300 ms, within 30 px) or long press (450 ms, finger moves at most 10 px) on an empty spot opens the normal create flow (`onEventCreate`, same as the "+" button / drag). Only `pointerType === "touch"`; mouse and pen keep click and drag. Week/day: grid cells carry `data-slot-grid="yyyy-MM-dd"` (set in `DayColumn`, missing when `readOnly`); minute = touched y floored to 15 min, 60 min long (clamped at midnight). Month: `data-month-day` on cells, 9:00-10:00 like "+". Existing events, buttons and popovers are skipped (`[data-event-id]`, `.event-item`, `button`, `[data-slot-ignore]`, ...). The gesture only listens (capture, never `preventDefault` on pointer events, no `touch-action` change), so scroll, swipes and `useCalendarTouch` stay untouched; it aborts on movement over the slop, `scroll`, `pointercancel`, a second finger, and a touch within 120 ms after a scroll (momentum stop). Feedback: faint highlight band after 160 ms (`--t2-accent`, no animation under `prefers-reduced-motion`) and `navigator.vibrate(30)` when it fires. The click following a created slot is swallowed once (no day open in tablet month). Month grid sets `touch-action: manipulation` (no double-tap zoom). Tablet month: a quick double tap now creates; a slower second tap still opens the day view. Mobile phone grids already had their own gestures (`MobileWeekGrid` long press / tap, day list double tap). Tests: `hooks/__tests__/useSlotCreateGesture.test.ts`. |
| DragGhost | `web/src/components/Calendar/DragGhost.tsx` | Visual ghost for creation drag |
| EventDragGhost | `web/src/components/Calendar/EventDragGhost.tsx` | Visual ghost for event move drag |
| Event form parts | `web/src/components/Calendar/eventForm/` + `EventPopoverParts.tsx` | Shared by `EventPopover` and `MobileEditEventSheet`: `ColorDrop`, `DayBar` (`dayBarEvents`: other workspaces grey), `DatePanel` (typed, month grid, scrollable years), `TimePanel`, `EventActions` ("Veröffentlichen" disabled until implemented), `EventRing`, `SideCard` (desktop only), `dateInput.ts` (pure, tested: typed dates/times, effect on start/end); `AllDaySwitch`, `WorkspaceRow`, `SeriesRows`. On the phone the side card content is a popup above the sheet. |
| EventPreview | `web/src/components/Calendar/EventPreview.tsx` | Compact event preview |
| MagnifiedEventView | `web/src/components/Calendar/MagnifiedEventView.tsx` | Precise-mode time magnifier |
| EventDock | `web/src/components/Calendar/EventDock.tsx` | Bottom dock for event list |
| MiniCalendar | `web/src/components/Calendar/MiniCalendar.tsx` | Thumbnail month picker with wheel scroll and touch swipe navigation over month title and days grid, and `onMonthChange` callback |
| QuickEventSheet | `web/src/components/Calendar/QuickEventSheet.tsx` | GCal-style quick-add **and edit** bottom sheet. `editEvent` prop pre-fills all fields for "Bearbeiten" flow; `onSave` always called, caller decides create vs update. Date chip opens `InlineCalendar`; **GCal range UX**: first tap = anchor (`pickerFirstClick=true`, picker stays open), second tap forward = extend range (Ganztags+allDay auto-enabled), tap at/before current start = collapse back to single day. Window never auto-closes in start-picker mode. Time row: clock icon independently toggles drum picker per side (side-by-side if both open); pickers use `DT.glass`, close on outside tap. **Calendar picker** next to Ganztags: fetches enabled calendars from `GET /api/v1/integrations/gcal/calendars` on open; only shown when at least one calendar is available; color dot + truncated name; deselectable via "Kalender entfernen". Note-link button: `NotePicker` (folder-organized, `type=note/canvas` only, deselectable, no recents). "Mehr Optionen": freq chips, interval ±stepper, weekday chips, end-condition; "Bis zum" uses `InlineCalendar`. All tokens from `DT`. `onSave` receives `{title, start, end, color, allDay, recurrence_rule?, linkedNoteId?, calendarId?}`. |
| ScheduleModal | `web/src/components/Calendar/ScheduleModal.tsx` | Batch event builder (group/theme, multi-event, recurrence, import/export) — accessed via SmartIsland edit or direct open |
| CalendarImportModal | `web/src/components/Calendar/CalendarImportModal.tsx` | Modal dialog for importing Google Calendar / RFC 5545 `.ics` calendar files into Tide's encrypted storage. Supports drag & drop file upload, event parsing preview, category selection, batch encryption/upload with progress feedback, and Google Calendar export instructions. Associated utilities: `web/src/lib/icsParser.ts` (RFC 5545 parser) and `web/src/lib/calendarImporter.ts` (batch encryption and file upload). |


## Calendar fixes (2026-12 batch)

| Component / module | File | Notes |
|--------------------|------|-------|
| useBackLayer / pushBackLayer | `web/src/lib/useBackLayer.ts` | Shared back-layer stack for the Android back gesture. Each open mobile overlay (event view/edit, create modal, context menu) and each mobile tab change pushes one history entry; one popstate listener pops the newest layer. Used by `MobileLayout.tsx` and `app/page.tsx` (profile overlay). |
| CalendarEventItem | `web/src/components/Calendar/CalendarEventItem.tsx` | No hover "×"/"···" any more (delete lives in the popup menu). Time: right-aligned inline for short events, bottom-right for events ≥ 35 min. Task blobs use the corner longhands (R/adjR), not the `borderRadius` shorthand. Important events of inactive workspaces render pale; click switches the active workspace. |
| DayBar | `web/src/components/Calendar/eventForm/DayBar.tsx` | 24 h bar: own blob in the event colour, other events of the day black (active workspace) or grey (other workspace), duration below the blob. |
| CalendarTagFilter | `web/src/components/Calendar/CalendarTagFilter.tsx` | Per-tag eye toggle hides a tag in the calendar only (`TagFilter.excluded`, see `isExcludedByTagFilter` in `lib/tagFilter.ts`). |

## Google Calendar Sync

| Component | File | Role |
|-----------|------|-------|
| GCal service | `cloud/internal/gcal/gcal.go` | OAuth URL generation (HMAC-signed state), token exchange + refresh, outbound push (`PushCreate/Update/Delete`), inbound polling (`StartPoller` → every 10 min). **Multi-calendar**: `syncAllCalendars` iterates all enabled calendars and calls `fullSyncCal`/`incrementalSyncCal` per-calendar with individual `syncToken`s. Loop prevention: outbound push returns early if `gcal_origin:true`. Dedup: `DeduplicateGCalEvents` + `DeleteWeekNumberEvents` (deletes "Kalenderwoche …" / "Week …" GCal markers) both run at sync start. `GCalIDExists` check before any create. Per-user sync mutex. **Calendar routing**: `TideEventMeta.CalendarID` (`gcal_calendar_id` in JSON) holds the target calendar; `CreateGCalEvent`/`UpdateGCalEvent`/`DeleteGCalEvent` prefer this field, fall back to `firstEnabledCalendarID`. **Outbound push**: `public_meta` now includes `title/start/end/allDay/color/gcal_calendar_id` for TIDE-created events so `PushCreate`/`PushUpdate` can push to the right calendar. **`upsertTIDEEvent` signature**: `(ctx, userID, gcalEv, calColor, calID string)` — `calID` is stored as `public_meta.gcal_calendar_id` on each inbound event. |
| GCal handler | `cloud/internal/api/gcal_handler.go` | `GET /connect`, `GET /callback` (redirects to `FRONTEND_URL/?gcal_connected=1`, default `http://localhost:3001`), `GET /status`, `DELETE /disconnect`, **`GET /calendars`** (list all calendars with enabled state), **`PATCH /calendars/{calendarId}`** (toggle calendar on/off). All under `/api/v1/integrations/gcal/`. |
| user_integrations table | `cloud/internal/store/sqlite.go` | Per-user GCal tokens: `access_token`, `refresh_token`, `token_expiry`, `calendars_json` (JSON array of `CalendarInfo`). Methods: `UpsertGCalIntegration`, `GetGCalIntegration`, `DeleteGCalIntegration`, `ListGCalIntegrations`, `GetFileByGCalID`, `GCalIDExists`, `DeduplicateGCalEvents`, `DeleteWeekNumberEvents`, `DeleteGCalEventsByCalendarID`. |
| Settings UI | `web/src/components/Settings/SettingsModal.tsx` | "Integrations" tab: connect button, status, **calendar list** with color dot + name + enable/disable toggle per calendar (fetched from `GET /calendars`, toggled via `PATCH /calendars/{id}`). `?gcal_connected=1` param triggers auto-refresh after 3 s. Calls `onCalendarToggle` prop after successful toggle. |

### Multi-calendar architecture

`calendars_json` column stores a JSON array of `CalendarInfo` structs:
```go
type CalendarInfo struct {
    ID        string `json:"id"`
    Name      string `json:"name"`
    Color     string `json:"color"`   // hex from GCal background color
    Enabled   bool   `json:"enabled"` // user toggle
    SyncToken string `json:"sync_token"`
}
```
On first connect, `listGoogleCalendars` fetches `GET /users/me/calendarList` (no access role filter — all calendars included) and saves them all as enabled. Each subsequent sync uses per-calendar `syncToken` for incremental updates.

### All-day event date convention

GCal uses **exclusive** end dates (1-day event on July 2 → `end.date="2026-07-03"`). TIDE uses **inclusive** end dates. Conversion in `gcalToTide`: `end = t.AddDate(0,0,-1)`. Conversion in `tideToGCal`: `end = t.AddDate(0,0,+1)`. WeekView renders all-day strip with `checkD <= endD` (inclusive).

### Color mapping

GCal color ID → TIDE palette hex:

| GCal ID | Name | TIDE hex |
|---------|------|----------|
| 1 | Tomato | `#ef4444` |
| 2 | Flamingo | `#ec4899` |
| 3 | Tangerine | `#f97316` |
| 4 | Banana | `#f59e0b` |
| 5 | Sage | `#10b981` |
| 6 | Basil | `#10b981` |
| 7 | Peacock | `#06b6d4` |
| 8 | Blueberry | `#3b82f6` |
| 9 | Lavender | `#6366f1` |
| 10 | Grape | `#8b5cf6` |
| 11 | Graphite | `#64748b` |

Full reverse mapping (TIDE → GCal) lives in `gcal.go`.

### Setup (required before use)
1. Create Google Cloud project → enable Calendar API → create OAuth 2.0 Web client
2. Set env vars: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URL` (defaults to `http://localhost:8080/api/v1/integrations/gcal/callback`), `FRONTEND_URL` (defaults to `http://localhost:3001`)
3. Add redirect URL to Google Console's authorized redirect URIs
4. For localhost testing: add yourself as a test user in OAuth consent screen (Testing mode)
5. Legal pages: `web/src/app/privacy/page.tsx` and `web/src/app/terms/page.tsx` — both public routes

### Event public_meta fields
- `gcal_id` — GCal event ID
- `gcal_origin: true` — marks inbound-imported events (outbound push skips them to prevent loops)
- `gcal_calendar_id` — which GCal calendar this event belongs to (set on inbound sync AND by QuickEventSheet picker; used by `CreateGCalEvent`/`UpdateGCalEvent` for routing; also used by frontend filter)
- `title`, `start`, `end`, `allDay`, `color` — all stored in `public_meta` (unencrypted) for GCal events **and** TIDE-created events; `useDataStore` reads them directly without decryption

### Calendar visibility filter (frontend)
`page.tsx` fetches `GET /api/v1/integrations/gcal/calendars` on mount and builds `disabledGCalCalendarIds: Set<string>`. The `events` array is `useMemo`-filtered to exclude events whose `gcal_calendar_id` is in this set — **hiding** disabled calendar events without deleting them. `SettingsModal.onCalendarToggle` updates the set immediately on toggle (no re-fetch needed). Using `useMemo` is critical: a plain `.filter()` creates a new array every render, causing infinite loops via useEffect deps (`setIdlePayload` effect).


## Todos – Desktop (Tide 2)

`<TodoList variant="desktop">` (used by `app/page.tsx`) renders the two-column view; the default variant (used by `MobileLayout`) keeps the inline-edit list unchanged.

| Component | File | Role |
|-----------|------|------|
| TodoDesktopView | `web/src/components/Todo/TodoDesktopView.tsx` | Layout: fixed 520px list column + detail pane, 40px gap/side padding. Groups Überfällig / Heute / Morgen / Demnächst / Ohne Datum, plus collapsible "Kürzlich erledigt" and Archiv. Owns `selectedId` / `expandedId`. Click rule: card with subtasks → first click expands all subtasks, second click selects into the detail pane; without subtasks → select immediately. No search field. |
| TodoCard | `web/src/components/Todo/TodoCard.tsx` | Card (grey tint `color-mix(#5C6E6C 8%, --t2-bg)`; today = `cal-praktikum` with white text; selected = faint ring only). Peek: up to 3 open subtasks + "+ n weitere"; ticking fades the row for 420ms, then toggles and the next one rotates in. Overdue: no red, grey clock icon + "Überfällig". With `onReschedule` + `onToggleReschedule` the overdue badge of an open todo is a button that opens `TodoRescheduleBar` below the title (`rescheduleOpen`). |
| TodoCardParts | `web/src/components/Todo/TodoCardParts.tsx` | `TodoPriorityIcon` (lucide ChevronUp/Minus/ChevronDown; high `#A9623F`, medium `#C0893A`, low `#7E9A83`) and `TodoCheckbox`. |
| TodoDetailPane | `web/src/components/Todo/TodoDetailPane.tsx` | Right pane: folder label, editable 28px title, rows Fällig / Priorität / Ordner / Notiz, "Untertodos · x von y" with checkable rows and "Untertodo hinzufügen". Plain-text description textarea (`todo-description`, saves on blur) for every todo. For a subtask: "Untertodo von «Eltern»" link back to the parent, due date bounded by the parent's (`max` + `clampSubtaskDate`), no sub-subtasks. Remount via `key={task.id}`. Overdue open todo: "Überfällig" next to the date and `TodoRescheduleBar` below the Fällig row (always visible, subtask options bounded by the parent date). |
| TodoRescheduleBar | `web/src/components/Todo/TodoRescheduleBar.tsx` (+ `reschedule.ts`) | **Quick reschedule for overdue open todos** (desktop; `isOverdueOpen`: date before today, not completed, not archived). Buttons Jetzt (today, current local time HH:mm) / Heute / Morgen / Übermorgen / Nächste Woche (coming Monday; from a Monday the next one) / Datum wählen… (native date picker via `showPicker`, `min` today) / Ohne Datum. Day options keep the todo's time of day (midnight counts as all-day), all values in the store's local formats (`yyyy-MM-dd` / `yyyy-MM-ddTHH:mm:ss`). Each choice = **one** `updateTask(id, { dueDate, scheduledDate })`; recurrence and other fields untouched. A linked calendar entry is then moved once by `useTaskCalendarSync` (or deleted for "Ohne Datum"); a repeating entry raises the existing series prompt once. Options later than a subtask's parent date are disabled (no clamping). In the list the "Überfällig" badge of `TodoCard` is a button (`aria-expanded`, Escape closes) that opens the bar under the title; `TodoDesktopView` keeps one open at a time. Mobile keeps its own badge menu (Auf heute / Morgen / date) in `MobileTodoView`. Tests: `Todo/__tests__/reschedule.test.ts` (dates per option, weekends, month/year/leap/DST, 4 time zones), `rescheduleUi.test.tsx` (visibility, one call per click), `rescheduleLinkedEvent.test.tsx` (linked entry: one todo write, at most one entry write, then quiet). |
| SubtaskRow | `web/src/components/Todo/SubtaskRow.tsx` | Subtask line in the detail pane: checkbox, title button (opens the subtask in the pane, `selectedId` may be a subtask; the left list then highlights the parent), delete X. |
| MobileTodoDetail | `web/src/components/Todo/MobileTodoDetail.tsx` | Mobile full-screen todo detail: editable title/date/priority/folder, description textarea (saves on blur, all todos incl. subtasks), subtask list (checkbox toggles, title calls `onOpenSubtask`). For a subtask (`parent` prop) the date input is capped at the parent's due date (`subtaskDateMax`/`clampSubtaskDate`), 'Untertodo von «…»' is shown and there is no add-subtask input. `MobileTodoView` owns navigation: back from a subtask returns to the parent detail. |

| todoHierarchy | `web/src/components/Todo/todoHierarchy.ts` | Placement rule for subtodos (tests: `Todo/__tests__/todoHierarchy.test.ts`). `groupRootsByDay` (sections Überfällig/Heute/Morgen/Demnächst/Ohne Datum, used by `TodoDesktopView`) and `filterTodoRoots` (status/tag/priority/date filter + search, used by `TodoList`) work on top-level todos only; subtodos stay under their parent whatever their own date, and go with a completed/archived/filtered-out parent (search looks into subtodos and shows the parent with them). `placeDayTodos` orders the all-day todo list of `DayColumn`: a subtodo directly under its parent (indent per level, sorted by `order`); with the parent not on that day it gets its own row without indentation and "↳ Eltern-Titel". Hierarchy comes from the todo's `parentId`; an entry's `parent_id` (usually a tag/group id) only counts when it names another entry of that day. |

Known gaps vs. the old inline editor in the desktop variant: description, tags, recurrence and "in Kalender anzeigen" are not editable in the detail pane yet; the date-filter strip is not shown.
