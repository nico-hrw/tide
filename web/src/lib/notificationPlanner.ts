/**
 * Intelligenter Benachrichtigungs-Planer für die Android-App.
 * Erzeugt aus entschlüsselten Terminen und Todos einen dynamischen 7-Tage-Plan
 * (Vorab-Erinnerungen, laufende/parallele Termine, Morgen-/Abend-Briefing,
 * Todo-Impulse in freien Lücken, Abschluss-Hinweise nach langen Terminen).
 */
import { addDays, format, startOfDay } from 'date-fns';
import { getEventsForDate, type CalendarEvent } from '@/lib/calendarUtils';
import type { TaskItem } from '@/store/slices/types';

export const REMINDER_LEAD_MIN = 10;
const HORIZON_DAYS = 7;
const MIN_TO_MS = 60_000;
const SOON_GROUP_WINDOW_MS = 5 * MIN_TO_MS;
const NEXT_UP_WINDOW_MS = 15 * MIN_TO_MS;
const LONG_EVENT_MIN = 90;
const NUDGE_BUFFER_MS = 15 * MIN_TO_MS;
const NUDGE_MIN_GAP_MS = 45 * MIN_TO_MS;
const NUDGE_MIN_SPACING_MS = 3 * 60 * MIN_TO_MS;

export type NotificationChannel = 'reminders' | 'running' | 'digest' | 'nudge';

export type NotificationKind =
    | 'soon'
    | 'run'
    | 'run_multi'
    | 'morning'
    | 'evening'
    | 'todo_nudge'
    | 'todo_due'
    | 'wrap_up';

export interface PlanItem {
    id: string;
    title: string;
    body: string;
    /** Epoch ms: Zeitpunkt der Benachrichtigung bzw. Segmentbeginn */
    at: number;
    /** Epoch ms: Ende eines laufenden Segments (Fortschrittsbalken) */
    end?: number;
    channel?: NotificationChannel;
    kind?: NotificationKind;
    /** Slot-ID für nahtlose In-Place-Updates ohne Flackern */
    slot?: string;
    /** IDs von Benachrichtigungen, die beim Auslösen gelöscht werden sollen */
    replaces?: string[];
    /** Epoch ms: automatisches Ausblenden (Android setTimeoutAfter) */
    expiresAt?: number;
    /** Tatsächlicher Terminbeginn (für korrekten Fortschritt bei Segment-Splits) */
    evStart?: number;
    /** Tatsächliches Terminende */
    evEnd?: number;
    /** Mehrzeilige Details (z.B. parallele Termine, Tagesübersicht) */
    lines?: string[];
    /** Hinweis auf direkt folgenden Termin */
    nextUp?: string;
}

interface TimedEvent {
    id: string;
    title: string;
    start: number;
    end: number;
}

interface DaySummary {
    dayStart: Date;
    dayKey: string;
    timed: TimedEvent[];
    allDay: string[];
}

function setDayTime(dayStart: Date, hour: number, minute: number): number {
    const d = new Date(dayStart);
    d.setHours(hour, minute, 0, 0);
    return d.getTime();
}

function formatDurationLabel(minutes: number): string {
    const rounded = Math.max(1, Math.round(minutes));
    if (rounded < 60) return `${rounded} Min`;
    const hrs = Math.floor(rounded / 60);
    const rem = rounded % 60;
    return rem === 0 ? `${hrs} Std` : `${hrs} Std ${rem} Min`;
}

function formatEventPair(titles: string[]): string {
    if (titles.length <= 1) return titles[0] ?? '';
    if (titles.length === 2) return `${titles[0]} & ${titles[1]}`;
    return `${titles[0]}, ${titles[1]} +${titles.length - 2}`;
}

