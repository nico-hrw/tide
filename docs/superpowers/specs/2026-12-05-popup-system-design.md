# Popup-System: einheitliche Overlays und zentrales Styling

Stand: 2026-12-05 · Status: Entwurf, wartet auf Freigabe

## Ziel (Intent)

Alle Popups, Dialoge, Sheets und Overlays der Web-App sollen über ein gemeinsames System laufen. Stil, Ladezustand und Gefahr-Aktionen werden an einer Stelle definiert, damit sie sich zentral stylen lassen. Die Popups müssen nicht identisch aussehen, aber sie verhalten sich gleich und sehen aus wie aus einer Familie.

## Warum

Heute gibt es Popups mit Ladebalken, mit Ladekreis, ohne Ladeanzeige, mit rotem Löschen-Button und mit anderen Varianten. Die Stile sind über ~48 Dateien verstreut. Einige hart kodierte Farben (z. B. `#b42318` in `Modals/ConfirmModal.tsx`) verletzen die Regel „designTokens für alle Visuals“ (AGENTS.md, Regel 7).

## Ziele

1. **Ein Overlay-Set** für Dialog (zentriert), Sheet (mobil, von unten) und Popover (am Anker). Gemeinsam: Portal, Hintergrund, Escape schließt, Scroll-Sperre, Fokus, Animation.
2. **Ein Ladezustand**: ein `LoadingIndicator` in drei Größen. Ladende Aktionen zeigen ihn im Button und sperren den Button.
3. **Ein Gefahr-Muster**: destruktive Aktionen nutzen immer `ButtonDanger`. Farben kommen aus den Design-Tokens.
4. **Tokens** für Overlay-Radius, Schatten, Hintergrund, Abstände, Titel- und Textgrößen und Gefahr-Farben in `web/src/lib/designTokens.ts`.
5. **Inventar bleibt sichtbar**: `web/docs/COMPONENTS.md` listet alle Overlays und welches Primitiv sie nutzen.

## Nicht-Ziele

- Keine identische Optik für alle Popups. Eine Einstellung unterscheidet sich von einer Termin-Schnellansicht.
- Keine Änderung der Geschäftslogik in den Popups (Speichern, Löschen, API-Aufrufe bleiben gleich).
- Die Kalender-Ansichten selbst (Schrift, Terminkarten, Layouts) sind **nicht** Teil dieses Designs. Das folgt in einer eigenen Spec.

## Anti-Ziele

- Kein Big-Bang-Umbau. Die Migration läuft in Etappen, jede Etappe ist typgeprüft und gebaut.
- Keine stillen Verhaltensänderungen: Escape, Klick auf den Hintergrund und Fokus-Reihenfolge bleiben wie vorher, außer wo es bewusst vereinheitlicht wird und das benannt ist.

## Randbedingungen

- `AGENTS.md`: Regeln 5 (tsc sauber), 6 (`apiFetch`), 7 (Tokens), 8 (Dateien unter 500 Zeilen), 9 (kein neues `any`), 10 (`COMPONENTS.md` pflegen).
- Bestehende Bausteine wiederverwenden: `components/UI/Modal.tsx` (Portal, framer-motion, Escape) und `components/Layout/BottomSheet.tsx` (mobil) sind die Grundlage.
- Die Mobile-Drag-Regeln aus `AGENTS.md` (flushSync, touchAction) gelten für Sheets weiter.

## Ansätze

- **A: Zentrales Set** (gewählt). Overlay-Primitive, Tokens, gemeinsamer Ladezustand und Gefahr-Button. Alle Popups werden in Etappen umgestellt.
- **B: Nur Bausteine.** Nur Ladeanzeige und Gefahr-Button als gemeinsame Teile, die Popups bleiben eigene Overlays. Schnell, aber die Struktur bleibt uneinheitlich. Verworfen.
- **C: Eine große Overlay-Engine** mit Stack und Routing. Mehr Kontrolle, aber deutlich mehr Risiko. Für diesen Zweck zu groß.

## Design

### 1. Primitive (neuer Ordner `web/src/components/UI/overlay/`)

- `Overlay`: Portal, Hintergrund, Escape, Scroll-Sperre. Basis für alle drei Formen.
- `Dialog`: zentriert. Props: `title`, `description`, `footer`, `size` (`sm` | `md` | `lg`), `onClose`, `isBusy`. Ersetzt die Inline-Overlays. `UI/Modal.tsx` wird zu einer dünnen Hülle um `Dialog`, damit bestehende Aufrufer nicht brechen.
- `Sheet`: mobil, von unten. Hüllt `Layout/BottomSheet.tsx`, ergänzt Titel und Footer im gleichen Schema.
- `Popover`: am Anker positioniert, für Schnellansichten (z. B. `EventPopover`). Schließt bei Klick außerhalb und Escape.

