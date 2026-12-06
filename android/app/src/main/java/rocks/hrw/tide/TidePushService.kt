package rocks.hrw.tide

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/**
 * Empfängt FCM-Nachrichten. Der Server sendet reine Datennachrichten (ohne Notification-Block),
 * damit die App selbst anzeigt: eigener Kanal, Tide-Icon, und auch bei geschlossener App.
 *
 * Erwartete Datenfelder: type="notification", title, body, optional tag (ersetzt eine ältere Meldung gleichen Tags).
 */
class TidePushService : FirebaseMessagingService() {

    override fun onNewToken(token: String) {
        PushRegistrar.register(this, token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val data = message.data
        if (data["type"] != "notification") return
        val title = data["title"].orEmpty().ifBlank { "Tide" }
        val body = data["body"].orEmpty()
        val tag = data["tag"].orEmpty()
        val id = if (tag.isNotEmpty()) tag.hashCode() else (System.currentTimeMillis() % Int.MAX_VALUE).toInt()
        Notifications.show(this, id, title, body)
    }
}
