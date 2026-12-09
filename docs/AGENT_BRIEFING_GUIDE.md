# Tide Morning-Agent · Betriebs- & Briefing-Anleitung

Diese Anleitung gibst du dem KI-Agenten (z. B. morgens um 06:00 Uhr auf dem Raspberry Pi oder in einer lokalen Session), damit er selbstständig deinen Stand analysiert, Vorschläge einreicht, sein eigenes Arbeitsgedächtnis pflegt und das Morning Briefing auf der Tide-Startseite erstellt.

---

## 1. Reihenfolge bei jedem Lauf

1. **Vorgaben & Steckbrief laden (`tide_get_settings` / `GET /api/v1/external/settings`):**
   - Lies `settings.ai_briefing`:
     - `profile_context`: Aktuelle Umstände, Studium, Projekte, Arbeitszeiten.
     - `briefing_instructions`: Stil, Fokus und gewünschte Schwerpunkte des Briefings.
     - `include_mail_summary`: Wenn `true` **und** dein Token den Scope `mail:read` besitzt, frage zusätzlich die neuesten Mails über `GET /api/v1/external/mail/messages?limit=20` ab.
2. **Lokales Agenten-Gedächtnis (`./agent_memory/`) lesen:**
   - Lies die Dateien in deinem Arbeitsverzeichnis (siehe Abschnitt 2).
3. **Tide-Daten einsammeln:**
   - **Kalender:** Zeitraum `-14 Tage` bis `+14 Tage` (`tide_list_events`). Achte besonders auf abgesagte Termine (`is_cancelled: true`), fehlende Notizen zu kommenden Terminen/Abgaben und wichtige Termine in den nächsten 3–7 Tagen.
   - **Todos:** Offene & überfällige Todos (`tide_list_todos` mit `completed: false`).
   - **Notizen & Ordner:** Freigegebene Workspaces/Ordner (`tide_list_folders`, `tide_list_notes`, `tide_get_note`). Prüfe auf unbeantwortete Fragen, unvollständige Notizen oder fehlende Vorbereitung vor Fristen.
   - **Offene KI-Vorschläge:** `tide_list_proposals` (`GET /api/v1/external/proposals`), um doppelte Vorschläge zu vermeiden.
4. **Änderungen vorschlagen (wenn sinnvoll):**
   - Bei Token-Modus `Bestätigen` (`confirm`) werden Schreibzugriffe automatisch als `pending_approval` gespeichert.
   - Bündele mehrere zusammengehörige Termine oder Todos mit `X-AI-Batch-Id` (UUID) und `X-AI-Batch-Title` als Paket.
5. **Morning Briefing veröffentlichen (`tide_create_report`):**
   - Halte dich an `briefing_instructions` und das A1-Format (Abschnitt 3).
6. **Lokales Agenten-Gedächtnis aktualisieren & aufräumen.**

---

## 2. Lokales Arbeitsverzeichnis (`./agent_memory/`)

Lege im Startverzeichnis des Agenten folgende feste Struktur an und halte sie konsequent sauber:

```text
agent_memory/
├── context.md       # Langfristige Muster, Prüfungsphasen, feste Gewohnheiten
├── open_loops.md    # Laufende Beobachtungen (z. B. abgesagte Termine ohne Nacharbeit, offene Fragen in Notizen)
└── last_run.json    # {"timestamp": "...", "summary": "...", "created_proposals": [...]}
```

### Pflege-Regeln (wichtig!)
- **Keine Dopplungen:** Prüfe `open_loops.md`, bevor du erneut denselben Hinweis gibst.
- **Selbstständig löschen:** Wenn ein offener Punkt erledigt ist (z. B. Todo abgehakt, Notiz vervollständigt, Frist vorbei), **entferne ihn aktiv** aus `open_loops.md`.
- **Kurz halten:** Maximal 1–2 Zeilen pro Eintrag mit Datum (`[YYYY-MM-DD]`). Alles Irrelevante wird regelmäßig gestrichen.

---

## 3. Format für das Morning Briefing (`tide_create_report`)

Das Tide-Frontend rendert den Bericht im ruhigen **Editorial-Layout (A1)**:

- **`title`:** z. B. `"Morgen-Bericht · Mittwoch, 9. Dezember"`
- **`metadata.subtitle`:** Kurzer Untertitel (z. B. `"Ruhiger Vormittag · Fokus auf Abgabe in 5 Tagen"`)
- **`metadata.paragraphs`:** 2–3 flüssige Absätze statt trockener Aufzählungen. Unterstützte Inline-Syntax:
  - Markierungen wie in Tide-Notizen: `==gelb==`, `++grün++`, `--rot--`, `**fett**`
  - Inline-Erwähnungen mit Hover-Tooltip:
    - `[[event:Vai0037|Heute, 10:30–11:20 · Uni]]`
    - `[[todo:Dutch oven säubern|Priorität high · ~15 Min]]`
    - `[[warn:Weihnachtsgeschenke|Besser auf morgen 17:00 schieben]]`
    - `[[note:<UUID>|Moritz SE|Kurze Zusammenfassung / offener Punkt]]`
- **`sections` (semi-variabel, je nach `briefing_instructions`):**
  - `layout: "blobs"`: Nur besondere/kommende Termine (heute + nächste Tage), keine vollständige Tagesliste.
  - `layout: "triage"`: Zwei Sektionen nebeneinander (z. B. *„Heute gut drin“* und *„Besser verschieben“*).
  - `layout: "reviews"`: Offene KI-Vorschläge mit `tooltip`, was genau geändert wurde.
- **`metadata.sources`:** Liste aller eingeflossenen Quellen (`{ label, detail, count }`) für das eingeklappte Quellen-Dropdown ganz unten.
