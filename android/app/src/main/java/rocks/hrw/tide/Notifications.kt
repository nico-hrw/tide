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
 * Plan-Eintrag:
 * - {id, title, body, at} = einmalige Erinnerung zum Zeitpunkt `at`.
 * - Mit zusätzlichem `end` (Epoch ms) ist es ein laufendes Segment: ab `at` steht eine
 *   Benachrichtigung mit Fortschrittsbalken, die jede Minute aktualisiert wird und bei `end` endet.
 * - Optionale Felder: `channel`, `kind`, `slot`, `replaces`, `expiresAt`, `evStart`, `evEnd`, `lines`, `nextUp`.
 */
object Notifications {
    const val CHANNEL_ID = "reminders"
    const val CHANNEL_RUNNING = "running"
    const val CHANNEL_DIGEST = "digest"
    const val CHANNEL_NUDGE = "nudge"
    private const val PREFS = "tide_reminders"
    private const val KEY_PLAN = "plan"
    private const val MAX_ITEMS = 250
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
        if (nm.getNotificationChannel(CHANNEL_DIGEST) == null) {
            val ch = NotificationChannel(CHANNEL_DIGEST, ctx.getString(R.string.channel_digest), NotificationManager.IMPORTANCE_DEFAULT)
            ch.description = ctx.getString(R.string.channel_digest_desc)
            nm.createNotificationChannel(ch)
        }
        if (nm.getNotificationChannel(CHANNEL_NUDGE) == null) {
            val ch = NotificationChannel(CHANNEL_NUDGE, ctx.getString(R.string.channel_nudge), NotificationManager.IMPORTANCE_DEFAULT)
            ch.description = ctx.getString(R.string.channel_nudge_desc)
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

    private fun jsonToStringList(arr: JSONArray?): List<String> {
        if (arr == null || arr.length() == 0) return emptyList()
        val out = ArrayList<String>(arr.length())
        for (i in 0 until arr.length()) {
            val s = arr.optString(i, "")
            if (s.isNotEmpty()) out.add(s)
        }
        return out
    }

    private fun resolveChannel(o: JSONObject, isRunning: Boolean): String = when (o.optString("channel", "")) {
        CHANNEL_ID -> CHANNEL_ID
        CHANNEL_RUNNING -> CHANNEL_RUNNING
        CHANNEL_DIGEST -> CHANNEL_DIGEST
        CHANNEL_NUDGE -> CHANNEL_NUDGE
        else -> if (isRunning) CHANNEL_RUNNING else CHANNEL_ID
    }

    private fun cancelReplaced(ctx: Context, replaces: List<String>) {
        if (replaces.isEmpty()) return
        val nm = ctx.getSystemService(NotificationManager::class.java)
        for (rk in replaces) {
            nm.cancel(rk.hashCode())
        }
    }

    fun show(
        ctx: Context,
        id: Int,
        title: String,
        body: String,
        channel: String = CHANNEL_ID,
        lines: List<String> = emptyList(),
        expiresAt: Long = 0L,
        replaces: List<String> = emptyList(),
    ) {
        cancelReplaced(ctx, replaces)
        if (!canNotify(ctx)) return
        ensureChannel(ctx)
        val b = builder(ctx, channel).setSmallIcon(R.drawable.ic_stat_tide)
            .setContentTitle(title)
            .setContentText(body)
            .setContentIntent(openAppIntent(ctx))
            .setAutoCancel(true)

        if (lines.isNotEmpty()) {
            val style = Notification.InboxStyle()
            for (line in lines) style.addLine(line)
            if (body.isNotEmpty()) style.setSummaryText(body)
            b.setStyle(style)
        } else {
            b.setStyle(Notification.BigTextStyle().bigText(body))
        }

        val now = System.currentTimeMillis()
        if (Build.VERSION.SDK_INT >= 26 && expiresAt > now) {
            b.setTimeoutAfter(expiresAt - now)
        }

        ctx.getSystemService(NotificationManager::class.java).notify(id, b.build())
    }

    private fun hasActiveSlotSuccessor(ctx: Context, slot: String, currentKey: String, now: Long): Boolean {
        if (slot.isEmpty()) return false
        val plan = JSONArray(ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_PLAN, "[]"))
        for (i in 0 until plan.length()) {
            val o = plan.optJSONObject(i) ?: continue
            val id = o.optString("id", "")
            if (id == currentKey) continue
            if (o.optString("slot", "") != slot) continue
            val at = o.optLong("at", 0L)
            val end = o.optLong("end", 0L)
            if (end > now && at <= now + 2_000L) return true
        }
        return false
    }

