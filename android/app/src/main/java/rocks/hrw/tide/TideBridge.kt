package rocks.hrw.tide

import android.webkit.JavascriptInterface
import org.json.JSONObject

/**
 * JS-Brücke: window.TideAndroid. Nur die Start-Origin (und die lokale Offline-Seite) darf sie nutzen.
 * Ergebnisse asynchroner Aktionen kommen als window-Event "tide-android" mit detail = {type, ...}.
 */
class TideBridge(private val host: MainActivity) {

    private fun trusted() = host.isTrustedPage()

    @JavascriptInterface
    fun getInfo(): String = JSONObject()
        .put("platform", "android")
        .put("version", BuildConfig.VERSION_NAME)
        .put("notificationsGranted", Notifications.canNotify(host))
        .toString()

    @JavascriptInterface
    fun requestNotificationPermission() {
        if (!trusted()) return
        host.runOnUiThread { host.requestNotificationPermission() }
    }

    @JavascriptInterface
    fun showNotification(title: String, body: String) {
        if (!trusted()) return
        Notifications.show(host, (System.currentTimeMillis() % Int.MAX_VALUE).toInt(), title, body)
    }

    /** json: [{"id","title","body","at"}], at = Epoch ms. Ersetzt den gesamten Plan. */
    @JavascriptInterface
    fun scheduleNotifications(json: String) {
        if (!trusted()) return
        runCatching { Notifications.replacePlan(host, json) }
    }

    @JavascriptInterface
    fun cancelNotifications() {
        if (!trusted()) return
        Notifications.cancelAll(host)
    }

    /** json: {"events":[{title,start,end,allDay}],"todos":[{title,due}]}. */
    @JavascriptInterface
    fun updateWidget(json: String) {
        if (!trusted()) return
        runCatching { TideWidgetProvider.store(host, json) }
    }

    @JavascriptInterface
    fun clearWidget() {
        if (!trusted()) return
        TideWidgetProvider.clear(host)
    }

    /** Öffnet den Android-Speicherdialog "Speichern unter". Ergebnis: type "fileSaved". */
    @JavascriptInterface
    fun saveFile(filename: String, mime: String, base64: String) {
        if (!trusted()) return
        host.runOnUiThread { host.saveFile(filename, mime, base64) }
    }

    /** Öffnet die Dateiauswahl. Ergebnis: type "filePicked" {name,mime,size,base64}. */
    @JavascriptInterface
    fun pickFile(mime: String) {
        if (!trusted()) return
        host.runOnUiThread { host.pickFile(mime.ifBlank { "*/*" }) }
    }

    /** Von der Offline-Seite aufgerufen. */
    @JavascriptInterface
    fun retry() {
        if (!trusted()) return
        host.runOnUiThread { host.reloadStart() }
    }
}
