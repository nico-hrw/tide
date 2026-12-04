package rocks.hrw.tide

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import org.json.JSONObject

/**
 * Todo widget: header with "x/x heute geschafft", bordered rows that alternate grey and white, a checkbox per row.
 * Tapping a checkbox changes it at once on the widget; the web app takes the change over when it next opens.
 */
class TideTodoWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, mgr: AppWidgetManager, ids: IntArray) {
        for (id in ids) mgr.updateAppWidget(id, build(ctx, id))
    }

    override fun onDeleted(ctx: Context, ids: IntArray) {
        for (id in ids) WidgetStore.removeConfig(ctx, id)
    }

    private class Row(val id: String, val title: String, val done: Boolean)

    companion object {
        private const val MAX_ROWS = 6

        fun refreshAll(ctx: Context) {
            val mgr = AppWidgetManager.getInstance(ctx)
            for (id in mgr.getAppWidgetIds(ComponentName(ctx, TideTodoWidgetProvider::class.java))) {
                mgr.updateAppWidget(id, build(ctx, id))
            }
        }

        fun build(ctx: Context, widgetId: Int): RemoteViews {
            val v = RemoteViews(ctx.packageName, R.layout.widget_todo)
            v.setOnClickPendingIntent(R.id.todo_header, openApp(ctx))
            val data = WidgetStore.data(ctx)
            if (data == null) {
                v.setTextViewText(R.id.todo_header_title, "Heute")
                v.setTextViewText(R.id.todo_header_count, "Noch keine Daten. Tide einmal öffnen.")
                v.removeAllViews(R.id.todo_list)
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
                .map { Row(it.id, it.title, it.done xor (it.id in pending)) }

            // "x/x heute": what the web app counted as done today, moved by the taps not yet sent back.
            val total: Int = data.optInt("totalToday", all.size)
            var delta = 0
            for (t in all) if (t.id in pending) delta += if (t.done) -1 else 1
            val base: Int = data.optInt("doneToday", 0)
            val doneToday: Int = (base + delta).coerceIn(0, maxOf(total, 0))
            v.setTextViewText(R.id.todo_header_title, "Heute")
            v.setTextViewText(R.id.todo_header_count, "$doneToday/$total heute geschafft")

            v.removeAllViews(R.id.todo_list)
            shown.take(MAX_ROWS).forEachIndexed { index, row ->
                v.addView(R.id.todo_list, rowView(ctx, row, index))
            }
            val rest = shown.size - MAX_ROWS
            if (rest > 0) v.setTextViewText(R.id.todo_more, "+$rest weitere")
            else v.setTextViewText(R.id.todo_more, if (shown.isEmpty()) "Alles erledigt" else "")
            return v
        }

        private fun rowView(ctx: Context, row: Row, index: Int): RemoteViews {
            val r = RemoteViews(ctx.packageName, R.layout.widget_todo_row)
            r.setInt(R.id.row_root, "setBackgroundResource", if (index % 2 == 0) R.drawable.row_grey else R.drawable.row_white)
            r.setTextViewText(R.id.row_title, row.title)
            r.setInt(R.id.row_check, "setBackgroundResource", if (row.done) R.drawable.cb_on else R.drawable.cb_off)
            r.setTextViewText(R.id.row_check, if (row.done) "✓" else "")
            r.setOnClickPendingIntent(R.id.row_check, toggleIntent(ctx, row.id))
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

        private class Todo(val id: String, val title: String, val done: Boolean, val tags: List<String>)

        private fun todoOf(o: JSONObject): Todo {
            val tagArr = o.optJSONArray("tags")
            val tags = if (tagArr == null) emptyList() else (0 until tagArr.length()).map { tagArr.optString(it) }
            return Todo(o.optString("id"), o.optString("title"), o.optBoolean("done"), tags)
        }
    }
}
