# TIDE Components — Layout, Dashboard & Navigation

> Part of [COMPONENTS.md](../COMPONENTS.md).

## Design System

| Module | File | Role |
|--------|------|------|
| designTokens | `web/src/lib/designTokens.ts` | **Single source for all visual constants** — `DT.glass(isDark)`, `DT.chip(active, isDark)`, `DT.radius`, `DT.blur`, `DT.accent`, `DT.cardBg`, `DT.mutedText`, `DT.primaryText`, `DT.heroGradient` / `DT.heroShadow` / `DT.heroInk` (Home hero card), and `DT.briefing` (Morning Briefing editorial tokens). Import from here; **never hardcode blur/radius/color values inline** in new components. |


## Dashboard & Orchestration

| Component / Module | File | Role |
|--------------------|------|------|
| Dashboard (`page.tsx`) | `web/src/app/page.tsx` | Clean root orchestrator (<500 lines) wiring `useSessionRestore`, `hooks/dashboard/*` action/listener hooks, desktop `Sidebar` + `DashboardDesktopContent`, `MobileLayout`, and `DashboardModals`. |
| DashboardDesktopContent | `web/src/components/Dashboard/DashboardDesktopContent.tsx` | Desktop workspace shell: renders `TabList` (no floating island in folders/tablet mode any more), the Home page (`activeTabId === "home"`), calendar drop target (`CalendarView`), `CentralFolderView`, `CanvasWorkspace`, `TodoList`, `SocialHub`, `ProfilePage`, `JobsWorkspace`, and `TrashPanel`. |
| DashboardModals | `web/src/components/Dashboard/DashboardModals.tsx` | Dashboard-level overlays and modals: `CloudStatusBanner`, `EventDragGhost`, `GlobalModalsHost` (share, PIN/security, settings, schedule, daily summary, backup history, delete confirm/error), `SearchOverlay`, and `MoodPopup`. |
| Dashboard types | `web/src/components/Dashboard/types.ts` | Shared Dashboard TypeScript models (`DecryptedFile`, `CalendarEvent`, `UserProfile`, `DashboardStatus`, `SaveStatus`, `DeleteConfirmState`, `DeleteErrorState`, `NoteSecurityModalItem`, `ShareModalFile`, `SummaryStats`, `SessionKeyPair`, `Tab`, `CalendarViewMode`) and `isSameTime` helper. |

### Dashboard Hooks (`web/src/hooks/dashboard/`)

