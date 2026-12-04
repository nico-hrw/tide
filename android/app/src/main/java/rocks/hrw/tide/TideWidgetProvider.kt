package rocks.hrw.tide

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/**
 * Heute-Widget im Figma-Stil. Klein: rote Kachel mit der Zahl der heutigen Termine und dem nächsten Termin.
 * Mittel und groß: Karte mit Terminen (mit Farbbalken) und offenen Todos mit Trennlinien.
 * Zeigt ausschließlich, was die Webapp über TideAndroid.updateWidget() geliefert hat.
 * Format: {"events":[{"title","start","end","allDay"}], "todos":[{"title","due"}]} (Zeiten = Epoch ms).
 * "Heute" wird beim Zeichnen gefiltert, damit das Widget über Mitternacht stimmt.
 */
class TideWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, mgr: AppWidgetManager, ids: IntArray) {
        for (id in ids) mgr.updateAppWidget(id, build(ctx, id))
    }

    override fun onAppWidgetOptionsChanged(ctx: Context, mgr: AppWidgetManager, id: Int, newOptions: Bundle?) {
        mgr.updateAppWidget(id, build(ctx, id))
    }

    companion object {
        private const val PREFS = "tide_widget"
        private const val KEY = "data"
        private const val MAX_STORED = 50_000
        private const val MAX_EVENTS = 3
        private const val MAX_TODOS = 3
        private val EVENT_COLORS = intArrayOf(0xFF71B548.toInt(), 0xFFB54896.toInt())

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
            for (id in ids) mgr.updateAppWidget(id, build(ctx, id))
        }

        private fun build(ctx: Context, widgetId: Int): RemoteViews {
            val size = WidgetSizes.of(AppWidgetManager.getInstance(ctx), widgetId)
            val small = size == WidgetSize.SMALL
            val v = RemoteViews(ctx.packageName, if (small) R.layout.widget_today_small else R.layout.widget_today)
            val open = PendingIntent.getActivity(
                ctx, 1, Intent(ctx, MainActivity::class.java),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
            v.setOnClickPendingIntent(R.id.widget_root, open)

            val raw = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)
            if (raw == null) {
                // The small layout has none of the list views: it only shows a dash and a hint.
                if (small) {
                    v.setTextViewText(R.id.widget_count, "–")
                    v.setTextViewText(R.id.widget_caption, "Tide einmal öffnen")
                    v.setTextViewText(R.id.widget_next, "")
                } else {
                    v.removeAllViews(R.id.widget_events)
                    v.removeAllViews(R.id.widget_todos)
                    showEmpty(v, R.id.widget_events_empty, ctx.getString(R.string.widget_empty))
                    showEmpty(v, R.id.widget_todos_empty, "")
                }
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

            val ev = data.optJSONArray("events")
            val rows = if (ev == null) emptyList() else (0 until ev.length()).mapNotNull { ev.optJSONObject(it) }
                .filter { it.optLong("start") < dayEnd && maxOf(it.optLong("end"), it.optLong("start")) >= dayStart }
                .sortedBy { it.optLong("start") }

            if (small) {
                v.setTextViewText(R.id.widget_count, rows.size.toString())
                v.setTextViewText(R.id.widget_caption, "Termine heute")
                val next = rows.firstOrNull()
                v.setTextViewText(
                    R.id.widget_next,
                    if (next == null) "Keine Termine" else timeOf(next, tf) + "  " + next.optString("title"),
                )
                return v
            }

            v.removeAllViews(R.id.widget_events)
            v.removeAllViews(R.id.widget_todos)
            if (rows.isEmpty()) {
                showEmpty(v, R.id.widget_events_empty, "Keine Termine")
            } else {
                showEmpty(v, R.id.widget_events_empty, "")
                rows.take(MAX_EVENTS).forEachIndexed { i, o ->
                    val r = RemoteViews(ctx.packageName, R.layout.widget_cal_event)
                    r.setTextViewText(R.id.ev_title, o.optString("title"))
                    r.setTextViewText(R.id.ev_time, timeOf(o, tf))
                    r.setInt(R.id.ev_bar, "setBackgroundColor", EVENT_COLORS[i % EVENT_COLORS.size])
                    v.addView(R.id.widget_events, r)
                }
            }

            val td = data.optJSONArray("todos")
            val todos = if (td == null) emptyList() else (0 until td.length()).mapNotNull { td.optJSONObject(it) }
            if (todos.isEmpty()) {
                showEmpty(v, R.id.widget_todos_empty, "Alles erledigt")
            } else {
                showEmpty(v, R.id.widget_todos_empty, "")
                todos.take(MAX_TODOS).forEach { o ->
                    val r = RemoteViews(ctx.packageName, R.layout.widget_todo_row)
                    r.setTextViewText(R.id.row_title, o.optString("title"))
                    r.setViewVisibility(R.id.row_sub, View.GONE)
                    r.setOnClickPendingIntent(R.id.row_root, open)
                    v.addView(R.id.widget_todos, r)
                }
            }
            return v
        }

        private fun timeOf(o: JSONObject, tf: SimpleDateFormat): String =
            if (o.optBoolean("allDay")) "ganztägig" else tf.format(Date(o.optLong("start")))

        /** Shows a muted line in place of an empty list, or hides it when the text is blank. */
        private fun showEmpty(v: RemoteViews, id: Int, text: String) {
            v.setTextViewText(id, text)
            v.setViewVisibility(id, if (text.isEmpty()) View.GONE else View.VISIBLE)
        }
    }
}
