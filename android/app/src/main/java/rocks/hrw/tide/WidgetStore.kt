package rocks.hrw.tide

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * Shared state of all Tide widgets: the data the web app sent, the checkbox changes the user made on the
 * home screen (not yet sent to the web app), and the settings of each placed widget.
 */
object WidgetStore {
    private const val PREFS = "tide_widget"
    private const val KEY_DATA = "data"
    private const val KEY_PENDING = "pending_toggles"
    private const val CONFIG_PREFIX = "cfg_"

    /** How a calendar widget is laid out. */
    const val VIEW_MONTH = 0
    const val VIEW_MONTH_EVENTS = 1
    const val VIEW_MONTH_LARGE = 2

    data class Config(val view: Int, val showEvents: Boolean, val tags: Set<String>)

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun data(ctx: Context): JSONObject? = prefs(ctx).getString(KEY_DATA, null)?.let { JSONObject(it) }

    fun saveData(ctx: Context, json: String) {
        prefs(ctx).edit().putString(KEY_DATA, json).apply()
    }

    fun clearData(ctx: Context) {
        prefs(ctx).edit().remove(KEY_DATA).remove(KEY_PENDING).apply()
    }

    /** Task ids whose checkbox was tapped on the home screen. Each tap flips the state once. */
    fun pending(ctx: Context): Set<String> = prefs(ctx).getStringSet(KEY_PENDING, emptySet())?.toSet() ?: emptySet()

    fun toggle(ctx: Context, taskId: String) {
        val set = pending(ctx).toMutableSet()
        if (!set.add(taskId)) set.remove(taskId)
        prefs(ctx).edit().putStringSet(KEY_PENDING, set).apply()
    }

    /** Hands the pending changes to the web app and forgets them here. */
    fun takePending(ctx: Context): JSONArray {
        val list = pending(ctx).toList()
        prefs(ctx).edit().remove(KEY_PENDING).apply()
        return JSONArray(list)
    }

    fun config(ctx: Context, widgetId: Int): Config {
        val raw = prefs(ctx).getString(CONFIG_PREFIX + widgetId, null) ?: return Config(VIEW_MONTH_EVENTS, true, emptySet())
        val o = JSONObject(raw)
        val tags = o.optJSONArray("tags")?.let { arr -> (0 until arr.length()).map { arr.optString(it) }.toSet() } ?: emptySet()
        return Config(o.optInt("view", VIEW_MONTH_EVENTS), o.optBoolean("showEvents", true), tags)
    }

    fun saveConfig(ctx: Context, widgetId: Int, config: Config) {
        val o = JSONObject()
            .put("view", config.view)
            .put("showEvents", config.showEvents)
            .put("tags", JSONArray(config.tags.toList()))
        prefs(ctx).edit().putString(CONFIG_PREFIX + widgetId, o.toString()).apply()
    }

    fun removeConfig(ctx: Context, widgetId: Int) {
        prefs(ctx).edit().remove(CONFIG_PREFIX + widgetId).apply()
    }

    /** All tags the web app has sent (for the tag choice in the settings). */
    fun knownTags(ctx: Context): List<String> {
        val arr = data(ctx)?.optJSONArray("tags") ?: return emptyList()
        return (0 until arr.length()).map { arr.optString(it) }.filter { it.isNotBlank() }
    }
}