    /** Laufender Termin: Fortschrittsbalken von start bis end mit dynamischen Phasen-Texten. */
    fun tick(ctx: Context, o: JSONObject) {
        val key = o.optString("id", "")
        if (key.isEmpty()) return
        val title = o.optString("title", "")
        val body = o.optString("body", "")
        val segStart = o.optLong("at", 0L)
        val segEnd = o.optLong("end", 0L)
        val evStart = o.optLong("evStart", 0L).let { if (it > 0L) it else segStart }
        val evEnd = o.optLong("evEnd", 0L).let { if (it > 0L) it else segEnd }
        val kind = o.optString("kind", "run")
        val slot = o.optString("slot", "")
        val nextUp = o.optString("nextUp", "")
        val replaces = jsonToStringList(o.optJSONArray("replaces"))
        val lines = jsonToStringList(o.optJSONArray("lines"))

        val nm = ctx.getSystemService(NotificationManager::class.java)
        val nid = (if (slot.isNotEmpty()) slot else key).hashCode()
        val now = System.currentTimeMillis()

        cancelReplaced(ctx, replaces)

        if (now >= segEnd) {
            if (!hasActiveSlotSuccessor(ctx, slot, key, now)) {
                nm.cancel(nid)
            }
            return
        }

        if (canNotify(ctx)) {
            ensureChannel(ctx)
            val totalMin = maxOf(1, ((evEnd - evStart) / 60_000L).toInt())
            val doneMin = ((now - evStart) / 60_000L).toInt().coerceIn(0, totalMin)
            val leftMin = maxOf(1, ((evEnd - now + 59_999L) / 60_000L).toInt())
            val statusText = NotificationCopy.runningMessage(key, kind, totalMin, doneMin, leftMin, nextUp)

            val b = builder(ctx, resolveChannel(o, isRunning = true))
                .setSmallIcon(R.drawable.ic_stat_tide)
                .setContentTitle(title)
                .setContentText(if (body.isNotEmpty() && lines.isNotEmpty()) "$body · $statusText" else statusText)
                .setProgress(totalMin, doneMin, false)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setCategory(Notification.CATEGORY_PROGRESS)
                .setContentIntent(openAppIntent(ctx))

            if (lines.isNotEmpty()) {
                val big = buildString {
                    append(lines.joinToString("\n"))
                    append("\n\n")
                    append(statusText)
                }
                b.setStyle(Notification.BigTextStyle().bigText(big))
            } else if (body.isNotEmpty()) {
                b.setStyle(Notification.BigTextStyle().bigText("$body\n$statusText"))
            }

            nm.notify(nid, b.build())
        }

        val next = minOf(now + TICK_MS, segEnd)
        schedule(ctx, key, next)
    }

