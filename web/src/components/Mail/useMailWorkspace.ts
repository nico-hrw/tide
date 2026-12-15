'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    applyMailRule,
    createRemoteFolder,
    deleteMailMessage,
    getMailMessage,
    listMailAccounts,
    listMailFilters,
    listMailMessages,
    listMailRules,
    listRemoteFolders,
    moveMailMessage,
    syncAllMailAccounts,
    syncMailAccount,
    updateMailMessageFlags,
    updateMailRule,
    type MailAccount,
    type MailFilter,
    type MailFolderInfo,
    type MailMessageDetail,
    type MailMessageSummary,
    type MailRule,
} from '@/lib/mailApi';
import { OPEN_MAIL_EVENT, takePendingMail } from '@/lib/mailOpenRequest';
import type { MailSelection } from './MailSidebar';

export function formatMailDate(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    const sameDay =
        d.getFullYear() === now.getFullYear() &&
        d.getMonth() === now.getMonth() &&
        d.getDate() === now.getDate();
    if (sameDay) return d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
}

export function useMailWorkspace(isActive: boolean) {
    const [accounts, setAccounts] = useState<MailAccount[]>([]);
    const [filters, setFilters] = useState<MailFilter[]>([]);
    const [rules, setRules] = useState<MailRule[]>([]);
    const [folderCache, setFolderCache] = useState<Record<string, MailFolderInfo[]>>({});
    const [messages, setMessages] = useState<MailMessageSummary[]>([]);
    const [selectedMessage, setSelectedMessage] = useState<MailMessageDetail | null>(null);

    const [selection, setSelection] = useState<MailSelection>({ kind: 'all' });
    const [folder, setFolder] = useState<string>('');
    const [searchInput, setSearchInput] = useState('');
    const [debouncedQuery, setDebouncedQuery] = useState('');
    const [onlyUnread, setOnlyUnread] = useState(false);
    const [onlyStarred, setOnlyStarred] = useState(false);

    const [loadingMeta, setLoadingMeta] = useState(false);
    const [loadingList, setLoadingList] = useState(false);
    const [loadingDetail, setLoadingDetail] = useState(false);
    const [acting, setActing] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const [accountModalOpen, setAccountModalOpen] = useState(false);
    const [editingAccount, setEditingAccount] = useState<MailAccount | null>(null);
    const [filterModalOpen, setFilterModalOpen] = useState(false);
    const [editingFilter, setEditingFilter] = useState<MailFilter | null>(null);
    const [ruleModalOpen, setRuleModalOpen] = useState(false);
    const [editingRule, setEditingRule] = useState<MailRule | null>(null);

    // A mail that already is in the trash is removed for good, which needs a second click.
    const [confirmDelete, setConfirmDelete] = useState<MailMessageSummary | null>(null);

    // Folders other than INBOX are fetched from the server the first time they are opened.
    const syncedFolders = useRef<Set<string>>(new Set());

    useEffect(() => {
        const timer = window.setTimeout(() => setDebouncedQuery(searchInput.trim()), 250);
        return () => window.clearTimeout(timer);
    }, [searchInput]);

    const loadMeta = useCallback(async () => {
        setLoadingMeta(true);
        try {
            const [accs, flts, rls] = await Promise.all([
                listMailAccounts(),
                listMailFilters(),
                listMailRules().catch(() => [] as MailRule[]),
            ]);
            setAccounts(accs);
            setFilters(flts);
            setRules(rls);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Fehler beim Laden der Postfächer');
        } finally {
            setLoadingMeta(false);
        }
    }, []);

    useEffect(() => {
        if (isActive) void loadMeta();
    }, [isActive, loadMeta]);

    const loadFolders = useCallback(
        async (accountId: string, force = false) => {
            if (!force && folderCache[accountId]) return folderCache[accountId];
            try {
                const list = await listRemoteFolders(accountId);
                setFolderCache((prev) => ({ ...prev, [accountId]: list }));
                return list;
            } catch {
                return [];
            }
        },
        [folderCache],
    );

    const selectedAccountId = selection.kind === 'account' ? selection.accountId : null;
    useEffect(() => {
        if (isActive && selectedAccountId) void loadFolders(selectedAccountId);
    }, [isActive, selectedAccountId, loadFolders]);

    const activeFilter = useMemo(
        () => (selection.kind === 'filter' ? filters.find((f) => f.id === selection.filterId) ?? null : null),
        [selection, filters],
    );

    const loadMessages = useCallback(async () => {
        if (!isActive) return;
        setLoadingList(true);
        setError(null);
        try {
            const list = await listMailMessages({
                filterId: activeFilter?.condition ? activeFilter.id : undefined,
                accountIds:
                    selection.kind === 'account'
                        ? [selection.accountId]
                        : activeFilter?.account_ids?.length
                          ? activeFilter.account_ids
                          : undefined,
                // Mail arrives in the inbox; the other folders are shown on request.
                folder: activeFilter ? activeFilter.folder || undefined : folder || 'INBOX',
                from: activeFilter?.from_contains || undefined,
                subject: activeFilter?.subject_contains || undefined,
                q: debouncedQuery || activeFilter?.query || undefined,
                unread: onlyUnread || activeFilter?.only_unread || undefined,
                starred: onlyStarred || activeFilter?.only_starred || undefined,
                limit: 80,
            });
            setMessages(list);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Nachrichten konnten nicht geladen werden');
        } finally {
            setLoadingList(false);
        }
    }, [isActive, selection, activeFilter, folder, debouncedQuery, onlyUnread, onlyStarred]);

    useEffect(() => {
        void loadMessages();
    }, [loadMessages]);

    const select = useCallback((next: MailSelection) => {
        setSelection(next);
        setFolder('');
    }, []);

    const openFolder = useCallback(
        async (name: string) => {
            setFolder(name);
            if (selection.kind !== 'account' || name.toLowerCase() === 'inbox') return;
            const key = `${selection.accountId}\u0000${name}`;
            if (syncedFolders.current.has(key)) return;
            syncedFolders.current.add(key);
            setSyncing(true);
            try {
                const res = await syncMailAccount(selection.accountId, name);
                if (res.error) setError(res.error);
                await loadMessages();
            } finally {
                setSyncing(false);
            }
        },
        [selection, loadMessages],
    );

    const createFolder = useCallback(
        async (name: string) => {
            if (!selectedAccountId) return;
            await createRemoteFolder(selectedAccountId, name);
            await loadFolders(selectedAccountId, true);
        },
        [selectedAccountId, loadFolders],
    );

    const patchMessage = useCallback((id: string, patch: Partial<MailMessageSummary>) => {
        setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
        setSelectedMessage((prev) => (prev && prev.id === id ? { ...prev, ...patch } : prev));
    }, []);

    const openMessage = useCallback(
        async (summary: MailMessageSummary) => {
            setLoadingDetail(true);
            try {
                void loadFolders(summary.account_id);
                const detail = await getMailMessage(summary.id);
                setSelectedMessage(detail);
                if (!summary.is_read) {
                    await updateMailMessageFlags(summary.id, { is_read: true });
                    patchMessage(summary.id, { is_read: true });
                    setAccounts((prev) =>
                        prev.map((a) =>
                            a.id === summary.account_id ? { ...a, unread_count: Math.max(0, a.unread_count - 1) } : a,
                        ),
                    );
                }
            } catch (err) {
                setError(err instanceof Error ? err.message : 'Nachricht konnte nicht geöffnet werden');
            } finally {
                setLoadingDetail(false);
            }
        },
        [loadFolders, patchMessage],
    );

    // A `tide://mail/<id>` link in a note asks for this message.
    useEffect(() => {
        const openPending = () => {
            const id = takePendingMail();
            if (!id) return;
            setLoadingDetail(true);
            setError(null);
            getMailMessage(id)
                .then((detail) => {
                    setSelectedMessage(detail);
                    void loadFolders(detail.account_id);
                    if (!detail.is_read) void updateMailMessageFlags(id, { is_read: true }).catch(() => undefined);
                })
                .catch(() => setError('Diese Mail wurde nicht gefunden. Vielleicht wurde sie gelöscht.'))
                .finally(() => setLoadingDetail(false));
        };
        openPending(); // the tab was closed when the link was clicked
        window.addEventListener(OPEN_MAIL_EVENT, openPending);
        return () => window.removeEventListener(OPEN_MAIL_EVENT, openPending);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const toggleRead = useCallback(
        async (msg: MailMessageSummary) => {
            const next = !msg.is_read;
            await updateMailMessageFlags(msg.id, { is_read: next });
            patchMessage(msg.id, { is_read: next });
            void loadMeta();
        },
        [patchMessage, loadMeta],
    );

    const toggleStar = useCallback(
        async (msg: MailMessageSummary) => {
            const next = !msg.is_starred;
            await updateMailMessageFlags(msg.id, { is_starred: next });
            patchMessage(msg.id, { is_starred: next });
        },
        [patchMessage],
    );

    const removeFromList = useCallback(
        (id: string) => {
            setMessages((prev) => prev.filter((m) => m.id !== id));
            setSelectedMessage((prev) => (prev && prev.id === id ? null : prev));
            void loadMeta();
        },
        [loadMeta],
    );

    const deleteMessage = useCallback(
        async (msg: MailMessageSummary, confirmed = false) => {
            const inTrash = /trash|papierkorb|gelöscht|deleted/i.test(msg.folder);
            if (inTrash && !confirmed) {
                setConfirmDelete(msg);
                return;
            }
            setConfirmDelete(null);
            setActing(true);
            setError(null);
            try {
                await deleteMailMessage(msg.id);
                removeFromList(msg.id);
            } catch (err) {
                setError(err instanceof Error ? err.message : 'Löschen fehlgeschlagen');
            } finally {
                setActing(false);
            }
        },
        [removeFromList],
    );

    const moveMessage = useCallback(
        async (msg: MailMessageSummary, target: string) => {
            setActing(true);
            setError(null);
            try {
                await moveMailMessage(msg.id, target);
                removeFromList(msg.id);
            } catch (err) {
                setError(err instanceof Error ? err.message : 'Verschieben fehlgeschlagen');
            } finally {
                setActing(false);
            }
        },
        [removeFromList],
    );

    const applyRuleToMessage = useCallback(
        async (msg: MailMessageSummary, rule: MailRule) => {
            setActing(true);
            setError(null);
            setNotice(null);
            try {
                const r = await applyMailRule(rule.id, { messageId: msg.id });
                setNotice(
                    r.matched === 0
                        ? `„${rule.name}“ passt nicht auf diese Mail.`
                        : `„${rule.name}“ wurde auf die Mail angewendet.`,
                );
                if (r.errors.length) setError(r.errors.join(' '));
                void loadMessages();
            } catch (err) {
                setError(err instanceof Error ? err.message : 'Regel konnte nicht angewendet werden');
            } finally {
                setActing(false);
            }
        },
        [loadMessages],
    );

    const handleSync = useCallback(async () => {
        setSyncing(true);
        setError(null);
        try {
            if (selection.kind === 'account') {
                const res = await syncMailAccount(
                    selection.accountId,
                    folder && folder.toLowerCase() !== 'inbox' ? folder : undefined,
                );
                if (res.error) setError(res.error);
            } else {
                const res = await syncAllMailAccounts();
                if (res.errors && res.errors.length > 0) setError(res.errors.join(' · '));
            }
            await Promise.all([loadMeta(), loadMessages()]);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Synchronisation fehlgeschlagen');
        } finally {
            setSyncing(false);
        }
    }, [selection, folder, loadMeta, loadMessages]);

    const toggleRule = useCallback(async (rule: MailRule) => {
        setRules((prev) => prev.map((r) => (r.id === rule.id ? { ...r, enabled: !rule.enabled } : r)));
        try {
            await updateMailRule(rule.id, { enabled: !rule.enabled });
        } catch (err) {
            setRules((prev) => prev.map((r) => (r.id === rule.id ? { ...r, enabled: rule.enabled } : r)));
            setError(err instanceof Error ? err.message : 'Regel konnte nicht geändert werden');
        }
    }, []);

    // While the mail page is open, look for new mail every 5 s. Hidden tabs and overlapping checks are skipped.
    const pollBusyRef = useRef(false);
    useEffect(() => {
        if (!isActive) return;
        const tick = async () => {
            if (pollBusyRef.current || document.visibilityState !== 'visible') return;
            pollBusyRef.current = true;
            try {
                const res = await syncAllMailAccounts();
                if (res.synced > 0) await Promise.all([loadMeta(), loadMessages()]);
            } catch {
                // A failed check is retried on the next tick.
            } finally {
                pollBusyRef.current = false;
            }
        };
        const id = window.setInterval(() => {
            void tick();
        }, 5000);
        return () => window.clearInterval(id);
    }, [isActive, loadMeta, loadMessages]);

    // Delete key removes the open mail.
    useEffect(() => {
        if (!isActive || !selectedMessage) return;
        const onKey = (e: KeyboardEvent) => {
            const el = e.target as HTMLElement | null;
            if (e.key !== 'Delete' || el?.closest('input,textarea,select,[contenteditable="true"]')) return;
            void deleteMessage(selectedMessage);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [isActive, selectedMessage, deleteMessage]);

    const totalUnread = useMemo(
        () => accounts.reduce((sum, a) => sum + (a.unread_count || 0), 0),
        [accounts],
    );
    const messageAccount = useMemo(
        () => accounts.find((a) => a.id === selectedMessage?.account_id),
        [accounts, selectedMessage],
    );

    return {
        accounts,
        setAccounts,
        filters,
        setFilters,
        rules,
        setRules,
        folderCache,
        setFolderCache,
        messages,
        setMessages,
        selectedMessage,
        setSelectedMessage,
        selection,
        setSelection,
        selectedAccountId,
        activeFilter,
        folder,
        setFolder,
        searchInput,
        setSearchInput,
        debouncedQuery,
        setDebouncedQuery,
        onlyUnread,
        setOnlyUnread,
        onlyStarred,
        setOnlyStarred,
        loadingMeta,
        setLoadingMeta,
        loadingList,
        setLoadingList,
        loadingDetail,
        setLoadingDetail,
        acting,
        setActing,
        syncing,
        setSyncing,
        error,
        setError,
        notice,
        setNotice,
        accountModalOpen,
        setAccountModalOpen,
        editingAccount,
        setEditingAccount,
        filterModalOpen,
        setFilterModalOpen,
        editingFilter,
        setEditingFilter,
        ruleModalOpen,
        setRuleModalOpen,
        editingRule,
        setEditingRule,
        confirmDelete,
        setConfirmDelete,
        totalUnread,
        messageAccount,
        loadMeta,
        loadMessages,
        openMessage,
        handleSync,
        toggleRead,
        toggleStar,
        deleteMessage,
        moveMessage,
        applyRuleToMessage,
        toggleRule,
        select,
        openFolder,
        loadFolders,
        createFolder,
    };
}
