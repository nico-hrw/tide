package rocks.hrw.tide

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/**
 * Zeigt ausschließlich, was die Webapp über TideAndroid.updateWidget() geliefert hat.
 * Format: {"events":[{"title","start","end","allDay"}], "todos":[{"title","due"}]} (Zeiten = Epoch ms).
 * "Heute" wird beim Zeichnen gefiltert, damit das Widget über Mitternacht stimmt.
 */
class TideWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, mgr: AppWidgetManager, ids: IntArray) {
        for (id in ids) mgr.updateAppWidget(id, build(ctx))
    }

    companion object {
        private const val PREFS = "tide_widget"
        private const val KEY = "data"
        private const val MAX_STORED = 50_000

        fun store(ctx: Context, json: String) {
            if (json.length > MAX_STORED) return
            JSONObject(json) // validieren
            WidgetStore.saveData(ctx, json)
            refreshEverything(ctx)
        }

        fun clear(ctx: Context) {
            WidgetStore.clearData(ctx)
            refreshEverything(ctx)
        }

        /** Redraws the today widget and all todo and calendar widgets. */
        fun refreshEverything(ctx: Context) {
            refreshAll(ctx)
            TideTodoWidgetProvider.refreshAll(ctx)
            TideCalendarWidgetProvider.refreshAll(ctx)
        }

        fun refreshAll(ctx: Context) {
            val mgr = AppWidgetManager.getInstance(ctx)
            val ids = mgr.getAppWidgetIds(ComponentName(ctx, TideWidgetProvider::class.java))
            for (id in ids) mgr.updateAppWidget(id, build(ctx))
        }

        private fun build(ctx: Context): RemoteViews {
            val v = RemoteViews(ctx.packageName, R.layout.widget_today)
            val raw = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)
            val open = PendingIntent.getActivity(
                ctx, 1, Intent(ctx, MainActivity::class.java),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
            v.setOnClickPendingIntent(R.id.widget_root, open)

            if (raw == null) {
                v.setTextViewText(R.id.widget_events, ctx.getString(R.string.widget_empty))
                v.setTextViewText(R.id.widget_todos, "")
                return v
            }
            val data = JSONObject(raw)
            val cal = Calendar.getInstance().apply {
                set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0)
                set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
            }
            val dayStart = cal.timeInMillis
            val dayEnd = dayStart + 24L * 3600 * 1000
            val tf = SimpleDateFormat("HH:mm", Locale.GERMANY)

            val events = StringBuilder()
            val ev = data.optJSONArray("events")
            if (ev != null) {
                val rows = (0 until ev.length()).mapNotNull { ev.optJSONObject(it) }
                    .filter { it.optLong("start") < dayEnd && maxOf(it.optLong("end"), it.optLong("start")) >= dayStart }
                    .sortedBy { it.optLong("start") }
                for (o in rows) {
                    val time = if (o.optBoolean("allDay")) "ganztägig" else tf.format(Date(o.optLong("start")))
                    events.append(time).append("  ").append(o.optString("title")).append('\n')
                }
            }
            val todos = StringBuilder()
            val td = data.optJSONArray("todos")
            if (td != null) {
                for (i in 0 until td.length()) {
                    val o = td.optJSONObject(i) ?: continue
                    todos.append("• ").append(o.optString("title")).append('\n')
                }
            }
            v.setTextViewText(R.id.widget_events, events.toString().trimEnd().ifEmpty { "Keine Termine" })
            v.setTextViewText(R.id.widget_todos, todos.toString().trimEnd().ifEmpty { "Alles erledigt" })
            return v
        }
    }
}