function collectHorizon(events: CalendarEvent[], now: Date): {
    timedEvents: TimedEvent[];
    days: DaySummary[];
} {
    const nowMs = now.getTime();
    const timedMap = new Map<string, TimedEvent>();
    const days: DaySummary[] = [];
    const baseDay = startOfDay(now);

    for (let d = 0; d < HORIZON_DAYS; d++) {
        const dayStart = addDays(baseDay, d);
        const dayKey = format(dayStart, 'yyyy-MM-dd');
        const dayEvents = getEventsForDate(dayStart, events).filter(
            (e) => !e.is_cancelled && !e.is_completed
        );

        const timed: TimedEvent[] = [];
        const allDay: string[] = [];

        for (const e of dayEvents) {
            const title = e.title || 'Termin';
            if (e.allDay) {
                if (!allDay.includes(title)) allDay.push(title);
                continue;
            }
            const start = new Date(e.start).getTime();
            const end = new Date(e.end).getTime();
            if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
            const item: TimedEvent = { id: e.id, title, start, end };
            timed.push(item);
            if (start >= nowMs - 24 * 3600 * 1000 && !timedMap.has(e.id)) {
                timedMap.set(e.id, item);
            }
        }

        timed.sort((a, b) => a.start - b.start || a.end - b.end);
        days.push({ dayStart, dayKey, timed, allDay });
    }

    const timedEvents = [...timedMap.values()].sort(
        (a, b) => a.start - b.start || a.end - b.end
    );
    return { timedEvents, days };
}

function addUpcomingReminders(
    plan: PlanItem[],
    timedEvents: TimedEvent[],
    nowMs: number
): Map<string, string> {
    const soonIdByEventId = new Map<string, string>();
    const futureStarts = timedEvents.filter((e) => e.start - REMINDER_LEAD_MIN * MIN_TO_MS > nowMs);

    const groups: TimedEvent[][] = [];
    for (const ev of futureStarts) {
        const lastGroup = groups[groups.length - 1];
        if (lastGroup && ev.start - lastGroup[0].start <= SOON_GROUP_WINDOW_MS) {
            lastGroup.push(ev);
        } else {
            groups.push([ev]);
        }
    }

    for (const group of groups) {
        const earliestStart = group[0].start;
        const at = earliestStart - REMINDER_LEAD_MIN * MIN_TO_MS;

        if (group.length === 1) {
            const ev = group[0];
            const id = `ev:${ev.id}:soon`;
            soonIdByEventId.set(ev.id, id);
            plan.push({
                id,
                title: ev.title,
                body: `Beginnt um ${format(ev.start, 'HH:mm')} (in ${REMINDER_LEAD_MIN} Min)`,
                at,
                channel: 'reminders',
                kind: 'soon',
                expiresAt: ev.start,
            });
        } else {
            const id = `ev:multi:${earliestStart}:soon`;
            for (const ev of group) {
                soonIdByEventId.set(ev.id, id);
            }
            plan.push({
                id,
                title: `${group.length} Termine ab ${format(earliestStart, 'HH:mm')}`,
                body: formatEventPair(group.map((e) => e.title)),
                lines: group.map(
                    (e) => `• ${e.title} (${format(e.start, 'HH:mm')}–${format(e.end, 'HH:mm')})`
                ),
                at,
                channel: 'reminders',
                kind: 'soon',
                expiresAt: earliestStart,
            });
        }
    }

    return soonIdByEventId;
}

function addRunningSegments(
    plan: PlanItem[],
    timedEvents: TimedEvent[],
    soonIdByEventId: Map<string, string>,
    nowMs: number
): void {
    const activeCandidates = timedEvents.filter((e) => e.end > nowMs);
    if (activeCandidates.length === 0) return;

    const pointSet = new Set<number>();
    for (const ev of activeCandidates) {
        pointSet.add(ev.start);
        pointSet.add(ev.end);
    }
    const points = [...pointSet].sort((a, b) => a - b);

    for (let i = 0; i < points.length - 1; i++) {
        const segStart = points[i];
        const segEnd = points[i + 1];
        if (segEnd <= nowMs || segEnd <= segStart) continue;

        const active = activeCandidates.filter((e) => e.start <= segStart && e.end >= segEnd);
        if (active.length === 0) continue;

        const replacesSet = new Set<string>();
        for (const ev of active) {
            if (ev.start === segStart) {
                const soonId = soonIdByEventId.get(ev.id);
                if (soonId) replacesSet.add(soonId);
            }
        }
        const replaces = replacesSet.size > 0 ? [...replacesSet] : undefined;

        const activeIds = new Set(active.map((e) => e.id));
        const nextEvent = activeCandidates.find(
            (e) => !activeIds.has(e.id) && e.start >= segEnd && e.start <= segEnd + NEXT_UP_WINDOW_MS
        );
        const nextUp = nextEvent
            ? `Danach um ${format(nextEvent.start, 'HH:mm')}: ${nextEvent.title}`
            : undefined;

        if (active.length === 1) {
            const ev = active[0];
            plan.push({
                id: `run:${ev.id}:${segStart}`,
                title: ev.title,
                body: `${format(ev.start, 'HH:mm')} bis ${format(ev.end, 'HH:mm')}`,
                at: segStart,
                end: segEnd,
                channel: 'running',
                kind: 'run',
                slot: 'active_run',
                evStart: ev.start,
                evEnd: ev.end,
                replaces,
                nextUp,
            });
        } else {
            const evStart = Math.min(...active.map((e) => e.start));
            const evEnd = Math.max(...active.map((e) => e.end));
            plan.push({
                id: `run:multi:${segStart}`,
                title: `${active.length} parallele Termine`,
                body: formatEventPair(active.map((e) => e.title)),
                lines: active.map((e) => `• ${e.title} (bis ${format(e.end, 'HH:mm')})`),
                at: segStart,
                end: segEnd,
                channel: 'running',
                kind: 'run_multi',
                slot: 'active_run',
                evStart,
                evEnd,
                replaces,
                nextUp,
            });
        }
    }
}

