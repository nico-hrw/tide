package rocks.hrw.tide

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale

/**
 * Calendar widget: a month grid (Monday first), today in red, days with events outlined. Depending on its
 * settings it shows only the month, the month next to the coming events, or the month with the events below.
 */
class TideCalendarWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, mgr: AppWidgetManager, ids: IntArray) {
        for (id in ids) mgr.updateAppWidget(id, build(ctx, id))
    }

    override fun onDeleted(ctx: Context, ids: IntArray) {
        for (id in ids) WidgetStore.removeConfig(ctx, id)
    }

    companion object {
        private const val ROWS = 6
        private const val MAX_EVENTS = 4
        private val DAY_IDS = intArrayOf(R.id.d0, R.id.d1, R.id.d2, R.id.d3, R.id.d4, R.id.d5, R.id.d6)

        fun refreshAll(ctx: Context) {
            val mgr = AppWidgetManager.getInstance(ctx)
            for (id in mgr.getAppWidgetIds(ComponentName(ctx, TideCalendarWidgetProvider::class.java))) {
                mgr.updateAppWidget(id, build(ctx, id))
            }
        }

        private class Event(val title: String, val start: Long, val allDay: Boolean, val tags: List<String>)

        fun build(ctx: Context, widgetId: Int, now: Calendar = Calendar.getInstance()): RemoteViews {
            val v = RemoteViews(ctx.packageName, R.layout.widget_calendar)
            v.setOnClickPendingIntent(R.id.cal_root, openApp(ctx))
            val config = WidgetStore.config(ctx, widgetId)
            val events = eventsOf(WidgetStore.data(ctx)).filter { config.tags.isEmpty() || it.tags.any { t -> t in config.tags } }

            val month = (now.clone() as Calendar).apply {
                set(Calendar.DAY_OF_MONTH, 1); set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0)
                set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
            }
            v.setTextViewText(R.id.cal_title, SimpleDateFormat("LLLL yyyy", Locale.GERMANY).format(month.time)
                .replaceFirstChar { it.uppercase(Locale.GERMANY) })

            // Monday on or before the 1st, then six rows of seven days.
            val offset = (month.get(Calendar.DAY_OF_WEEK) - Calendar.MONDAY + 7) % 7
            val start = (month.clone() as Calendar).apply { add(Calendar.DAY_OF_MONTH, -offset) }
            val todayKey = dayKey(now)
            val eventDays = events.map { dayKey(Calendar.getInstance().apply { timeInMillis = it.start }) }.toSet()

            v.removeAllViews(R.id.cal_grid)
            val cursor = start.clone() as Calendar
            for (row in 0 until ROWS) {
                val r = RemoteViews(ctx.packageName, R.layout.widget_cal_row)
                for (col in 0 until 7) {
                    val key = dayKey(cursor)
                    val inMonth = cursor.get(Calendar.MONTH) == month.get(Calendar.MONTH)
                    val textColor = when {
                        key == todayKey -> 0xFFFFFFFF.toInt()
                        inMonth -> 0xFF000000.toInt()
                        else -> 0x80000000.toInt()
                    }
                    r.setTextViewText(DAY_IDS[col], cursor.get(Calendar.DAY_OF_MONTH).toString())
                    r.setTextColor(DAY_IDS[col], textColor)
                    r.setInt(DAY_IDS[col], "setBackgroundResource", when {
                        key == todayKey -> R.drawable.day_today
                        key in eventDays -> R.drawable.day_event
                        else -> R.drawable.day_plain
                    })
                    cursor.add(Calendar.DAY_OF_MONTH, 1)
                }
                v.addView(R.id.cal_grid, r)
            }

            val upcoming = events.filter { it.start >= dayStart(now) }.sortedBy { it.start }.take(MAX_EVENTS)
            val text = if (upcoming.isEmpty()) "Keine Termine" else upcoming.joinToString("\n") { line(it) }
            v.setTextViewText(R.id.cal_events_side, text)
            v.setTextViewText(R.id.cal_events_below, text)
            v.setViewVisibility(R.id.cal_side, if (config.view == WidgetStore.VIEW_MONTH_EVENTS && config.showEvents) View.VISIBLE else View.GONE)
            v.setViewVisibility(R.id.cal_below, if (config.view == WidgetStore.VIEW_MONTH_LARGE && config.showEvents) View.VISIBLE else View.GONE)
            return v
        }

        private fun eventsOf(data: JSONObject?): List<Event> {
            val arr = (data?.optJSONArray("calendarEvents") ?: data?.optJSONArray("events")) ?: return emptyList()
            return (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }.map { o ->
                val tagArr = o.optJSONArray("tags")
                val tags = if (tagArr == null) emptyList() else (0 until tagArr.length()).map { tagArr.optString(it) }
                Event(o.optString("title", "Termin"), o.optLong("start"), o.optBoolean("allDay"), tags)
            }
        }

        private fun line(e: Event): String {
            val cal = Calendar.getInstance().apply { timeInMillis = e.start }
            val when_ = if (e.allDay) SimpleDateFormat("dd.MM.", Locale.GERMANY).format(cal.time) + " ganztägig"
                else SimpleDateFormat("dd.MM. HH:mm", Locale.GERMANY).format(cal.time)
            return "$when_  ${e.title}"
        }

        private fun dayKey(c: Calendar): Int = c.get(Calendar.YEAR) * 1000 + c.get(Calendar.DAY_OF_YEAR)

        private fun dayStart(now: Calendar): Long = (now.clone() as Calendar).apply {
            set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
        }.timeInMillis

        private fun openApp(ctx: Context): PendingIntent = PendingIntent.getActivity(
            ctx, 2, Intent(ctx, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
    }
}
