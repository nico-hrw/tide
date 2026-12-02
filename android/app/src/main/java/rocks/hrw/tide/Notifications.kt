package rocks.hrw.tide

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject

/**
 * Lokale Erinnerungen. Die Webapp liefert Titel/Zeit (sie liegen nur dort entschlüsselt vor);
 * hier wird nur der Plan gespeichert und per AlarmManager ausgelöst.
 */
object Notifications {
    const val CHANNEL_ID = "reminders"
    private const val PREFS = "tide_reminders"
    private const val KEY_PLAN = "plan"
    private const val MAX_ITEMS = 200

    fun ensureChannel(ctx: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        val nm = ctx.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL_ID) != null) return
        val ch = NotificationChannel(
            CHANNEL_ID,
            ctx.getString(R.string.channel_reminders),
            NotificationManager.IMPORTANCE_HIGH,
        )
        ch.description = ctx.getString(R.string.channel_reminders_desc)
        nm.createNotificationChannel(ch)
    }

    fun canNotify(ctx: Context): Boolean {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        if (!nm.areNotificationsEnabled()) return false
        if (Build.VERSION.SDK_INT >= 33) {
            return ctx.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) ==
                android.content.pm.PackageManager.PERMISSION_GRANTED
        }
        return true
    }

    fun show(ctx: Context, id: Int, title: String, body: String) {
        if (!canNotify(ctx)) return
        ensureChannel(ctx)
        val open = PendingIntent.getActivity(
            ctx, 0,
            Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val b = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(ctx, CHANNEL_ID)
        else @Suppress("DEPRECATION") Notification.Builder(ctx)
        val n = b.setSmallIcon(android.R.drawable.ic_popup_reminder)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(Notification.BigTextStyle().bigText(body))
            .setContentIntent(open)
            .setAutoCancel(true)
            .build()
        ctx.getSystemService(NotificationManager::class.java).notify(id, n)
    }

    /** Ersetzt den kompletten Plan: [{id,title,body,at}] mit at = Epoch-Millisekunden. */
    fun replacePlan(ctx: Context, json: String) {
        val incoming = JSONArray(json)
        cancelAll(ctx)
        val now = System.currentTimeMillis()
        val keep = JSONArray()
        for (i in 0 until minOf(incoming.length(), MAX_ITEMS)) {
            val o = incoming.optJSONObject(i) ?: continue
            val at = o.optLong("at", 0)
            if (at <= now) continue
            keep.put(
                JSONObject()
                    .put("id", o.optString("id", i.toString()))
                    .put("title", o.optString("title"))
                    .put("body", o.optString("body"))
                    .put("at", at),
            )
        }
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_PLAN, keep.toString()).apply()
        scheduleAll(ctx)
    }

    /** Plant alle gespeicherten Einträge neu (auch nach Neustart). */
    fun scheduleAll(ctx: Context) {
        val plan = JSONArray(ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_PLAN, "[]"))
        val am = ctx.getSystemService(AlarmManager::class.java)
        val exact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()
        val now = System.currentTimeMillis()
        for (i in 0 until plan.length()) {
            val o = plan.getJSONObject(i)
            val at = o.getLong("at")
            if (at <= now) continue
            val pi = pending(ctx, o.getString("id"), o.getString("title"), o.getString("body"))
            if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
            else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        }
    }

    fun cancelAll(ctx: Context) {
        val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val plan = JSONArray(prefs.getString(KEY_PLAN, "[]"))
        val am = ctx.getSystemService(AlarmManager::class.java)
        for (i in 0 until plan.length()) {
            val o = plan.getJSONObject(i)
            am.cancel(pending(ctx, o.getString("id"), "", ""))
        }
        prefs.edit().remove(KEY_PLAN).apply()
    }

    private fun pending(ctx: Context, id: String, title: String, body: String): PendingIntent {
        val intent = Intent(ctx, ReminderReceiver::class.java)
            .setAction("rocks.hrw.tide.REMINDER.$id")
            .putExtra("id", id.hashCode())
            .putExtra("title", title)
            .putExtra("body", body)
        return PendingIntent.getBroadcast(
            ctx, id.hashCode(), intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
    }
}

class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        Notifications.show(
            context,
            intent.getIntExtra("id", 0),
            intent.getStringExtra("title").orEmpty(),
            intent.getStringExtra("body").orEmpty(),
        )
    }
}

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        Notifications.scheduleAll(context)
        TideWidgetProvider.refreshAll(context)
    }
}
