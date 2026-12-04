/**
 * Brücke zur Android-App (window.TideAndroid, siehe android/README.md).
 * Die App ist nur eine Hülle: Alles, was sie anzeigt oder meldet, kommt von hier, weil die Daten
 * nur im Client entschlüsselt vorliegen.
 */
import { addDays, startOfDay } from 'date-fns';
import { getEventGroupIds, getEventsForDate, type CalendarEvent } from '@/lib/calendarUtils';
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
    /** Events of the displayed month range, with their tags (for the calendar widget). */
    calendarEvents: { title: string; start: number; end: number; allDay: boolean; tags: string[] }[];
    todos: { id: string; title: string; due?: number; done: boolean; tags: string[] }[];
    /** Tasks due today: how many of them are done, and how many there are in total. */
    doneToday: number;
    totalToday: number;
    /** Every tag in use, for the choice in the widget settings. */
    tags: string[];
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
    /** Task ids whose checkbox was tapped on a widget since the last call (JSON array string). */
    takeWidgetChanges(): string;
    clearWidget(): void;
    installUpdate(url: string): void;
}

/** Maximale Todo-Anzahl für das Homescreen-Widget. */
const MAX_TODOS = 10;
/** Termine für das Kalender-Widget (Monat und nächster Monat). */
const MAX_CALENDAR_EVENTS = 400;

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
export function buildWidget(
    events: CalendarEvent[],
    tasks: TaskItem[],
    now: Date = new Date(),
    tagTitles: ReadonlyMap<string, string> = new Map(),
): WidgetData {
    const todayEnd = addDays(startOfDay(now), 1).getTime();
    const live = (e: CalendarEvent) => !e.is_cancelled && !e.is_completed;
    const toEvent = (e: CalendarEvent) => ({
        title: e.title || 'Termin',
        start: new Date(e.start).getTime(),
        end: new Date(e.end).getTime(),
        allDay: !!e.allDay,
        tags: getEventGroupIds(e).map((id) => tagTitles.get(id)).filter((t): t is string => !!t),
    });
    // Heute und morgen mitgeben: das Widget filtert beim Zeichnen auf "heute" (stimmt auch über Mitternacht).
    const evs = getEventsForDate(now, events).filter(live).map(toEvent);
    const tomorrow = getEventsForDate(addDays(now, 1), events).filter(live).map(toEvent);
    // The displayed month range for the calendar widget (this month and the next one).
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const rangeEnd = new Date(now.getFullYear(), now.getMonth() + 2, 1).getTime();
    const calendarEvents = events
        .filter((e) => live(e) && new Date(e.start).getTime() < rangeEnd && new Date(e.end).getTime() >= monthStart)
        .slice(0, MAX_CALENDAR_EVENTS)
        .map(toEvent);

    // Todos: everything due today (open first), then the other open ones, capped for the widget.
    const when = (t: TaskItem) => new Date(t.dueDate ?? t.scheduledDate ?? '').getTime();
    const dueTodayAll = tasks.filter((t) => !t.isArchived && Number.isFinite(when(t)) && when(t) < todayEnd);
    const doneToday = dueTodayAll.filter((t) => t.isCompleted).length;
    const totalToday = dueTodayAll.length;
    const restOpen = tasks.filter((t) => !t.isArchived && !t.isCompleted && !dueTodayAll.includes(t));
    const ordered = [...dueTodayAll.filter((t) => !t.isCompleted), ...dueTodayAll.filter((t) => t.isCompleted), ...restOpen];
    const todos = ordered.slice(0, MAX_TODOS).map((t) => ({
        id: t.id,
        title: t.title,
        due: Number.isFinite(when(t)) ? when(t) : undefined,
        done: !!t.isCompleted,
        tags: t.tags ?? [],
    }));

    const uniq = new Map<string, WidgetData['events'][number]>();
    for (const e of [...evs, ...tomorrow]) uniq.set(`${e.title}|${e.start}`, e);
    return {
        events: [...uniq.values()],
        calendarEvents,
        todos,
        doneToday,
        totalToday,
        tags: [...new Set(tagTitles.values())].sort((a, b) => a.localeCompare(b, 'de')),
    };
}
