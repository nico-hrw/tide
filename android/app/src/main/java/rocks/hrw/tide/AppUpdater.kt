package rocks.hrw.tide

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/** Lädt eine neue APK von der Start-Origin und übergibt sie dem Android-Installer. */
class AppUpdater(private val host: MainActivity) {
    private var ready: File? = null

    /** Nur Adressen der Start-Origin und nur .apk. */
    fun allowed(url: String): Boolean {
        val u = Uri.parse(url)
        val s = Uri.parse(BuildConfig.TIDE_START_URL)
        return u.scheme == s.scheme && u.host == s.host && u.port == s.port && (u.path ?: "").endsWith(".apk")
    }

    fun download(url: String) {
        if (!allowed(url)) return
        Thread {
            try {
                val dir = File(host.cacheDir, "updates").apply { mkdirs(); listFiles()?.forEach { it.delete() } }
                val file = File(dir, "tide-update.apk")
                val c = URL(url).openConnection() as HttpURLConnection
                c.connectTimeout = 15_000
                c.readTimeout = 30_000
                val total = c.contentLengthLong
                var done = 0L
                var lastPct = -1
                c.inputStream.use { input ->
                    file.outputStream().use { out ->
                        val buf = ByteArray(32 * 1024)
                        while (true) {
                            val n = input.read(buf)
                            if (n < 0) break
                            out.write(buf, 0, n)
                            done += n
                            val pct = if (total > 0) (done * 100 / total).toInt() else -1
                            if (pct != lastPct && pct % 5 == 0) {
                                lastPct = pct
                                host.runOnUiThread { host.emit(JSONObject().put("type", "updateProgress").put("percent", pct)) }
                            }
                        }
                    }
                }
                host.runOnUiThread { launch(file) }
            } catch (e: Exception) {
                host.runOnUiThread {
                    host.emit(JSONObject().put("type", "updateError").put("message", e.message ?: "Download fehlgeschlagen"))
                }
            }
        }.start()
    }

    /** Nach der Freigabe "Unbekannte Apps installieren" erneut versuchen. */
    fun resumeIfPending() {
        val f = ready ?: return
        if (host.packageManager.canRequestPackageInstalls()) launch(f)
    }

    private fun launch(file: File) {
        ready = file
        if (!host.packageManager.canRequestPackageInstalls()) {
            host.emit(JSONObject().put("type", "updateNeedsPermission"))
            host.startActivity(
                Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${host.packageName}")),
            )
            return
        }
        ready = null
        val uri = FileProvider.getUriForFile(host, "${host.packageName}.fileprovider", file)
        host.startActivity(
            Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK),
        )
        host.emit(JSONObject().put("type", "updateInstalling"))
    }
}
