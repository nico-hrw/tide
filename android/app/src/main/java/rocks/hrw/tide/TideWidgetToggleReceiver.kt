package rocks.hrw.tide

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** A tap on a todo checkbox in a widget: remember the change and redraw the todo widgets. */
class TideWidgetToggleReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        if (intent.action != ACTION) return
        val id = intent.getStringExtra(EXTRA_TASK_ID) ?: return
        WidgetStore.toggle(ctx, id)
        TideTodoWidgetProvider.refreshAll(ctx)
    }

    companion object {
        const val ACTION = "rocks.hrw.tide.WIDGET_TOGGLE"
        const val EXTRA_TASK_ID = "task_id"
    }
}
