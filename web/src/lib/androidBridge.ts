/**
 * Brücke zur Android-App (window.TideAndroid, siehe android/README.md).
 * Die App ist nur eine Hülle: Alles, was sie anzeigt oder meldet, kommt von hier, weil die Daten
 * nur im Client entschlüsselt vorliegen.
 */
import { addDays, startOfDay } from 'date-fns';
import { getEventsForDate, type CalendarEvent } from '@/lib/calendarUtils';
import {
    buildNotificationPlan,
    REMINDER_LEAD_MIN,
    type NotificationChannel,
    type NotificationKind,
    type PlanItem,
} from '@/lib/notificationPlanner';
import type { TaskItem } from '@/store/slices/types';

export { REMINDER_LEAD_MIN, type NotificationChannel, type NotificationKind, type PlanItem };

export interface WidgetData {
    events: { title: string; start: number; end: number; allDay: boolean }[];
    todos: { title: string; due?: number }[];
}

export interface AndroidInfo {
    platform: 'android';
    version: string;
    versionCode: number;
    notificationsGranted: boolean;
}

export interface TideAndroidApi {
    getInfo(): string;
    requestNotificationPermission(): void;
    scheduleNotifications(json: string): void;
    cancelNotifications(): void;
    updateWidget(json: string): void;
    clearWidget(): void;
    installUpdate(url: string): void;
}

/** Maximale Todo-Anzahl für das Homescreen-Widget. */
const MAX_TODOS = 10;

export function getAndroidBridge(): TideAndroidApi | null {
    if (typeof window === 'undefined') return null;
    return (window as unknown as { TideAndroid?: TideAndroidApi }).TideAndroid ?? null;
}

/** Entfernt Erinnerungen und Widget-Inhalt aus der App (beim Abmelden). */
export function wipeAndroidData(): void {
    const api = getAndroidBridge();
    if (!api) return;
    try {
        api.cancelNotifications();
        api.clearWidget();
    } catch {
        // best effort
    }
}

export function isAndroidApp(): boolean {
    return typeof navigator !== 'undefined' && /TideAndroid/i.test(navigator.userAgent);
}

export function readAndroidInfo(): AndroidInfo | null {
    const api = getAndroidBridge();
    if (!api) return null;
    try {
        return JSON.parse(api.getInfo()) as AndroidInfo;
    } catch {
        return null;
    }
}

/** Erinnerung kurz vor dem Termin plus dynamische laufende Anzeige, Briefings und Todo-Impulse. */
export function buildPlan(events: CalendarEvent[], tasks: TaskItem[], now: Date = new Date()): PlanItem[] {
    return buildNotificationPlan(events, tasks, now);
}

/** Heutige Termine und offene Todos für das Homescreen-Widget. */
export function buildWidget(events: CalendarEvent[], tasks: TaskItem[], now: Date = new Date()): WidgetData {
    const todayEnd = addDays(startOfDay(now), 1).getTime();
    const evs = getEventsForDate(now, events)
        .filter((e) => !e.is_cancelled && !e.is_completed)
        .map((e) => ({ title: e.title || 'Termin', start: new Date(e.start).getTime(), end: new Date(e.end).getTime(), allDay: !!e.allDay }));
    // Heute und morgen mitgeben: das Widget filtert beim Zeichnen auf "heute" (stimmt auch über Mitternacht).
    const tomorrow = getEventsForDate(addDays(now, 1), events)
        .filter((e) => !e.is_cancelled && !e.is_completed)
        .map((e) => ({ title: e.title || 'Termin', start: new Date(e.start).getTime(), end: new Date(e.end).getTime(), allDay: !!e.allDay }));
    const open = tasks.filter((t) => !t.isCompleted && !t.isArchived);
    const when = (t: TaskItem) => new Date(t.dueDate ?? t.scheduledDate ?? '').getTime();
    const dueToday = open.filter((t) => Number.isFinite(when(t)) && when(t) < todayEnd).sort((a, b) => when(a) - when(b));
    const rest = open.filter((t) => !dueToday.includes(t));
    const todos = [...dueToday, ...rest].slice(0, MAX_TODOS).map((t) => ({ title: t.title, due: Number.isFinite(when(t)) ? when(t) : undefined }));
    const uniq = new Map<string, WidgetData['events'][number]>();
    for (const e of [...evs, ...tomorrow]) uniq.set(`${e.title}|${e.start}`, e);
    return { events: [...uniq.values()], todos };
}