function addWrapUpNotifications(
    plan: PlanItem[],
    days: DaySummary[],
    timedEvents: TimedEvent[],
    nowMs: number
): void {
    const emitted = new Set<string>();
    for (const day of days) {
        const lastTimed = day.timed[day.timed.length - 1];
        for (const ev of day.timed) {
            if (emitted.has(ev.id) || ev.end <= nowMs) continue;
            const durationMin = (ev.end - ev.start) / MIN_TO_MS;
            if (durationMin < LONG_EVENT_MIN) continue;

            const hasOverlapOrImmediateNext = timedEvents.some(
                (other) =>
                    other.id !== ev.id &&
                    ((other.start < ev.end && other.end > ev.end) ||
                        (other.start >= ev.end && other.start <= ev.end + NEXT_UP_WINDOW_MS))
            );
            if (hasOverlapOrImmediateNext) continue;

            emitted.add(ev.id);
            const isLastOfDay = lastTimed?.id === ev.id;
            plan.push({
                id: `ev:${ev.id}:wrap`,
                title: `Geschafft: ${ev.title}`,
                body: isLastOfDay
                    ? 'Letzter Termin heute abgehakt – schönen Feierabend!'
                    : `${formatDurationLabel(durationMin)} durchgehalten – gönn dir eine kurze Pause.`,
                at: ev.end,
                channel: 'nudge',
                kind: 'wrap_up',
                expiresAt: ev.end + 25 * MIN_TO_MS,
            });
        }
    }
}

function addMorningBriefings(
    plan: PlanItem[],
    days: DaySummary[],
    openTodoCount: number,
    nowMs: number
): void {
    for (const day of days) {
        const defaultAt = setDayTime(day.dayStart, 7, 30);
        const earliest = day.timed[0];
        const eightAm = setDayTime(day.dayStart, 8, 0);
        const minMorning = setDayTime(day.dayStart, 6, 30);
        const at =
            earliest && earliest.start < eightAm
                ? Math.max(minMorning, earliest.start - 30 * MIN_TO_MS)
                : defaultAt;
        if (at <= nowMs) continue;

        const count = day.timed.length;
        let title: string;
        if (count >= 4) {
            title = `Guten Morgen! Voller Tag (${count} Termine)`;
        } else if (count >= 1) {
            title = 'Guten Morgen! Dein Tag im Überblick';
        } else {
            title = 'Guten Morgen! Freier Kalender';
        }

        const lines: string[] = [];
        if (day.allDay.length > 0) {
            lines.push(`Ganztägig: ${day.allDay.slice(0, 2).join(', ')}`);
        }
        for (const ev of day.timed.slice(0, 3)) {
            lines.push(`${format(ev.start, 'HH:mm')} ${ev.title}`);
        }
        if (count > 3) {
            lines.push(`… und ${count - 3} weitere Termine`);
        }
        lines.push(
            openTodoCount > 0
                ? `${openTodoCount} offene${openTodoCount === 1 ? 's' : ''} Todo${openTodoCount === 1 ? '' : 's'}`
                : 'Alles erledigt'
        );

        let body: string;
        if (count > 0 && earliest) {
            body = `${count} Termin${count === 1 ? '' : 'e'} · Start um ${format(earliest.start, 'HH:mm')} (${earliest.title})`;
        } else if (openTodoCount > 0) {
            body = `Keine Termine – Zeit für ${openTodoCount} offene${openTodoCount === 1 ? 's' : ''} Todo${openTodoCount === 1 ? '' : 's'}`;
        } else {
            body = 'Keine Termine und keine offenen Todos – genieß den Tag!';
        }

        plan.push({
            id: `day:${day.dayKey}:morning`,
            title,
            body,
            lines,
            at,
            channel: 'digest',
            kind: 'morning',
            expiresAt: setDayTime(day.dayStart, 20, 0),
        });
    }
}

