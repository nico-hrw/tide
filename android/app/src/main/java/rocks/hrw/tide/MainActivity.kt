package rocks.hrw.tide

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.util.Base64
import android.view.View
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import org.json.JSONObject
import java.util.concurrent.Executors

/** Rahmt die Webapp (BuildConfig.TIDE_START_URL) in einer Vollbild-WebView. */
class MainActivity : Activity() {

    private lateinit var web: WebView
    private val io = Executors.newSingleThreadExecutor()
    private val startHost: String = Uri.parse(BuildConfig.TIDE_START_URL).host.orEmpty()

    private val nonce: String = java.util.UUID.randomUUID().toString()

    @Volatile private var currentUrl: String = ""
    private var chooserCallback: ValueCallback<Array<Uri>>? = null
    private val passkeys by lazy { Passkeys(this) }
    private val updater by lazy { AppUpdater(this) }
    private var pendingSave: Triple<String, String, ByteArray>? = null

    fun isTrustedPage(): Boolean {
        val u = currentUrl
        if (u == OFFLINE_URL) return true
        val uri = Uri.parse(u)
        return uri.host == startHost && uri.scheme == Uri.parse(BuildConfig.TIDE_START_URL).scheme
    }

    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Notifications.ensureChannel(this)
        PushRegistrar.registerCurrent(this)

