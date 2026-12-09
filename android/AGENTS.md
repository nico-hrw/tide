# `android/` — Android WebView Wrapper Guide

> Thin native Kotlin WebView shell (`rocks.hrw.tide`) wrapping the Tide web app with native notifications, home-screen widget, Storage Access Framework, and Passkey shim.
> **Scope note:** `android/` is the git-tracked WebView wrapper. Do **not** confuse it with `sys/android/` (gitignored native Jetpack Compose client `com.tide.android`).

## Build & Install Commands (Windows)

```powershell
cd android
.\gradlew.bat assembleDebug
# Optional custom start URL (e.g. emulator -> host dev server):
.\gradlew.bat assembleDebug -PtideStartUrl=http://10.0.2.2:3000
adb install -r app\build\outputs\apk\debug\app-debug.apk
```

Requires JDK 17 or 21, Android SDK (`platforms;android-34`), and `local.properties` (`sdk.dir=...`, gitignored).

## Directory Map (`app/src/main/java/rocks/hrw/tide/`)

- `MainActivity` — Fullscreen WebView, safe areas, file upload/download, offline fallback
- `TideBridge` — `window.TideAndroid` JS bridge (restricted to start origin)
- `Notifications` / `NotificationCopy` — 7-day reminder plan, live running-event progress, digests, nudges
- `TideWidgetProvider` — "Tide: Heute" homescreen widget (30-min refresh)

## Rules & Gotchas

- **Zero-Knowledge:** The Android app decrypts nothing. WebApp (`web/src/lib/androidBridge.ts` + `notificationPlanner.ts`) pushes plaintext reminder/widget payloads over `window.TideAndroid`.
- **Passkeys:** WebView delegates WebAuthn via Credential Manager shim. Changing the signing key requires updating both `web/public/.well-known/assetlinks.json` and `cloud/internal/api/passkey.go` (`ANDROID_PASSKEY_ORIGINS`).
- **In-app APK updates:** Must be signed with the same keystore (`~/.android/debug.keystore`). Increment `versionCode` in `app/build.gradle.kts`, copy APK to `web/public/tide.apk`, and update `web/public/android-version.json`.

## Docs

- Full bridge API and feature details: `android/README.md`.