function prioritizeTodos(tasks: TaskItem[], nowMs: number): TaskItem[] {
    const open = tasks.filter((t) => !t.isCompleted && !t.isArchived);
    const todayEnd = addDays(startOfDay(new Date(nowMs)), 1).getTime();

    const score = (t: TaskItem): number => {
        const due = t.dueDate ? new Date(t.dueDate).getTime() : NaN;
        if (Number.isFinite(due) && due < nowMs) return 0; // overdue
        if (t.priority === 'high') return 1;
        if (Number.isFinite(due) && due < todayEnd) return 2; // due today
        if (t.priority === 'medium') return 3;
        if (t.priority === 'low') return 4;
        return 5;
    };

    return [...open].sort((a, b) => score(a) - score(b));
}

function computeFreeGaps(day: DaySummary): Array<{ start: number; end: number }> {
    const winStart = setDayTime(day.dayStart, 9, 0);
    const winEnd = setDayTime(day.dayStart, 19, 30);

    const busy = day.timed
        .map((e) => ({
            start: Math.max(winStart, e.start - NUDGE_BUFFER_MS),
            end: Math.min(winEnd, e.end + NUDGE_BUFFER_MS),
        }))
        .filter((b) => b.end > b.start)
        .sort((a, b) => a.start - b.start);

    const merged: Array<{ start: number; end: number }> = [];
    for (const b of busy) {
        const last = merged[merged.length - 1];
        if (last && b.start <= last.end) {
            last.end = Math.max(last.end, b.end);
        } else {
            merged.push({ ...b });
        }
    }

    const gaps: Array<{ start: number; end: number }> = [];
    let cursor = winStart;
    for (const b of merged) {
        if (b.start - cursor >= NUDGE_MIN_GAP_MS) {
            gaps.push({ start: cursor, end: b.start });
        }
        cursor = Math.max(cursor, b.end);
    }
    if (winEnd - cursor >= NUDGE_MIN_GAP_MS) {
        gaps.push({ start: cursor, end: winEnd });
    }
    return gaps;
}

function addTodoNudges(
    plan: PlanItem[],
    days: DaySummary[],
    prioritizedTodos: TaskItem[],
    nowMs: number
): void {
    if (prioritizedTodos.length === 0) return;

    let todoIdx = 0;
    for (const day of days) {
        const gaps = computeFreeGaps(day);
        let pickedCount = 0;
        let lastNudgeAt = -Infinity;

        for (const gap of gaps) {
            if (pickedCount >= 2) break;
            const at = gap.start + 10 * MIN_TO_MS;
            if (at <= nowMs || at >= gap.end) continue;
            if (at - lastNudgeAt < NUDGE_MIN_SPACING_MS) continue;

            const todo = prioritizedTodos[todoIdx % prioritizedTodos.length];
            todoIdx++;
            pickedCount++;
            lastNudgeAt = at;

            const gapMin = Math.round((gap.end - at) / MIN_TO_MS);
            const dueMs = todo.dueDate ? new Date(todo.dueDate).getTime() : NaN;
            const isOverdue = Number.isFinite(dueMs) && dueMs < at;

            let title: string;
            let body: string;
            if (isOverdue || todo.priority === 'high') {
                title = `Wichtiges Todo: ${todo.title}`;
                body = `Gerade frei (${formatDurationLabel(gapMin)}) – ideal zum Abhaken.`;
            } else if (gapMin < 75) {
                title = `Kurze Lücke (${formatDurationLabel(gapMin)})`;
                body = `Perfekt für zwischendurch: ${todo.title}`;
            } else {
                title = 'Freie Zeit für ein Todo';
                body = `Nächster Block frei – wie wäre es mit „${todo.title}“?`;
            }

            plan.push({
                id: `nudge:${day.dayKey}:${pickedCount}`,
                title,
                body,
                at,
                channel: 'nudge',
                kind: 'todo_nudge',
                expiresAt: gap.end,
            });
        }
    }
}

