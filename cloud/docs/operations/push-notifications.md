# Push-Benachrichtigungen (FCM) für die Android-App

Benachrichtigungen kommen auch bei geschlossener App an. Der Server sendet über die FCM HTTP v1 API
(Firebase-Projekt `tide-f869d`). Die App zeigt die Nachricht selbst an (Kanal „reminders“, Icon `ic_stat_tide`).

## Ablauf

1. Die App holt beim Start, bei jedem Resume und bei Tokenwechsel ihr FCM-Token und meldet es mit der
   Sitzung der WebView an `POST /api/v1/push/devices` (gedrosselt: höchstens alle 6 h, wenn sich nichts geändert hat).
2. Beim Abmelden entfernt die App das Token mit `POST /api/v1/push/devices/unregister`.
3. `ActivitiesHandler.PublishNotification` sendet jede Benachrichtigung weiterhin per SSE an offene Clients
   und zusätzlich per FCM an alle Geräte des Nutzers (asynchron, blockiert nicht).
4. Tokens, die FCM als `UNREGISTERED` (HTTP 404) meldet, werden gelöscht.

Die Nachricht ist eine reine Datennachricht mit den Feldern `type` (= `notification`), `title`, `body`,
`source`, `link`, `tag`. `tag` ersetzt eine ältere Benachrichtigung mit demselben Tag.

## Server einrichten

Der Service-Account-Schlüssel liegt **nicht** im Repository. Er wird auf dem Server abgelegt und per Umgebungsvariable angegeben:

```
FCM_SERVICE_ACCOUNT_FILE=/opt/tide/secrets/fcm-service-account.json
```

- Datei mit Rechten `600`, dem Dienst-Benutzer gehörend. Der Schlüssel wird nie geloggt.
- Ohne die Variable läuft der Server normal weiter, Push ist dann aus (Log: „Push (FCM) disabled“).
- Ein Fehler beim Lesen des Schlüssels deaktiviert nur Push, er verhindert nicht den Start.

## Test-Push

Mit einer Sitzung (Cookie `tide_session` oder Bearer-Token) an das Gerät senden:

```
curl -X POST https://hrw.rocks/api/v1/push/test \
  -H "Authorization: Bearer <JWT>" -H "X-Requested-With: Tide"
```

Antwort: `{"devices":1,"status":"sent"}`. `devices` ist die Anzahl registrierter Geräte des Nutzers.
`status:"partial_failure"` bedeutet, dass mindestens eine Zustellung fehlgeschlagen ist (Details im Server-Log, ohne Tokens).
Ohne konfigurierten Schlüssel antwortet der Endpunkt mit 503.

## Prüfen

- Gerät registriert: Tabelle `push_devices` (Spalten `token`, `user_id`, `platform`). Tokens werden nie in Logs ausgegeben.
- Die Test-Push-Zustellung braucht die installierte APK und ein Gerät; der Browser kann FCM nicht testen.

## Bekannte Risiken (offen, bewusst nicht behoben)

> **Achtung für spätere Sessions:** Die folgenden zwei Punkte stammen aus dem automatischen Sicherheitsreview
> von Commit 873b21a/0ceecfe und sind bewusst noch nicht behoben. Entscheidung des Nutzers: belassen, aber sichtbar vermerken.

1. **Token-Übernahme durch Umschreiben** (`cloud/internal/store/sqlite_push.go`, `UpsertPushDevice`):
   Ein Token, das schon einem anderen Nutzer gehört, wird beim Registrieren auf den neuen Nutzer umgeschrieben
   (gewollt für geteilte Geräte). Ein Angreifer bräuchte das Token des Geräts; das ist nicht öffentlich. Risiko klein.
   Mögliche Behebung: Konflikt mit 409 ablehnen und sich auf die Abmeldung verlassen.
2. **Veraltete Zuordnung nach Abmeldung** (`android/.../PushRegistrar.kt`, `unregisterCurrent`):
   Das Token wird nur entfernt, wenn beim Abmelden noch eine Sitzung existiert und die Anfrage ankommt.
   Sonst bekommt das Gerät weiter Benachrichtigungen des alten Nutzers, bis sich jemand anderes anmeldet.
   Mögliche Behebung (empfohlen): Abmelden per Token ohne Sitzung erlauben (Token wirkt als Gerätenachweis, kann nur entfernen).
