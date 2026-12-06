package rocks.hrw.tide

import android.content.Context
import android.webkit.CookieManager
import com.google.firebase.messaging.FirebaseMessaging
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Meldet das FCM-Gerätetoken beim Server an bzw. entfernt es beim Abmelden.
 *
 * Die Anfragen laufen mit der Sitzung der WebView (Cookie tide_session), wie beim Download.
 * Ohne Sitzung passiert nichts; die Anmeldung wird beim nächsten Start oder Resume erneut versucht.
 * Das Token selbst wird nie geloggt.
 */
object PushRegistrar {
    private const val PREFS = "tide_push"
    private const val KEY_TOKEN = "token"
    private const val KEY_REGISTERED_AT = "registeredAt"
    private const val THROTTLE_MS = 6L * 60 * 60 * 1000
    private const val SESSION_COOKIE = "tide_session="
    private val io = Executors.newSingleThreadExecutor()

    /** Holt das aktuelle Token und meldet es an (Start, Resume, Tokenwechsel). */
    fun registerCurrent(ctx: Context) {
        runCatching {
            FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
                register(ctx, token)
            }
        }
    }

    /** Wird aufgerufen, wenn FCM ein neues Token liefert, und von [registerCurrent]. */
    fun register(ctx: Context, token: String) {
        if (token.isBlank()) return
        val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val now = System.currentTimeMillis()
        val sameToken = prefs.getString(KEY_TOKEN, null) == token
        if (sameToken && now - prefs.getLong(KEY_REGISTERED_AT, 0L) < THROTTLE_MS) return
        val cookie = sessionCookie() ?: return
        io.execute {
            val body = JSONObject().put("token", token).put("platform", "android").toString()
            val ok = request("POST", "/api/v1/push/devices", body, cookie)
            if (ok) {
                prefs.edit().putString(KEY_TOKEN, token).putLong(KEY_REGISTERED_AT, now).apply()
            }
        }
    }

    /**
     * Beim Abmelden: entfernt das gespeicherte Token serverseitig. Läuft noch eine Sitzung, wird sie genutzt;
     * ist keine mehr da, bleibt das Token gespeichert und wird beim nächsten Abmelden erneut versucht.
     */
    fun unregisterCurrent(ctx: Context) {
        val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val token = prefs.getString(KEY_TOKEN, null) ?: return
        val cookie = sessionCookie() ?: return
        io.execute {
            val body = JSONObject().put("token", token).toString()
            if (request("POST", "/api/v1/push/devices/unregister", body, cookie)) {
                prefs.edit().remove(KEY_TOKEN).remove(KEY_REGISTERED_AT).apply()
            }
        }
    }

    private fun sessionCookie(): String? {
        val all = CookieManager.getInstance().getCookie(BuildConfig.TIDE_START_URL).orEmpty()
        return if (all.contains(SESSION_COOKIE)) all else null
    }

    /** Sendet eine JSON-Anfrage an die Start-Origin. Gibt true bei 2xx zurück. Läuft nur im Hintergrund-Thread. */
    private fun request(method: String, path: String, json: String, cookie: String): Boolean {
        val base = BuildConfig.TIDE_START_URL.trimEnd('/')
        var conn: HttpURLConnection? = null
        return try {
            val c = URL(base + path).openConnection() as HttpURLConnection
            conn = c
            c.requestMethod = method
            c.connectTimeout = 10_000
            c.readTimeout = 10_000
            c.doOutput = true
            c.setRequestProperty("Content-Type", "application/json")
            c.setRequestProperty("Accept", "application/json")
            // Cookie-Sitzungen brauchen diesen Header (CSRF-Schutz des Servers).
            c.setRequestProperty("X-Requested-With", "Tide")
            c.setRequestProperty("Cookie", cookie)
            c.outputStream.use { it.write(json.toByteArray(Charsets.UTF_8)) }
            c.responseCode in 200..299
        } catch (e: Exception) {
            false
        } finally {
            conn?.disconnect()
        }
    }
}
