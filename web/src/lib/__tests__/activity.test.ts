import { describe, expect, it, vi } from 'vitest';
import { activityDayLabel, groupActivitiesByDay } from '@/lib/activity/dates';
import {
    activityLinkLabel, formatAttachmentSize, isSafeActivityUrl, isSafeMediaUrl, primaryActivityLink, resolveActivityLink,
} from '@/lib/activity/links';
import { followActivityLink, openActivityTarget, type ActivityNavigationHandlers } from '@/lib/activity/navigate';
import { deriveLocalActivities, mergeActivities } from '@/lib/activity/localSources';
import { buildActivityQuery } from '@/lib/activity/client';
import type { Activity } from '@/lib/activity/types';

// Thursday, 3 December 2026
const NOW = new Date(2026, 11, 3, 10, 0, 0);

const act = (id: string, occurred: Date, extra: Partial<Activity> = {}): Activity => ({
    id, source: 'mail', type: 'mail.received', category: 'message', title: id,
    occurred_at: occurred.toISOString(), created_at: occurred.toISOString(), updated_at: occurred.toISOString(),
    importance: 'normal', read: false, archived: false, ...extra,
});

describe('activityDayLabel', () => {
    it('uses words for today and yesterday', () => {
        expect(activityDayLabel(new Date(2026, 11, 3, 8), NOW)).toEqual({ kind: 'word', text: 'heute' });
        expect(activityDayLabel(new Date(2026, 11, 2, 23), NOW)).toEqual({ kind: 'word', text: 'gestern' });
    });
    it('stacks day number over weekday for the last days and over the month for older ones', () => {
        expect(activityDayLabel(new Date(2026, 11, 1), NOW)).toEqual({ kind: 'stack', top: '1.', bottom: 'Di' });
        expect(activityDayLabel(new Date(2026, 10, 27), NOW)).toEqual({ kind: 'stack', top: '27.', bottom: 'Nov' });
    });
});

describe('groupActivitiesByDay', () => {
    it('groups newest-first entries by local day and skips broken timestamps', () => {
        const items = [
            act('a', new Date(2026, 11, 3, 9)), act('b', new Date(2026, 11, 3, 7)),
            act('c', new Date(2026, 11, 2, 17)), act('x', new Date(2026, 11, 1), { occurred_at: 'kaputt' }),
        ];
        const groups = groupActivitiesByDay(items);
        expect(groups.map((g) => g.items.map((i) => i.id))).toEqual([['a', 'b'], ['c']]);
    });
});

describe('link safety', () => {
    it('accepts only schemes that cannot run code', () => {
        expect(isSafeActivityUrl('https://mail.example/m/1')).toBe(true);
        expect(isSafeActivityUrl('mailto:a@b.c')).toBe(true);
        expect(isSafeActivityUrl('tel:+491234')).toBe(true);
        expect(isSafeActivityUrl('javascript:alert(1)')).toBe(false);
        expect(isSafeActivityUrl('JaVaScRiPt:alert(1)')).toBe(false);
        expect(isSafeActivityUrl('data:text/html,<b>x</b>')).toBe(false);
        expect(isSafeActivityUrl('/relative/path')).toBe(false);
        expect(isSafeActivityUrl(undefined)).toBe(false);
    });
    it('does not allow mailto for media', () => {
        expect(isSafeMediaUrl('mailto:a@b.c')).toBe(false);
        expect(isSafeMediaUrl('https://cdn.example/a.png')).toBe(true);
    });
    it('resolves targets and urls, and drops unusable links', () => {
        expect(resolveActivityLink({ target: { type: 'note', id: 'n1' } })).toEqual({ kind: 'internal', target: { type: 'note', id: 'n1' } });
        expect(resolveActivityLink({ url: ' https://a.example ' })).toEqual({ kind: 'external', url: 'https://a.example' });
        expect(resolveActivityLink({ url: 'javascript:x' })).toBeNull();
    });
    it('picks the link with rel "open" as primary, else the first usable', () => {
        expect(primaryActivityLink([{ rel: 'reply', url: 'https://r.example' }, { rel: 'open', url: 'https://o.example' }])?.url).toBe('https://o.example');
        expect(primaryActivityLink([{ url: 'javascript:x' }, { rel: 'source', url: 'https://s.example' }])?.url).toBe('https://s.example');
        expect(primaryActivityLink([])).toBeNull();
    });
    it('labels links', () => {
        expect(activityLinkLabel({ label: 'In Mail öffnen', url: 'https://x.example' })).toBe('In Mail öffnen');
        expect(activityLinkLabel({ rel: 'reply', url: 'https://x.example' })).toBe('Antworten');
        expect(activityLinkLabel({ target: { type: 'note', id: '1' } })).toBe('Notiz öffnen');
    });
    it('formats attachment sizes', () => {
        expect(formatAttachmentSize(512)).toBe('512 B');
        expect(formatAttachmentSize(2048)).toBe('2 KB');
        expect(formatAttachmentSize(3 * 1024 * 1024)).toBe('3,0 MB');
        expect(formatAttachmentSize(undefined)).toBe('');
    });
});