    /** Ersetzt den kompletten Plan. */
    fun replacePlan(ctx: Context, json: String) = synchronized(lock) {
        val incoming = JSONArray(json)
        cancelAll(ctx)
        val now = System.currentTimeMillis()
        val keep = JSONArray()
        for (i in 0 until minOf(incoming.length(), MAX_ITEMS)) {
            val o = incoming.optJSONObject(i) ?: continue
            val at = o.optLong("at", 0L)
            val end = o.optLong("end", 0L)
            if (end > 0L) {
                if (end <= now || end <= at) continue
            } else if (at <= now) continue

            val saved = JSONObject()
                .put("id", o.optString("id", i.toString()))
                .put("title", o.optString("title"))
                .put("body", o.optString("body"))
                .put("at", at)
                .put("end", end)

            val channel = o.optString("channel", "")
            if (channel.isNotEmpty()) saved.put("channel", channel)
            val kind = o.optString("kind", "")
            if (kind.isNotEmpty()) saved.put("kind", kind)
            val slot = o.optString("slot", "")
            if (slot.isNotEmpty()) saved.put("slot", slot)
            val expiresAt = o.optLong("expiresAt", 0L)
            if (expiresAt > 0L) saved.put("expiresAt", expiresAt)
            val evStart = o.optLong("evStart", 0L)
            if (evStart > 0L) saved.put("evStart", evStart)
            val evEnd = o.optLong("evEnd", 0L)
            if (evEnd > 0L) saved.put("evEnd", evEnd)
            val nextUp = o.optString("nextUp", "")
            if (nextUp.isNotEmpty()) saved.put("nextUp", nextUp)
            val replaces = o.optJSONArray("replaces")
            if (replaces != null && replaces.length() > 0) saved.put("replaces", replaces)
            val lines = o.optJSONArray("lines")
            if (lines != null && lines.length() > 0) saved.put("lines", lines)

            keep.put(saved)
        }
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_PLAN, keep.toString()).commit()
        scheduleAll(ctx)
    }

    /** Plant alle gespeicherten Einträge neu (nach Plan-Wechsel, Neustart, App-Update). */
    fun scheduleAll(ctx: Context) = synchronized(lock) {
        val plan = JSONArray(ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_PLAN, "[]"))
        val now = System.currentTimeMillis()
        for (i in 0 until plan.length()) {
            val o = plan.optJSONObject(i) ?: continue
            val id = o.optString("id", "")
            if (id.isEmpty()) continue
            val at = o.optLong("at", 0L)
            val end = o.optLong("end", 0L)
            if (end > 0L) {
                if (end <= now) continue
                if (at <= now) tick(ctx, o)
                else schedule(ctx, id, at)
            } else if (at > now) {
                schedule(ctx, id, at)
            }
        }
    }

    private fun schedule(ctx: Context, key: String, at: Long) {
        val am = ctx.getSystemService(AlarmManager::class.java)
        val pi = pending(ctx, key)
        val exact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()
        if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
    }

    /** Abmelden: Plan löschen und auch bereits angezeigte Benachrichtigungen entfernen. */
    fun wipe(ctx: Context) = synchronized(lock) {
        PushRegistrar.unregisterCurrent(ctx)
        cancelAll(ctx)
        ctx.getSystemService(NotificationManager::class.java).cancelAll()
    }

    /** Aus dem Empfänger: liest den vollständigen Eintrag aus dem gespeicherten Plan. */
    fun fire(ctx: Context, key: String) = synchronized(lock) {
        val plan = JSONArray(ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_PLAN, "[]"))
        var item: JSONObject? = null
        for (i in 0 until plan.length()) {
            val o = plan.optJSONObject(i) ?: continue
            if (o.optString("id") == key) {
                item = o
                break
            }
        }
        val o = item ?: return@synchronized
        val end = o.optLong("end", 0L)
        if (end > 0L) {
            tick(ctx, o)
        } else {
            show(
                ctx = ctx,
                id = key.hashCode(),
                title = o.optString("title"),
                body = o.optString("body"),
                channel = resolveChannel(o, isRunning = false),
                lines = jsonToStringList(o.optJSONArray("lines")),
                expiresAt = o.optLong("expiresAt", 0L),
                replaces = jsonToStringList(o.optJSONArray("replaces")),
            )
        }
    }

    fun cancelAll(ctx: Context) {
        val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val plan = JSONArray(prefs.getString(KEY_PLAN, "[]"))
        val am = ctx.getSystemService(AlarmManager::class.java)
        val nm = ctx.getSystemService(NotificationManager::class.java)
        prefs.edit().remove(KEY_PLAN).commit() // Plan zuerst entfernen: spät eintreffende Alarme tun dann nichts mehr
        for (i in 0 until plan.length()) {
            val o = plan.optJSONObject(i) ?: continue
            val id = o.optString("id", "")
            if (id.isEmpty()) continue
            am.cancel(pending(ctx, id))
            if (o.optLong("end", 0L) > 0L) {
                nm.cancel(id.hashCode())
                val slot = o.optString("slot", "")
                if (slot.isNotEmpty()) nm.cancel(slot.hashCode())
            }
        }
    }

    private fun pending(ctx: Context, id: String): PendingIntent {
        val intent = Intent(ctx, ReminderReceiver::class.java)
            .setAction("rocks.hrw.tide.REMINDER.$id")
            .putExtra("key", id)
        return PendingIntent.getBroadcast(
            ctx, id.hashCode(), intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
    }
}

class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val key = intent.getStringExtra("key") ?: return
        Notifications.fire(context, key)
    }
}

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        Notifications.scheduleAll(context)
        TideWidgetProvider.refreshAll(context)
    }
}
