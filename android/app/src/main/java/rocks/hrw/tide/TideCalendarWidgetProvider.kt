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
import java.util.Locale

/**
 * Calendar widget in the Figma "Calendar" design, in three sizes:
 * small = today and the next event, medium = the coming events next to the month,
 * large = today, the month and the events of the day in two columns.
 */
class TideCalendarWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, mgr: AppWidgetManager, ids: IntArray) {
        for (id in ids) mgr.updateAppWidget(id, build(ctx, id))
    }

    override fun onAppWidgetOptionsChanged(ctx: Context, mgr: AppWidgetManager, id: Int, newOptions: Bundle?) {
        mgr.updateAppWidget(id, build(ctx, id))
    }

    override fun onDeleted(ctx: Context, ids: IntArray) {
        for (id in ids) WidgetStore.removeConfig(ctx, id)
    }

    companion object {
        private const val ROWS = 6
        private val DAY_IDS = intArrayOf(R.id.d0, R.id.d1, R.id.d2, R.id.d3, R.id.d4, R.id.d5, R.id.d6)
        private val EVENT_COLORS = intArrayOf(0xFF71B548.toInt(), 0xFFB54896.toInt())
        private const val INK = 0xFF000000.toInt()
        private const val GREY = 0x80000000.toInt()
        private const val WHITE = 0xFFFFFFFF.toInt()

        private class Event(val title: String, val start: Long, val allDay: Boolean, val tags: List<String>)

        fun refreshAll(ctx: Context) {
            val mgr = AppWidgetManager.getInstance(ctx)
            for (id in mgr.getAppWidgetIds(ComponentName(ctx, TideCalendarWidgetProvider::class.java))) {
                mgr.updateAppWidget(id, build(ctx, id))
            }
        }

        fun build(ctx: Context, widgetId: Int, now: Calendar = Calendar.getInstance()): RemoteViews {
            val size = WidgetSizes.of(AppWidgetManager.getInstance(ctx), widgetId)
            val layout = when (size) {
                WidgetSize.SMALL -> R.layout.widget_calendar_small
                WidgetSize.MEDIUM -> R.layout.widget_calendar_medium
                WidgetSize.LARGE -> R.layout.widget_calendar_large
            }
            val v = RemoteViews(ctx.packageName, layout)
            v.setOnClickPendingIntent(R.id.cal_root, openApp(ctx))
            val config = WidgetStore.config(ctx, widgetId)
            val events = eventsOf(WidgetStore.data(ctx)).filter { config.tags.isEmpty() || it.tags.any { t -> t in config.tags } }

            // The medium layout has no date header; setting its views would make the launcher reject the widget.
            if (size != WidgetSize.MEDIUM) {
                v.setTextViewText(R.id.cal_weekday, dayName(now))
                v.setTextViewText(R.id.cal_day, now.get(Calendar.DAY_OF_MONTH).toString())
            }

            val upcoming = events.filter { it.start >= dayStart(now) }.sortedBy { it.start }
            when (size) {
                WidgetSize.SMALL -> fillList(ctx, v, R.id.cal_ev_list, upcoming.take(1), now)
                WidgetSize.MEDIUM -> {
                    fillMonth(ctx, v, now)
                    fillList(ctx, v, R.id.cal_ev_list, upcoming.take(3), now)
                }
                WidgetSize.LARGE -> {
                    fillMonth(ctx, v, now)
                    val four = upcoming.take(4)
                    fillList(ctx, v, R.id.cal_ev_left, four.filterIndexed { i, _ -> i % 2 == 0 }, now)
                    fillList(ctx, v, R.id.cal_ev_right, four.filterIndexed { i, _ -> i % 2 == 1 }, now)
                }
            }
            return v
        }

        /** Fills a container with one row per event, or a muted "Keine Termine" line when there are none. */
        private fun fillList(ctx: Context, v: RemoteViews, container: Int, list: List<Event>, now: Calendar) {
            v.removeAllViews(container)
            if (list.isEmpty()) {
                val none = RemoteViews(ctx.packageName, R.layout.widget_cal_empty)
                v.addView(container, none)
                return
            }
            list.forEachIndexed { i, e ->
                val r = RemoteViews(ctx.packageName, R.layout.widget_cal_event)
                r.setTextViewText(R.id.ev_title, e.title)
                r.setTextViewText(R.id.ev_time, timeText(e, now))
                r.setInt(R.id.ev_bar, "setBackgroundColor", EVENT_COLORS[i % EVENT_COLORS.size])
                v.addView(container, r)
            }
        }

        /** The mini month: month name, weekday letters, six rows Monday first, today as a red disc. */
        private fun fillMonth(ctx: Context, v: RemoteViews, now: Calendar) {
            val month = (now.clone() as Calendar).apply {
                set(Calendar.DAY_OF_MONTH, 1); set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0)
                set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
            }
            v.setTextViewText(R.id.cal_title, SimpleDateFormat("LLLL", Locale.GERMANY).format(month.time).uppercase(Locale.GERMANY))

            val offset = (month.get(Calendar.DAY_OF_WEEK) - Calendar.MONDAY + 7) % 7
            val cursor = (month.clone() as Calendar).apply { add(Calendar.DAY_OF_MONTH, -offset) }
            val todayKey = dayKey(now)

            v.removeAllViews(R.id.cal_grid)
            for (row in 0 until ROWS) {
                val r = RemoteViews(ctx.packageName, R.layout.widget_cal_row)
                for (col in 0 until 7) {
                    val isToday = dayKey(cursor) == todayKey
                    val inMonth = cursor.get(Calendar.MONTH) == month.get(Calendar.MONTH)
                    r.setTextViewText(DAY_IDS[col], cursor.get(Calendar.DAY_OF_MONTH).toString())
                    r.setTextColor(DAY_IDS[col], when {
                        isToday -> WHITE
                        inMonth -> INK
                        else -> GREY
                    })
                    r.setInt(DAY_IDS[col], "setBackgroundResource", if (isToday) R.drawable.day_today else 0)
                    cursor.add(Calendar.DAY_OF_MONTH, 1)
                }
                v.addView(R.id.cal_grid, r)
            }
        }

        private fun eventsOf(data: JSONObject?): List<Event> {
            val arr = (data?.optJSONArray("calendarEvents") ?: data?.optJSONArray("events")) ?: return emptyList()
            return (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }.map { o ->
                val tagArr = o.optJSONArray("tags")
                val tags = if (tagArr == null) emptyList() else (0 until tagArr.length()).map { tagArr.optString(it) }
                Event(o.optString("title", "Termin"), o.optLong("start"), o.optBoolean("allDay"), tags)
            }
        }

        private fun timeText(e: Event, now: Calendar): String {
            val cal = Calendar.getInstance().apply { timeInMillis = e.start }
            val sameDay = dayKey(cal) == dayKey(now)
            val day = if (sameDay) "" else SimpleDateFormat("dd.MM. ", Locale.GERMANY).format(cal.time)
            return if (e.allDay) day + "ganztägig"
            else day + SimpleDateFormat("HH:mm", Locale.GERMANY).format(cal.time)
        }

        private fun dayName(now: Calendar): String =
            SimpleDateFormat("EEEE", Locale.GERMANY).format(now.time).replaceFirstChar { it.uppercase(Locale.GERMANY) }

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