function addEveningPreviews(plan: PlanItem[], days: DaySummary[], nowMs: number): void {
    for (let d = 0; d < days.length - 1; d++) {
        const today = days[d];
        const tomorrow = days[d + 1];
        const at = setDayTime(today.dayStart, 20, 0);
        if (at <= nowMs) continue;

        const todayHadEvents = today.timed.length > 0 || today.allDay.length > 0;
        const tomorrowHasEvents = tomorrow.timed.length > 0 || tomorrow.allDay.length > 0;
        if (!todayHadEvents && !tomorrowHasEvents) continue;

        const firstTomorrow = tomorrow.timed[0];
        let title: string;
        let body: string;
        if (firstTomorrow) {
            title = `Morgen geht's um ${format(firstTomorrow.start, 'HH:mm')} los`;
            body = `${tomorrow.timed.length} Termin${tomorrow.timed.length === 1 ? '' : 'e'} morgen – zuerst: ${firstTomorrow.title}`;
        } else if (tomorrow.allDay.length > 0) {
            title = 'Morgen ganztägig';
            body = tomorrow.allDay.slice(0, 2).join(', ');
        } else {
            title = 'Morgen keine Termine';
            body = 'Freier Tag voraus – schönen Abend!';
        }

        plan.push({
            id: `day:${today.dayKey}:evening`,
            title,
            body,
            at,
            channel: 'digest',
            kind: 'evening',
            expiresAt: setDayTime(today.dayStart, 23, 0),
        });
    }
}

function addTimedDueTodos(plan: PlanItem[], tasks: TaskItem[], nowMs: number): void {
    for (const t of tasks) {
        if (t.isCompleted || t.isArchived || !t.dueDate || !t.dueDate.includes('T')) continue;
        const due = new Date(t.dueDate).getTime();
        if (!Number.isFinite(due) || due <= nowMs) continue;

        const soonId = `td:${t.id}:soon`;
        const soonAt = due - 30 * MIN_TO_MS;
        let replaces: string[] | undefined;

        if (t.priority === 'high' && soonAt > nowMs) {
            plan.push({
                id: soonId,
                title: 'Wichtiges Todo in 30 Min',
                body: t.title,
                at: soonAt,
                channel: 'reminders',
                kind: 'todo_due',
                expiresAt: due,
            });
            replaces = [soonId];
        }

        plan.push({
            id: `td:${t.id}`,
            title: 'Todo fällig',
            body: t.title,
            at: due,
            channel: 'reminders',
            kind: 'todo_due',
            replaces,
        });
    }
}

/** Erzeugt den vollständigen, nach Zeitpunkt sortierten Benachrichtigungsplan. */
export function buildNotificationPlan(
    events: CalendarEvent[],
    tasks: TaskItem[],
    now: Date = new Date()
): PlanItem[] {
    const plan: PlanItem[] = [];
    const nowMs = now.getTime();
    const { timedEvents, days } = collectHorizon(events, now);
    const prioritizedTodos = prioritizeTodos(tasks, nowMs);

    const soonIdByEventId = addUpcomingReminders(plan, timedEvents, nowMs);
    addRunningSegments(plan, timedEvents, soonIdByEventId, nowMs);
    addWrapUpNotifications(plan, days, timedEvents, nowMs);
    addMorningBriefings(plan, days, prioritizedTodos.length, nowMs);
    addTodoNudges(plan, days, prioritizedTodos, nowMs);
    addEveningPreviews(plan, days, nowMs);
    addTimedDueTodos(plan, tasks, nowMs);

    return plan.sort((a, b) => a.at - b.at);
}