Meine Entscheidung (kein Nutzer-Input nötig, aber benannt): Schnellansichten sind Popover, Bearbeiten und Bestätigen sind Dialog. Das folgt der Frage, ob der Nutzer am Anker bleibt oder den Kontext wechselt.

### 2. Zustände

- `LoadingIndicator` mit Größen `xs`, `sm`, `md`. Ein einziges Spinner-Design. Ersetzt Spinner-Varianten und Text-Ladeanzeigen („Lädt…“, „Speichern…“) an den Overlay-Stellen.
- Regel: Eine laufende Aktion sperrt ihren Button und zeigt `LoadingIndicator` darin. `Dialog` bekommt `isBusy` und sperrt Schließen während des Speicherns.
- Button-Set: `ButtonPrimary`, `ButtonSecondary`, `ButtonDanger`. Alle Overlays nutzen diese drei. Keine eigenen Rot-Klassen mehr.

### 3. Tokens (`designTokens.ts`)

Neue Gruppe `overlay` mit:
- `backdrop`, `radius`, `shadow`, `surface`, `border`
- `padding` (Kopf, Körper, Fuß)
- `titleSize`, `descriptionSize`, `bodySize`
- `danger` (Hintergrund, Hover, Text) für Light und Dark, ersetzt `#b42318` und die `bg-red-*`-Klassen in den Overlays.

Die Werte legt die Umsetzung fest. Sie folgen den bestehenden Werten aus `Modal.tsx` (`rounded-modal`, `shadow-modal`).

### 4. Migration in Etappen

1. Primitive und Tokens anlegen. `UI/Modal.tsx` als Hülle umbauen. Tests für Escape, `isBusy` und Gefahr-Button.
2. `Modals/ConfirmModal.tsx`, `Dialogs/DialogHost.tsx` und `Settings/SettingsModal.tsx` auf `Dialog` umstellen.
3. Kalender: `EventPopover`, `EventPreview`, `ScheduleModal`, `RecurrenceScopeDialog`, `CalendarImportModal`, `CalendarEventEditor`, `MonthDayPanel`.
4. Mail, Sicherheit, Teilen: `MailAccountModal`, `MailFilterModal`, `MailRuleModal`, `PinPromptModal`, `SecuritySettingsModal`, `ShareModal`, `ShareManagementPanel`.
5. Mobil: `MobileEventEditSheet`, `MobileCreateModal`, `MobileBottomSheets`, `MobileOverlaysAndModals`, `MobileFilterPopover`, `MobileSearchOverlay`.
6. Rest: Editor-Popups, `TodoSplitModal`, `VariablesModal`, `FeedbackHost`, `FileViewer` und die übrigen aus dem Inventar.

Jede Etappe: `tsc --noEmit` sauber, `npm run build` grün, Lint ohne neue Fehler, betroffene Tests grün, `COMPONENTS.md` aktualisiert.

### 5. Doku

`web/docs/COMPONENTS.md` bekommt einen Abschnitt „Overlays“ mit allen Overlays und ihrem Primitiv. Das ist das Register, das AGENTS.md verlangt.

## Was dem Umsetzer offen bleibt

- Exakte Token-Werte (Abstände, Schriftgrößen, Schatten) innerhalb der bestehenden Designsprache.
- Reihenfolge innerhalb einer Etappe.
- Ob ein Overlay in Etappe 6 gleich oder später umgestellt wird, wenn es selten vorkommt.

## Tests

- Unit: `Dialog` schließt auf Escape und Hintergrund, sperrt Schließen bei `isBusy`, `ButtonDanger` nutzt nur Tokenfarben.
- Migrationstests: bestehende Tests der umgestellten Overlays bleiben grün.
- Sicht: im Browser jede Etappe kurz prüfen, Light und Dark.

## Entschiedene Bausteine (aus den Mockups)

Diese Entscheidungen hat der Nutzer in den Mockups bestätigt. Sie gelten für das Designsystem und sind die Vorgabe für die Umsetzung.

### Bestätigen-Dialog (Variante A1)
- Warn-Icon rechtsbündig in der Titelzeile, neben der Überschrift. Kein Icon-Kachel-Hintergrund.
- Text linksbündig, Buttons rechts. Abbrechen als Rahmen-Button, Löschen als `ButtonDanger`.
- Schließanimation: Die Kanten des Dreiecks füllen sich zuerst, danach verblasst der Dialog. Die Füllung ist eine Interpretation des Nutzerwunsches und sollte bei der Umsetzung kurz bestätigt werden.

### Ladezustand (Variante B4a)
- Drei Punkte in einer Welle im Button. Die Breite des Buttons bleibt gleich.
- Der Button ist während des Ladens gesperrt.

