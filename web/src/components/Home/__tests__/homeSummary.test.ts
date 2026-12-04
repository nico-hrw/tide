import { describe, expect, it } from 'vitest';
import {
    dailySentence, formatEventRange, greetingFor, summarizeEvents, summarizeTasks, type HomeEvent,
} from '../homeSummary';
import type { TaskItem } from '@/store/slices/types';

// Thursday, 3 December 2026, 10:00
const NOW = new Date(2026, 11, 3, 10, 0, 0);
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).toISOString();
const ev = (id: string, start: string, end: string, extra: Partial<HomeEvent> = {}): HomeEvent => ({ id, title: id, start, end, ...extra });

describe('summarizeEvents', () => {
    it('features the running appointment and names the one after it', () => {
        const s = summarizeEvents(
            [ev('lecture', at(3, 14), at(3, 15)), ev('talk', at(3, 9, 30), at(3, 10, 30)), ev('party', at(3, 19), at(3, 23))],
            NOW,
        );
        expect(s.featured?.event.id).toBe('talk');
        expect(s.ongoing).toBe(true);
        expect(s.following?.event.id).toBe('lecture');
        expect(s.todayCount).toBe(3);
    });
    it('falls back to the next upcoming appointment, also on a later day', () => {
        const s = summarizeEvents([ev('over', at(3, 8), at(3, 9)), ev('tomorrow', at(4, 9), at(4, 10))], NOW);
        expect(s.featured?.event.id).toBe('tomorrow');
        expect(s.ongoing).toBe(false);
        expect(s.following).toBeNull();
    });
    it('ignores todos shown in the calendar and all-day entries for the hero', () => {
        const s = summarizeEvents(
            [ev('todo', at(3, 11), at(3, 12), { is_task: true }), ev('holiday', at(3, 0), at(4, 0), { allDay: true })],
            NOW,
        );
        expect(s.featured).toBeNull();
        expect(s.todayCount).toBe(1);
    });
    it('survives broken data', () => {
        expect(summarizeEvents([ev('x', 'kaputt', 'auch'), ev('ok', at(3, 12), at(3, 11))], NOW).featured?.event.id).toBe('ok');
    });
});

describe('summarizeTasks', () => {
    const task = (id: string, extra: Partial<TaskItem>): TaskItem => ({ id, title: id, isCompleted: false, ...extra });
    it('counts today, done and overdue', () => {
        const s = summarizeTasks(
            [
                task('a', { dueDate: '2026-12-03', isCompleted: true }),
                task('b', { dueDate: '2026-12-03' }),
                task('c', { scheduledDate: '2026-12-03' }),
                task('d', { dueDate: '2026-12-01' }),
                task('e', { dueDate: '2026-11-20', isCompleted: true }),
                task('f', { dueDate: '2026-12-10' }),
                task('g', { dueDate: '2026-12-02', isArchived: true }),
                task('h', {}),
            ],
            ['main'],
            NOW,
        );
        expect(s).toEqual({ done: 1, total: 3, overdue: 1 });
    });
    it('only counts todos of the active workspaces', () => {
        const s = summarizeTasks([task('a', { dueDate: '2026-12-03', safe: 'Work' }), task('b', { dueDate: '2026-12-03' })], ['main'], NOW);
        expect(s.total).toBe(1);
    });
});

describe('texts', () => {
    it('greets by time of day', () => {
        expect(greetingFor(new Date(2026, 11, 3, 8))).toBe('Guten Morgen');
        expect(greetingFor(new Date(2026, 11, 3, 13))).toBe('Guten Tag');
        expect(greetingFor(new Date(2026, 11, 3, 20))).toBe('Guten Abend');
    });
    it('summarises the day in one sentence', () => {
        const events = { featured: null, ongoing: false, following: null, todayCount: 3 };
        expect(dailySentence(events, { done: 1, total: 3, overdue: 2 })).toBe('Du hast heute 3 Termine und 2 überfällige Aufgaben.');
        expect(dailySentence({ ...events, todayCount: 1 }, { done: 0, total: 1, overdue: 0 })).toBe('Du hast heute 1 Termin und 1 offene Aufgabe.');
        expect(dailySentence({ ...events, todayCount: 0 }, { done: 0, total: 0, overdue: 0 })).toMatch(/nichts an/);
    });
    it('formats the time range with a day prefix when it is not today', () => {
        const mk = (d: number) => ({ event: ev('x', at(d, 9, 30), at(d, 10, 30)), start: new Date(at(d, 9, 30)), end: new Date(at(d, 10, 30)) });
        expect(formatEventRange(mk(3), NOW)).toBe('09:30 – 10:30');
        expect(formatEventRange(mk(4), NOW)).toBe('Morgen, 09:30 – 10:30');
        expect(formatEventRange(mk(9), NOW)).toMatch(/^Mi\.?, 9\. Dez\.?, 09:30 – 10:30$/);
    });
});
