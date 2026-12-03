import { describe, it, expect } from 'vitest';
import { buildNotificationPlan } from './notificationPlanner';
import type { CalendarEvent } from './calendarUtils';
import type { TaskItem } from '@/store/slices/types';

function localIso(year: number, month: number, day: number, hour: number, minute: number): string {
    const d = new Date(year, month - 1, day, hour, minute, 0, 0);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
}

function makeEvent(
    id: string,
    title: string,
    start: string,
    end: string,
    extra: Partial<CalendarEvent> = {}
): CalendarEvent {
    return { id, title, start, end, ...extra };
}

function makeTask(
    id: string,
    title: string,
    extra: Partial<TaskItem> = {}
): TaskItem {
    return { id, title, isCompleted: false, ...extra };
}

describe('buildNotificationPlan', () => {
    const now = new Date(2026, 4, 10, 6, 0, 0, 0); // 2026-05-10 06:00

    it('creates upcoming reminder and replaces it when the event starts', () => {
        const events: CalendarEvent[] = [
            makeEvent('e1', 'Standup', localIso(2026, 5, 10, 10, 0), localIso(2026, 5, 10, 10, 30)),
        ];

        const plan = buildNotificationPlan(events, [], now);
        const soon = plan.find((p) => p.id === 'ev:e1:soon');
        const run = plan.find((p) => p.kind === 'run');

        expect(soon).toBeDefined();
        expect(soon?.channel).toBe('reminders');
        expect(soon?.at).toBe(new Date(2026, 4, 10, 9, 50, 0, 0).getTime());
        expect(soon?.expiresAt).toBe(new Date(2026, 4, 10, 10, 0, 0, 0).getTime());

        expect(run).toBeDefined();
        expect(run?.slot).toBe('active_run');
        expect(run?.replaces).toEqual(['ev:e1:soon']);
        expect(run?.at).toBe(new Date(2026, 4, 10, 10, 0, 0, 0).getTime());
        expect(run?.end).toBe(new Date(2026, 4, 10, 10, 30, 0, 0).getTime());
    });

    it('groups simultaneous upcoming events and splits running segments via sweep-line', () => {
        const events: CalendarEvent[] = [
            makeEvent('a', 'Design Review', localIso(2026, 5, 10, 10, 0), localIso(2026, 5, 10, 11, 0)),
            makeEvent('b', 'Sync', localIso(2026, 5, 10, 10, 0), localIso(2026, 5, 10, 10, 30)),
        ];

        const plan = buildNotificationPlan(events, [], now);
        const soonMulti = plan.find((p) => p.kind === 'soon');
        expect(soonMulti).toBeDefined();
        expect(soonMulti?.title).toContain('2 Termine');
        expect(soonMulti?.lines).toHaveLength(2);

        const runMulti = plan.find((p) => p.kind === 'run_multi');
        expect(runMulti).toBeDefined();
        expect(runMulti?.slot).toBe('active_run');
        expect(runMulti?.replaces).toEqual([soonMulti!.id]);
        expect(runMulti?.at).toBe(new Date(2026, 4, 10, 10, 0, 0, 0).getTime());
        expect(runMulti?.end).toBe(new Date(2026, 4, 10, 10, 30, 0, 0).getTime());
        expect(runMulti?.lines).toHaveLength(2);

        // From 10:30 to 11:00 only 'a' remains active
        const runSingle = plan.find(
            (p) => p.kind === 'run' && p.at === new Date(2026, 4, 10, 10, 30, 0, 0).getTime()
        );
        expect(runSingle).toBeDefined();
        expect(runSingle?.title).toBe('Design Review');
        expect(runSingle?.evStart).toBe(new Date(2026, 4, 10, 10, 0, 0, 0).getTime());
        expect(runSingle?.evEnd).toBe(new Date(2026, 4, 10, 11, 0, 0, 0).getTime());
    });

    it('adds nextUp hint for back-to-back events', () => {
        const events: CalendarEvent[] = [
            makeEvent('e1', 'Call 1', localIso(2026, 5, 10, 9, 0), localIso(2026, 5, 10, 9, 30)),
            makeEvent('e2', 'Call 2', localIso(2026, 5, 10, 9, 40), localIso(2026, 5, 10, 10, 0)),
        ];

        const plan = buildNotificationPlan(events, [], now);
        const firstRun = plan.find((p) => p.id.startsWith('run:e1:'));
        expect(firstRun?.nextUp).toBe('Danach um 09:40: Call 2');
    });

    it('creates morning briefing (shifted earlier for early events, with all-day and todo summary)', () => {
        const events: CalendarEvent[] = [
            makeEvent('ad', 'Konferenz', localIso(2026, 5, 10, 0, 0), localIso(2026, 5, 10, 23, 59), { allDay: true }),
            makeEvent('early', 'Früh-Sync', localIso(2026, 5, 10, 7, 15), localIso(2026, 5, 10, 7, 45)),
        ];
        const tasks: TaskItem[] = [makeTask('t1', 'Folien prüfen')];

        const plan = buildNotificationPlan(events, tasks, now);
        const morning = plan.find((p) => p.id === 'day:2026-05-10:morning');

        expect(morning).toBeDefined();
        expect(morning?.channel).toBe('digest');
        expect(morning?.at).toBe(new Date(2026, 4, 10, 6, 45, 0, 0).getTime());
        expect(morning?.lines?.some((l) => l.includes('Ganztägig: Konferenz'))).toBe(true);
        expect(morning?.lines?.some((l) => l.includes('07:15 Früh-Sync'))).toBe(true);
        expect(morning?.lines?.some((l) => l.includes('1 offenes Todo'))).toBe(true);
    });

    it('schedules free-slot todo nudges without overlapping events and sets expiresAt to gap end', () => {
        const events: CalendarEvent[] = [
            makeEvent('e1', 'Block 1', localIso(2026, 5, 10, 9, 0), localIso(2026, 5, 10, 10, 0)),
            makeEvent('e2', 'Block 2', localIso(2026, 5, 10, 12, 0), localIso(2026, 5, 10, 14, 0)),
        ];
        const tasks: TaskItem[] = [
            makeTask('t-low', 'Aufräumen', { priority: 'low' }),
            makeTask('t-high', 'Steuer abgeben', { priority: 'high' }),
        ];

        const plan = buildNotificationPlan(events, tasks, now);
        const nudgesToday = plan.filter(
            (p) => p.kind === 'todo_nudge' && p.id.startsWith('nudge:2026-05-10:')
        );

        expect(nudgesToday.length).toBeGreaterThanOrEqual(1);
        expect(nudgesToday.length).toBeLessThanOrEqual(2);

        // First gap is [10:15, 11:45], so nudge fires at 10:25 and expires at 11:45
        const first = nudgesToday[0];
        expect(first.at).toBe(new Date(2026, 4, 10, 10, 25, 0, 0).getTime());
        expect(first.expiresAt).toBe(new Date(2026, 4, 10, 11, 45, 0, 0).getTime());
        expect(first.title).toContain('Steuer abgeben');
    });

    it('emits wrap-up notification after long events (>= 90 min)', () => {
        const events: CalendarEvent[] = [
            makeEvent('long', 'Deep Work', localIso(2026, 5, 10, 14, 0), localIso(2026, 5, 10, 16, 0)),
        ];

        const plan = buildNotificationPlan(events, [], now);
        const wrap = plan.find((p) => p.id === 'ev:long:wrap');

        expect(wrap).toBeDefined();
        expect(wrap?.kind).toBe('wrap_up');
        expect(wrap?.channel).toBe('nudge');
        expect(wrap?.at).toBe(new Date(2026, 4, 10, 16, 0, 0, 0).getTime());
        expect(wrap?.body).toContain('Feierabend');
    });

    it('creates evening preview and timed high-priority todo reminders with replaces', () => {
        const events: CalendarEvent[] = [
            makeEvent('tmrw', 'Zahnarzt', localIso(2026, 5, 11, 8, 30), localIso(2026, 5, 11, 9, 0)),
        ];
        const tasks: TaskItem[] = [
            makeTask('td1', 'Vertrag unterschreiben', {
                priority: 'high',
                dueDate: localIso(2026, 5, 10, 15, 0),
            }),
        ];

        const plan = buildNotificationPlan(events, tasks, now);
        const evening = plan.find((p) => p.id === 'day:2026-05-10:evening');
        expect(evening).toBeDefined();
        expect(evening?.title).toBe("Morgen geht's um 08:30 los");

        const tdSoon = plan.find((p) => p.id === 'td:td1:soon');
        const tdDue = plan.find((p) => p.id === 'td:td1');
        expect(tdSoon).toBeDefined();
        expect(tdDue?.replaces).toEqual(['td:td1:soon']);
    });

    it('skips cancelled/completed events and completed/archived tasks', () => {
        const events: CalendarEvent[] = [
            makeEvent('c1', 'Abgesagt', localIso(2026, 5, 10, 11, 0), localIso(2026, 5, 10, 12, 0), {
                is_cancelled: true,
            }),
            makeEvent('c2', 'Erledigt', localIso(2026, 5, 10, 13, 0), localIso(2026, 5, 10, 14, 0), {
                is_completed: true,
            }),
        ];
        const tasks: TaskItem[] = [
            makeTask('t1', 'Done', { isCompleted: true, dueDate: localIso(2026, 5, 10, 15, 0) }),
            makeTask('t2', 'Archived', { isArchived: true, dueDate: localIso(2026, 5, 10, 16, 0) }),
        ];

        const plan = buildNotificationPlan(events, tasks, now);
        expect(plan.some((p) => p.id.includes('c1') || p.id.includes('c2'))).toBe(false);
        expect(plan.some((p) => p.id.includes('td:') || p.kind === 'todo_nudge')).toBe(false);
    });
});
