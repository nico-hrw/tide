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
