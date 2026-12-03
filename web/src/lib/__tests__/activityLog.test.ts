import { beforeEach, describe, expect, it } from 'vitest';
import { readNoteLog, recordNoteAction } from '@/lib/activity/localLog';

const NOW = new Date(2026, 11, 3, 10, 0, 0).getTime();
const MIN = 60_000;

beforeEach(() => localStorage.clear());

describe('note action log', () => {
    it('merges edits of the same note within 30 minutes into one entry', () => {
        recordNoteAction('updated', 'n1', 'u1', NOW);
        recordNoteAction('updated', 'n1', 'u1', NOW + 10 * MIN);
        recordNoteAction('updated', 'n1', 'u1', NOW + 25 * MIN);
        const log = readNoteLog('u1', NOW + 25 * MIN);
        expect(log).toHaveLength(1);
        expect(log[0].at).toBe(NOW + 25 * MIN);
        recordNoteAction('updated', 'n1', 'u1', NOW + 90 * MIN);
        expect(readNoteLog('u1', NOW + 90 * MIN)).toHaveLength(2);
    });
    it('keeps different notes and actions apart', () => {
        recordNoteAction('updated', 'n1', 'u1', NOW);
        recordNoteAction('updated', 'n2', 'u1', NOW);
        recordNoteAction('shared', 'n1', 'u1', NOW);
        expect(readNoteLog('u1', NOW)).toHaveLength(3);
    });
    it('drops earlier entries of a note once it is deleted', () => {
        recordNoteAction('updated', 'n1', 'u1', NOW);
        recordNoteAction('shared', 'n1', 'u1', NOW + MIN);
        recordNoteAction('deleted', 'n1', 'u1', NOW + 2 * MIN);
        expect(readNoteLog('u1', NOW + 2 * MIN).map((e) => e.action)).toEqual(['deleted']);
    });
    it('stores only ids and times, never titles, per user, and forgets entries after 30 days', () => {
        recordNoteAction('updated', 'n1', 'u1', NOW);
        recordNoteAction('updated', 'n2', 'u2', NOW);
        expect(readNoteLog('u1', NOW).map((e) => e.ref)).toEqual(['n1']);
        const raw = localStorage.getItem('tide_activity_log_v1:u1') ?? '';
        expect(Object.keys(JSON.parse(raw)[0]).sort()).toEqual(['action', 'at', 'ref']);
        expect(readNoteLog('u1', NOW + 31 * 24 * 60 * MIN)).toEqual([]);
    });
    it('ignores a missing user and broken storage', () => {
        recordNoteAction('updated', 'n1', null, NOW);
        expect(localStorage.length).toBe(0);
        localStorage.setItem('tide_activity_log_v1:u1', '{kaputt');
        expect(readNoteLog('u1', NOW)).toEqual([]);
    });
});
