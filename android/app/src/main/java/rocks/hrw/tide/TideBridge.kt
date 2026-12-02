package rocks.hrw.tide

import android.webkit.JavascriptInterface
import org.json.JSONObject

/**
 * JS-Brücke: window.TideAndroid. Nur die Start-Origin (und die lokale Offline-Seite) darf sie nutzen.
 * Ergebnisse asynchroner Aktionen kommen als window-Event "tide-android" mit detail = {type, ...}.
 */
class TideBridge(private val host: MainActivity, private val nonce: String) {

    /** Nur Aufrufe mit dem Nonce, den allein das Hauptframe kennt (Iframes können ihn nicht lesen). */
    private fun ok(n: String) = n == nonce && host.isTrustedPage()

    companion object {
        const val NATIVE_NAME = "_TideNative"

        /** Wrapper, der nur ins Hauptframe injiziert wird und den Nonce an jeden Aufruf hängt. */
        fun wrapperScript(nonce: String) = """(function(){var n="$nonce",b=window.$NATIVE_NAME;
window.TideAndroid={getInfo:function(){return b.getInfo(n)},
requestNotificationPermission:function(){b.requestNotificationPermission(n)},
showNotification:function(t,x){b.showNotification(n,t,x)},
scheduleNotifications:function(j){b.scheduleNotifications(n,j)},
cancelNotifications:function(){b.cancelNotifications(n)},
updateWidget:function(j){b.updateWidget(n,j)},
clearWidget:function(){b.clearWidget(n)},
saveFile:function(f,m,d){b.saveFile(n,f,m,d)},
pickFile:function(m){b.pickFile(n,m)},
retry:function(){b.retry(n)}};})();"""
    }

    @JavascriptInterface
    fun getInfo(n: String): String = if (!ok(n)) "{}" else JSONObject()
        .put("platform", "android")
        .put("version", BuildConfig.VERSION_NAME)
        .put("notificationsGranted", Notifications.canNotify(host))
        .toString()

    @JavascriptInterface
    fun requestNotificationPermission(n: String) {
        if (!ok(n)) return
        host.runOnUiThread { host.requestNotificationPermission() }
    }

    @JavascriptInterface
    fun showNotification(n: String, title: String, body: String) {
        if (!ok(n)) return
        Notifications.show(host, (System.currentTimeMillis() % Int.MAX_VALUE).toInt(), title, body)
    }

    /** json: [{"id","title","body","at"}], at = Epoch ms. Ersetzt den gesamten Plan. */
    @JavascriptInterface
    fun scheduleNotifications(n: String, json: String) {
        if (!ok(n)) return
        runCatching { Notifications.replacePlan(host, json) }
    }

    @JavascriptInterface
    fun cancelNotifications(n: String) {
        if (!ok(n)) return
        Notifications.cancelAll(host)
    }

    /** json: {"events":[{title,start,end,allDay}],"todos":[{title,due}]}. */
    @JavascriptInterface
    fun updateWidget(n: String, json: String) {
        if (!ok(n)) return
        runCatching { TideWidgetProvider.store(host, json) }
    }

    @JavascriptInterface
    fun clearWidget(n: String) {
        if (!ok(n)) return
        TideWidgetProvider.clear(host)
    }

    /** Öffnet den Android-Speicherdialog "Speichern unter". Ergebnis: type "fileSaved". */
    @JavascriptInterface
    fun saveFile(n: String, filename: String, mime: String, base64: String) {
        if (!ok(n)) return
        host.runOnUiThread { host.saveFile(filename, mime, base64) }
    }

    /** Öffnet die Dateiauswahl. Ergebnis: type "filePicked" {name,mime,size,base64}. */
    @JavascriptInterface
    fun pickFile(n: String, mime: String) {
        if (!ok(n)) return
        host.runOnUiThread { host.pickFile(mime.ifBlank { "*/*" }) }
    }

    /** Von der Offline-Seite aufgerufen. */
    @JavascriptInterface
    fun retry(n: String) {
        if (!ok(n)) return
        host.runOnUiThread { host.reloadStart() }
    }
}