| Hook / Helper | File | Role |
|---------------|------|------|
| useSessionRestore | `web/src/hooks/dashboard/useSessionRestore.ts` | Restores auth session, RSA/master keys (`keyStorage`), profile, sanitized `openTabs` (`tabStorage`), and persisted `calendarDate` on mount; redirects to `/auth` on invalid/missing session. |
| useFolderAndGroupActions | `web/src/hooks/dashboard/useFolderAndGroupActions.ts` | Encrypted folder creation (`handleCreateFolder`, `handleCreateFolderCentral`), folder color updates, file moves (`handleMoveFile`, `handleMoveFileToFolder`), and calendar event-group CRUD + visibility toggles. |
| useFileActions | `web/src/hooks/dashboard/useFileActions.ts` | Note/folder/canvas delete flows (`handleDeleteNote`, `executeDeleteNote`), encrypted rename, visibility toggles, sharing (`handleShare`, `performShare`), and PIN/security settings persistence; delegates crypto/API payload helpers to `fileActionHelpers.ts`. |
| fileActionHelpers | `web/src/hooks/dashboard/fileActionHelpers.ts` | Pure/async helpers for `useFileActions`: encrypted rename payloads, metadata resolution, content download/decrypt, visibility conflict retries, V1 contact sharing, and share fallback fetching. |
| useCalendarActions | `web/src/hooks/dashboard/useCalendarActions.ts` | Encrypted calendar event CRUD (`handleEventCreate`, `handleEventUpdate`, `handleEventRename`, `handleEventSave`, `handleDeleteEvent`), batch `handleScheduleApply`, and linked-task synchronization guards. Event PUTs go through `eventWriteGuard` (`putEventGuarded`). File is 558 lines: flagged for splitting (rule 8). |
| useWorkspaceTabs | `web/src/hooks/dashboard/useWorkspaceTabs.ts` | Tab switching (`switchTab`), note/canvas creation (`handleNewNote`, `handleNewCanvasNote`), Markdown export, tab selection/closing, magic-link navigation, chat/messages tab opening, backup restore, calendar week stepping, and logout cleanup. |
| useTaskCalendarSync | `web/src/hooks/dashboard/useTaskCalendarSync.ts` | Keeps Todo tasks (`isTaskVisibleInCalendar`) synchronized with linked calendar events (creates/updates linked events on task changes and handles `event-task:toggle` window events). The todo is the source; the entry is compared normalized (`isLinkedRecurrenceDiff`: "", "NONE", "FREQ=NONE" all mean "no repetition"; `isLinkedCompletionDiff`: a done todo also accepts the entry's own date in `completed_dates`). Each entry is written at most once per todo state per session (`attemptedRef`, keyed by `eventContentSignature`), so a refresh after another client's write never writes back. See "Todo entries and the write brake" below. |
| eventWriteGuard | `web/src/lib/eventWriteGuard.ts` | Write guard for every `handleEventSave` PUT: `eventContentSignature` (normalized, sorted), skip of an identical rewrite while the server version is unchanged, one 409 retry with fresh server state (`GET /api/v1/files/<id>`, own keys merged over it, 250-750 ms backoff) then stop with a console warning, and a per-file brake (burst of 3, then one write per 2 s, max 20 per minute; a waiting write is replaced by a newer one for the same file, console warning when braking). |

#### Todo entries and the write brake

Calendar entries of todos (`is_task`, `linkedTaskId`) are derived from the todo by `useTaskCalendarSync` and written through `handleEventSave` → `putEventGuarded`.

- **Ping-pong of November 2026:** entries with `recurrence_rule: "NONE"` (set by the event popover) and a done todo were rewritten every ~2 s by every open client (versions ~75 000). Cause: the sync compared `"NONE" !== undefined` and `is_completed`, while `handleEventSave` treated `"NONE"` as repeating (`!== "none"` was case-sensitive), so the tick went into `completed_dates` and `is_completed` stayed `false`. The difference never closed, and every refresh (own SSE echo after the 3 s cooldown, the other client's write at once) wrote again; parallel writes produced the 409s. Reproduced in `hooks/dashboard/__tests__/taskEventPingPong.test.tsx` (two clients, fake server with OCC: 42 writes per minute before the fix, at most 2 after).
- **Now:** none-like rules are not stored for todo entries (the key is removed), `handleEventSave` only uses the occurrence path for real rules, un-ticking a non-repeating entry also clears its date in `completed_dates`.
- **Old open tabs** keep the old JavaScript until reloaded and can keep rewriting; reload every open Tide tab after the deploy.
| useDashboardListeners | `web/src/hooks/dashboard/useDashboardListeners.ts` | Centralizes window/global listeners and persistence effects (auth sync, `openTabs`/date persistence, keyboard/custom events, text-to-calendar drag/drop, drag-ghost click-to-insert mention, and canvas block deletion/rebind). |


## Home (start page) & Activity feed

The Home page is the landing view on app start and via the "Home" row in the sidebar (above "Plugins"). It is **not a tab**: `activeTabId === "home"` (like `social`/`trash`); `resolveRestoredActive` (`lib/sessionState.ts`) starts on `home` after a cold start and keeps it on reload. Desktop/tablet only for now; `MobileLayout` has no Home page yet. The interface for plugins to report activities is documented in [extensions/ACTIVITY_FEED.md](extensions/ACTIVITY_FEED.md).

| Component / Module | File | Role |
|--------------------|------|------|
| HomePage | `web/src/components/Home/HomePage.tsx` | Page layout (max-w-1200px centered column, atmospheric top gradient): loads `batches` and `latestReport` from `useAIStore`, composes `HomeHero`, `ProposalBatchReview`, and `ActivityFeed`. Re-evaluates "now" every minute. |
| HomeHero | `web/src/components/Home/HomeHero.tsx` | Hero header: standard greeting, date, daily sentence, and widget pair by default; when `latestReport` is present, renders the two-column Morning Briefing editorial layout with flexible agent-driven `blocks`, `paragraphs`, `sections`, `tasks_note`, `suggestions`, optional `bubbles`, live `KI-Vorschläge` batches, sources drawer, and dismiss action. |
| BriefingProse | `web/src/components/Home/BriefingProse.tsx` | `renderBriefingProse` (inline `[[kind:...|label|tooltip]]` pills, `==`/`++`/`--`/`**` highlights, and `[[tag:...]]`) plus `BriefingTag` (`neutral`, `todo`, `event`, `warn`, `accent` tones styled via `DT.briefing`). |
| ProposalBatchReview | `web/src/components/Home/ProposalBatchReview.tsx` | Interactive review card (`#proposal-batch-review`) for pending AI proposal batches (`create`/`update`/`delete` on notes, events, todos), supporting per-item and batch-level accept/reject actions. |
| HomeWidgets | `web/src/components/Home/HomeWidgets.tsx` | `NextEventWidget` (hero, gradient from `DT.heroGradient`: current appointment, small "Als nächstes" line) and `TasksWidget` (`"card"` and `"editorial"` variants + optional `note`, "x/y Aufgaben heute", progress bar, overdue status). |
| homeSummary | `web/src/components/Home/homeSummary.ts` | Pure logic: `summarizeEvents`, `summarizeTasks` (respects active workspaces), `greetingFor`, `dailySentence`, `formatEventRange`. Vitest: `Home/__tests__/`. |
| ActivityFeed | `web/src/components/Home/ActivityFeed.tsx` | Heading, underline tabs per source (from `/activities/sources`) plus local "Notizen"/"Aufgaben", day-grouped list, "Ältere anzeigen", unread header. Merges server entries with locally derived ones. |
| ActivityItem | `web/src/components/Home/ActivityItem.tsx` | One card: avatar only when an `actor` exists, title/summary/time; click expands body, attachments, links, meta line and text actions; cards without extra content jump to their primary link. The day label (`heute`, `gestern`, `1.`/`DI`, `27.`/`NOV`) sits outside left of the first card of a day (`min-[1330px]`, inside the left padding below). |
| ActivityBody | `web/src/components/Home/ActivityBody.tsx` | Renders `body` as text or a tiny Markdown subset from React elements (never HTML); links only with safe schemes. |
| activity lib | `web/src/lib/activity/` | `types.ts` (schema), `client.ts` (REST client), `links.ts` (URL safety, primary link, labels), `navigate.ts` (open targets/links), `dates.ts` (day labels, grouping), `localSources.ts` (entries derived from notes/todos, never sent to the server). Vitest: `lib/__tests__/activity.test.ts`. |


## Layout

| Component | File | Role |
|-----------|------|------|
| Sidebar | `web/src/components/Layout/Sidebar.tsx` | Left nav: folder tree, note list |
| TabList | `web/src/components/Layout/TabList.tsx` | Open tabs bar (desktop). Todos is a fixed tab (toggle via `onToggleTodos`) in every desktop layout; the sidebar no longer lists it. Todo tabs are not shown as ordinary tabs. Tabs sit in rows of small groups (layout in `localStorage.tide_tab_layout`, logic in `web/src/lib/tabLayout.ts`). Note tabs that do not fit fold (least used first, `lib/tabCollapse.ts`) into a group of icon pills at the far right; a pill unfolds on hover over its neighbours (no layout shift). A tab the user drags is pinned (`localStorage.tide_tab_pinned`) and never folds again. |
| TabLayoutView | `web/src/components/Layout/TabLayoutView.tsx` | Draws the tab rows and groups and handles dragging with pointer events (not HTML5 DnD, so it behaves the same in every browser). There is no grid: while a tab is dragged the others make room live. Next to a tab it joins that tab's group; further away (the gap between groups, past a row's end, above, below or between rows) a new group or row appears. The target comes from `resolveDrop` (pure, tested, in `web/src/lib/tabLayout.ts`) against the tab positions measured when the drag starts; the preview is `moveTab` on those rows, and tabs slide to their places (FLIP via the Web Animations API, off with reduced motion). The bar's height eases when rows come and go; the tab area takes about two thirds of the header, groups keep 28 to 128 px apart, rows get extra margin from two rows on. The tab follows the pointer as a ghost, Escape cancels, a press under 6 px is a click. |
| DialogHost | `web/src/components/Dialogs/DialogHost.tsx` | The one place where popup questions are shown (mounted once in `app/page.tsx`). Queue and API in `web/src/lib/dialogHost.ts`: `askPin(item)` (password of a protected note/folder, resolves with the password or `null`) and `askRecurrenceScope(action, title)` (only this one / all). Requests wait their turn; with no host mounted they resolve `null`. New popup questions should go through this queue instead of own state + own modal. |
| NoteLockPanel / PinUnlockCard | `web/src/components/Security/NoteLockPanel.tsx`, `PinPromptModal.tsx` | A note that is open but cannot be read (password missing, e.g. after a reload) shows the unlock panel in the note area instead of the editor (`loadNoteContent` sets `lib/noteLockState.ts` on `PIN_REQUIRED`). Right password -> `tide:note-unlocked` re-reads the note; cancel -> `tide:note-unlock-cancelled` closes the tab. `PinUnlockCard` is the shared password form (panel and popup). |
| WorkspaceTimeTracker | `web/src/components/Layout/WorkspaceTimeTracker.tsx` | Counts time per workspace (visible app only) and, after a stint of 5+ min ends by switching, offers to save it as a calendar entry (via `useIslandActionsStore.createEvent`). Logic in `web/src/lib/workspaceTime.ts` (pure, tested), state in `useWorkspaceTimeStore`. On by default; off with `localStorage.tide_time_tracking = 'off'`. Nothing leaves the device until the user confirms. |
| MobileLayout | `web/src/components/Layout/MobileLayout.tsx` | Clean mobile shell orchestrator (<500 lines) managing tab/UI/filter/drag state, event expansion (`expandMobileEvents`), theme-color sync, and composing `Layout/mobile/*` (`MobileSidebarDrawer`, `MobileTopHeader`, `MobileCalendarTab`, `MobileNotesTab`, `MobileBottomDock`, `MobileOverlaysAndModals`) plus `MobileTodoView` (`MobileTodoStyleProvider`) and `MoodPopup`. |
| MobileWeekGrid | `web/src/components/Layout/MobileWeekGrid.tsx` | 7-column week hour grid, pinch-to-zoom (hourH 24-120px, persisted), Google Calendar-style event drag/resize (body=move, edges=resize), long-press creation, current-time indicator, scroll position persisted; hour-lines via CSS gradient; event move drag: invisible pill + DOM overlay approach (no React re-renders during drag); overnight events: `dayEvents()` includes events spanning into a day (start≤dayEnd && end>dayStart), rendering clamps to day window (continuation pill top=0, continued pill bottom=grid-end), dashed top/bottom per-side border + ↑/↓ indicator for multi-day segments. **Border rule**: use 4 individual `borderTop/Right/Bottom/Left` — never mix `border` shorthand with `borderTop`/`borderBottom` on same element (React warns). **Event pill body**: fills full pill height (`top:0, bottom:0`); resize handle bars are absolute overlays (12×1 px, `rgba(255,255,255,0.35)`) so they don't reduce body text area; body padding is dynamic: `handleH+1` px on handle sides to clear the indicator bar. **Move drag hold**: requires 1 s hold before activating — `evPendingMoveRef` blocks column creation; `stopPropagation`/`preventDefault` NOT called initially so week-swipe and native scroll pass through; any movement >8 px before hold fires cancels pending drag. Resize handles (top/bottom) still activate immediately. `colTouchStart` checks `evPendingMoveRef.current` to suppress creation while event hold is pending. **Z-index**: `10 + startMinutes` so later-starting overlapping events render on top. **Parallel events**: overlap in a cascade (lane i offset by `min(30, 55/(N-1))%`, `zIndex 4+lane`, outline separator) instead of equal thin columns. |
| MobileHeaderWidgets | `web/src/components/Layout/MobileHeaderWidgets.tsx` | Mobile header helpers. `pickGreetingTemplate(date)`: picks from >=24 German greeting templates (time-of-day pools + general), avoids repeating the last one via localStorage `tide_last_greeting`. `formatGreeting(template, name)`: replaces `{name}` token with ", Name". `CountdownEvent` type. The header island itself is `island/MobileIsland`. |
| MobileSplash | `web/src/components/Layout/mobile/MobileSplash.tsx` | Mobile-only app-start intro controller (renders null, NO React state, no overlay/handwriting font). Once per session (`sessionStorage tide_splash_done`); skipped (`data-intro=done`) for width >= 768 or `prefers-reduced-motion`. Sets `html[data-intro]` = `hidden` -> `greeting` -> `island` -> `content` -> `done` via DOM; typewrites the real header `h1[data-intro-greeting]` text nodes (35-70 ms/char, start 250 ms, fixed min-height, confetti span preserved). At `island` it dispatches `tide-syncing`/`tide-synced` (750 ms) (no longer consumed by the island). CSS: marked "MOBILE INTRO" block in `globals.css` (`.intro-item`/`.intro-fade`/`.intro-island`/`.intro-nav`, `--i` stagger 130 ms, 450 ms cubic-bezier(.16,1,.3,1)). Used in `page.tsx` as `<MobileSplash />`; `MobileLayout` uses plain divs with those classes. |
| GlobalModalsHost | `web/src/components/Layout/GlobalModalsHost.tsx` | Encapsulates `DashboardModals` and modal trigger states (delete confirm, share modal, note security/PIN, backup history, schedule, settings, daily summary). |
| CanvasWorkspace | `web/src/components/Workspaces/CanvasWorkspace.tsx` | Canvas vs standard TipTap editor workspace container: CanvasLayer, CanvasNoteEditor, EditorGutter, read-only banner, collaborators, rename header, save indicator. |

### Mobile Modular Components & Helpers (`web/src/components/Layout/mobile/`)

| Component / Helper | File | Role |
|--------------------|------|------|
| MobileTopHeader | `web/src/components/Layout/mobile/MobileTopHeader.tsx` | Sticky mobile header (`max(52px, env(safe-area-inset-top)+10px)`): greeting (`pickGreetingTemplate`/`formatGreeting`, tappable confetti name), `MobileIsland` slot, calendar view switcher (`Tag`/`Fortlaufend`/`Woche`/`Monat`), today reset button, and `MobileDateWheel`. |
| MobileSidebarDrawer | `web/src/components/Layout/mobile/MobileSidebarDrawer.tsx` | Bottom sheet behind the "more" button of the mobile nav (`framer-motion`, drag down to close): profile header, workspace chips, flat rows for new note / folder, Job & Uni, settings, animated-emoji switch and sign-out. |
| MobileCalendarTab | `web/src/components/Layout/mobile/MobileCalendarTab.tsx` | Mobile calendar tab container supporting `day` (`DbTimelineDay`), `agenda` (`MobileAgendaTimeline`), `week` (`MobileWeekGrid` + all-day rows via `computeWeekAllDayRows`), and `month` (`MiniCalendar`) with horizontal swipe navigation (`useMobileSwipeGestures`). Day view passes `proportional`, `onMoveEvent` (hold + drag a card inside the open list, see `inlineEventDrag`), `onDraftAt` to `DbTimelineDay`, holds the `quickEdit` state and renders `QuickEditGrid` as sibling of the list; swipe is off while it is open (see `quickEditState`). |
| MobileNotesTab | `web/src/components/Layout/mobile/MobileNotesTab.tsx` | Mobile notes tab supporting list (`FolderItem`/`NoteRow`) and grid (`FolderCard`/`NoteCard`/`MobileNoteCard`) views, quick-notes, shared folder accordion, live search filtering, decrypted note preview subscription (`notePreview`), and long-press context menu / touch drag. |
| MobileBottomDock | `web/src/components/Layout/mobile/MobileBottomDock.tsx` | Keyboard-aware (`visualViewport`) mobile bottom dock: hosts `MobileBottomNav`, contextual Todo inline-edit action bar (cancel/delete/subtask/done), expandable quick-create `+` menu (event, todo, note, folder), and today jump action. |
| MobileOverlaysAndModals | `web/src/components/Layout/mobile/MobileOverlaysAndModals.tsx` | Mobile overlay & modal host: full-screen note editor overlay, lazy-loaded `JobPlanner` (`OverlayShell`), `EventSheet`, `MobileEditEventSheet`, `MobileContextMenuSheet`, `MobileRenameModal`, `MobileCreateModal`, `MobileSearchOverlay`, `MobileFilterPopover`, `MobileNewEventSheet`, and `PinPromptModal`. |
| MobileNoteListItems | `web/src/components/Layout/mobile/MobileNoteListItems.tsx` | Mobile list-mode primitives (`NoteRow`, `FolderItem`) with PIN-lock detection (`isItemProtected`, `getItemDisplayTitle`, `PinPromptTarget`), long-press context menu, and folder drag-over drop targets. |
| MobileNoteGridCards | `web/src/components/Layout/mobile/MobileNoteGridCards.tsx` | Mobile grid-mode primitives (`NoteCard`, `FolderCard`) with folder color styling (`getFolderColor`), PIN unlock prompting, and long-press context menu. |
| expandMobileEvents | `web/src/components/Layout/mobile/expandMobileEvents.ts` | Pure mobile calendar helpers: `expandMobileEvents` (expands recurring events around `activeDate`, applies per-day `overrides` and group `effect`s) and `computeWeekAllDayRows` (packs multi-day all-day spans into non-overlapping week rows). |

### MobileWeekGrid — Event Drag Implementation History (do not repeat failed approaches)

| Approach | Result | Why it failed |
|----------|--------|---------------|
| `colFromX` with rect cached at drag-start | Only adjacent columns worked | `onSwipeMove` applied `translateX` to grid; cached (pre-transform) rect made column indices wrong |
| `elementFromPoint(x,y).closest('[data-col-idx]')` + `flushSync` in onMove | Still only adjacent | `flushSync` inside native touchmove blocks iOS touch pipeline; events dropped after first column change |
| Fresh `getBoundingClientRect()` + RAF | Still only adjacent | Swipe container `transition: transform 0.18s ease-out` animating after swipe-cancel; getBoundingClientRect returned mid-animation coords |
| Plain `setEvDrag` in onMove + `transition:none` via eventDragActive | VISIBLE but still only adjacent | Root cause: `setEvDrag({colIdx:1})` re-renders event from col-0 DOM to col-1 DOM, detaching original touchstart target. Detached elements don't bubble to document → onMove stops firing after first column |
| **Current: DOM overlay + invisible pill + capture listeners** | ✓ Multi-column drag works | Event pill stays in original column (opacity:0, never removed from DOM). DOM overlay follows finger via `style.transform`. Column highlight via `style.background` on col divs. `evDragRef.current` tracks target col (no `setEvDrag` during move). Capture-phase listeners as safety net. React state updated only at drag-start (opacity:0) and drag-end (final position). |

### MobileWeekGrid — Move vs Resize drag

- **Move**: Requires **1-second hold** before drag activates (`evHoldTimerRef`). While waiting, `evPendingMoveRef=true` suppresses column creation; `stopPropagation`/`preventDefault` not called so week-swipe and scroll work normally. Any movement >8 px cancels the pending drag. After hold fires: pill goes invisible (`opacity:0`), DOM overlay created, capture-phase listeners attached with `passive:false`. `evDragRef.current` updated per frame; `setEvDrag` NOT called during drag.
- **Resize**: Activates immediately (small dedicated target). `setEvDrag` called in native listener (safe: event stays in same column, DOM element never removed). Parent `transition:none` (via `eventDragActive` state in MobileLayout) ensures stable `getBoundingClientRect`.

### MobileWeekGrid — Drag State & Scroll Pitfalls (hard-won lessons)

| Pitfall | Symptom | Fix |
|---------|---------|-----|
| `setEvDrag(null)` batched by React 18 | Ghost event at old position after drop | `flushSync(() => setEvDrag(null))` in both `onEnd` handlers (resize + move) |
| `onEventUpdate` called before drag state clears | Zustand optimistic update renders new event list while `evDrag` still set → ghost | Clear drag state (flushSync) → call `onEventDragChange?.(false)` → then call `onEventUpdateRef.current` |
| `onMove` listener not removed on `touchcancel` | Scroll breaks permanently after OS interrupts (notification, etc.) | Both `onEnd` handlers attached to `touchcancel` AND `touchend` on document with `{ capture: true }` |
| iOS scroll freeze after drag | Can't scroll after drop until reload | After `flushSync`, jiggle `scrollRef.current.scrollTop ± 1`. iOS calls `preventDefault()` during drag which locks UIScrollView; jiggle forces re-evaluation. |
| `touchAction: none` on event body | Can't scroll by touching an event | Event body uses `touchAction: isBeingDragged ? 'none' : 'pan-y'`. Note: `touchAction` is evaluated at touchstart — changing it mid-touch doesn't help current sequence. |
| Ghost event persists across week navigation | Switching weeks still shows ghost | `key={weekStartStr}` on MobileWeekGrid forces remount on week change, clearing stuck `evDrag` React state as backstop. |
| Event z-ordering (short events hidden behind long) | Short events unreachable | Sort `colEvents` longest-first before render; dragged event always last (renders on top). Never use z-index for this — it breaks stacking context. |

### MobileLayout — Swipe & Infinite Scroll Pitfalls

| Pitfall | Symptom | Fix |
|---------|---------|-----|
| `swipeDx` is 0 for time-column swipes | Right-swipe from time column never opens sidebar | `onSwipeEnd` must accept `React.TouchEvent` and compute `dx = e.changedTouches[0].clientX - swipeX0.current` directly. `swipeDx` state is only set when `isSwipingWeek=true`; time column touches never set that flag. |
| `width: '100%'` on slides in flex row | Carousel slides collapse or don't snap | Use `flex: '0 0 100%'` + `height: '100%'` on each slide. `width: 100%` is ambiguous in a flex row with overflow; `flex-basis: 100%` is explicit. |
| `useEffect` for carousel centering | Flash of left/prev slide visible before centering | Use `useLayoutEffect` — fires synchronously after DOM mutations, before paint. Set `el.style.scrollSnapType = 'none'` before jumping `scrollLeft`, restore in RAF callback so user swipes still snap. |
| Snap animation fights programmatic `scrollLeft` | Centering stutters or snaps to wrong position | Temporarily disable `scrollSnapType` via inline style before setting `scrollLeft`, re-enable in next RAF. |
| `infResetting.current` not set before `scrollLeft` write | `handleInfScroll` re-triggers on programmatic scroll | Set `infResetting.current = true` before any `scrollLeft` assignment; reset to `false` in `setTimeout(80ms)` after RAF restores snap. |
| **OPEN: Re-centering snap after week navigation** | User sees a snap/jump when swiping to next week | The 3-slide carousel must re-center after each navigation (otherwise it runs out of slides). `scrollLeft = offsetWidth` in `useLayoutEffect` fires before paint but iOS still shows the jump. Untried fix: `flushSync(() => setActiveDate(...))` in `handleInfScroll` THEN `el.scrollLeft = w` in the same tick — content at new center matches what was at old scroll position, so no visible change. |

### PWA Production Status

| Item | Status | Notes |
|------|--------|-------|
| Service worker | ✓ | `@ducanh2912/next-pwa`, auto-register, disabled in dev |
| Web manifest | ✓ | icons, standalone display, maskable |
| `apple-mobile-web-app-capable` | ✓ | set in layout.tsx metadata |
| `viewport-fit=cover` | ✓ | added to viewport export |
| Dark theme color | ✓ | media-query themeColor `#0F172A` |
| Safe area insets | ✓ | All headers use `max(52px, calc(env(safe-area-inset-top)+10px))`, bottom bar uses `max(16px, calc(env(safe-area-inset-bottom)+8px))`, calendar uses `calc(68px + env(safe-area-inset-bottom))` |
| iOS word selection | ⚠ | `.ProseMirror { -webkit-user-select: text !important }` added — full single-word granularity limited by iOS contenteditable |
| Content cold-search | ⚠ | `window.__mobileNoteCache` only populated for notes opened this session; background IDB indexing not implemented |
| Event drag | ✓ | Fixed: `transition:none` during drag + React 18 auto-batching |
| Infinite scroll snap | ⚠ | **Known bug**: carousel re-centers after week navigation and on partial swipe, which iOS Safari renders as a visible snap/jump. Root cause: `useLayoutEffect` sets `scrollLeft = offsetWidth` synchronously but browser still shows transition. `flushSync`-before-scrollLeft approach (update slides then jump) may fix it — not yet tried. Approaches that did NOT fix it: `scrollSnapType: 'none'` on container, removing `scrollSnapAlign`, RAF wrapping, temporarily setting `scrollSnapType = 'none'` before jump. |
| BottomSheet | `web/src/components/Layout/BottomSheet.tsx` | Thin wrapper around `Sheet` (same props) |
| Sheet | `web/src/components/UI/overlay/Sheet.tsx` | Bottom-anchored sheet on `Overlay` (portal, Escape stack, body scroll lock), grab handle, scrolling content, optional title/footer. Used by `BottomSheet`, `MobileEditEventSheet`, `MobileNewEventSheet`, `EventSheet`, `MobileContextMenuSheet`, `MobileRenameModal`. Full-screen mobile layers (`OverlayShell`, note editor, `MobileCreateModal`, `MobileSearchOverlay`, `MobileFilterPopover`) sit on `Overlay` directly. |
| AuthGuard | `web/src/components/AuthGuard.tsx` | Route protection wrapper |


## Overlays

Every modal, dialog, sheet and popover sits on the primitives in `web/src/components/UI/overlay/` (`Overlay`, `Dialog`, `Sheet`, `Popover`, `LoadingIndicator`, `ButtonPrimary/Secondary/Danger`, `useAutoClose`). Portal, Escape stack (only the topmost layer reacts), body scroll lock and tokens (`DT.overlay`) come from there; do not add `fixed inset-0` layers by hand. Check with `grep -rln "fixed inset-0\|role=\"dialog\"" web/src/components`: each hit is a row below or a listed exception.

`Overlay` moves focus to the first focusable element inside on open (the layer itself when there is none, or when that element is an input, textarea or select, so iOS does not raise the keyboard) and gives it back to the opener on close; no Tab trap. `Popover` places `below` (default) or `right` of its anchor, flips left when there is no room on the right, re-places when its content resizes, and caps its height at `calc(100vh - 16px)` with scrolling. `useAutoClose` holds until the first mouse `pointermove` (never expires on touch), holds while focus is inside, and restarts from full when `onClose` returns `false`.

| Overlay | Primitive | Purpose |
|---------|-----------|---------|
| `UI/Modal.tsx` | `Dialog` | Generic modal wrapper (same props as before) |
| `Modals/ConfirmModal.tsx` | `Dialog` + `ButtonDanger` | Confirm / destructive question with auto-close |
| `Feedback/FeedbackHost.tsx` (question dialog) | `Dialog` + buttons | In-app `askConfirm` dialog; focus starts on "cancel" for danger |
| `Settings/SettingsModal.tsx` | `Dialog` (bare) | Settings shell |
| `Security/PinPromptModal.tsx`, `Security/SecuritySettingsModal.tsx` | `Dialog` | PIN prompt and note protection |
| `Mail/MailAccountModal.tsx`, `MailFilterModal.tsx`, `MailRuleModal.tsx` | `Dialog` | Mail plugin forms |
| `ShareModal.tsx`, `Settings/calendar/CalendarShareDialog.tsx` | `Dialog` | Sharing dialogs |
| `ShareManagementPanel.tsx` | `Popover` | Share management anchored to the share button |
| `Calendar/RecurrenceScopeDialog.tsx` | `Dialog` | Series scope question |
| `Calendar/EventPopover.tsx` | `Popover` (`bare`, `placement="right"`, marker over the event) | Event popup with side card; draws its own cards and the ring (`EventRing`) |
| `Calendar/ScheduleModal.tsx` | `Dialog` (bare) | Schedule builder |
| `Calendar/CalendarImportModal.tsx` | `Dialog` (bare, busy while importing) | Calendar import |
| `BackupHistory.tsx` | `Dialog` (bare) | Version history and restore |
| `Variables/VariablesModal.tsx` | `Dialog` (bare, full height on mobile) | Variables and functions |
| `Todo/TodoSplitModal.tsx` | `Dialog` (bare, busy while creating) | Split a task into subtasks |
| `Files/FileViewer.tsx` | `Dialog` (bare) | File preview |
| `Profile/ProfilePage.tsx` (file preview), `Profile/ProfileWeekCalendar.tsx` (event detail) | `Dialog` (bare) | Public profile previews |
| `Settings/about/DebugExplorer.tsx` (raw payload) | `Dialog` (bare) | Debug JSON view |
| `Workspaces/CentralFolderView.tsx` (new folder) | `Dialog` (bare) | Create folder |
| `JobPlanner/JobPlanner.tsx`, `JobPlanner/PlannerQuickLinks.tsx` | `Dialog` (bare) | Quick-create event, quick link form |
| `Workspaces/SearchOverlay.tsx` | `Overlay` | Full-screen search (Cmd+K) |
| `Editor/FormatSearch.tsx` | `Overlay` | Format search (Ctrl/Cmd+Shift+F) |
| `Editor/ContactProfileCard.tsx` | `Popover` | Contact card under a mention chip |
| `Editor/ReferenceEditPopover.tsx` | `Popover` (fixed marker at the term, no auto-close: form) | Edit a marked reference |
| `Editor/SaveStatusMenu.tsx` | `Popover` (marker at old menu position) | Document status menu |
| `Workspaces/NoteSettingsMenu.tsx` | `Popover` (marker at old menu position, no auto-close) | Note options and export |
| `Layout/BottomSheet.tsx`, `Layout/mobile/MobileEventEditSheet.tsx`, `MobileBottomSheets.tsx` sheets | `Sheet` | Mobile bottom sheets |
| `Layout/mobile/MobileCreateModal.tsx` (todo form; event mode renders `MobileEditEventSheet`, no own layer), `MobileSearchOverlay.tsx`, `MobileFilterPopover.tsx`, `MobileOverlaysAndModals.tsx` (`OverlayShell`) | `Overlay` | Full-screen mobile layers |
| `Layout/mobile/MobileBottomDock.tsx` (plus menu) | `Overlay` | Create bubble above the + button |

### Deliberate exceptions (not on the primitives)

| File | Why |
|------|-----|
| `Canvas/CanvasElement.tsx`, `HighlightContext.tsx`, `Layout/MobileWeekGrid.tsx` | Canvas / highlight layers with `pointer-events: none`, not overlays |
| `Calendar/EventDragGhost.tsx`, `Calendar/MagnifiedEventView.tsx`, `Calendar/useCalendarTouch.ts` | Drag ghost and magnifier following the finger |
| `Calendar/WeekView.tsx` | Transparent click-away layer behind `EventPopover`, no visual |
| `Editor/MentionShareToast.tsx` | Toast |
| `Editor/EditorInlineSearch.tsx` | Floating find bar of the editor (non-modal tool panel) |
| `extensions/DateMentionExtension.tsx` | Hover tooltip card |
| `Layout/WorkspaceTimeTracker.tsx` | Non-modal hint card with its own timer ring |
| `Graph/StartupGraphOverlay.tsx` | Full-screen start animation, not an interactive overlay |
| `Layout/mobile/MobileSidebarDrawer.tsx` ("more" sheet) | Own swipe-down gesture that `Sheet` lacks; follow-up |
| `Layout/mobile/QuickEditGrid.tsx` | Gesture-heavy full-screen editor with its own touch handling (see mobile drag rules); follow-up |
| `Editor/NoteVersionDiffView.tsx` | Inline view in the note, not an overlay |

Follow-ups: split `MobileBottomSheets.tsx` and `ShareModal.tsx` (over 500 lines); `JobPlanner/PlannerQuickLinks.tsx` and `Workspaces/CentralFolderView.tsx` also exceed 500 lines.