### Termin-Popover (Fassung 5)
- **Kopf:** Titel links, Menü (⋯) und Schließen rechts. Nur diese zwei Icons oben.
- **Workspace:** Auswahlfeld mit Rahmen, Ordner-Icon und Pfeil. Erkennbar als änderbar.
- **Zeit:** Datum als Zeile, darunter eine Zeitleiste auf einem 24-Stunden-Band. Die Uhrzeiten stehen außen am Balkenende, die Dauer („8 h“) mittig im Balken.
- **Tags:** farbige Boxen mit `#`, wie bei Markierungen in Notizen. Dazu ein gestrichelter „+ Tag“-Platzhalter. Kein Farbpunkt.
- **Serie:** gerahmter Block, Zeile mit Icon, Name und Auswahl (Wöchentlich). Darunter Intervall und Enddatum als Eingabefelder mit Rahmen. Der Block folgt dem mobilen Serie-Editor.
- **Einheit:** wechselt mit der Zahl. Tag/Tage, Woche/Wochen, Monat/Monate, Jahr/Jahre. Keine Klammern.
- **Notiz:** Feld mit Rahmen und Platzhalter „Notiz schreiben …“, damit es als Eingabe erkennbar ist.
- **Abstände:** Trennlinien werden durch Abstände ersetzt. Zwischen Notiz und Fußzeile sind 14 px.
- **Fußzeile:** „Mehr“ links, „Speichern“ rechts.
- **Menü (⋯):** Favorit, Als belegt markieren, Teilen und, durch Abstand getrennt, Löschen in Gefahrfarbe.

Die Mockups liegen im Chat (Verlauf). Eine Datei mit den Mockups ist nicht gespeichert.

## Schließmechanismus (auto-close)

Die meisten Popups schließen sich von selbst, wenn die Maus weg ist. Sichtbar ist das an einem Ring (Ladekreis) oder dem Warn-Dreieck, das sich leert. Nicht jedes Overlay braucht das: Dialoge mit Eingabefeldern, Einstellungen und mobile Sheets bleiben offen (meine Entscheidung, bei Bedarf änderbar).

**Zwei Timer** arbeiten zusammen. Die Laufzeit (Basis) beträgt 3 s (zuvor 6 s, gesenkt, weil das Aufladen den Zeitbedarf abfängt).

1. **Reaktiver Timer R (Abstandsmesser mit Geschwindigkeit):**
   - Maus entfernt sich vom Popup: R sinkt. Je weiter weg (`d` in px) und je schneller (`v` in px/s), desto schneller sinkt R. Formel: `dR/dt = −(1 + d/200 + v/500)` Sekunden pro Sekunde.
   - Maus kehrt zurück: R steigt mit `dR/dt = +min(1, v_zu/300)`, also langsamer als das Sinken.
   - R bleibt zwischen 0 und dem Wert von C.
2. **Obergrenze C:**
   - C läuft gleichmäßig in Echtzeit ab (`dC/dt = −1`), ohne aufzufüllen.
   - C begrenzt, wie weit R sich wieder aufladen kann.
   - Wenn C auf 0 fällt, schließt das Popup, egal wo die Maus ist.
3. **Pause:** Liegt die Maus nah am Popup (`d ≤ 24 px`), laufen R und C nicht weiter.
4. **Hover-Gnade:** Liegt die Maus auf dem Popup und ist C kleiner als 0,75 s, wird C auf 0,75 s gesetzt. R kann sich dann bis 0,75 s wieder aufladen.

**Anzeige:** Der Ring zeigt R, geteilt durch die Basis von 3 s, als gefüllten Bogen. C wird indirekt sichtbar: Der Bogen kann nie über C hinaus gefüllt werden. Der Bereich über C bleibt leer und wird als gestrichelte Spur gezeichnet. Fällt C, schrumpft die Spur sichtbar, bevor R selbst leer ist.

**Schließen:** Wenn R auf 0 fällt, schließt das Popup. Das Warn-Dreieck läuft genauso ab.

**Verwendung:**
- Standard an: Termin-Popover, Schnellansichten, Bestätigen-Dialoge (Ring oder Dreieck).
- Standard aus: Dialoge mit Eingabefeldern, Einstellungen, mobile Sheets.
- Zusätzlich gilt: Bei `isBusy` läuft nichts ab.

Die Konstanten (3 s, 24 px, 0,75 s, die Divisoren 200, 500 und 300) sind Startwerte. Sie sind bei der Umsetzung anhand der echten Mausbewegung abzustimmen.

## Freigabe

Bitte bestätigen: Ansatz A, die Aufteilung in Dialog/Sheet/Popover und die Etappen 1 bis 6. Danach folgt der Implementierungsplan.
