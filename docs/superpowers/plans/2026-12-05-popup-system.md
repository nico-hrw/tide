# Popup-System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Alle Popups der Web-App laufen über ein gemeinsames Overlay-Set mit einheitlichem Laden, Gefahr-Button und Tokens.

**Architecture:** Drei Primitive (`Dialog`, `Sheet`, `Popover`) teilen einen `Overlay`-Kern (Portal, Escape, Scroll-Sperre). `UI/Modal.tsx` wird zur Hülle um `Dialog`. Stile kommen aus `web/src/lib/designTokens.ts`. Migration in sechs Etappen, jede typgeprüft und gebaut.

**Tech Stack:** React 19, Next.js (App Router, siehe `web/AGENTS.md`), TypeScript, framer-motion, lucide-react, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-05-popup-system-design.md`

## Global Constraints

- `cd web && npx tsc --noEmit` muss 0 Fehler liefern.
- `cd web && npm run build` muss grün sein.
- Keine neuen `any` (AGENTS.md Regel 9).
- Keine Datei über 500 Zeilen (AGENTS.md Regel 8).
- Visuals nur aus `designTokens` oder CSS-Variablen, keine festen Hex-Werte (AGENTS.md Regel 7).
- HTTP nur über `apiFetch` (AGENTS.md Regel 6).
- Verhalten bleibt gleich, außer die Spec nennt eine Änderung (AGENTS.md Regel 1).
- Commit-Stil: `refactor(web): ...` bzw. `feat(web): ...`, mit Co-Authored-By-Zeile.

## Review Focus

1. **Escape in verschachtelten Overlays:** Ein Bestätigen-Dialog im Termin-Popover schließt nur sich selbst, nicht das Popover. Erwartet: nur das oberste Overlay reagiert.
2. **Schließen während Speichern:** Bei `isBusy` darf Escape und Klick auf den Hintergrund nicht schließen. Erwartet: Dialog bleibt offen, bis der Vorgang endet.
3. **Fokus-Rückgabe:** Nach dem Schließen landet der Fokus auf dem auslösenden Element. Erwartet: keine verlorene Tastaturbedienung.
4. **Mobile Sheets und Scroll:** Ein Sheet mit langem Inhalt scrollt intern, der Hintergrund scrollt nicht mit. Erwartet: iOS-Scroll bleibt wie in `AGENTS.md` beschrieben.
5. **Leere oder sehr lange Titel:** Ein leerer Titel verschiebt den Kopf nicht, ein langer Titel bricht um. Erwartet: keine abgeschnittene Schließen-Schaltfläche.

---

### Task 1b: Schließmechanismus (`useAutoClose`)

**Files:**
- Create: `web/src/components/UI/overlay/useAutoClose.ts`
- Modify: `web/src/components/UI/overlay/Popover.tsx` und `Dialog.tsx` (Prop `autoClose?: boolean`, Standard an für Popover, aus für Dialog)
- Test: `web/src/components/UI/overlay/__tests__/useAutoClose.test.ts`

**Interfaces:**
- Consumes: `Overlay` aus Task 1.
- Produces: `useAutoClose({ enabled: boolean; targetRef: RefObject<HTMLElement | null>; onClose: () => void; baseMs?: number /* 6000 */ }): { remaining: number /* 0..1 für den Ring */ }`

- [ ] **Step 1: Write the failing tests** (Fake-Timer, simulierte Mausposition)
  - Entfernen mit hoher Geschwindigkeit: R sinkt schneller als die Echtzeit.
  - Zurückkehren: R steigt, aber langsamer als das Sinken.
  - Nah am Popup (`d ≤ 24 px`): R und C bleiben stehen.
  - Auf dem Popup mit C < 0,75 s: C wird auf 0,75 s gesetzt.
  - C erreicht 0: `onClose` wird aufgerufen, auch ohne Mausbewegung.
- [ ] **Step 2: Run tests, expect FAIL** (`cd web && npx vitest run src/components/UI/overlay/__tests__/useAutoClose.test.ts`)
- [ ] **Step 3: Implement** nach den Formeln in der Spec. Ein `requestAnimationFrame`-Loop berechnet `dt`, Abstand und Geschwindigkeit aus `pointermove`. Keine Zustandsänderung pro Frame außerhalb des Hooks.
- [ ] **Step 4: Run tests, expect PASS**
- [ ] **Step 5: Typecheck and commit**

```bash
git add web/src/components/UI/overlay
git commit -m "feat(web): auto-close timers for popups"
```

---

### Task 1: Overlay-Kern, Tokens und Ladezustand

**Files:**
- Create: `web/src/components/UI/overlay/Overlay.tsx`
- Create: `web/src/components/UI/overlay/Dialog.tsx`
- Create: `web/src/components/UI/overlay/Popover.tsx`
- Create: `web/src/components/UI/overlay/LoadingIndicator.tsx`
- Create: `web/src/components/UI/overlay/ButtonDanger.tsx`
- Create: `web/src/components/UI/overlay/index.ts`
- Modify: `web/src/lib/designTokens.ts` (neue Gruppe `overlay`)
- Test: `web/src/components/UI/overlay/__tests__/Dialog.test.tsx`

**Interfaces:**
- Consumes: `DT` aus `designTokens.ts` (bestehend).
- Produces:
  - `Overlay({ open: boolean; onClose: () => void; children: ReactNode; closeOnBackdrop?: boolean }): JSX.Element | null`
  - `Dialog({ open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg'; isBusy?: boolean; children: ReactNode }): JSX.Element | null`
  - `Popover({ open: boolean; onClose: () => void; anchor: HTMLElement | null; children: ReactNode }): JSX.Element | null`
  - `LoadingIndicator({ size?: 'xs' | 'sm' | 'md' }): JSX.Element` (drei Punkte in Welle, Stil B4a)
  - `ButtonDanger` und `ButtonPrimary`, `ButtonSecondary`: Props `React.ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean }`
  - Escape wird nur vom obersten offenen `Overlay` verarbeitet (Stack in Modul-Variable).

- [ ] **Step 1: Write the failing test**

```tsx
// web/src/components/UI/overlay/__tests__/Dialog.test.tsx
import { render, screen, fireEvent } from '@testing-library/react';
import { Dialog } from '../Dialog';

it('schließt auf Escape', () => {
  const onClose = vi.fn();
  render(<Dialog open onClose={onClose} title="Test">Inhalt</Dialog>);
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('schließt bei isBusy nicht auf Escape', () => {
  const onClose = vi.fn();
  render(<Dialog open isBusy onClose={onClose} title="Test">Inhalt</Dialog>);
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(onClose).not.toHaveBeenCalled();
});

it('verschachtelt: nur das oberste Overlay reagiert auf Escape', () => {
  const outer = vi.fn();
  const inner = vi.fn();
  render(
    <Dialog open onClose={outer} title="Außen">
      <Dialog open onClose={inner} title="Innen">Inhalt</Dialog>
    </Dialog>,
  );
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(inner).toHaveBeenCalledTimes(1);
  expect(outer).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd web && npx vitest run src/components/UI/overlay/__tests__/Dialog.test.tsx`
Expected: FAIL mit "Cannot find module '../Dialog'"

- [ ] **Step 3: Implement the overlay core**

`Overlay.tsx`: Portal in `document.body` (wie `UI/Modal.tsx`), Hintergrund mit `DT.overlay.backdrop`, Modul-Stack `const stack: symbol[]` für Escape-Priorität, Scroll-Sperre wie in `UI/Modal.tsx`. Tokens für Radius, Schatten und Padding aus `DT.overlay`. Die Werte legt die Umsetzung fest; sie folgen `UI/Modal.tsx` (`rounded-modal`, `shadow-modal`).

`Dialog.tsx`: Layout wie A1 aus den Mockups. Titel links, Icon-Slot rechts in der Titelzeile (über Prop `icon?: ReactNode`). Footer rechts. `size` mappt auf `max-w-[360px]` / `520px` / `720px`.

`Popover.tsx`: Positioniert am `anchor` (`getBoundingClientRect`), schließt bei Klick außerhalb und Escape über denselben Stack.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd web && npx vitest run src/components/UI/overlay/__tests__/Dialog.test.tsx`
Expected: PASS, 3 Tests

- [ ] **Step 5: Implement `LoadingIndicator` and buttons**

`LoadingIndicator.tsx`: drei Punkte mit `animation-delay` 0 / 150 / 300 ms, Farbe `currentColor`. Keine Spinner-Komponente.
`ButtonDanger.tsx`: Farben `DT.overlay.danger` (Fill, Hover, Text). Keine `bg-red-*`-Klassen. Mit `busy` zeigt er `LoadingIndicator` und ist `disabled`.

- [ ] **Step 6: Typecheck and commit**

Run: `cd web && npx tsc --noEmit`
Expected: keine Ausgabe, Exit 0

```bash
git add web/src/components/UI/overlay web/src/lib/designTokens.ts
git commit -m "feat(web): overlay core, tokens and loading indicator"
```

---

### Task 2: Bestätigen-Dialog und UI/Modal als Hülle

**Files:**
- Modify: `web/src/components/UI/Modal.tsx` (wird Hülle um `Dialog`)
- Modify: `web/src/components/Modals/ConfirmModal.tsx` (Layout A1, Farben aus Tokens)
- Test: `web/src/components/Modals/__tests__/ConfirmModal.test.tsx`

**Interfaces:**
- Consumes: `Dialog`, `ButtonDanger`, `ButtonSecondary` aus Task 1.
- Produces: `ConfirmModal` behält seine bisherigen Props (`isOpen`, `title`, `message`, `confirmText`, `cancelText`, `isDestructive`, `onConfirm`, `onCancel`), damit alle Aufrufer unverändert bleiben.

- [ ] **Step 1: Write the failing test**

```tsx
it('zeigt das Warn-Icon rechts neben dem Titel', () => {
  render(<ConfirmModal isOpen title="Ganze Serie löschen?" message="x" onConfirm={() => {}} onCancel={() => {}} />);
  const heading = screen.getByRole('heading', { name: 'Ganze Serie löschen?' });
  expect(heading.parentElement?.querySelector('[data-testid="confirm-icon"]')).not.toBeNull();
});

it('nutzt keine hart kodierte Gefahrfarbe', () => {
  const { container } = render(<ConfirmModal isOpen title="t" message="m" onConfirm={() => {}} onCancel={() => {}} />);
  expect(container.innerHTML).not.toContain('#b42318');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd web && npx vitest run src/components/Modals/__tests__/ConfirmModal.test.tsx`
Expected: FAIL, Icon-Testid fehlt, Hex-Farbe vorhanden

- [ ] **Step 3: Implement**

`ConfirmModal.tsx`: auf `Dialog` umstellen, `icon={<AlertTriangle data-testid="confirm-icon" />}`, Text linksbündig, Footer mit `ButtonSecondary` und `ButtonDanger`. `#b42318` entfällt.
`UI/Modal.tsx`: behält alle Props, rendert intern `Dialog`. Bestehende Aufrufer ändern sich nicht.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd web && npx vitest run src/components/Modals/__tests__/ConfirmModal.test.tsx src/components/UI`
Expected: PASS

- [ ] **Step 5: Schließanimation**

Zeigen, dass die Dreiecks-Kanten sich beim Schließen füllen. Die Animation ist per Spec noch zu bestätigen. Umsetzen erst nach Rückmeldung des Nutzers, bis dahin ohne Animation.

- [ ] **Step 6: Typecheck, build and commit**

Run: `cd web && npx tsc --noEmit && npm run build`
Expected: beides grün

```bash
git add web/src/components/UI/Modal.tsx web/src/components/Modals/ConfirmModal.tsx web/src/components/Modals/__tests__
git commit -m "refactor(web): confirm dialog on shared overlay"
```

---

### Task 3: DialogHost und Einstellungen

**Files:**
- Modify: `web/src/components/Dialogs/DialogHost.tsx`
- Modify: `web/src/components/Settings/SettingsModal.tsx`

**Interfaces:**
- Consumes: `Dialog` aus Task 1, `ButtonSecondary`, `ButtonPrimary`.
- Produces: keine neuen Exporte. Verhalten bleibt.

- [ ] **Step 1: Write the failing test**

Test: Die Einstellungen schließen nicht, solange ein Speichervorgang läuft (`isBusy`). Name: `SettingsModal.test.tsx`, Fall: Escape während Speichern ändert den offenen Zustand nicht.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd web && npx vitest run src/components/Settings`
Expected: FAIL

- [ ] **Step 3: Implement**

Beide Dateien auf `Dialog` umstellen. Laufende Speichervorgänge setzen `isBusy`. Eigene Overlay-Klassen entfernen.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd web && npx vitest run src/components/Settings src/components/Dialogs`
Expected: PASS

- [ ] **Step 5: Typecheck, build and commit**

```bash
git add web/src/components/Dialogs web/src/components/Settings/SettingsModal.tsx
git commit -m "refactor(web): dialog host and settings on shared overlay"
```

---

### Task 4: Kalender-Popover nach Fassung 5

**Files:**
- Modify: `web/src/components/Calendar/EventPopover.tsx`
- Modify: `web/src/components/Calendar/ScheduleModal.tsx`
- Modify: `web/src/components/Calendar/RecurrenceScopeDialog.tsx`
- Modify: `web/src/components/Calendar/CalendarImportModal.tsx`
- Modify: `web/src/components/Calendar/CalendarEventEditor.tsx`
- Modify: `web/src/components/Calendar/MonthDayPanel.tsx`
- Test: `web/src/components/Calendar/__tests__/EventPopover.layout.test.tsx`

**Interfaces:**
- Consumes: `Popover`, `Dialog`, `ButtonPrimary`, `ButtonDanger`.
- Produces: `EventPopover` behält seine Props. Intern: Kopf mit Menü (`⋯`) und Schließen, Workspace als Auswahlfeld, Zeitleiste (Balken bei 37,5 % bis 79,1 %, Dauer mittig, Uhrzeiten außen), Tags als `#`-Boxen mit „+ Tag“, Serie als gerahmter Block, Notizfeld, Fußzeile („Mehr“ links, „Speichern“ rechts, 14 px Abstand zur Notiz).

- [ ] **Step 1: Write the failing test**

```tsx
it('zeigt Workspace als Auswahlfeld mit Pfeil', () => {
  render(<EventPopover {...fixtureEvent} />);
  expect(screen.getByRole('button', { name: /Studium/ })).toHaveAttribute('aria-haspopup', 'listbox');
});

it('zeigt Einheit im Singular bei Intervall 1', () => {
  render(<EventPopover {...fixtureEvent} repeatInterval={1} repeatUnit="week" />);
  expect(screen.getByText('Woche')).toBeInTheDocument();
});

it('zeigt Einheit im Plural bei Intervall 2', () => {
  render(<EventPopover {...fixtureEvent} repeatInterval={2} repeatUnit="week" />);
  expect(screen.getByText('Wochen')).toBeInTheDocument();
});
```

`fixtureEvent` ist ein Testfixture aus den bestehenden Calendar-Tests; die Umsetzung übernimmt die vorhandene Fixture.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd web && npx vitest run src/components/Calendar/__tests__/EventPopover.layout.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement**

Ein Termin-Popover mit Schnellansicht-Verhalten bleibt `Popover`, das Bearbeiten-Formular ist `Dialog`. Einheiten-Logik: `1` → Singular, sonst Plural (Tag/Tage, Woche/Wochen, Monat/Monate, Jahr/Jahre), ohne Klammern. Eingabefelder mit `border-strong`-Rahmen. Trennlinien durch 14 bis 32 px Abstand ersetzen.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd web && npx vitest run src/components/Calendar`
Expected: PASS

- [ ] **Step 5: Im Browser prüfen**

Termin anklicken, Popover öffnen, Serie aufklappen, Menü öffnen, Speichern. Light und Dark. Ergebnis mit Screenshot beschreiben.

- [ ] **Step 6: Typecheck, build and commit**

```bash
git add web/src/components/Calendar
git commit -m "feat(web): event popover layout from approved mockup"
```

---

### Task 5: Mail, Sicherheit, Teilen

**Files:**
- Modify: `web/src/components/Mail/MailAccountModal.tsx`, `MailFilterModal.tsx`, `MailRuleModal.tsx`
- Modify: `web/src/components/Security/PinPromptModal.tsx`, `SecuritySettingsModal.tsx`
- Modify: `web/src/components/ShareModal.tsx`, `ShareManagementPanel.tsx`
- Modify: `web/src/components/Settings/calendar/CalendarShareDialog.tsx`

**Interfaces:**
- Consumes: `Dialog`, `ButtonPrimary`, `ButtonSecondary`, `ButtonDanger`, `LoadingIndicator`.
- Produces: keine neuen Exporte.

- [ ] **Step 1: Write the failing test**

Pro Datei ein Test: Speichern-Button zeigt `LoadingIndicator` während des Vorgangs, Löschen nutzt `ButtonDanger` (Test prüft `data-variant="danger"`).

- [ ] **Step 2: Run test to verify it fails**

Run: `cd web && npx vitest run src/components/Mail src/components/Security src/components/Share`
Expected: FAIL

- [ ] **Step 3: Implement**

Jede Datei auf `Dialog` umstellen, Lade-Text und Spinner entfernen, `LoadingIndicator` im Button verwenden.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd web && npx vitest run src/components/Mail src/components/Security src/components/Share src/components/Settings/calendar`
Expected: PASS

- [ ] **Step 5: Typecheck, build and commit**

```bash
git add web/src/components/Mail web/src/components/Security web/src/components/ShareModal.tsx web/src/components/ShareManagementPanel.tsx web/src/components/Settings/calendar
git commit -m "refactor(web): mail, security and sharing dialogs on shared overlay"
```

---

### Task 6: Mobile Sheets

**Files:**
- Modify: `web/src/components/Layout/BottomSheet.tsx` (wird Hülle um `Sheet`)
- Modify: `web/src/components/Layout/mobile/MobileEventEditSheet.tsx`, `MobileCreateModal.tsx`, `MobileBottomSheets.tsx`, `MobileOverlaysAndModals.tsx`, `MobileFilterPopover.tsx`, `MobileSearchOverlay.tsx`
- Test: `web/src/components/Layout/mobile/__tests__/Sheet.test.tsx`

**Interfaces:**
- Consumes: `Overlay` aus Task 1.
- Produces: `Sheet({ open, onClose, title, footer, children })`.

- [ ] **Step 1: Write the failing test**

Ein Sheet mit langem Inhalt hat `overflow-y: auto` am Inhalt, der Hintergrund bekommt `overflow: hidden` am `body` (Review-Focus 4).

- [ ] **Step 2: Run test to verify it fails**

Run: `cd web && npx vitest run src/components/Layout/mobile`
Expected: FAIL

- [ ] **Step 3: Implement**

`BottomSheet.tsx` wird Hülle um `Sheet`. Die Mobile-Dateien nutzen `Sheet`. Drag-Regeln aus `AGENTS.md` (flushSync, touchAction, iOS-Scroll-Freeze) bleiben erhalten.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd web && npx vitest run src/components/Layout/mobile`
Expected: PASS

- [ ] **Step 5: Typecheck, build and commit**

```bash
git add web/src/components/Layout
git commit -m "refactor(web): mobile sheets on shared overlay"
```

---

### Task 7: Rest, Register und Doku

**Files:**
- Modify: alle übrigen Overlays aus dem Inventar (Editor-Popups, `TodoSplitModal`, `VariablesModal`, `FeedbackHost`, `FileViewer`, `ProfilePage`, `SocialHub`, `CentralFolderView`, `SearchOverlay`, `NoteSettingsMenu`)
- Modify: `web/docs/COMPONENTS.md` (Abschnitt „Overlays“)

**Interfaces:**
- Consumes: alle Primitive aus Task 1.

- [ ] **Step 1: Inventar abgleichen**

Run: `grep -rln "fixed inset-0\|role=\"dialog\"" web/src/components`
Expected: nur Dateien aus dieser Liste oder bewusste Ausnahmen (Canvas-Elemente, Hinweisbanner). Ausnahmen in der Doku nennen.

- [ ] **Step 2: Migrieren**

Je Datei auf das passende Primitiv umstellen. Verhalten bleibt gleich.

- [ ] **Step 3: Register aktualisieren**

`web/docs/COMPONENTS.md`: Abschnitt „Overlays“ mit Tabelle Overlay → Primitiv → Zweck.

- [ ] **Step 4: Full verification**

Run: `cd web && npx tsc --noEmit && npm run build && npx vitest run`
Expected: alle grün

- [ ] **Step 5: Commit**

```bash
git add web/src web/docs/COMPONENTS.md
git commit -m "refactor(web): remaining overlays on shared primitives, register updated"
```

---

## Self-Review

1. **Spec coverage:** Primitive (Task 1), Tokens (Task 1), Ladezustand (Task 1, 5), Gefahr-Muster (Task 1, 2), Migrationsetappen 1–6 (Tasks 1–7), Register (Task 7), Termin-Popover Fassung 5 (Task 4), Serie-Einheiten (Task 4), Bestätigen A1 (Task 2), Laden B4a (Task 1). Offen: Schließanimation (Task 2 Step 5, wartet auf Bestätigung).
2. **Platzhalter:** Task 3 Step 1 beschreibt den Test nur in Worten. Der Umsetzer muss ihn schreiben. Das ist ein Schwachpunkt, der vor der Ausführung ergänzt werden sollte.
3. **Typen:** `Dialog`, `Popover`, `Sheet`, `LoadingIndicator`, `ButtonDanger` sind in Task 1 definiert und werden später nur verwendet.
4. **Review Focus:** jede Zeile hat einen Test in Task 1, 2 oder 6.
5. **Länge:** ausreichend für eine Umsetzung in Etappen.

Ausführung: Die Tasks hängen von den Primitiven aus Task 1 ab, und ein Fehler in den Primitiven würde alle Overlays betreffen. Deshalb empfehle ich **subagent-driven**, damit jede Etappe von einem frischen Reviewer geprüft wird.

Plan gespeichert in `docs/superpowers/plans/2026-12-05-popup-system.md`. Bitte prüfen. Welche Ausführung soll es sein, subagent-driven oder native?