describe('navigation', () => {
    const handlers = (): ActivityNavigationHandlers => ({ openNote: vi.fn(), openEvent: vi.fn(), openView: vi.fn() });

    it('maps targets to the dashboard handlers', () => {
        const h = handlers();
        expect(openActivityTarget({ type: 'note', id: 'n1' }, h)).toBe(true);
        expect(openActivityTarget({ type: 'event', id: 'e1' }, h)).toBe(true);
        expect(openActivityTarget({ type: 'todo', id: 't1' }, h)).toBe(true);
        expect(openActivityTarget({ type: 'view', id: 'calendar' }, h)).toBe(true);
        expect(openActivityTarget({ type: 'plugin', id: 'mail' }, h)).toBe(true);
        expect(h.openNote).toHaveBeenCalledWith('n1');
        expect(h.openEvent).toHaveBeenCalledWith('e1');
        expect(h.openView).toHaveBeenNthCalledWith(1, 'todos');
        expect(h.openView).toHaveBeenNthCalledWith(2, 'calendar');
        expect(h.openView).toHaveBeenNthCalledWith(3, 'mail');
    });
    it('never follows ghost- targets, which would create a note', () => {
        const h = handlers();
        expect(openActivityTarget({ type: 'note', id: 'ghost-evil' }, h)).toBe(false);
        expect(openActivityTarget({ type: 'file', id: 'ghost-evil' }, h)).toBe(false);
        expect(h.openNote).not.toHaveBeenCalled();
    });
    it('ignores views this client does not know', () => {
        const h = handlers();
        expect(openActivityTarget({ type: 'view', id: 'finance' }, h)).toBe(false);
        expect(h.openView).not.toHaveBeenCalled();
    });
    it('opens external links without an opener and refuses unsafe ones', () => {
        const open = vi.spyOn(window, 'open').mockImplementation(() => null);
        expect(followActivityLink({ url: 'https://a.example/x' }, handlers())).toBe(true);
        expect(open).toHaveBeenCalledWith('https://a.example/x', '_blank', 'noopener,noreferrer');
        expect(followActivityLink({ url: 'javascript:alert(1)' }, handlers())).toBe(false);
        open.mockRestore();
    });
});