        web = WebView(this)
        web.setBackgroundColor(getColor(R.color.tide_bg))
        window.decorView.setBackgroundColor(getColor(R.color.tide_bg))
        setContentView(web)
        applySafeAreas()

        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mediaPlaybackRequiresUserGesture = false
            userAgentString = "$userAgentString TideAndroid/${BuildConfig.VERSION_NAME}"
        }
        CookieManager.getInstance().setAcceptCookie(true)
        web.addJavascriptInterface(TideBridge(this, nonce), TideBridge.NATIVE_NAME)

        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                val uri = r.url
                if (uri.scheme == "blob" || uri.scheme == "data" || uri.scheme == "about") return false
                if (uri.host == startHost) return false
                if (r.isForMainFrame && r.hasGesture()) openExternal(uri)
                return true
            }

            override fun onPageStarted(v: WebView, url: String, favicon: android.graphics.Bitmap?) {
                currentUrl = url
                v.evaluateJavascript(TideBridge.wrapperScript(nonce), null)
            }

            override fun onPageFinished(v: WebView, url: String) {
                v.evaluateJavascript(TideBridge.wrapperScript(nonce), null)
            }

            override fun doUpdateVisitedHistory(v: WebView, url: String, isReload: Boolean) {
                currentUrl = url
            }

            override fun onReceivedError(v: WebView, r: WebResourceRequest, e: WebResourceError) {
                if (r.isForMainFrame && uriOf(v.url) != OFFLINE_URL) {
                    currentUrl = OFFLINE_URL
                    v.loadUrl(OFFLINE_URL)
                }
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                v: WebView, cb: ValueCallback<Array<Uri>>, params: FileChooserParams,
            ): Boolean {
                chooserCallback?.onReceiveValue(null)
                chooserCallback = cb
                return try {
                    startActivityForResult(params.createIntent(), REQ_CHOOSER)
                    true
                } catch (e: ActivityNotFoundException) {
                    chooserCallback = null
                    false
                }
            }
        }
        web.setDownloadListener { url, _, disposition, mime, _ -> handleDownload(url, disposition, mime) }

        if (savedInstanceState != null) web.restoreState(savedInstanceState) else reloadStart()

        if (Build.VERSION.SDK_INT >= 33 && !prefs().getBoolean("asked_notif", false)) {
            prefs().edit().putBoolean("asked_notif", true).apply()
            requestNotificationPermission()
        }
    }

    private fun uriOf(s: String?) = s ?: ""

    fun credential(kind: String, reqId: Int, json: String) {
        try {
            if (kind == "create") passkeys.create(reqId, json) else passkeys.get(reqId, json)
        } catch (e: Exception) {
            credReply(reqId, false, "unsupported: ${e.message}")
        }
    }

    fun credReply(reqId: Int, ok: Boolean, payload: String) = runOnUiThread {
        web.evaluateJavascript("window.__tideCred&&window.__tideCred($reqId,$ok,${JSONObject.quote(payload)})", null)
    }

    fun installUpdate(url: String) = updater.download(url)

    /** Setzt Status-/Navigationsleiste und Hintergrund auf die Seitenfarbe ("rgb(r, g, b)"). */
    fun applyBarColor(css: String) {
        val m = Regex("""rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)""").find(css) ?: return
        val (r, g, b) = m.destructured
        val color = android.graphics.Color.rgb(r.toInt(), g.toInt(), b.toInt())
        window.statusBarColor = color
        window.navigationBarColor = color
        window.decorView.setBackgroundColor(color)
        web.setBackgroundColor(color)
        val light = (0.299 * r.toInt() + 0.587 * g.toInt() + 0.114 * b.toInt()) > 150
        @Suppress("DEPRECATION")
        var flags = web.systemUiVisibility and (View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR).inv()
        if (light) flags = flags or View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
        @Suppress("DEPRECATION")
        web.systemUiVisibility = flags
    }

    /** Vollbild: Inhalt wird um Statusleiste, Navigationsleiste, Aussparung und Tastatur eingerückt. */
    private fun applySafeAreas() {
        web.systemUiVisibility = View.SYSTEM_UI_FLAG_LAYOUT_STABLE or (
            if (resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK ==
                android.content.res.Configuration.UI_MODE_NIGHT_YES) 0
            else View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
        )
        web.setOnApplyWindowInsetsListener { v, insets ->
            @Suppress("DEPRECATION")
            v.setPadding(
                insets.systemWindowInsetLeft, insets.systemWindowInsetTop,
                insets.systemWindowInsetRight, insets.systemWindowInsetBottom,
            )
            insets
        }
    }

    fun reloadStart() {
        if (isOnline()) {
            currentUrl = BuildConfig.TIDE_START_URL
            web.loadUrl(BuildConfig.TIDE_START_URL)
        } else {
            currentUrl = OFFLINE_URL
            web.loadUrl(OFFLINE_URL)
        }
    }

    private fun isOnline(): Boolean {
        val cm = getSystemService(ConnectivityManager::class.java)
        val n = cm.activeNetwork ?: return false
        return cm.getNetworkCapabilities(n)?.hasCapability(
            android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET,
        ) == true
    }

    private fun openExternal(uri: Uri) {
        try {
            if (uri.scheme !in setOf("https", "http", "mailto", "tel")) return
            startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE))
        } catch (e: ActivityNotFoundException) {
            Toast.makeText(this, R.string.open_failed, Toast.LENGTH_SHORT).show()
        }
    }

    // ---------- Benachrichtigungen ----------

    fun requestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQ_NOTIF)
        }
    }

    override fun onRequestPermissionsResult(code: Int, perms: Array<out String>, results: IntArray) {
        if (code == REQ_NOTIF) {
            emit(JSONObject().put("type", "notificationPermission")
                .put("granted", results.firstOrNull() == PackageManager.PERMISSION_GRANTED))
        }
    }

    // ---------- Gerätespeicher (Storage Access Framework) ----------

    fun saveFile(name: String, mime: String, base64: String) {
        val bytes = try { Base64.decode(base64, Base64.DEFAULT) } catch (e: IllegalArgumentException) { return }
        pendingSave = Triple(name, mime, bytes)
        val i = Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(mime.ifBlank { "application/octet-stream" })
            .putExtra(Intent.EXTRA_TITLE, name)
        startActivityForResult(i, REQ_SAVE)
    }

    fun pickFile(mime: String) {
        val i = Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(mime)
        startActivityForResult(i, REQ_PICK)
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(code: Int, result: Int, data: Intent?) {
        when (code) {
            REQ_CHOOSER -> {
                val picked = if (result == RESULT_OK)
                    WebChromeClient.FileChooserParams.parseResult(result, data)
                        ?.mapNotNull { safeUri(it) }?.toTypedArray()?.takeIf { it.isNotEmpty() }
                else null
                chooserCallback?.onReceiveValue(picked)
                chooserCallback = null
            }
            REQ_SAVE -> {
                val save = pendingSave
                pendingSave = null
                val uri = safeUri(data?.data)
                if (result != RESULT_OK || uri == null || save == null) {
                    emit(JSONObject().put("type", "fileSaved").put("ok", false).put("cancelled", true))
                    return
                }
                io.execute {
                    val ok = runCatching {
                        contentResolver.openOutputStream(uri, "wt")!!.use { it.write(save.third) }
                    }.isSuccess
                    runOnUiThread {
                        Toast.makeText(this, if (ok) R.string.saved else R.string.save_failed, Toast.LENGTH_SHORT).show()
                        emit(JSONObject().put("type", "fileSaved").put("ok", ok).put("name", save.first))
                    }
                }
            }
            REQ_PICK -> {
                val uri = safeUri(data?.data)
                if (result != RESULT_OK || uri == null) {
                    emit(JSONObject().put("type", "filePicked").put("ok", false))
                    return
                }
                io.execute { readPicked(uri) }
            }
        }
    }

    private fun readPicked(uri: Uri) {
        val out = JSONObject().put("type", "filePicked")
        try {
            var name = "datei"
            contentResolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)
                ?.use { if (it.moveToFirst()) name = it.getString(0) }
            val bytes = contentResolver.openInputStream(uri)!!.use { readLimited(it) }
            out.put("ok", true).put("name", name).put("mime", contentResolver.getType(uri) ?: "")
                .put("size", bytes.size).put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP))
        } catch (e: Exception) {
            out.put("ok", false).put("error", e.message ?: "Fehler")
        }
        runOnUiThread { emit(out) }
    }

    private fun readLimited(input: java.io.InputStream): ByteArray {
        val out = java.io.ByteArrayOutputStream()
        val buf = ByteArray(64 * 1024)
        while (true) {
            val n = input.read(buf)
            if (n < 0) break
            if (out.size() + n > MAX_PICK_BYTES) throw IllegalStateException("Datei zu groß")
            out.write(buf, 0, n)
        }
        return out.toByteArray()
    }

    /** Nur fremde content://-URIs (Dokumentenauswahl); keine file://-Pfade und nichts aus der App selbst. */
    private fun safeUri(uri: Uri?): Uri? =
        if (uri != null && uri.scheme == "content" && uri.authority != "$packageName.fileprovider" &&
            !(uri.authority ?: "").startsWith(packageName)) uri else null

    // ---------- Downloads ----------

    private fun handleDownload(url: String, disposition: String?, mime: String?) {
        val name = URLUtil.guessFileName(url, disposition, mime)
        when {
            url.startsWith("blob:") -> web.evaluateJavascript(
                """(async()=>{try{const b=await (await fetch('$url')).blob();
                const r=new FileReader();r.onloadend=()=>{const s=String(r.result);
                window.TideAndroid.saveFile(${JSONObject.quote(name)},b.type||${JSONObject.quote(mime ?: "")},s.slice(s.indexOf(',')+1));};
                r.readAsDataURL(b);}catch(e){}})()""", null,
            )
            url.startsWith("data:") -> {
                val comma = url.indexOf(',')
                if (comma > 0 && url.substring(0, comma).endsWith(";base64")) {
                    saveFile(name, mime ?: "", url.substring(comma + 1))
                }
            }
            else -> {
                val req = DownloadManager.Request(Uri.parse(url))
                    .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
                    .addRequestHeader("Cookie", CookieManager.getInstance().getCookie(url).orEmpty())
                if (!mime.isNullOrBlank()) req.setMimeType(mime)
                getSystemService(DownloadManager::class.java).enqueue(req)
            }
        }
    }

    // ---------- Brücke zur Seite ----------

    fun emit(detail: JSONObject) {
        val js = "window.dispatchEvent(new CustomEvent('tide-android',{detail:$detail}))"
        web.evaluateJavascript(js, null)
    }

    private fun prefs() = getSharedPreferences("tide_app", Context.MODE_PRIVATE)

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (web.canGoBack()) web.goBack() else super.onBackPressed()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
        PushRegistrar.registerCurrent(this)
        if (currentUrl == OFFLINE_URL && isOnline()) reloadStart()
        updater.resumeIfPending()
    }

    override fun onPause() {
        web.onPause()
        super.onPause()
    }

    companion object {
        private const val OFFLINE_URL = "file:///android_asset/offline.html"
        private const val REQ_NOTIF = 10
        private const val REQ_CHOOSER = 11
        private const val REQ_SAVE = 12
        private const val REQ_PICK = 13
        private const val MAX_PICK_BYTES = 24 * 1024 * 1024
    }
}
