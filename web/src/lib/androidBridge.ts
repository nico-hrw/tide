/**
 * Brücke zur Android-App (window.TideAndroid, siehe android/README.md).
 * Die App ist nur eine Hülle: Alles, was sie anzeigt oder meldet, kommt von hier, weil die Daten
 * nur im Client entschlüsselt vorliegen.
 */
import { addDays, format, startOfDay } from 'date-fns';
import { getEventsForDate, type CalendarEvent } from '@/lib/calendarUtils';
import type { TaskItem } from '@/store/slices/types';

export interface PlanItem {
    id: string;
    title: string;
    body: string;
    /** Epoch ms: Zeitpunkt der Benachrichtigung bzw. Terminbeginn */
    at: number;
    /** Epoch ms: nur bei laufenden Terminen (Benachrichtigung mit Fortschrittsbalken) */
    end?: number;
}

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

/** Minuten vor Terminbeginn, zu denen erinnert wird. */
export const REMINDER_LEAD_MIN = 10;
const HORIZON_DAYS = 7;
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

function eventsInHorizon(events: CalendarEvent[], now: Date, days: number): CalendarEvent[] {
    const seen = new Map<string, CalendarEvent>();
    for (let d = 0; d < days; d++) {
        for (const e of getEventsForDate(addDays(startOfDay(now), d), events)) {
            if (!seen.has(e.id)) seen.set(e.id, e);
        }
    }
    return [...seen.values()];
}

/** Erinnerung kurz vor dem Termin plus laufende Anzeige (Fortschrittsbalken) von Beginn bis Ende. */
export function buildPlan(events: CalendarEvent[], tasks: TaskItem[], now: Date = new Date()): PlanItem[] {
    const plan: PlanItem[] = [];
    const nowMs = now.getTime();
    for (const e of eventsInHorizon(events, now, HORIZON_DAYS)) {
        if (e.allDay || e.is_cancelled || e.is_completed) continue;
        const start = new Date(e.start).getTime();
        const end = new Date(e.end).getTime();
        if (!Number.isFinite(start) || start < nowMs - 24 * 3600 * 1000) continue;
        const title = e.title || 'Termin';
        const lead = start - REMINDER_LEAD_MIN * 60_000;
        if (lead > nowMs) {
            plan.push({ id: `ev:${e.id}:soon`, title, body: `Beginnt um ${format(start, 'HH:mm')} (in ${REMINDER_LEAD_MIN} Min)`, at: lead });
        }
        if (Number.isFinite(end) && end > start && end > nowMs) {
            plan.push({ id: `ev:${e.id}:run`, title, body: `${format(start, 'HH:mm')} bis ${format(end, 'HH:mm')}`, at: start, end });
        }
    }
    for (const t of tasks) {
        if (t.isCompleted || t.isArchived || !t.dueDate || !t.dueDate.includes('T')) continue;
        const due = new Date(t.dueDate).getTime();
        if (Number.isFinite(due) && due > nowMs) {
            plan.push({ id: `td:${t.id}`, title: 'Todo fällig', body: t.title, at: due });
        }
    }
    return plan.sort((a, b) => a.at - b.at);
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
