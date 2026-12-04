import { getAndroidBridge, type TideAndroidApi } from '@/lib/androidBridge';

/**
 * Push notifications that the server sends over the live event stream (type "notification"), for example for
 * a mail that matched a rule with "Benachrichtigung". They are shown as a system notification:
 *   - in the Android app through the bridge (showNotification),
 *   - in the browser through the Notification API, once the user allowed it.
 * This only works while Tide is open (or the Android app is running): there is no push service behind it.
 */

export interface DeviceNotification {
    title: string;
    body: string;
    source?: string;
    /** View that opens when the notification is tapped, e.g. "mail". */
    link?: string;
    /** A later notification with the same tag replaces the earlier one. */
    tag?: string;
}

type AndroidWithNotify = TideAndroidApi & { showNotification?: (title: string, body: string) => void };

export function isDeviceNotification(v: unknown): v is DeviceNotification {
    return !!v && typeof v === 'object' && typeof (v as DeviceNotification).title === 'string' && typeof (v as DeviceNotification).body === 'string';
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Shows one notification. Returns false when no channel is available (nothing was shown). */
export function showDeviceNotification(n: DeviceNotification): boolean {
    const title = clip(n.title, 120);
    const body = clip(n.body, 300);

    const android = getAndroidBridge() as AndroidWithNotify | null;
    if (android?.showNotification) {
        try {
            android.showNotification(title, body);
            return true;
        } catch {
            /* fall through to the browser */
        }
    }

    if (typeof window !== 'undefined' && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
            const note = new Notification(title, { body, tag: n.tag, icon: '/icon.png' });
            note.onclick = () => {
                window.focus();
                if (n.link) window.dispatchEvent(new CustomEvent('tide:navigate', { detail: { tab: n.link } }));
                note.close();
            };
            return true;
        } catch {
            return false;
        }
    }
    return false;
}

/**
 * Asks for the permission a notification needs. Call it from a click (browsers require that).
 * Returns whether notifications can be shown afterwards.
 */
export async function ensureNotificationPermission(): Promise<boolean> {
    const android = getAndroidBridge();
    if (android) {
        try {
            android.requestNotificationPermission();
        } catch {
            /* ignore */
        }
        return true;
    }
    if (typeof Notification === 'undefined') return false;
    if (Notification.permission === 'granted') return true;
    if (Notification.permission === 'denied') return false;
    return (await Notification.requestPermission()) === 'granted';
}
