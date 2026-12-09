import { addDays, format, isBefore, isSameDay, startOfDay } from 'date-fns';
import { de } from 'date-fns/locale';
import { parseDateSafe } from '@/components/Todo/types';
import { todoVisibleInSafes } from '@/lib/todoSafes';
import type { TaskItem } from '@/store/slices/types';

/** The few calendar fields the Home page needs. */
export interface HomeEvent {
    id: string;
    title: string;
    start: string;
    end: string;
    allDay?: boolean;
    isAllDay?: boolean;
    is_task?: boolean;
}

export interface UpcomingEvent {
    event: HomeEvent;
    start: Date;
    end: Date;
}

export interface EventSummary {
    /** The appointment that is running now, otherwise the next one. */
    featured: UpcomingEvent | null;
    ongoing: boolean;
    /** The appointment after the featured one. */
    following: UpcomingEvent | null;
    /** Appointments that start or run today (all-day ones included). */
    todayCount: number;
}

function toUpcoming(event: HomeEvent): UpcomingEvent | null {
    const start = new Date(event.start);
    if (Number.isNaN(start.getTime())) return null;
    const endRaw = new Date(event.end);
    const end = Number.isNaN(endRaw.getTime()) || endRaw < start ? start : endRaw;
    return { event, start, end };
}

const isAllDay = (e: HomeEvent) => Boolean(e.allDay || e.isAllDay);

export function summarizeEvents(events: readonly HomeEvent[], now: Date = new Date()): EventSummary {
    // Todos shown in the calendar are not appointments.
    const items = events.filter((e) => !e.is_task).map(toUpcoming).filter((x): x is UpcomingEvent => x !== null);
    const timed = items.filter((x) => !isAllDay(x.event)).sort((a, b) => a.start.getTime() - b.start.getTime());

    const todayCount = items.filter((x) => isSameDay(x.start, now) || (x.start <= now && x.end >= startOfDay(now) && x.end > now)).length;

    const running = timed.filter((x) => x.start <= now && x.end > now);
    const future = timed.filter((x) => x.start > now);
    const featured = running[0] ?? future[0] ?? null;
    const ongoing = featured !== null && running[0] === featured;
    const rest = timed.filter((x) => x !== featured && x.end > now && x.start >= (featured?.start ?? now));
    return { featured, ongoing, following: rest[0] ?? null, todayCount };
}

export interface TaskSummary {
    done: number;
    total: number;
    overdue: number;
}

const dateOf = (t: TaskItem) => parseDateSafe(t.dueDate) ?? parseDateSafe(t.scheduledDate);

/** Todos that belong to today (due or scheduled), how many are done, and how many open ones are overdue. */
export function summarizeTasks(tasks: readonly TaskItem[], activeSafes: readonly string[], now: Date = new Date()): TaskSummary {
    const today = startOfDay(now);
    let done = 0;
    let total = 0;
    let overdue = 0;
    for (const t of tasks) {
        if (t.isArchived || !todoVisibleInSafes(t, activeSafes)) continue;
        const date = dateOf(t);
        if (!date) continue;
        if (isSameDay(date, today)) {
            total++;
            if (t.isCompleted) done++;
        } else if (!t.isCompleted && isBefore(startOfDay(date), today)) {
            overdue++;
        }
    }
    return { done, total, overdue };
}

export interface ImportantTaskItem {
    id: string;
    title: string;
    due?: string;
    overdue: boolean;
}

/** Picks up to `limit` open tasks (overdue first, then due today) from active safes. */
export function selectImportantTasks(
    tasks: readonly TaskItem[],
    activeSafes: readonly string[],
    now: Date = new Date(),
    limit: number = 4,
): ImportantTaskItem[] {
    const today = startOfDay(now);
    const items: Array<ImportantTaskItem & { sortTime: number }> = [];

    for (const t of tasks) {
        if (t.isCompleted || t.isArchived || !todoVisibleInSafes(t, activeSafes)) continue;
        const date = parseDateSafe(t.dueDate);
        if (!date) continue;
        const day = startOfDay(date);
        const overdue = isBefore(day, today);
        const isToday = isSameDay(day, today);
        if (!overdue && !isToday) continue;
        items.push({
            id: t.id,
            title: t.title || 'Ohne Titel',
            due: overdue ? format(date, 'd. MMM', { locale: de }) : 'Heute',
            overdue,
            sortTime: date.getTime(),
        });
    }

    items.sort((a, b) => {
        if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
        return a.sortTime - b.sortTime;
    });

    return items.slice(0, limit).map(({ id, title, due, overdue }) => ({ id, title, due, overdue }));
}

export function greetingFor(now: Date = new Date()): string {
    const h = now.getHours();
    if (h < 5) return 'Gute Nacht';
    if (h < 11) return 'Guten Morgen';
    if (h < 18) return 'Guten Tag';
    return 'Guten Abend';
}

const GREETING_VARIANTS = {
    night: ['Gute Nacht', 'Schlaf gut', 'Noch wach'],
    morning: ['Guten Morgen', 'Schönen Morgen', 'Frisch in den Tag', 'Guten Start in den Tag'],
    day: ['Guten Tag', 'Schönen Tag', 'Hallo', 'Gut, dass du da bist'],
    evening: ['Guten Abend', 'Schönen Abend', 'Entspannten Abend', 'Hallo, schön dich zu sehen'],
} as const;

/** Time-of-day greeting with a few variants. One variant per day, so it does not change while the page is open. */
export function homeGreeting(now: Date = new Date()): string {
    const h = now.getHours();
    const slot = h < 5 ? 'night' : h < 11 ? 'morning' : h < 18 ? 'day' : 'evening';
    const list = GREETING_VARIANTS[slot];
    const dayIndex = Math.floor(now.getTime() / 86_400_000);
    return list[dayIndex % list.length];
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The sentence under the date, e.g. "Du hast heute 3 Termine und 2 überfällige Aufgaben." */
export function dailySentence(events: EventSummary, tasks: TaskSummary): string {
    const parts: string[] = [];
    if (events.todayCount > 0) parts.push(plural(events.todayCount, 'Termin', 'Termine'));
    if (tasks.overdue > 0) parts.push(plural(tasks.overdue, 'überfällige Aufgabe', 'überfällige Aufgaben'));
    else if (tasks.total > 0) parts.push(plural(tasks.total - tasks.done, 'offene Aufgabe', 'offene Aufgaben'));
    if (parts.length === 0) return 'Heute steht nichts an. Zeit für etwas Neues.';
    return `Du hast heute ${parts.join(' und ')}.`;
}

export function formatLongDate(now: Date = new Date()): string {
    return format(now, 'EEEE, d. MMMM', { locale: de });
}

/** "09:30 – 10:30", with a day prefix when the appointment is not today. */
export function formatEventRange(item: UpcomingEvent, now: Date = new Date()): string {
    const time = `${format(item.start, 'HH:mm')} – ${format(item.end, 'HH:mm')}`;
    if (isSameDay(item.start, now)) return time;
    if (isSameDay(item.start, addDays(now, 1))) return `Morgen, ${time}`;
    return `${format(item.start, 'EEE, d. MMM', { locale: de })}, ${time}`;
}
