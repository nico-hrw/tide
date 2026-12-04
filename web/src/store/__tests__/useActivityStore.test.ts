import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Activity } from '@/lib/activity/types';

const client = vi.hoisted(() => ({
    listActivities: vi.fn(),
    listActivitySources: vi.fn(),
    setActivityState: vi.fn(),
    markActivitiesRead: vi.fn(),
    deleteActivity: vi.fn(),
}));
vi.mock('@/lib/activity/client', () => client);

import { useActivityStore } from '../useActivityStore';

const act = (id: string, occurred: string, extra: Partial<Activity> = {}): Activity => ({
    id, source: 'mail', type: 'mail.received', category: 'message', title: id,
    occurred_at: occurred, created_at: occurred, updated_at: occurred,
    importance: 'normal', read: false, archived: false, ...extra,
});

const reset = () =>
    useActivityStore.setState({ items: [], sources: [], tab: 'all', query: '', nextCursor: null, unreadCount: 0, loading: false, loadingMore: false, error: null, loaded: false });

beforeEach(() => {
    vi.clearAllMocks();
    reset();
    client.listActivitySources.mockResolvedValue([]);
});

describe('useActivityStore', () => {
    it('loads the first page, sources and the unread count', async () => {
        client.listActivities.mockResolvedValue({ items: [act('a', '2026-12-03T08:00:00Z')], next_cursor: 'c1', unread_count: 4 });
        client.listActivitySources.mockResolvedValue([{ source: 'mail', count: 1, unread_count: 1, last_occurred_at: '2026-12-03T08:00:00Z' }]);
        await useActivityStore.getState().load();
        const s = useActivityStore.getState();
        expect(s.items.map((i) => i.id)).toEqual(['a']);
        expect(s.nextCursor).toBe('c1');
        expect(s.unreadCount).toBe(4);
        expect(s.sources).toHaveLength(1);
        expect(s.loaded).toBe(true);
    });

    it('keeps the error and stays usable when loading fails', async () => {
        client.listActivities.mockRejectedValue(new Error('offline'));
        await useActivityStore.getState().load();
        expect(useActivityStore.getState()).toMatchObject({ error: 'offline', loaded: true, loading: false });
    });

    it('appends the next page without duplicates', async () => {
        useActivityStore.setState({ items: [act('a', '2026-12-03T08:00:00Z')], nextCursor: 'c1' });
        client.listActivities.mockResolvedValue({ items: [act('a', '2026-12-03T08:00:00Z'), act('b', '2026-12-02T08:00:00Z')], next_cursor: null, unread_count: 2 });
        await useActivityStore.getState().loadMore();
        expect(client.listActivities).toHaveBeenCalledWith(expect.objectContaining({ before: 'c1' }));
        expect(useActivityStore.getState().items.map((i) => i.id)).toEqual(['a', 'b']);
        expect(useActivityStore.getState().nextCursor).toBeNull();
    });

    it('reloads from the server only when the source filter changes', async () => {
        client.listActivities.mockResolvedValue({ items: [], next_cursor: null, unread_count: 0 });
        await useActivityStore.getState().setTab('local:note');
        expect(client.listActivities).not.toHaveBeenCalled();
        await useActivityStore.getState().setTab('source:mail');
        expect(client.listActivities).toHaveBeenCalledWith(expect.objectContaining({ source: ['mail'] }));
    });

    it('searches on the server and starts over', async () => {
        client.listActivities.mockResolvedValue({ items: [], next_cursor: null, unread_count: 0 });
        await useActivityStore.getState().setQuery('  klausur ');
        expect(client.listActivities).toHaveBeenCalledWith(expect.objectContaining({ q: 'klausur' }));
        expect(useActivityStore.getState().query).toBe('klausur');
        client.listActivities.mockClear();
        await useActivityStore.getState().setQuery('klausur');
        expect(client.listActivities).not.toHaveBeenCalled();
    });

    it('marks read optimistically and rolls back when the server refuses', async () => {
        useActivityStore.setState({ items: [act('a', '2026-12-03T08:00:00Z')], unreadCount: 1 });
        client.setActivityState.mockRejectedValue(new Error('nope'));
        await useActivityStore.getState().markRead('a');
        expect(useActivityStore.getState().items[0].read).toBe(false);
        expect(useActivityStore.getState().unreadCount).toBe(1);

        client.setActivityState.mockResolvedValue({});
        await useActivityStore.getState().markRead('a');
        expect(useActivityStore.getState().items[0].read).toBe(true);
        expect(useActivityStore.getState().unreadCount).toBe(0);
    });

    it('never sends local entries to the server', async () => {
        useActivityStore.setState({ items: [act('local:note:1', '2026-12-03T08:00:00Z', { local: true })] });
        await useActivityStore.getState().markRead('local:note:1');
        await useActivityStore.getState().remove('local:note:1');
        expect(client.setActivityState).not.toHaveBeenCalled();
        expect(client.deleteActivity).not.toHaveBeenCalled();
    });

    it('applies realtime events: insert sorted, replace, drop archived and deleted', () => {
        vi.useFakeTimers();
        const { applyRealtime } = useActivityStore.getState();
        useActivityStore.setState({ items: [act('old', '2026-12-01T08:00:00Z')] });

        applyRealtime({ type: 'activity_created', activity: act('new', '2026-12-03T08:00:00Z') });
        expect(useActivityStore.getState().items.map((i) => i.id)).toEqual(['new', 'old']);

        applyRealtime({ type: 'activity_updated', activity: act('old', '2026-12-01T08:00:00Z', { title: 'geändert' }) });
        expect(useActivityStore.getState().items.find((i) => i.id === 'old')?.title).toBe('geändert');

        applyRealtime({ type: 'activity_updated', activity: act('old', '2026-12-01T08:00:00Z', { archived: true }) });
        expect(useActivityStore.getState().items.map((i) => i.id)).toEqual(['new']);

        applyRealtime({ type: 'activity_deleted', activity_id: 'new' });
        expect(useActivityStore.getState().items).toEqual([]);
        vi.useRealTimers();
    });

    it('ignores realtime entries of other sources while a source tab is open', () => {
        vi.useFakeTimers();
        useActivityStore.setState({ tab: 'source:mail', items: [] });
        useActivityStore.getState().applyRealtime({ type: 'activity_created', activity: act('c1', '2026-12-03T08:00:00Z', { source: 'calendar' }) });
        expect(useActivityStore.getState().items).toEqual([]);
        vi.useRealTimers();
    });
});