describe('local activities', () => {
    const day = 24 * 60 * 60 * 1000;
    const iso = (ms: number) => new Date(ms).toISOString();
    const now = NOW.getTime();
    const ymd = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

    it('shows new notes by creation time, never a note that was merely saved', () => {
        const items = deriveLocalActivities(
            [
                { id: 'n1', title: 'Lernplan', type: 'file', created_at: iso(now - 2 * 3600_000), updated_at: iso(now - 60_000) },
                { id: 'n2', title: 'Alt, nur geöffnet', type: 'file', created_at: iso(now - 40 * day), updated_at: iso(now - 60_000) },
                { id: 'n3', title: '.versteckt', type: 'file', created_at: iso(now - 3600_000) },
                { id: 'f1', title: 'Ordner', type: 'folder', created_at: iso(now - 3600_000) },
            ],
            [],
            [],
            now,
        );
        expect(items.map((i) => i.id)).toEqual(['local:note:created:n1']);
        expect(items[0]).toMatchObject({ type: 'note.created', title: 'Lernplan', summary: 'Erstellt', local: true, read: true });
        expect(items[0].links?.[0].target).toEqual({ type: 'note', id: 'n1' });
    });
    it('does not announce notes that a mail rule filed for a mail', () => {
        const items = deriveLocalActivities(
            [
                { id: 'm1', title: 'Klausurtermin', type: 'file', created_at: iso(now - 3600_000), mail: { message_id: 'x', account_id: 'a' } },
                { id: 'm2', title: 'Noch eine', type: 'file', created_at: iso(now - 3600_000), metadata: { mail: { message_id: 'y' } } },
                { id: 'n1', title: 'Eigene Notiz', type: 'file', created_at: iso(now - 3600_000) },
            ],
            [], [], now,
        );
        expect(items.map((i) => i.id)).toEqual(['local:note:created:n1']);
    });
    it('takes edits, shares and deletes from the action log and looks titles up', () => {
        const notes = [{ id: 'n1', title: 'Lernplan', type: 'file' }, { id: 'n2', title: 'Projekt', type: 'file' }];
        const items = deriveLocalActivities(
            notes, [],
            [
                { action: 'updated', ref: 'n1', at: now - 3600_000 },
                { action: 'shared', ref: 'n2', at: now - 2 * 3600_000 },
                { action: 'deleted', ref: 'gone', at: now - 3 * 3600_000 },
                { action: 'updated', ref: 'unbekannt', at: now - 3600_000 },
                { action: 'updated', ref: 'n1', at: now - 20 * day },
            ],
            now,
        );
        expect(items.map((i) => `${i.type}:${i.title}`)).toEqual(['note.updated:Lernplan', 'note.shared:Projekt', 'note.deleted:Notiz gelöscht']);
    });
    it('lists completed and overdue todos', () => {
        const items = deriveLocalActivities(
            [],
            [
                { id: 't1', title: 'Einkaufen', isCompleted: true, completedAt: iso(now - 3 * day) },
                { id: 't2', title: 'Bewerbung', isCompleted: false, dueDate: ymd(now - 2 * day) },
                { id: 't3', title: 'Heute fällig', isCompleted: false, dueDate: ymd(now) },
                { id: 't4', title: 'Sehr alt', isCompleted: false, dueDate: ymd(now - 40 * day) },
                { id: 't5', title: 'Ohne Datum', isCompleted: false },
            ],
            [],
            now,
        );
        expect(items.map((i) => `${i.type}:${i.title}`)).toEqual(['todo.overdue:Bewerbung', 'todo.completed:Einkaufen']);
    });
    it('merges server and local entries newest first', () => {
        const server = [act('s1', new Date(now - 3600_000))];
        const local = [act('local:note:n', new Date(now - 60_000), { local: true })];
        expect(mergeActivities(server, local).map((i) => i.id)).toEqual(['local:note:n', 's1']);
    });
});

describe('buildActivityQuery', () => {
    it('serialises filters the way the server expects them', () => {
        const qs = buildActivityQuery({ source: ['mail', 'calendar'], unread: true, has_attachments: false, q: ' klausur ', limit: 20 });
        const p = new URLSearchParams(qs);
        expect(p.get('source')).toBe('mail,calendar');
        expect(p.get('unread')).toBe('true');
        expect(p.get('has_attachments')).toBe('false');
        expect(p.get('q')).toBe('klausur');
        expect(p.get('limit')).toBe('20');
        expect(buildActivityQuery({})).toBe('');
    });
});
