# Tide für Android

Native Kotlin-App, die die Webapp (Standard: https://hrw.rocks) in einer Vollbild-WebView rahmt und ihr Benachrichtigungen, ein Homescreen-Widget und Zugriff auf den Gerätespeicher gibt. Keine Abhängigkeiten außer dem Android-SDK (kein Capacitor).

Die Daten sind Ende-zu-Ende-verschlüsselt. Die App entschlüsselt nichts: Titel, Zeiten und Todos für Erinnerungen und Widget liefert die Webapp über die JS-Brücke `window.TideAndroid`.

## Bauen (Windows)

Voraussetzungen: JDK 17 oder 21, Android SDK mit `platforms;android-34` und Build-Tools 34.

```powershell
cd android
"sdk.dir=C\:\\Users\\<name>\\AppData\\Local\\Android\\Sdk" | Set-Content local.properties   # einmalig, nicht eingecheckt
$env:JAVA_HOME = "C:\Pfad\zum\jdk"
.\gradlew.bat assembleDebug
```

Ergebnis: `app/build/outputs/apk/debug/app-debug.apk` (mit dem Debug-Schlüssel `~/.android/debug.keystore` signiert).
Linux/macOS: `./gradlew assembleDebug`.

Andere Start-URL (z. B. lokaler Dev-Server vom Emulator aus): `.\gradlew.bat assembleDebug -PtideStartUrl=http://10.0.2.2:3000`
(bei `http://` wird Klartext-Verkehr automatisch erlaubt, bei `https://` nicht).

## Installieren

```powershell
adb install -r app\build\outputs\apk\debug\app-debug.apk
```

Oder die APK aufs Handy kopieren und öffnen („Unbekannte Apps installieren“ erlauben). Die Webapp verweist per Banner auf `/tide.apk`: dafür die APK dort ablegen (`web/public/tide.apk`).

## Funktionen

- **WebView**: Vollbild mit Safe-Areas (Statusleiste, Navigationsleiste, Tastatur), Zurück-Taste geht in der Seitenhistorie zurück, Datei-Upload (`<input type=file>`), Downloads (normale URLs über den DownloadManager, `blob:`/`data:` über „Speichern unter“). Fremde Links öffnen im Browser. Ohne Verbindung erscheint eine Offline-Seite mit „Erneut versuchen“. User-Agent enthält `TideAndroid/<version>`.
- **Benachrichtigungen**: Berechtigung (Android 13+) wird beim ersten Start erfragt. Erinnerungen werden per AlarmManager geplant und überstehen einen Neustart.
- **Widget „Tide: Heute“**: heutige Termine und offene Todos, Tippen öffnet die App. Es zeigt nur die zuletzt von der Webapp gelieferten Daten (gefiltert auf „heute“, 30-Minuten-Refresh).
- **Gerätespeicher**: Storage Access Framework für Export (Vault-Backups, Anhänge) und Import.

## Hell/Dunkel und Leisten

Das Theme folgt dem Gerät (`values/` hell, `values-night/` dunkel), damit die WebView `prefers-color-scheme` richtig meldet. Status- und Navigationsleiste übernehmen danach die Hintergrundfarbe der Webapp (die Brücke liest sie und ruft `setBarColor`).

## Passkeys

Android-WebView kann WebAuthn nicht selbst. Ein injiziertes Shim ersetzt `navigator.credentials.create/get` und ruft den Credential Manager (androidx.credentials). Voraussetzungen auf dem Server: `web/public/.well-known/assetlinks.json` (Paket + SHA-256 des Signaturzertifikats) und der Origin `android:apk-key-hash:<Hash>` in `cloud/internal/api/passkey.go` (oder `ANDROID_PASSKEY_ORIGINS`). Wird mit einem anderen Schlüssel signiert, beides anpassen. Die PRF-Erweiterung (Tresor-Schlüssel) hängt vom Passkey-Anbieter des Geräts ab.

## Erinnerungen und Fortschritt

Die Webapp übergibt einen dynamischen 7-Tage-Plan (`web/src/lib/notificationPlanner.ts` über `web/src/lib/androidBridge.ts`):
- **Vorab-Erinnerungen (`reminders`)**: 10 Minuten vor Terminbeginn (zeitgleiche Termine werden gruppiert) und verschwinden automatisch, sobald der Termin startet (`replaces` / `expiresAt`).
- **Laufende & parallele Termine (`running`)**: ab Beginn eine laufende Benachrichtigung mit Fortschrittsbalken im gemeinsamen Slot (`active_run`), minütlich aktualisiert mit phasenabhängigen, motivierenden Texten (`NotificationCopy.kt`), Hinweis auf direkt folgende Termine (`nextUp`) und gebündelter Darstellung bei parallelen Terminen.
- **Tagesübersicht (`digest`)**: Morgen-Briefing (Standard 07:30, bei frühen Terminen vorgezogen) und Abend-Vorschau auf den nächsten Tag (20:00).
- **Todo-Impulse & Pausen (`nudge`)**: Vorschläge für offene Todos in freien Kalenderlücken (inkl. automatischem Ausblenden vor dem nächsten Termin), Abschluss-Hinweise nach langen Terminen (≥ 90 Min) sowie Erinnerungen für fällige Todos mit Uhrzeit.

## Update in der App

Neue Version bauen (`versionCode` in `app/build.gradle.kts` erhöhen), APK nach `web/public/tide.apk` kopieren und `web/public/android-version.json` anpassen, dann deployen. In den mobilen Einstellungen der App erscheint „Update installieren“; die App lädt die APK von der Start-Origin und übergibt sie dem Installer. Das Update muss mit demselben Schlüssel signiert sein (`~/.android/debug.keystore` auf dem Build-Rechner sichern!).

## JS-Brücke

Nur die Start-Origin darf die Brücke aufrufen. Erkennen: `window.TideAndroid` existiert.

```js
const a = window.TideAndroid;
JSON.parse(a.getInfo());                 // {platform, version, notificationsGranted}
a.requestNotificationPermission();
a.showNotification(title, body);
a.scheduleNotifications(JSON.stringify([{ id, title, body, at /* Epoch ms */ }])); // ersetzt alles
a.cancelNotifications();
a.updateWidget(JSON.stringify({
  events: [{ title, start, end, allDay }],  // Epoch ms
  todos:  [{ title, due }],
}));
a.clearWidget();
a.installUpdate(url);                    // nur APK-Adressen der Start-Origin
a.saveFile(filename, mime, base64);      // Speichern-unter-Dialog
a.pickFile("application/json");          // Dateiauswahl

window.addEventListener("tide-android", (e) => {
  // e.detail.type: "notificationPermission" {granted} | "fileSaved" {ok,name} |
  //                "filePicked" {ok,name,mime,size,base64}
});
```

Die Webapp ruft die Brücke über `AndroidBridgeSync` auf (Plan und Widget aus `useDataStore`).

## Struktur

`app/src/main/java/rocks/hrw/tide/`: `MainActivity` (WebView, Dateien), `TideBridge` (JS-Schnittstelle), `Notifications` (Planung, Empfänger), `NotificationCopy` (dynamische Texte), `TideWidgetProvider` (Widget).
