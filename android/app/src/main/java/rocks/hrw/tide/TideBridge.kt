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
takeWidgetChanges:function(){return b.takeWidgetChanges(n)},
clearWidget:function(){b.clearWidget(n)},
saveFile:function(f,m,d){b.saveFile(n,f,m,d)},
pickFile:function(m){b.pickFile(n,m)},
installUpdate:function(u){b.installUpdate(n,u)},
credential:function(k,i,j){b.credential(n,k,i,j)},
retry:function(){b.retry(n)}};
if(!window.__tideBars){window.__tideBars=1;var t=0;
function rep(){var c=getComputedStyle(document.body||document.documentElement).backgroundColor;
if(!c||c==='transparent'||/rgba\(.*,\s*0\)$/.test(c))c=getComputedStyle(document.documentElement).backgroundColor;
if(c&&!/rgba\(.*,\s*0\)$/.test(c)&&c!=='transparent')b.setBarColor(n,c)}
function soon(){clearTimeout(t);t=setTimeout(rep,60)}
document.addEventListener('DOMContentLoaded',soon);window.addEventListener('load',soon);
try{matchMedia('(prefers-color-scheme: dark)').addEventListener('change',soon)}catch(e){}
new MutationObserver(soon).observe(document.documentElement,{attributes:true});
document.addEventListener('visibilitychange',soon);setInterval(rep,2000);soon()}
})();
${Passkeys.SHIM}"""
    }

    @JavascriptInterface
    fun getInfo(n: String): String = if (!ok(n)) "{}" else JSONObject()
        .put("platform", "android")
        .put("version", BuildConfig.VERSION_NAME)
        .put("versionCode", BuildConfig.VERSION_CODE)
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
        Notifications.wipe(host)
    }

    /** json: {"events":[{title,start,end,allDay}],"todos":[{title,due}]}. */
    @JavascriptInterface
    fun updateWidget(n: String, json: String) {
        if (!ok(n)) return
        runCatching { TideWidgetProvider.store(host, json) }
    }

    /** Checkbox changes made on the home screen since the last call; the web app applies them. Returns a JSON array of task ids. */
    @JavascriptInterface
    fun takeWidgetChanges(n: String): String {
        if (!ok(n)) return "[]"
        return WidgetStore.takePending(host).toString()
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

    /** Lädt die APK (nur von der Start-Origin) und startet den Android-Installer. */
    @JavascriptInterface
    fun installUpdate(n: String, url: String) {
        if (!ok(n)) return
        host.runOnUiThread { host.installUpdate(url) }
    }

    /** Passkey-Aufruf des JS-Shims: kind "create" | "get". */
    @JavascriptInterface
    fun credential(n: String, kind: String, reqId: Int, json: String) {
        if (!ok(n)) return
        host.runOnUiThread { host.credential(kind, reqId, json) }
    }

    /** Farbe der Seite (CSS rgb/rgba), damit Status- und Navigationsleiste passen. */
    @JavascriptInterface
    fun setBarColor(n: String, css: String) {
        if (!ok(n)) return
        host.runOnUiThread { host.applyBarColor(css) }
    }

    /** Von der Offline-Seite aufgerufen. */
    @JavascriptInterface
    fun retry(n: String) {
        if (!ok(n)) return
        host.runOnUiThread { host.reloadStart() }
    }
}
