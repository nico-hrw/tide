# Mail-Plugin

Das Mail-Plugin bindet IMAP-Postfächer ein: lesen, suchen, löschen, in Ordner verschieben, Ordner anlegen und neue Mails per **Regeln** automatisch sortieren, hervorheben, melden oder in den Aktivitäts-Feed der Startseite bringen. Gesendet werden kann (noch) nicht, auch keine Weiterleitung.

- Server: `cloud/internal/mail/` (Verbindung, Regeln, Aktivitäten), `cloud/internal/api/mail.go` und `mail_rules.go` (REST), `cloud/internal/store/sqlite_mail*.go` (Speicher).
- Oberfläche: `web/src/components/Mail/`, API-Client `web/src/lib/mailApi.ts`, Regel-Helfer `web/src/lib/mailRules.ts`, HTML-Aufbereitung `web/src/lib/mailHtml.ts`.
- Der Feed der Startseite: [ACTIVITY_FEED.md](ACTIVITY_FEED.md), Abschnitt „Mail-Plugin (eingebaut)“.

## Inhalt

1. [Postfach einrichten](#1-postfach-einrichten)
2. [Sicherheit der Verbindung](#2-sicherheit-der-verbindung)
3. [Ordner, Verschieben, Löschen](#3-ordner-verschieben-löschen)
4. [Regeln](#4-regeln)
5. [Anzeige und Bilder](#5-anzeige-und-bilder)
6. [Benachrichtigungen](#6-benachrichtigungen)
7. [Endpunkte](#7-endpunkte)

---

## 1. Postfach einrichten

Unter **Plugins → Mail → +** ein Postfach anlegen: Bezeichnung, E-Mail-Adresse, IMAP-Host, Port, Benutzername, Passwort. Vorlagen für Gmail, iCloud, GMX, Web.de und Fastmail füllen Host und Port aus.

| Anbieter | Host | Port | Hinweis |
| --- | --- | --- | --- |
| Gmail | `imap.gmail.com` | 993 | Nur mit **App-Passwort** (zwei Schritte müssen aktiv sein), das normale Passwort lehnt Google ab |
| HTW Dresden (Studierende) | `groupware.htw-dresden.de` | 993 | Benutzername `dom\sXXXXX` (S-Nummer), HTW-Passwort; „Passwort, normal“ laut ZID |

Mail wird jede Minute im Hintergrund abgeholt (für Postfächer mit „Automatisch synchronisieren“), damit Feed und Benachrichtigungen auch bei geschlossenem Tab aktuell bleiben. Ist die Mail-Seite offen, wird alle 5 Sekunden nachgesehen (nur bei sichtbarem Tab, ohne Überlappung). und beim ersten Abruf auf die letzten 100 Mails des Posteingangs begrenzt. Weitere Ordner werden beim ersten Öffnen geholt.

## 2. Sicherheit der Verbindung

Der Server wählt sich im Namen der Nutzenden bei einem frei eingegebenen Host ein. Deshalb gilt:

- **Nur öffentliche Server.** Der Host wird aufgelöst und jede Adresse geprüft: Loopback, private Bereiche, Link-Local (auch die Cloud-Metadaten-Adresse `169.254.169.254`), Multicast und ähnliche werden abgelehnt. Die Prüfung läuft vor dem Verbinden **und** beim Verbinden selbst (gegen DNS-Rebinding). Wer wirklich ein Postfach im eigenen Netz braucht, setzt am Server `MAIL_ALLOW_PRIVATE_HOSTS=true`.
- **Nur die Ports 143 (STARTTLS) und 993 (SSL/TLS).**
- **Immer verschlüsselt.** „SSL/TLS aus“ bedeutet STARTTLS. Schlägt STARTTLS fehl, bricht die Verbindung ab, es gibt keinen Rückfall auf Klartext.
- **Passwort bleibt bei seinem Server.** Ändert jemand Host, Port, Verschlüsselung oder Benutzernamen eines Postfachs, muss das Passwort erneut eingegeben werden (`400` sonst). So kann ein übernommenes Konto das gespeicherte Passwort nicht an einen fremden Server umleiten.
- **Fehlertexte.** Antworten des Mailservers (falsches Passwort, App-Passwort nötig) werden angezeigt, technische Netzwerkdetails nicht („Server nicht erreichbar oder Verbindung abgelehnt“).
- **Passwörter** liegen serverseitig verschlüsselt (`SERVER_MASTER_KEY`).

## 3. Ordner, Verschieben, Löschen

- Die Seitenleiste zeigt unter dem gewählten Postfach dessen Ordner, wie der Server sie meldet. Papierkorb, Spam, Gesendet, Entwürfe und Archiv werden erkannt (Server-Kennzeichen oder gängige Namen) und deutsch beschriftet.
- **Neuer Ordner** legt den Ordner auf dem Server an.
- **Löschen** (Papierkorb-Symbol, Taste Entf): die Mail geht auf dem Server in den Papierkorb. Liegt sie schon dort (oder gibt es keinen Papierkorb), wird sie endgültig entfernt, nach Rückfrage. Danach verschwindet auch ihre Karte im Aktivitäts-Feed.
- **Verschieben:** in einen Ordner oder mit einem Klick in den Spam-Ordner des Servers.

## 4. Regeln

Eine Regel lautet **WENN `<Bedingung>` DANN `<Aktionen>`** und wird auf **neue Mails im Posteingang** angewendet, sobald sie synchronisiert werden (bereits vorhandene Mails bleiben unverändert). Regeln gelten für alle oder ausgewählte Postfächer, lassen sich ein- und ausschalten und laufen in der Reihenfolge ihrer Anlage.

### 4.1 Bedingung als Baum

```json
{ "op": "or", "children": [
  { "op": "and", "children": [
    { "op": "match", "field": "from",    "match": "contains", "value": "schmidt" },
    { "op": "match", "field": "subject", "match": "regex",    "value": "klausur|pr(ü|ue)fung" } ] },
  { "op": "not", "children": [
    { "op": "match", "field": "body", "match": "contains", "value": "newsletter" } ] } ] }
```

| `op` | Bedeutung |
| --- | --- |
| `match` | Bedingung: ein Feld wird verglichen |
| `and` | alle Einträge treffen zu |
| `or` | mindestens ein Eintrag trifft zu |
| `xor` | **genau ein** Eintrag trifft zu (mindestens zwei Einträge) |
| `not` | kehrt genau einen Eintrag um |

Gruppen lassen sich bis **6 Ebenen** tief schachteln, höchstens **40 Knoten**. In der Oberfläche trägt jede Bedingung und jede Gruppe einen **NICHT**-Schalter.

| `field` | Wert |
| --- | --- |
| `from`, `from_name`, `from_address` | Absender (Name und Adresse / nur Name / nur Adresse) |
| `to` | Empfängeradressen |
| `subject`, `body` | Betreff, Inhalt (Text, bei reinem HTML ohne Tags; die ersten 64 KB) |
| `any` | irgendwo: Absender, Empfänger, Betreff, Inhalt |
| `folder`, `account` | Ordnername, Postfach-ID |
| `has_attachment`, `is_read`, `is_starred` | Ja/Nein: Vergleich `equals` mit dem Wert `true` oder `false` |
| `received` | Empfangszeit, **Zeitspanne** (siehe unten) |

| `match` | Bedeutung |
| --- | --- |
| `contains` | enthält |
| `equals` | ist genau gleich (ohne Leerraum an den Rändern) |
| `starts_with`, `ends_with` | beginnt / endet mit |
| `regex` | passt auf den regulären Ausdruck (Go/RE2-Syntax, höchstens 200 Zeichen) |

**Zeitspanne (`field: "received"`).** Statt der Textvergleiche gelten hier:

| `match` | `value` | trifft zu, wenn die Mail … |
| --- | --- | --- |
| `within_days` | Zahl 1–3650, z. B. `"7"` | in den letzten *n* Tagen (24-h-Schritte ab jetzt) empfangen wurde |
| `older_than_days` | Zahl 1–3650 | vor mehr als *n* Tagen empfangen wurde |
| `after` | Datum `2026-11-01` | ab 00:00 Uhr (UTC) dieses Tages empfangen wurde |
| `before` | Datum | vor 00:00 Uhr (UTC) dieses Tages empfangen wurde |
| `between` | `2026-11-01..2026-11-30` | an einem Tag dieser Spanne (beide Tage eingeschlossen, UTC) empfangen wurde |

Das ist vor allem für das manuelle Anwenden (4.5) nützlich, z. B. „Betreff enthält Klausur UND empfangen in den letzten 14 Tagen“. Bei neuen Mails ist `within_days` immer wahr.

`value` hat höchstens 300 Zeichen. Standardmäßig wird Groß-/Kleinschreibung **nicht** beachtet; `"case_sensitive": true` ändert das (bei `regex` entfällt sonst das `(?i)`, das Tide voranstellt). Reguläre Ausdrücke laufen in linearer Zeit, ein bösartiges Muster kann den Server nicht lahmlegen.

### 4.2 Aktionen

| Feld | Wirkung |
| --- | --- |
| `move_to_folder` | verschiebt die Mail auf dem Server. `"@spam"` ist der Spam-Ordner des Servers (fehlt er, bleibt die Mail liegen). |
| `mark_read` | als gelesen markieren (auch auf dem Server) |
| `star` | markieren (Stern, auch auf dem Server) |
| `highlight` | in der Liste farbig hervorheben: `{ "color": "#FACC15", "hours": 24 }` (1–720 Stunden) oder `{ "color": "#FACC15", "until_read": true }` |
| `save_to_notes` | legt die Mail als **Notiz** in einem Notizordner ab: `{ "safe": "Uni", "folder_id": "<Ordner-ID>" }` (siehe 4.6) |
| `notify` | Benachrichtigung aufs Gerät (siehe Abschnitt 6) |
| `show_in_feed` | Karte im Aktivitäts-Feed der Startseite |

Treffen mehrere Regeln zu, werden `mark_read`, `star`, `notify` und `show_in_feed` zusammengefasst (eine genügt). **Verschieben** und **Hervorheben** entscheidet die **erste** zutreffende Regel. `stop_processing: true` beendet die Prüfung nach dieser Regel. Mails, die in den Spam-Ordner wandern, erscheinen nie im Feed und lösen keine Benachrichtigung aus.

### 4.3 Regel ausprobieren

`POST /mail/rules/test` wertet einen Baum an den neuesten 200 gespeicherten Mails aus und liefert die Zahl der Treffer samt fünf Beispielen. Der Regel-Dialog zeigt sie unter „An letzten Mails testen“. Darunter steht die Regel in Klartext, z. B. *WENN (Absender enthält „schmidt“ UND Betreff passt auf Regex /klausur/) ODER NICHT Inhalt enthält „newsletter“ DANN in den Spam-Ordner verschieben, im Aktivitäts-Feed zeigen*.

### 4.5 Von Hand anwenden

Regeln laufen sonst nur bei neuen Mails im Posteingang. Mit `POST /mail/rules/{id}/apply` lassen sie sich auch auf vorhandene Mails anwenden. Der Body wählt das Ziel:

| Feld | Wirkung |
| --- | --- |
| `message_id` | nur diese eine Mail (z. B. die gerade geöffnete) |
| `account_id`, `folder` | die neuesten gespeicherten Mails dieses Ordners (Standard: Posteingang) eines Postfachs |
| `limit` | wie viele der neuesten Mails (Standard 500, **höchstens 1000**, damit der Cache klein bleibt; „alle“ gibt es nicht). Fehlende ältere Mails des Ordners werden dafür vom Server nachgeladen und bleiben im Cache; das löst keine Regeln und keine Benachrichtigungen aus. Schlägt das fehl, werden die vorhandenen Mails geprüft und `errors` nennt den Grund |
| (nichts) | der Posteingang aller Postfächer, für die die Regel gilt |

Antwort: `{ "checked": 120, "matched": 7, "applied": 5, "errors": [] }`. Dabei gibt es **keine Benachrichtigungen** (die Mails sind nicht neu); der Feed bekommt Karten nur bei `show_in_feed`. Server-Aktionen (Verschieben, gelesen, Stern) öffnen eine IMAP-Verbindung, reine Tide-Aktionen (Hervorheben, Notiz, Feed) nicht. In der Oberfläche: im Regel-Dialog „Jetzt auf vorhandene Mails anwenden“ (Postfach und Ordner wählen) und im Leser der Knopf „Regel auf diese Mail anwenden“.

### 4.6 Mails in Notizordnern

Mit `save_to_notes` entsteht für die Mail eine normale, unverschlüsselte **Notiz** im gewählten Ordner (der Ordner muss schreibbar sein, kein Gruppenordner). Titel ist der Betreff; der Inhalt nennt Absender, Datum und Postfach, zitiert den Anfang der Mail und endet mit dem Link `[In Mail öffnen](tide://mail/<id>)`. Ein Klick darauf öffnet den Mail-Tab mit dieser Mail.

- Pro Mail und Ordner entsteht höchstens eine Notiz (Tabelle `mail_note_links`), auch bei erneutem Anwenden.
- Eine so abgelegte Mail bekommt **keine eigene Karte im Aktivitäts-Feed**, auch nicht „Notiz erstellt“; kann die Notiz nicht angelegt werden (Ordner gelöscht), erscheint die Mail wie gewohnt im Feed.
- Als normale Notiz lässt sie sich wie jede andere in Notizen per `@` erwähnen und verlinken.
- Verschieben/Spam derselben Regel gelten weiter, die Notiz entsteht vorher.

### 4.7 Weiterleiten

Weiterleiten an andere Adressen gibt es nicht: Tide sendet keine Mails. Manche Anbieter (z. B. die HTW Dresden) verbieten die automatische Weiterleitung nach außen ohnehin.

## 5. Anzeige und Bilder

- Der Leser zeigt Absender mit Initialen, Empfänger, Datum, Postfach, Anhang-Hinweis und die Aktionen (gelesen, markieren, Spam, verschieben, löschen). HTML-Mails stehen in einer Karte ohne eigene Scrollleiste, reine Textmails mit lesbarem Zeilenabstand und anklickbaren Links.
- **HTML läuft nie als Programm:** abgeschotteter Rahmen (`sandbox`, keine Scripts), eigene Content-Security-Policy im Dokument, Links öffnen in einem neuen Tab.
- **Bilder aus dem Internet sind standardmäßig blockiert**, weil Absender sonst erfahren, dass und wann die Mail gelesen wurde. Mit „Bilder laden“ lädt man sie für eine Mail, in den Postfach-Einstellungen („Bilder aus dem Internet automatisch laden“) für ein ganzes Postfach.
- **Geladene Bilder laufen über Tide** (`GET /api/v1/mail/image?u=…`). Der Absender sieht dann die Adresse des Servers, nicht die der Nutzenden. Der Proxy holt nur `http(s)` von öffentlichen Hosts auf den Ports 80/443, nur Bildformate (PNG, JPEG, GIF, WebP, AVIF, BMP, ICO, **kein SVG**), höchstens 5 MB, mit 10 Sekunden Zeitgrenze und höchstens 3 Weiterleitungen, jede wieder geprüft.

## 6. Benachrichtigungen

Hat eine Regel `notify`, sendet der Server beim Eintreffen der Mail ein Ereignis über den Live-Strom (`GET /api/v1/events`):

```json
{ "type": "notification", "notification": { "title": "Neue Mail von Prof. Schmidt", "body": "Klausurtermin verschoben", "source": "mail", "link": "mail", "tag": "mail:<id>" } }
```

Die Web-App zeigt es als Systembenachrichtigung: in der **Android-App** über `window.TideAndroid.showNotification`, im **Browser** über die Notification-API (die Erlaubnis wird beim Anhaken der Option erfragt). Ein Tipp öffnet den Mail-Bereich. Nur ungelesene Mails lösen eine Benachrichtigung aus.

> **Grenze:** Es gibt keinen Push-Dienst. Die Benachrichtigung kommt nur, solange Tide im Browser oder die Android-App geöffnet ist und der Live-Strom besteht. Bei geschlossener App kommt nichts an. Dafür wäre ein Push-Kanal (z. B. FCM) nötig.

## 7. Endpunkte

Alle unter `/api/v1/mail`, Anmeldung per Sitzung.

| Methode | Pfad | Zweck |
| --- | --- | --- |
| `GET` `POST` | `/accounts` | Postfächer auflisten / anlegen |
| `PATCH` `DELETE` | `/accounts/{id}` | ändern (Server-Änderung braucht `password`) / löschen |
| `POST` | `/accounts/test` | Verbindung prüfen |
| `POST` | `/accounts/{id}/sync?folder=` | synchronisieren (Standard: Posteingang) |
| `GET` `POST` | `/accounts/{id}/folders` | Ordner vom Server / Ordner anlegen (`{"name":…}`) |
| `GET` | `/messages`, `/messages/{id}` | Mails (Filter wie bisher), Detail mit Inhalt |
| `PATCH` | `/messages/{id}` | `is_read`, `is_starred` |
| `POST` | `/messages/{id}/move` | `{"folder": "Name"}` oder `"@spam"` |
| `DELETE` | `/messages/{id}` | löschen (Papierkorb bzw. endgültig) |
| `GET` | `/image?u=` | Bild-Proxy (nur mit Opt-in aufgerufen) |
| `GET` `POST` | `/rules` | Regeln auflisten / anlegen (höchstens 100) |
| `PATCH` `DELETE` | `/rules/{id}` | ändern (`enabled`, …) / löschen |
| `POST` | `/rules/test` | Baum an letzten Mails ausprobieren |
| `POST` | `/rules/{id}/apply` | Regel von Hand anwenden (`message_id` oder `account_id` + `folder`) |
| `GET` `POST` | `/filters` … | gespeicherte Suchen (ältere einfache Filter, auch mit `show_in_feed`) |

Fehler haben die Form `{ "error": "…" }`; ungültige Regeln liefern `400` mit der Begründung (z. B. „invalid rule: invalid regular expression …“).
