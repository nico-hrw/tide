import { useCallback, useEffect, useState } from 'react';
import {
    getMailFeed,
    listMailFilters,
    updateMailMessageFlags,
    type MailFeedItem,
    type MailFilter,
} from '@/lib/mailApi';

export interface UseMailFeedOptions {
    filterId?: string;
    unreadOnly?: boolean;
    limit?: number;
    pollIntervalMs?: number;
    enabled?: boolean;
}

/**
 * Reusable hook for the Activity Feed to display emails matching saved filters (`show_in_feed = true`).
 */
export function useMailFeed(options: UseMailFeedOptions = {}) {
    const {
        filterId,
        unreadOnly = false,
        limit = 30,
        pollIntervalMs = 60_000,
        enabled = true,
    } = options;

    const [items, setItems] = useState<MailFeedItem[]>([]);
    const [filters, setFilters] = useState<MailFilter[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const refresh = useCallback(async () => {
        if (!enabled) return;
        setLoading(true);
        setError(null);
        try {
            const [feedItems, allFilters] = await Promise.all([
                getMailFeed({ filterId, unreadOnly, limit }),
                listMailFilters(),
            ]);
            setItems(feedItems);
            setFilters(allFilters.filter((f) => f.show_in_feed));
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Mail-Feed konnte nicht geladen werden');
        } finally {
            setLoading(false);
        }
    }, [enabled, filterId, unreadOnly, limit]);

    useEffect(() => {
        void refresh();
    }, [refresh]);

    useEffect(() => {
        if (!enabled || pollIntervalMs <= 0) return;
        const timer = window.setInterval(() => {
            void refresh();
        }, pollIntervalMs);
        return () => window.clearInterval(timer);
    }, [enabled, pollIntervalMs, refresh]);

    const markRead = useCallback(async (messageId: string, isRead = true) => {
        await updateMailMessageFlags(messageId, { is_read: isRead });
        setItems((prev) =>
            prev
                .map((item) => (item.id === messageId ? { ...item, is_read: isRead } : item))
                .filter((item) => (!unreadOnly ? true : !item.is_read)),
        );
    }, [unreadOnly]);

    return { items, filters, loading, error, refresh, markRead };
}
