# Aktivitäten-Schnittstelle (Activity Feed)

Plugins, Integrationen und externe Programme melden über diese Schnittstelle **Aktivitäten** an Tide. Die Startseite (**Home**) zeigt sie als Feed an, sortiert nach Zeit, filterbar nach Quelle, mit Inhalt, Anhängen und Links.

Beispiele für Aktivitäten: eine neue wichtige Mail (Mail-Plugin), ein geänderter Termin, eine erledigte Aufgabe, eine Freigabe, ein abgeschlossener Import.

- Quelle im Code: Server `cloud/internal/api/activities*.go`, `cloud/internal/store/sqlite_activities.go`, Modell `cloud/internal/db/activity.go`.
- Client in der Web-App: `web/src/lib/activity/` (Typen, Client, Link-Prüfung, Datums-Labels), `web/src/store/useActivityStore.ts`.
- Oberfläche: `web/src/components/Home/` (siehe [COMPONENTS.md](../COMPONENTS.md)).

## Inhalt

1. [Schnellstart](#1-schnellstart)
2. [Authentifizierung und Rechte](#2-authentifizierung-und-rechte)
3. [Schema einer Aktivität](#3-schema-einer-aktivität)
4. [Endpunkte](#4-endpunkte)
5. [Wiederholte Meldungen (Upsert)](#5-wiederholte-meldungen-upsert)
6. [Limits, Prüfungen, Fehler](#6-limits-prüfungen-fehler)
7. [Echtzeit-Ereignisse](#7-echtzeit-ereignisse)
8. [So zeigt die Startseite eine Aktivität an](#8-so-zeigt-die-startseite-eine-aktivität-an)
9. [Einträge, die Tide selbst erzeugt](#9-einträge-die-tide-selbst-erzeugt)
10. [Datenschutz und Sicherheit](#10-datenschutz-und-sicherheit)
11. [Beispiele für Plugin-Autoren](#11-beispiele-für-plugin-autoren)
12. [Client in der Web-App](#12-client-in-der-web-app)
13. [Änderungsregeln](#13-änderungsregeln)

---

## 1. Schnellstart

Eine Mail als Aktivität melden:

```bash
curl -X POST "https://hrw.rocks/api/v1/activities" \
  -H "Authorization: Bearer tide_pat_DEIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "source": "mail",
    "source_label": "Mail",
    "external_id": "msg-4711",
    "type": "mail.received",
    "category": "message",
    "title": "2 neue Mails von Prof. Schmidt",
    "summary": "Betreff: Klausurtermin verschoben",
    "body": "Die Klausur findet ab sofort am 14. Januar statt.\n\nBitte Anmeldung bis Freitag bestätigen.",
    "actor": { "name": "Prof. Schmidt", "email": "schmidt@uni.example" },
    "occurred_at": "2026-12-03T08:12:00Z",
    "importance": "high",
    "links": [
      { "rel": "open", "label": "In Mail öffnen", "url": "https://mail.example/m/4711" }
    ],
    "attachments": [
      { "name": "klausur.pdf", "mime_type": "application/pdf", "size": 48213, "url": "https://mail.example/a/9" }
    ],
    "tags": ["uni"]
  }'
```

Antwort: `201 Created` mit der gespeicherten Aktivität (inklusive `id`). Wer **dieselbe** Meldung mit derselben `external_id` noch einmal schickt, aktualisiert den vorhandenen Eintrag (`200 OK`), er entsteht nicht doppelt.

Aus dem Web-Client:

```ts
import { reportActivity } from '@/lib/activity/client';

await reportActivity({
    source: 'mail',
    external_id: 'msg-4711',
    type: 'mail.received',
    category: 'message',
    title: '2 neue Mails von Prof. Schmidt',
    links: [{ rel: 'open', target: { type: 'plugin', id: 'mail' } }],
});
```

## 2. Authentifizierung und Rechte

Die Schnittstelle liegt unter `/api/v1/activities` und nutzt dieselbe Anmeldung wie die Todos: Sitzung der Web-App oder **Personal Access Token** (`Authorization: Bearer tide_pat_…`, siehe [docs/API.md](../../../docs/API.md#2-authentifizierung)).

| Recht | Erlaubt |
| --- | --- |
| `activities:read` | Aktivitäten und Quellen lesen (`GET`) |
| `activities:write` | Melden, ändern, als gelesen markieren, löschen. Schließt `activities:read` ein. |
| `*` | Alles |

Ein Token wirkt immer im Namen des Kontos, das ihn erstellt hat. Aktivitäten gehören einem Konto, andere Konten sehen sie nie. Die Rechte lassen sich in den Einstellungen unter **Zugriff** beim Erstellen eines Tokens wählen.

> **Hinweis:** Ein Token mit `activities:write` darf unter jeder `source` melden. Es gibt (noch) keine Bindung eines Tokens an eine Quelle. Plugins sollten daher ihren eigenen Token mit nur diesem Recht bekommen.

## 3. Schema einer Aktivität

Alle Feldnamen sind `snake_case`, Zeitstempel sind RFC 3339 (`2026-12-03T08:12:00Z`), IDs sind Zeichenketten. Beim Melden sind nur `source`, `type` und `title` Pflicht.

### 3.1 Identität

| Feld | Typ | Pflicht | Beschreibung |
| --- | --- | --- | --- |
| `id` | string | nein (Server) | Vergibt Tide. Nicht mitschicken. |
| `source` | string | **ja** | Kennung des Plugins, Kleinbuchstaben `a-z0-9_.-`, 1–40 Zeichen (`mail`, `job_planner`). Gruppiert den Feed und erzeugt den Filter-Reiter. |
| `source_label` | string | nein | Anzeigename der Quelle, max. 60 Zeichen (`Mail`). Ohne Angabe zeigt Tide `source` mit großem Anfangsbuchstaben. |
| `external_id` | string | nein | Die eigene ID des Plugins für das, worum es geht (Mail-ID, Termin-ID). Max. 200 Zeichen. Macht Meldungen wiederholbar (siehe Abschnitt 5) und erlaubt späteres Zurückziehen. |
| `type` | string | **ja** | `<bereich>.<verb>`, Kleinbuchstaben, 2–4 Teile mit Punkt getrennt, z. B. `mail.received`, `mail.flagged`, `event.created`. Dient dem Filtern (`type=mail.*`). |
| `category` | string | nein | Eine von `message`, `event`, `note`, `task`, `file`, `system`, `other`. Standard `other`. Grobe Einordnung über Plugins hinweg. |

Empfohlene Typen (frei erweiterbar, bitte dem Muster folgen):

| Bereich | Typen |
| --- | --- |
| Mail | `mail.received`, `mail.sent`, `mail.flagged`, `mail.thread_updated` |
| Kalender | `event.created`, `event.updated`, `event.cancelled`, `event.reminder` |
| Notizen | `note.created`, `note.updated`, `note.shared` |
| Aufgaben | `todo.created`, `todo.completed`, `todo.assigned` |
| Dateien | `file.uploaded`, `file.shared` |
| System | `system.import_finished`, `system.sync_failed` |

### 3.2 Inhalt

| Feld | Typ | Max. | Beschreibung |
| --- | --- | --- | --- |
| `title` | string | 200 | **Pflicht.** Die Überschrift der Karte. |
| `summary` | string | 500 | Kurztext unter dem Titel (auf 2 Zeilen gekürzt, solange die Karte zu ist). |
| `body` | string | 20 000 | Längerer Inhalt, sichtbar nach dem Aufklappen. Absätze durch Leerzeilen trennen. |
| `body_format` | `text` \| `markdown` | | Standard `text`. `markdown` versteht **fett**, *kursiv*, `Code`, `[Link](https://…)` und Listen mit `- `. Alles andere wird als Text gezeigt. HTML wird nie ausgeführt. |

Steuerzeichen (außer Zeilenumbruch und Tab) werden entfernt, Texte getrimmt.

### 3.3 Personen

`actor` ist, wer die Aktivität ausgelöst hat (Absender, Mitarbeitende). `participants` sind weitere Beteiligte (max. 20).

| Feld | Typ | Beschreibung |
| --- | --- | --- |
| `id` | string | Eigene ID der Person im Plugin, max. 200. |
| `name` | string | Anzeigename, max. 120. |
| `email` | string | Muss ein `@` enthalten, max. 254. |
| `avatar_url` | string | `http(s)`-Adresse eines Bildes. |
| `kind` | `person` \| `system` \| `bot` | Standard `person`. |

Nur Aktivitäten mit `actor` (Art `person` oder `bot`) bekommen ein rundes Profilbild: das Bild aus `avatar_url`, sonst die Initialen. Ohne `actor`, oder mit `kind: "system"`, zeigt die Karte kein Bild. Verwende `actor` also nur, wenn wirklich eine Person dahinter steht.

### 3.4 Zeit und Zustand

| Feld | Typ | Beschreibung |
| --- | --- | --- |
| `occurred_at` | string | Wann es passiert ist. Standard: Zeitpunkt der Meldung. Darf höchstens 24 Stunden in der Zukunft liegen. Bestimmt die Sortierung und das Datum links im Feed. |
| `importance` | `low` \| `normal` \| `high` | Standard `normal`. Filterbar. |
| `read` | boolean | Lesestatus. Neue Einträge sind ungelesen. Siehe Abschnitt 5, wann ein erneutes Melden den Status behält. |
| `archived` | boolean | Ausgeblendet. Archivierte Einträge erscheinen nur mit `archived=true`. |
| `expires_at` | string | Zeitpunkt, ab dem der Eintrag verschwindet (z. B. Erinnerungen). Muss in der Zukunft liegen. |

Vom Server gesetzt und nur lesbar: `created_at`, `updated_at`, `read_at`.

### 3.5 Links

`links` (max. 10) sind das, was Nutzende anklicken können. Jeder Link hat entweder eine **`url`** (außerhalb von Tide) **oder** ein **`target`** (innerhalb von Tide), nie beides.

| Feld | Beschreibung |
| --- | --- |
| `rel` | Wofür der Link ist: `open` (Standard), `reply`, `source`, `download`, `related` oder ein eigener Wert (`a-z0-9_-`, max. 24). Der Link mit `rel: "open"` ist der Hauptlink. |
| `label` | Beschriftung, max. 80. Ohne Angabe wählt Tide einen Standardtext („Öffnen“, „Antworten“, „Notiz öffnen“, …). |
| `url` | Nur `http`, `https`, `mailto` und `tel`. Alles andere (`javascript:`, `data:`, …) lehnt der Server mit `400` ab. Max. 2000 Zeichen. |
| `target` | `{ "type": …, "id": … }`, siehe unten. |

Ziele innerhalb von Tide (`target.type`):

| Typ | `id` | Wirkung |
| --- | --- | --- |
| `note`, `file` | Notiz-ID | Öffnet die Notiz |
| `event` | Termin-ID | Öffnet den Termin im Kalender |
| `todo` | beliebig (z. B. Todo-ID) | Öffnet die Aufgabenliste |
| `view` | `home`, `calendar`, `todos`, `mail`, `social`, `job_planner` | Öffnet die Ansicht |
| `plugin` | Plugin-ID (`mail`, `job_planner`) | Öffnet die Ansicht des Plugins, sofern Tide sie kennt |

Unbekannte Ansichten ignoriert die Oberfläche ohne Fehler.

### 3.6 Anhänge

`attachments` (max. 20) beschreiben Dateien, die zur Aktivität gehören. **Tide speichert keine Dateiinhalte**, nur Metadaten und optional die Adresse, unter der Nutzende die Datei öffnen können.

| Feld | Typ | Beschreibung |
| --- | --- | --- |
| `name` | string | **Pflicht**, max. 255. |
| `id` | string | Eigene ID, max. 200. |
| `mime_type` | string | z. B. `application/pdf`, max. 100. |
| `size` | integer | Bytes, nicht negativ. |
| `kind` | `file` \| `image` \| `audio` \| `video` \| `document` | Ohne Angabe aus `mime_type` abgeleitet. |
| `url` | string | Nur `http(s)`. Ohne `url` zeigt Tide den Anhang nur an, er lässt sich nicht öffnen. |
| `thumbnail_url` | string | Nur `http(s)`, Vorschaubild. |

### 3.7 Filterhilfen und freie Daten

| Feld | Typ | Beschreibung |
| --- | --- | --- |
| `tags` | string[] | Max. 20, je max. 40 Zeichen. Werden kleingeschrieben, doppelte entfallen. Filter `tag=`. |
| `group_key` | string | Gemeinsamer Schlüssel zusammengehöriger Einträge (Mail-Thread, Projekt). Filter `group_key=`. Max. 200. |
| `safe` | string | Workspace, zu dem der Eintrag gehört. Filter `safe=`. Max. 64. |
| `data` | JSON | Freie, pluginspezifische Daten, max. 16 KiB. Tide speichert sie unverändert und wertet sie nicht aus. Sinnvoll, damit das Plugin beim Antippen einer Karte weiß, was zu tun ist. |

### 3.8 Vollständiges Beispiel einer gespeicherten Aktivität

```json
{
  "id": "5c0e6f55-8d9b-4a3e-9d3f-3b7b1b1c2a10",
  "source": "mail",
  "source_label": "Mail",
  "external_id": "msg-4711",
  "type": "mail.received",
  "category": "message",
  "title": "2 neue Mails von Prof. Schmidt",
  "summary": "Betreff: Klausurtermin verschoben",
  "body": "Die Klausur findet ab sofort am 14. Januar statt.",
  "body_format": "text",
  "actor": { "name": "Prof. Schmidt", "email": "schmidt@uni.example", "kind": "person" },
  "occurred_at": "2026-12-03T08:12:00Z",
  "created_at": "2026-12-03T08:12:04.512Z",
  "updated_at": "2026-12-03T08:12:04.512Z",
  "importance": "high",
  "read": false,
  "archived": false,
  "links": [
    { "rel": "open", "label": "In Mail öffnen", "url": "https://mail.example/m/4711" },
    { "rel": "related", "target": { "type": "note", "id": "0b6d…" } }
  ],
  "attachments": [
    { "name": "klausur.pdf", "mime_type": "application/pdf", "size": 48213, "kind": "document", "url": "https://mail.example/a/9" }
  ],
  "tags": ["uni"],
  "group_key": "thread-88",
  "data": { "folder": "INBOX", "uid": 4711 }
}
```

## 4. Endpunkte

Basis: `/api/v1/activities`. Anfragen mit Body senden JSON (`Content-Type: application/json`). Unbekannte Felder im Body führen zu `400`, damit Tippfehler auffallen.

| Methode | Pfad | Recht | Zweck |
| --- | --- | --- | --- |
| `POST` | `/` | write | Melden (anlegen oder aktualisieren) |
| `POST` | `/batch` | write | Bis zu 100 Aktivitäten in einem Aufruf |
| `GET` | `/` | read | Auflisten und filtern |
| `GET` | `/sources` | read | Welche Quellen es gibt, mit Zählern |
| `GET` | `/{id}` | read | Eine Aktivität |
| `PATCH` | `/{id}` | write | Lesestatus oder Archivierung ändern |
| `POST` | `/mark-read` | write | Mehrere als gelesen markieren |
| `DELETE` | `/{id}` | write | Löschen |
| `DELETE` | `/?source=…&external_id=…` | write | Löschen über die ID des Plugins |

### 4.1 `POST /` melden

Body: Felder aus Abschnitt 3. Antwort `201` (neu) oder `200` (vorhandenen Eintrag aktualisiert) mit der Aktivität.

### 4.2 `POST /batch`

```json
{ "items": [ { "source": "mail", "type": "mail.received", "title": "…" }, { "…": "…" } ] }
```

Maximal 100 Einträge. Jeder wird einzeln geprüft: ein fehlerhafter Eintrag verhindert die anderen nicht. Antwort immer `200`, sofern die Anfrage selbst lesbar war:

```json
{
  "results": [
    { "index": 0, "status": "created", "id": "…" },
    { "index": 1, "status": "error", "error": "title is required" }
  ],
  "created": 1, "updated": 0, "failed": 1
}
```

### 4.3 `GET /` auflisten und filtern

Die Filter werden mit UND verknüpft. Mehrere Werte eines Filters trennt man mit Komma (ODER).

| Parameter | Beispiel | Wirkung |
| --- | --- | --- |
| `source` | `mail,calendar` | Nur diese Quellen |
| `type` | `mail.received` oder `mail.*` | Exakter Typ oder Präfix mit `*` am Ende |
| `category` | `message,event` | Nur diese Kategorien |
| `importance` | `high` | Nur diese Wichtigkeit |
| `unread` | `true` / `false` | Nur ungelesene / nur gelesene |
| `archived` | `true` | Archivierte einschließen (Standard: ausgeblendet) |
| `tag` | `uni` | Eintrag trägt diesen Tag |
| `actor` | `schmidt` | Absender-ID genau, Name oder E-Mail enthält den Text |
| `group_key` | `thread-88` | Gemeinsamer Schlüssel |
| `safe` | `Work` | Workspace |
| `has_attachments` | `true` | Nur mit (bzw. `false` ohne) Anhänge |
| `q` oder `search` | `klausur` | Teiltext in Titel, Kurztext, Inhalt, Absendername oder -mail |
| `from`, `to` | `2026-12-01T00:00:00Z` | Zeitraum von `occurred_at`, einschließlich |
| `limit` | `50` | Seitengröße, Standard 50, höchstens 200 |
| `before` | `<next_cursor>` | Cursor der vorigen Seite |

Antwort, neueste zuerst:

```json
{
  "items": [ { "…": "Aktivität" } ],
  "next_cursor": "MjAyNi0xMi0wM1QwODoxMjowMFp8NWMwZTZmNTU",
  "unread_count": 3
}
```

`next_cursor` ist `null` auf der letzten Seite. `unread_count` zählt alle ungelesenen, nicht archivierten und nicht abgelaufenen Einträge des Kontos, unabhängig von den Filtern. Abgelaufene Einträge (`expires_at`) werden nie geliefert.

### 4.4 `GET /sources`

```json
{ "sources": [ { "source": "mail", "source_label": "Mail", "count": 12, "unread_count": 3, "last_occurred_at": "2026-12-03T08:12:00Z" } ] }
```

Zuletzt aktive Quelle zuerst. Die Startseite baut daraus die Filter-Reiter.

### 4.5 `PATCH /{id}`

Body: `{ "read": true }` und/oder `{ "archived": true }`. Antwort: die Aktivität. Inhalte ändert man durch erneutes Melden (Abschnitt 5), nicht per `PATCH`.

### 4.6 `POST /mark-read`

Body (alle Felder optional): `{ "ids": ["…"], "source": "mail", "before": "2026-12-03T00:00:00Z" }`. Ohne Felder werden alle ungelesenen als gelesen markiert. Antwort: `{ "updated": 4 }`.

### 4.7 `DELETE`

`DELETE /{id}` löscht über Tides ID, `DELETE /?source=mail&external_id=msg-4711` über die ID des Plugins (zum Zurückziehen, wenn die Mail gelöscht wurde). Antwort `204`, bei unbekanntem Eintrag `404`.

## 5. Wiederholte Meldungen (Upsert)

Gibt es zu `(Konto, source, external_id)` schon einen Eintrag, **aktualisiert** `POST` ihn:

- `id` und `created_at` bleiben, `updated_at` ändert sich.
- Alle Inhaltsfelder werden **vollständig ersetzt** durch das, was in der Anfrage steht (kein Zusammenführen). Nicht mitgeschickte Felder werden also geleert.
- `read`: wird `read` **nicht** mitgeschickt, bleibt der bisherige Lesestatus. Mit `"read": false` wird der Eintrag erneut ungelesen, z. B. wenn in einem Mail-Thread eine neue Nachricht eintrifft.
- `archived` kann ein erneutes Melden nur auf `true` setzen, nicht zurücknehmen.

Ohne `external_id` entsteht bei jedem Aufruf ein neuer Eintrag.

Pro Konto werden höchstens **5000** Aktivitäten gespeichert. Darüber hinaus verdrängen neue Einträge die ältesten (nach `occurred_at`).

## 6. Limits, Prüfungen, Fehler

| Was | Limit |
| --- | --- |
| `title` / `summary` / `body` | 200 / 500 / 20 000 Zeichen |
| `external_id`, `group_key` | 200 Zeichen |
| `tags` | 20, je 40 Zeichen |
| `links` / `attachments` / `participants` | 10 / 20 / 20 |
| `data` | 16 KiB |
| URLs | 2000 Zeichen |
| Batch | 100 Einträge |
| Antwortgröße einer Liste | höchstens 200 Einträge |
| Anfragekörper | 10 MB (allgemeines Limit der API) |
| Anfragen | Rate-Limit der API: etwa 10 pro Sekunde je IP, Spitzen bis 60 |

Fehler haben das Format

```json
{ "error": "Bad Request", "message": "links[0]: url scheme \"javascript\" is not allowed (use http, https, mailto or tel)" }
```

| Status | Bedeutung |
| --- | --- |
| `400` | Ungültige Eingabe, `message` nennt das Feld |
| `401` | Token fehlt, unbekannt oder abgelaufen |
| `403` | Token hat das nötige Recht nicht |
| `404` | Eintrag existiert nicht (oder gehört einem anderen Konto) |
| `429` | Zu viele Anfragen (Rate-Limit der API) |

## 7. Echtzeit-Ereignisse

Offene Startseiten erhalten Änderungen über den bestehenden Ereignisstrom (`GET /api/v1/events`, Server-Sent Events). Ereignisse tragen ein `type`:

| `type` | Zusatzfelder |
| --- | --- |
| `activity_created` | `activity_id`, `activity` (vollständiger Eintrag) |
| `activity_updated` | `activity_id`, `activity`; bei `mark-read` stattdessen `bulk: true` |
| `activity_deleted` | `activity_id` |

Plugins müssen nichts dafür tun: Sobald sie melden, erscheint der Eintrag ohne Neuladen im offenen Feed.

Daneben gibt es das Ereignis `notification` (`{ "type": "notification", "notification": { "title", "body", "source", "link", "tag" } }`). Der Server sendet es, wenn ein eingebautes Plugin den Nutzenden benachrichtigen will (z. B. eine Mail-Regel mit „Benachrichtigung“). Die Web-App zeigt es als Systembenachrichtigung (Android-App oder Browser), solange Tide geöffnet ist. Siehe [MAIL_PLUGIN.md](MAIL_PLUGIN.md#6-benachrichtigungen).

## 8. So zeigt die Startseite eine Aktivität an

Der Feed steht unter den Widgets der Startseite. Alle Einträge erscheinen als einzelne Karten, neueste zuerst.

- **Datum links:** Neben dem jeweils **ersten Eintrag eines Tages** steht das Datum, zentriert und außerhalb der Karte. Heute und gestern heißen `heute` und `gestern`. Bis fünf Tage zurück folgt die Tageszahl mit Wochentag (`1.` / `DI`), ältere Tage zeigen den Monat (`27.` / `NOV`). Das Datum richtet sich nach `occurred_at` in der lokalen Zeitzone.
- **Karte zu:** Profilbild (nur bei `actor`), `title`, `summary` (2 Zeilen), Uhrzeit rechts. Ungelesene Einträge haben einen leicht getönten Hintergrund und einen fetteren Titel, ohne Punkt oder Balken.
- **Karte auf:** Ein Klick öffnet die Karte, wenn sie `body`, `attachments`, mehr als einen Link, `participants` oder `tags` hat. Darin: Inhalt, Anhänge (anklickbar, wenn `url` gesetzt ist), alle Links als Textlinks, eine Zeile „Von … · Quelle · Datum · Wichtig · #Tags“ und die Aktionen „Als gelesen markieren“, „Ausblenden“, „Entfernen“. Das Aufklappen markiert den Eintrag als gelesen.
- **Direkter Sprung:** Hat eine Karte nichts zum Aufklappen, aber einen Link, öffnet ein Klick auf die Karte direkt den Hauptlink (`rel: "open"`, sonst den ersten brauchbaren).
- **Links folgen:** `target` öffnet die Stelle in Tide, `url` öffnet in einem neuen Tab ohne Verbindung zur Tide-Seite (`noopener noreferrer`), `mailto:` und `tel:` übergeben an das System.
- **Filter-Reiter:** „Alle“ und je ein Reiter pro Quelle (`source_label`), erzeugt aus `/sources`. Ein Quellen-Reiter lädt serverseitig nur diese Quelle. Eingeschaltete Plugins (zurzeit Mail) haben ihren Reiter auch dann, wenn sie noch nichts gemeldet haben.
- **Suche:** Das Suchfeld über dem Feed sucht nach kurzer Pause serverseitig (`q`) in Titel, Kurztext, Inhalt und Absender und filtert die lokalen Einträge nach Titel.
- **Symbol vor dem Titel:** Aus dem Typ leitet die Oberfläche ein kleines Symbol ab: grüner Haken für `*.completed`, rotes Kreuz für `*.failed`, `*.cancelled`, `*.rejected`, `*.overdue` und `*.deleted`, außerdem Symbole für `note.created`, `note.updated`, `note.shared`, `note.deleted` und `note.opened`. Einträge der Kategorie `message` haben das Absenderbild und kein Symbol. Wer diese Symbole für eigene Aktivitäten nutzen will, wählt passende Verben im Typ.
- **Mehr laden:** „Ältere anzeigen“ holt die nächste Seite über `next_cursor`.
- **Ungelesen:** Kopfzeile zeigt „N ungelesen · Alle als gelesen markieren“, bei gewähltem Quellen-Reiter nur für diese Quelle.

Sicherheit der Anzeige: Links und Bilder aus Aktivitäten werden **nochmals im Browser geprüft** (nur `http`, `https`, `mailto`, `tel`; Bilder nur `http(s)`). Unzulässige Adressen werden nicht dargestellt, auch wenn ein älterer Eintrag sie enthält. Texte werden nie als HTML gerendert.

## 9. Einträge, die Tide selbst erzeugt

Notizen und Aufgaben mischt die Startseite **auf dem Gerät** unter die Aktivitäten (letzte 14 Tage, höchstens 40 Einträge): `source: "tide"`.

| Typ | Wann |
| --- | --- |
| `note.created` | Notiz wurde erstellt (nach `created_at`) |
| `note.updated` | Die Notiz wurde wirklich bearbeitet: ihre Wortzahl hat sich geändert. Mehrere Bearbeitungen derselben Notiz innerhalb von 30 Minuten sind ein Eintrag. |
| `note.shared` | Die Notiz wurde geteilt |
| `note.deleted` | Die Notiz wurde gelöscht (ohne Titel: „Notiz gelöscht“) |
| `todo.completed` | Aufgabe erledigt (grüner Haken) |
| `todo.overdue` | Offene Aufgabe, deren Tag vorbei ist (rotes Kreuz) |

**Das Öffnen einer Notiz ist keine Aktivität.** Weil Öffnen und Schließen automatisch speichern, würde sich der Änderungszeitpunkt sonst bei jedem Blick ändern und den Feed füllen. Bearbeitungen, Freigaben und Löschungen stehen in einem Protokoll auf dem Gerät (`web/src/lib/activity/localLog.ts`), das nur Notiz-ID, Aktion und Zeit enthält, keine Titel. Es wird beim Abmelden gelöscht. Diese Einträge

- werden **nicht** an den Server gesendet und nicht gespeichert (Notiztitel sind Ende-zu-Ende-verschlüsselt und nur im Client lesbar),
- zählen nicht als ungelesen und lassen sich nicht ausblenden oder löschen,
- haben je einen eigenen Reiter „Notizen“ und „Aufgaben“.

Plugins müssen diese Einträge nicht melden.

### Mail-Plugin (eingebaut)

Das Mail-Plugin (`cloud/internal/mail/activity.go`) schreibt direkt über den Speicher, nicht über HTTP. Nach jeder Synchronisation eines Postfachs meldet es neue Mails, die auf einen **gespeicherten Filter mit „Im Feed anzeigen“** oder auf eine **Regel mit der Aktion „Im Aktivitäts-Feed zeigen“** passen ([MAIL_PLUGIN.md](MAIL_PLUGIN.md#4-regeln)), als Aktivität:

| Feld | Wert |
| --- | --- |
| `source` / `type` / `category` | `mail` / `mail.received` / `message` |
| `external_id` | ID der Mail in Tide (nicht doppelt, auch bei erneutem Abgleich) |
| `title` | Betreff (`(Kein Betreff)` falls leer) |
| `summary` | `Von <Absender> · <Postfach>` |
| `body` | Vorschautext (Snippet) der Mail, max. 1000 Zeichen |
| `actor` | Absender (Name, Adresse) |
| `occurred_at` | Empfangszeit |
| `importance` | `high` bei Mails mit Stern, sonst `normal` |
| `read` | Lesestatus der Mail |
| `links` | `open` → `plugin: mail` (öffnet den Mail-Bereich) |
| `tags` | Namen der passenden Filter und Regeln, `anhang` bei Anhängen |
| `group_key` | `mail-account:<Postfach-ID>` |
| `data` | `message_id`, `account_id`, `folder`, `uid` |

Regeln: Es werden nur Mails der **letzten 14 Tage** gemeldet (die erste Synchronisation überschwemmt den Feed nicht), höchstens 100 pro Synchronisation. Wird eine Mail im Mail-Bereich als gelesen oder ungelesen markiert, folgt die Karte. Beim Löschen eines Postfachs, beim Löschen oder Verschieben einer Mail verschwinden die zugehörigen Karten. Mails, die eine Regel in den Spam-Ordner verschiebt, erscheinen nie. Das Ändern oder Löschen eines Filters entfernt bereits gemeldete Karten nicht. Der Lesestatus der Karte (auf der Startseite) wirkt nicht zurück auf die Mail.

## 10. Datenschutz und Sicherheit

- **Klartext auf dem Server.** Aktivitäten werden wie Todos im Klartext gespeichert und über die API ausgeliefert, auch `title`, `summary`, `body`, `actor` und `data`. Ein Plugin darf nur melden, was der Server lesen darf. Inhalte, die Ende-zu-Ende-verschlüsselt bleiben sollen (Notizinhalte), gehören nicht hinein. Bei Mails genügt meist Absender, Betreff und ein Link statt des vollständigen Inhalts.
- **Kein Zugriff auf fremde Konten.** Jede Abfrage ist auf das Konto des Tokens beschränkt, fremde IDs liefern `404`.
- **Eigene Tokens.** Jedes Plugin sollte einen eigenen Token mit nur `activities:write` bekommen, der sich einzeln widerrufen lässt.
- **Keine ausführbaren Adressen.** Der Server lehnt `javascript:`, `data:` und andere Schemata ab. Die Oberfläche prüft sie zusätzlich.
- **Aufräumen.** Löschen Nutzende ein Konto, verschwinden seine Aktivitäten (Fremdschlüssel mit `ON DELETE CASCADE`).
- **Aufbewahrung.** Höchstens 5000 Einträge je Konto. `expires_at` entfernt kurzlebige Hinweise automatisch aus allen Listen.

## 11. Beispiele für Plugin-Autoren

### Mail-Plugin: ausgewählte Mail anzeigen, später zurückziehen

```bash
# Mail wird ausgewählt
curl -X POST …/api/v1/activities -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{
  "source": "mail", "source_label": "Mail", "external_id": "inbox-4711",
  "type": "mail.received", "category": "message",
  "title": "Rechnung November", "summary": "Von Buchhaltung · 1 Anhang",
  "actor": { "name": "Buchhaltung", "email": "buchhaltung@firma.example" },
  "group_key": "thread-88",
  "links": [
    { "rel": "open",  "label": "In Mail öffnen", "url": "https://mail.example/m/4711" },
    { "rel": "reply", "label": "Antworten",      "url": "https://mail.example/reply/4711" }
  ],
  "attachments": [ { "name": "rechnung-2026-11.pdf", "mime_type": "application/pdf", "size": 90112, "url": "https://mail.example/a/1" } ]
}'

# Mail wurde gelöscht
curl -X DELETE "…/api/v1/activities?source=mail&external_id=inbox-4711" -H "Authorization: Bearer $TOKEN"
```

### Neue Antwort im selben Thread: Eintrag wieder auf „ungelesen“

Dieselbe `external_id` verwenden, neuen `title`/`occurred_at` setzen und `"read": false` mitsenden (siehe Abschnitt 5).

### Kurzlebiger Hinweis

```json
{ "source": "job_planner", "type": "event.reminder", "category": "event",
  "title": "Prüfung in 1 Stunde", "occurred_at": "2026-12-03T08:00:00Z",
  "expires_at": "2026-12-03T10:00:00Z",
  "links": [ { "label": "Zum Kalender", "target": { "type": "view", "id": "calendar" } } ] }
```

### Viele Einträge auf einmal (erster Abgleich)

`POST /batch` mit bis zu 100 Einträgen je Aufruf und `external_id` an jedem Eintrag, damit ein wiederholter Abgleich nichts verdoppelt.

## 12. Client in der Web-App

Code, der in der Web-App läuft, nutzt `web/src/lib/activity/client.ts` (verwendet `apiFetch` und die Sitzung):

| Funktion | Zweck |
| --- | --- |
| `reportActivity(input)` | `POST /` |
| `reportActivities(items)` | `POST /batch` |
| `listActivities(query)` | `GET /` (alle Filter aus 4.3, typisiert als `ActivityQuery`) |
| `listActivitySources()` | `GET /sources` |
| `setActivityState(id, { read, archived })` | `PATCH /{id}` |
| `markActivitiesRead({ ids, source, before })` | `POST /mark-read` |
| `deleteActivity(id)` | `DELETE /{id}` |
| `deleteActivityByExternalId(source, externalId)` | `DELETE /?source&external_id` |

Fehler werfen eine `ActivityApiError` mit `status` und der Meldung des Servers. Die Typen (`Activity`, `ActivityInput`, `ActivityLink`, …) stehen in `web/src/lib/activity/types.ts` und spiegeln dieses Schema.

## 13. Änderungsregeln

- Neue **optionale** Felder gelten als kompatibel. `source`, `type` und `rel` sind frei wählbar (im Rahmen der Muster aus Abschnitt 3), dafür braucht es keine Änderung an Tide.
- Neue Werte für `category`, `importance`, `body_format`, `actor.kind`, `target.type` und `attachments[].kind` brauchen eine Änderung am Server **und** eine Dokumentation hier, weil der Server unbekannte Werte ablehnt.
- Felder umbenennen oder entfernen ist eine inkompatible Änderung und braucht eine neue API-Version.
- Wer das Schema ändert, passt gleichzeitig an: `cloud/internal/db/activity.go`, `cloud/internal/api/activities_validate.go`, `web/src/lib/activity/types.ts` und dieses Dokument.
