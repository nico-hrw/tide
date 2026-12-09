# `web/` — Frontend Guide

> Next.js 16 (App Router), React 19, TypeScript, Tailwind + Vanilla CSS, Zustand, TipTap 3, XYFlow, Web Crypto API.

## Build & Verify Commands

```bash
cd web && npx tsc --noEmit          # Must be 0 errors
cd web && npm run lint 2>&1 | tail -5 # 557 pre-existing errors tolerated; add 0 new ones
cd web && npm run build
```

Local dev (PowerShell): `$env:PORT="3001"; $env:BACKEND_PORT="8081"; npm run dev`

## Where Things Live

| Want to change… | Go here |
|-----------------|---------|
| Any page/route | `web/src/app/` |
| Root app state, note/event CRUD | `web/src/app/page.tsx` (3900 L — grep + read targeted range only) |
| Mobile calendar UI | `web/src/components/Layout/MobileLayout.tsx` + `MobileWeekGrid.tsx` |
| Desktop calendar | `web/src/components/Calendar/CalendarView.tsx` |
| TipTap editor & extensions | `web/src/components/Editor.tsx` + `web/src/components/extensions/` |
| Canvas (XYFlow) | `web/src/components/Canvas/` |
| Design tokens (colors, radii, blur) | `web/src/lib/designTokens.ts` — **single source, never hardcode** |
| All HTTP calls | `web/src/lib/api.ts` — use `apiFetch`, never raw `fetch` |
| Encryption (v1 utils) | `web/src/lib/crypto.ts` (do not touch without instruction) |
| Encryption (DEK wrap/unwrap) | `web/src/lib/cryptoV2.ts` (do not touch without instruction) |
| Android WebView bridge & reminders | `web/src/lib/androidBridge.ts` + `web/src/lib/notificationPlanner.ts` |
| Global stores | `web/src/store/useDataStore.ts`, `useReferenceStore.ts`, `useSocialStore.ts` |
| Hooks & shared types | `web/src/hooks/`, `web/src/types/` |

## Rules

- Always use `apiFetch` (`web/src/lib/api.ts`), never raw `fetch` in components.
- Always use `designTokens.ts`, never hardcode colors, blur values, or radii.
- Never add new `any` types; keep files under 500 lines.
- Update the matching module under `web/docs/components/*.md` (indexed in `web/docs/COMPONENTS.md`) when changing components.
- Do not modify `web/src/app/layout.tsx` PWA metadata or `web/public/manifest.json` without explicit instruction.

## Known Gotchas

- **`page.tsx` (3900 L):** Locate the exact function via grep before reading.
- **Dual crypto libs:** `crypto.ts` and `cryptoV2.ts` are both active; do not remove either.
- **ESLint:** 557 grandfathered `any`/unused-var errors; linter exits 0.
- **Mobile drag `flushSync`:** Wrap `setEvDrag(null)` in `flushSync` in `touchend` handlers or ghost events appear.
- **`touchAction` evaluated at `touchstart`:** Changing `touchAction` mid-touch has no effect on the current touch sequence.
- **iOS scroll freeze:** After `preventDefault()` during a drag, jiggle `scrollRef.scrollTop ± 1` on `touchend` to unlock `UIScrollView`.
- **Infinite scroll snap:** 3-slide carousel re-centers with a visible snap; untried fix is `flushSync(() => setActiveDate(...))` in `handleInfScroll` before setting `scrollLeft`.

## Docs & Skills

- Docs live in `web/docs/` (see `tide-docs-nav` skill for topic routing; `web/docs/COMPONENTS.md` is a slim index to `web/docs/components/*.md`).
- For debugging pitfalls, use `tide-gotchas`.
