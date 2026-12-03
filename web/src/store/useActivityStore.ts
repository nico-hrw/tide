import { create } from 'zustand';
import {
    deleteActivity,
    listActivities,
    listActivitySources,
    markActivitiesRead,
    setActivityState,
} from '@/lib/activity/client';
import type { Activity, ActivitySourceSummary } from '@/lib/activity/types';

/** Filter tab of the feed: everything, one plugin (`source:mail`) or a kind of local entry (`local:note`). */
export type ActivityTab = 'all' | `source:${string}` | `local:${string}`;

const PAGE_SIZE = 40;

interface ActivityState {
    items: Activity[];
    sources: ActivitySourceSummary[];
    tab: ActivityTab;
    /** Free-text search over title, summary, body and sender (server side) and the local entries. */
    query: string;
    nextCursor: string | null;
    unreadCount: number;
    loading: boolean;
    loadingMore: boolean;
    error: string | null;
    loaded: boolean;
    load: () => Promise<void>;
    loadMore: () => Promise<void>;
    setTab: (tab: ActivityTab) => Promise<void>;
    setQuery: (query: string) => Promise<void>;
    markRead: (id: string, read?: boolean) => Promise<void>;
    markAllRead: () => Promise<void>;
    archive: (id: string) => Promise<void>;
    remove: (id: string) => Promise<void>;
    /** Applies an SSE event (activity_created / activity_updated / activity_deleted). */
    applyRealtime: (event: { type: string; activity?: Activity; activity_id?: string; bulk?: boolean }) => void;
}

function sourceOfTab(tab: ActivityTab): string | undefined {
    return tab.startsWith('source:') ? tab.slice('source:'.length) : undefined;
}

function byNewest(a: Activity, b: Activity): number {
    const diff = b.occurred_at.localeCompare(a.occurred_at);
    return diff !== 0 ? diff : b.id.localeCompare(a.id);
}

let metaTimer: ReturnType<typeof setTimeout> | null = null;
let loadSeq = 0;

export const useActivityStore = create<ActivityState>((set, get) => {
    async function fetchPage(tab: ActivityTab, before?: string) {
        const source = sourceOfTab(tab);
        return listActivities({ source: source ? [source] : undefined, q: get().query || undefined, before, limit: PAGE_SIZE });
    }

    return {
        items: [],
        sources: [],
        tab: 'all',
        query: '',
        nextCursor: null,
        unreadCount: 0,
        loading: false,
        loadingMore: false,
        error: null,
        loaded: false,

        load: async () => {
            const seq = ++loadSeq;
            set({ loading: true, error: null });
            try {
                const tab = get().tab;
                const [page, sources] = await Promise.all([fetchPage(tab), listActivitySources()]);
                if (seq !== loadSeq) return;
                set({ items: page.items, nextCursor: page.next_cursor, unreadCount: page.unread_count, sources, loading: false, loaded: true });
            } catch (e) {
                if (seq !== loadSeq) return;
                set({ loading: false, loaded: true, error: e instanceof Error ? e.message : 'Aktivitäten konnten nicht geladen werden' });
            }
        },

        loadMore: async () => {
            const { nextCursor, loadingMore, tab } = get();
            if (!nextCursor || loadingMore) return;
            set({ loadingMore: true });
            try {
                const page = await fetchPage(tab, nextCursor);
                set((s) => {
                    const known = new Set(s.items.map((i) => i.id));
                    return { items: [...s.items, ...page.items.filter((i) => !known.has(i.id))], nextCursor: page.next_cursor, loadingMore: false };
                });
            } catch (e) {
                set({ loadingMore: false, error: e instanceof Error ? e.message : 'Weitere Aktivitäten konnten nicht geladen werden' });
            }
        },

        setTab: async (tab) => {
            if (get().tab === tab) return;
            const changesQuery = sourceOfTab(tab) !== sourceOfTab(get().tab);
            set({ tab, ...(changesQuery ? { items: [], nextCursor: null } : {}) });
            if (changesQuery) await get().load();
        },

        setQuery: async (query) => {
            const q = query.trim();
            if (get().query === q) return;
            set({ query: q });
            await get().load();
        },

        markRead: async (id, read = true) => {
            const prev = get().items.find((i) => i.id === id);
            if (!prev || prev.local || prev.read === read) return;
            set((s) => ({
                items: s.items.map((i) => (i.id === id ? { ...i, read } : i)),
                unreadCount: Math.max(0, s.unreadCount + (read ? -1 : 1)),
            }));
            try {
                await setActivityState(id, { read });
            } catch {
                set((s) => ({
                    items: s.items.map((i) => (i.id === id ? { ...i, read: prev.read } : i)),
                    unreadCount: Math.max(0, s.unreadCount + (read ? 1 : -1)),
                }));
            }
        },

        markAllRead: async () => {
            const source = sourceOfTab(get().tab);
            try {
                await markActivitiesRead(source ? { source } : {});
                set((s) => ({
                    items: s.items.map((i) => (i.local || (source && i.source !== source) ? i : { ...i, read: true })),
                    unreadCount: source ? s.unreadCount - s.items.filter((i) => !i.read && !i.local && i.source === source).length : 0,
                }));
                void get().load();
            } catch (e) {
                set({ error: e instanceof Error ? e.message : 'Konnte nicht als gelesen markiert werden' });
            }
        },

        archive: async (id) => {
            const prev = get().items.find((i) => i.id === id);
            if (!prev || prev.local) return;
            set((s) => ({ items: s.items.filter((i) => i.id !== id), unreadCount: Math.max(0, s.unreadCount - (prev.read ? 0 : 1)) }));
            try {
                await setActivityState(id, { archived: true });
            } catch {
                set((s) => ({ items: [...s.items, prev].sort(byNewest), unreadCount: s.unreadCount + (prev.read ? 0 : 1) }));
            }
        },

        remove: async (id) => {
            const prev = get().items.find((i) => i.id === id);
            if (!prev || prev.local) return;
            set((s) => ({ items: s.items.filter((i) => i.id !== id), unreadCount: Math.max(0, s.unreadCount - (prev.read ? 0 : 1)) }));
            try {
                await deleteActivity(id);
            } catch {
                set((s) => ({ items: [...s.items, prev].sort(byNewest), unreadCount: s.unreadCount + (prev.read ? 0 : 1) }));
            }
        },

        applyRealtime: (event) => {
            const refreshMeta = () => {
                if (metaTimer) clearTimeout(metaTimer);
                metaTimer = setTimeout(() => { void get().load(); }, 300);
            };
            if (event.bulk) return refreshMeta();
            if (event.type === 'activity_deleted' && event.activity_id) {
                set((s) => ({ items: s.items.filter((i) => i.id !== event.activity_id) }));
                return refreshMeta();
            }
            const a = event.activity;
            if (!a || (event.type !== 'activity_created' && event.type !== 'activity_updated')) return;
            const source = sourceOfTab(get().tab);
            if (a.archived || (source && a.source !== source)) {
                set((s) => ({ items: s.items.filter((i) => i.id !== a.id) }));
            } else {
                set((s) => ({ items: [...s.items.filter((i) => i.id !== a.id), a].sort(byNewest) }));
            }
            refreshMeta();
        },
    };
});
