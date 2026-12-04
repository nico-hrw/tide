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
 * Todo widget in the Figma "Reminders" design: orange list title, the number of open todos, and below it
 * (medium and large) the rows with separators. Tapping a row ticks it off on the widget at once; the web
 * app takes the change over when it next opens.
 */
class TideTodoWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, mgr: AppWidgetManager, ids: IntArray) {
        for (id in ids) mgr.updateAppWidget(id, build(ctx, id))
    }

    override fun onAppWidgetOptionsChanged(ctx: Context, mgr: AppWidgetManager, id: Int, newOptions: Bundle?) {
        mgr.updateAppWidget(id, build(ctx, id))
    }

    override fun onDeleted(ctx: Context, ids: IntArray) {
        for (id in ids) WidgetStore.removeConfig(ctx, id)
    }

    private class Row(val id: String, val title: String, val done: Boolean, val due: String)

    companion object {
        fun refreshAll(ctx: Context) {
            val mgr = AppWidgetManager.getInstance(ctx)
            for (id in mgr.getAppWidgetIds(ComponentName(ctx, TideTodoWidgetProvider::class.java))) {
                mgr.updateAppWidget(id, build(ctx, id))
            }
        }

        fun build(ctx: Context, widgetId: Int): RemoteViews {
            val size = WidgetSizes.of(AppWidgetManager.getInstance(ctx), widgetId)
            val layout = when (size) {
                WidgetSize.SMALL -> R.layout.widget_todo_small
                WidgetSize.MEDIUM -> R.layout.widget_todo_medium
                WidgetSize.LARGE -> R.layout.widget_todo_large
            }
            val v = RemoteViews(ctx.packageName, layout)
            v.setOnClickPendingIntent(R.id.todo_root, openApp(ctx))
            v.setTextViewText(R.id.todo_title, "Heute")

            val data = WidgetStore.data(ctx)
            if (data == null) {
                v.setTextViewText(R.id.todo_count, "–")
                v.setTextViewText(R.id.todo_caption, "Tide einmal öffnen")
                return v
            }
            val config = WidgetStore.config(ctx, widgetId)
            val pending = WidgetStore.pending(ctx)

            // Visible state = state from the web app, flipped where the user tapped.
            val all = data.optJSONArray("todos")?.let { arr ->
                (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }.map { o -> todoOf(o) }
            } ?: emptyList()
            val shown = all
                .filter { config.tags.isEmpty() || it.tags.any { t -> t in config.tags } }
                .map { Row(it.id, it.title, it.done xor (it.id in pending), it.due) }

            // "x/x": what the web app counted as done today, moved by the taps not yet sent back.
            val total: Int = data.optInt("totalToday", all.size)
            var delta = 0
            for (t in all) if (t.id in pending) delta += if (t.done) -1 else 1
            val base: Int = data.optInt("doneToday", 0)
            val doneToday: Int = (base + delta).coerceIn(0, maxOf(total, 0))
            val open = shown.count { !it.done }

            v.setTextViewText(R.id.todo_count, open.toString())
            v.setTextViewText(R.id.todo_caption, "$doneToday/$total geschafft")
            if (size == WidgetSize.SMALL) return v

            val maxRows = if (size == WidgetSize.LARGE) 5 else 2
            v.removeAllViews(R.id.todo_list)
            // Open todos first, as the Reminders design lists what is still to do.
            shown.sortedBy { it.done }.take(maxRows).forEach { row ->
                v.addView(R.id.todo_list, rowView(ctx, row))
            }
            val rest = shown.size - maxRows
            when {
                rest > 0 -> { v.setTextViewText(R.id.todo_more, "+$rest weitere"); v.setViewVisibility(R.id.todo_more, View.VISIBLE) }
                shown.isEmpty() -> { v.setTextViewText(R.id.todo_more, "Alles erledigt"); v.setViewVisibility(R.id.todo_more, View.VISIBLE) }
                else -> v.setViewVisibility(R.id.todo_more, View.GONE)
            }
            return v
        }

        private fun rowView(ctx: Context, row: Row): RemoteViews {
            val r = RemoteViews(ctx.packageName, R.layout.widget_todo_row)
            r.setTextViewText(R.id.row_title, row.title)
            r.setTextColor(R.id.row_title, if (row.done) 0x80000000.toInt() else 0xFF000000.toInt())
            r.setTextViewText(R.id.row_sub, row.due)
            r.setViewVisibility(R.id.row_sub, if (row.due.isEmpty()) View.GONE else View.VISIBLE)
            r.setOnClickPendingIntent(R.id.row_root, toggleIntent(ctx, row.id))
            return r
        }

        private fun toggleIntent(ctx: Context, taskId: String): PendingIntent {
            val intent = Intent(ctx, TideWidgetToggleReceiver::class.java)
                .setAction(TideWidgetToggleReceiver.ACTION)
                .putExtra(TideWidgetToggleReceiver.EXTRA_TASK_ID, taskId)
            // A distinct request code per task, so each row keeps its own intent.
            return PendingIntent.getBroadcast(
                ctx, taskId.hashCode(), intent,
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
        }

        private fun openApp(ctx: Context): PendingIntent = PendingIntent.getActivity(
            ctx, 1, Intent(ctx, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )

        private class Todo(val id: String, val title: String, val done: Boolean, val tags: List<String>, val due: String)

        private fun todoOf(o: JSONObject): Todo {
            val tagArr = o.optJSONArray("tags")
            val tags = if (tagArr == null) emptyList() else (0 until tagArr.length()).map { tagArr.optString(it) }
            return Todo(o.optString("id"), o.optString("title"), o.optBoolean("done"), tags, dueText(o.optLong("due")))
        }

        /** Due date in words: "Heute", "Morgen" or the day. Empty when the todo has no date. */
        private fun dueText(ms: Long): String {
            if (ms <= 0L) return ""
            val due = Calendar.getInstance().apply { timeInMillis = ms }
            val now = Calendar.getInstance()
            val tomorrow = (now.clone() as Calendar).apply { add(Calendar.DAY_OF_YEAR, 1) }
            fun same(a: Calendar, b: Calendar) =
                a.get(Calendar.YEAR) == b.get(Calendar.YEAR) && a.get(Calendar.DAY_OF_YEAR) == b.get(Calendar.DAY_OF_YEAR)
            return when {
                same(due, now) -> "Heute"
                same(due, tomorrow) -> "Morgen"
                else -> SimpleDateFormat("dd.MM.", Locale.GERMANY).format(due.time)
            }
        }
    }
}
