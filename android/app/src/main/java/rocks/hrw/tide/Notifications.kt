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
 *
 * Plan-Eintrag: {id,title,body,at} = einmalige Erinnerung zum Zeitpunkt `at`.
 * Mit zusätzlichem `end` (Epoch ms) ist es ein laufender Termin: ab `at` steht eine
 * Benachrichtigung mit Fortschrittsbalken, die jede Minute aktualisiert wird und bei `end` verschwindet.
 */
object Notifications {
    const val CHANNEL_ID = "reminders"
    const val CHANNEL_RUNNING = "running"
    private const val PREFS = "tide_reminders"
    private const val KEY_PLAN = "plan"
    private const val MAX_ITEMS = 200
    private const val TICK_MS = 60_000L
    private val lock = Any()

    fun ensureChannel(ctx: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        val nm = ctx.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL_ID) == null) {
            val ch = NotificationChannel(CHANNEL_ID, ctx.getString(R.string.channel_reminders), NotificationManager.IMPORTANCE_HIGH)
            ch.description = ctx.getString(R.string.channel_reminders_desc)
            nm.createNotificationChannel(ch)
        }
        if (nm.getNotificationChannel(CHANNEL_RUNNING) == null) {
            val ch = NotificationChannel(CHANNEL_RUNNING, ctx.getString(R.string.channel_running), NotificationManager.IMPORTANCE_LOW)
            ch.description = ctx.getString(R.string.channel_running_desc)
            nm.createNotificationChannel(ch)
        }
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

    private fun builder(ctx: Context, channel: String): Notification.Builder =
        if (Build.VERSION.SDK_INT >= 26) Notification.Builder(ctx, channel)
        else @Suppress("DEPRECATION") Notification.Builder(ctx)

    private fun openAppIntent(ctx: Context) = PendingIntent.getActivity(
        ctx, 0,
        Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    fun show(ctx: Context, id: Int, title: String, body: String) {
        if (!canNotify(ctx)) return
        ensureChannel(ctx)
        val n = builder(ctx, CHANNEL_ID).setSmallIcon(R.drawable.ic_stat_tide)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(Notification.BigTextStyle().bigText(body))
            .setContentIntent(openAppIntent(ctx))
            .setAutoCancel(true)
            .build()
        ctx.getSystemService(NotificationManager::class.java).notify(id, n)
    }

    /** Laufender Termin: Fortschrittsbalken von start bis end. Plant den nächsten Tick selbst. */
    fun tick(ctx: Context, key: String, title: String, body: String, start: Long, end: Long) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        val nid = key.hashCode()
        val now = System.currentTimeMillis()
        if (now >= end) {
            nm.cancel(nid)
            return
        }
        if (canNotify(ctx)) {
            ensureChannel(ctx)
            val totalMin = maxOf(1, ((end - start) / 60_000).toInt())
            val doneMin = ((now - start) / 60_000).toInt().coerceIn(0, totalMin)
            val left = maxOf(1, ((end - now + 59_999) / 60_000).toInt())
            val n = builder(ctx, CHANNEL_RUNNING).setSmallIcon(R.drawable.ic_stat_tide)
                .setContentTitle(title)
                .setContentText(if (body.isNotEmpty()) "$body · noch $left Min" else "Noch $left Min")
                .setProgress(totalMin, doneMin, false)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setCategory(Notification.CATEGORY_PROGRESS)
                .setContentIntent(openAppIntent(ctx))
                .build()
            nm.notify(nid, n)
        }
        val next = minOf(now + TICK_MS, end)
        schedule(ctx, key, title, body, next, start, end)
    }

    /** Ersetzt den kompletten Plan. */
    fun replacePlan(ctx: Context, json: String) = synchronized(lock) {
        val incoming = JSONArray(json)
        cancelAll(ctx)
        val now = System.currentTimeMillis()
        val keep = JSONArray()
        for (i in 0 until minOf(incoming.length(), MAX_ITEMS)) {
            val o = incoming.optJSONObject(i) ?: continue
            val at = o.optLong("at", 0)
            val end = o.optLong("end", 0)
            if (end > 0) {
                if (end <= now || end <= at) continue
            } else if (at <= now) continue
            keep.put(
                JSONObject()
                    .put("id", o.optString("id", i.toString()))
                    .put("title", o.optString("title"))
                    .put("body", o.optString("body"))
                    .put("at", at)
                    .put("end", end),
            )
        }
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_PLAN, keep.toString()).commit()
        scheduleAll(ctx)
    }

    /** Plant alle gespeicherten Einträge neu (nach Plan-Wechsel, Neustart, App-Update). */
    fun scheduleAll(ctx: Context) = synchronized(lock) {
        val plan = JSONArray(ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_PLAN, "[]"))
        val now = System.currentTimeMillis()
        for (i in 0 until plan.length()) {
            val o = plan.getJSONObject(i)
            val id = o.getString("id")
            val at = o.getLong("at")
            val end = o.optLong("end", 0)
            if (end > 0) {
                if (end <= now) continue
                // Läuft er schon, sofort mit Balken anzeigen, sonst zum Start planen.
                if (at <= now) tick(ctx, id, o.getString("title"), o.getString("body"), at, end)
                else schedule(ctx, id, o.getString("title"), o.getString("body"), at, at, end)
            } else if (at > now) {
                schedule(ctx, id, o.getString("title"), o.getString("body"), at, 0, 0)
            }
        }
    }

    private fun schedule(ctx: Context, key: String, title: String, body: String, at: Long, start: Long, end: Long) {
        val am = ctx.getSystemService(AlarmManager::class.java)
        val pi = pending(ctx, key, title, body, start, end)
        val exact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()
        if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
    }

    /** Abmelden: Plan löschen und auch bereits angezeigte Benachrichtigungen entfernen. */
    fun wipe(ctx: Context) = synchronized(lock) {
        cancelAll(ctx)
        ctx.getSystemService(NotificationManager::class.java).cancelAll()
    }

    /** Aus dem Empfänger: nur Einträge, die noch im gespeicherten Plan stehen (nach Abmelden/Plan-Wechsel nichts mehr). */
    fun fire(ctx: Context, key: String, title: String, body: String, start: Long, end: Long) = synchronized(lock) {
        val plan = JSONArray(ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_PLAN, "[]"))
        if ((0 until plan.length()).none { plan.getJSONObject(it).optString("id") == key }) return@synchronized
        if (end > 0) tick(ctx, key, title, body, start, end) else show(ctx, key.hashCode(), title, body)
    }

    fun cancelAll(ctx: Context) {
        val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val plan = JSONArray(prefs.getString(KEY_PLAN, "[]"))
        val am = ctx.getSystemService(AlarmManager::class.java)
        val nm = ctx.getSystemService(NotificationManager::class.java)
        prefs.edit().remove(KEY_PLAN).commit() // Plan zuerst entfernen: spät eintreffende Alarme tun dann nichts mehr
        for (i in 0 until plan.length()) {
            val o = plan.getJSONObject(i)
            val id = o.getString("id")
            am.cancel(pending(ctx, id, "", "", 0, 0))
            if (o.optLong("end", 0) > 0) nm.cancel(id.hashCode())
        }
    }

    private fun pending(ctx: Context, id: String, title: String, body: String, start: Long, end: Long): PendingIntent {
        val intent = Intent(ctx, ReminderReceiver::class.java)
            .setAction("rocks.hrw.tide.REMINDER.$id")
            .putExtra("key", id)
            .putExtra("title", title)
            .putExtra("body", body)
            .putExtra("start", start)
            .putExtra("end", end)
        return PendingIntent.getBroadcast(
            ctx, id.hashCode(), intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
    }
}

class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val key = intent.getStringExtra("key") ?: return
        val title = intent.getStringExtra("title").orEmpty()
        val body = intent.getStringExtra("body").orEmpty()
        Notifications.fire(context, key, title, body, intent.getLongExtra("start", 0), intent.getLongExtra("end", 0))
    }
}

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        Notifications.scheduleAll(context)
        TideWidgetProvider.refreshAll(context)
    }
}
