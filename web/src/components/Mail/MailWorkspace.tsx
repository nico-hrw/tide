'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Mail, Paperclip, RefreshCw, Search, Star, Trash2 } from 'lucide-react';
import {
    createRemoteFolder,
    deleteMailMessage,
    applyMailRule,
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
import { highlightBackground } from '@/lib/mailRules';
import { OPEN_MAIL_EVENT, takePendingMail } from '@/lib/mailOpenRequest';
import MailAccountModal from './MailAccountModal';
import MailFilterModal from './MailFilterModal';
import MailReader from './MailReader';
import MailRuleModal from './MailRuleModal';
import MailSidebar, { type MailSelection } from './MailSidebar';

interface MailWorkspaceProps {
    isActive: boolean;
}

function formatMailDate(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    if (sameDay) return d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
}

export default function MailWorkspace({ isActive }: MailWorkspaceProps) {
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

    // Folders other than INBOX are fetched from the server the first time they are opened.
    const syncedFolders = useRef<Set<string>>(new Set());

    useEffect(() => {
        const timer = window.setTimeout(() => setDebouncedQuery(searchInput.trim()), 250);
        return () => window.clearTimeout(timer);
    }, [searchInput]);

    const loadMeta = useCallback(async () => {
        setLoadingMeta(true);
        try {
            const [accs, flts, rls] = await Promise.all([listMailAccounts(), listMailFilters(), listMailRules().catch(() => [] as MailRule[])]);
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

    const loadFolders = useCallback(async (accountId: string, force = false) => {
        if (!force && folderCache[accountId]) return folderCache[accountId];
        try {
            const list = await listRemoteFolders(accountId);
            setFolderCache((prev) => ({ ...prev, [accountId]: list }));
            return list;
        } catch {
            return [];
        }
    }, [folderCache]);

    const selectedAccountId = selection.kind === 'account' ? selection.accountId : null;
    useEffect(() => {
        if (isActive && selectedAccountId) void loadFolders(selectedAccountId);
    }, [isActive, selectedAccountId, loadFolders]);

    const activeFilter = useMemo(() => (selection.kind === 'filter' ? filters.find((f) => f.id === selection.filterId) ?? null : null), [selection, filters]);

    const loadMessages = useCallback(async () => {
        if (!isActive) return;
        setLoadingList(true);
        setError(null);
        try {
            const list = await listMailMessages({
                filterId: activeFilter?.condition ? activeFilter.id : undefined,
                accountIds: selection.kind === 'account' ? [selection.accountId] : activeFilter?.account_ids?.length ? activeFilter.account_ids : undefined,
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

    useEffect(() => { void loadMessages(); }, [loadMessages]);

    const select = (next: MailSelection) => {
        setSelection(next);
        setFolder('');
    };

    const openFolder = async (name: string) => {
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
    };

    const patchMessage = (id: string, patch: Partial<MailMessageSummary>) => {
        setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
        setSelectedMessage((prev) => (prev && prev.id === id ? { ...prev, ...patch } : prev));
    };

    const openMessage = async (summary: MailMessageSummary) => {
        setLoadingDetail(true);
        try {
            void loadFolders(summary.account_id);
            const detail = await getMailMessage(summary.id);
            setSelectedMessage(detail);
            if (!summary.is_read) {
                await updateMailMessageFlags(summary.id, { is_read: true });
                patchMessage(summary.id, { is_read: true });
                setAccounts((prev) => prev.map((a) => (a.id === summary.account_id ? { ...a, unread_count: Math.max(0, a.unread_count - 1) } : a)));
            }
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Nachricht konnte nicht geöffnet werden');
        } finally {
            setLoadingDetail(false);
        }
    };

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

    const toggleRead = async (msg: MailMessageSummary) => {
        const next = !msg.is_read;
        await updateMailMessageFlags(msg.id, { is_read: next });
        patchMessage(msg.id, { is_read: next });
        void loadMeta();
    };

    const toggleStar = async (msg: MailMessageSummary) => {
        const next = !msg.is_starred;
        await updateMailMessageFlags(msg.id, { is_starred: next });
        patchMessage(msg.id, { is_starred: next });
    };

    const removeFromList = (id: string) => {
        setMessages((prev) => prev.filter((m) => m.id !== id));
        setSelectedMessage((prev) => (prev && prev.id === id ? null : prev));
        void loadMeta();
    };

    // A mail that already is in the trash is removed for good, which needs a second click.
    const [confirmDelete, setConfirmDelete] = useState<MailMessageSummary | null>(null);

    const deleteMessage = async (msg: MailMessageSummary, confirmed = false) => {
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
    };

    const moveMessage = async (msg: MailMessageSummary, target: string) => {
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
    };

    const applyRuleToMessage = async (msg: MailMessageSummary, rule: MailRule) => {
        setActing(true);
        setError(null);
        setNotice(null);
        try {
            const r = await applyMailRule(rule.id, { messageId: msg.id });
            setNotice(r.matched === 0 ? `„${rule.name}“ passt nicht auf diese Mail.` : `„${rule.name}“ wurde auf die Mail angewendet.`);
            if (r.errors.length) setError(r.errors.join(' '));
            void loadMessages();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Regel konnte nicht angewendet werden');
        } finally {
            setActing(false);
        }
    };

    const handleSync = async () => {
        setSyncing(true);
        setError(null);
        try {
            if (selection.kind === 'account') {
                const res = await syncMailAccount(selection.accountId, folder && folder.toLowerCase() !== 'inbox' ? folder : undefined);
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
    };

    const toggleRule = async (rule: MailRule) => {
        setRules((prev) => prev.map((r) => (r.id === rule.id ? { ...r, enabled: !rule.enabled } : r)));
        try {
            await updateMailRule(rule.id, { enabled: !rule.enabled });
        } catch (err) {
            setRules((prev) => prev.map((r) => (r.id === rule.id ? { ...r, enabled: rule.enabled } : r)));
            setError(err instanceof Error ? err.message : 'Regel konnte nicht geändert werden');
        }
    };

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
        const id = window.setInterval(() => { void tick(); }, 5000);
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
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isActive, selectedMessage]);

    const totalUnread = useMemo(() => accounts.reduce((sum, a) => sum + (a.unread_count || 0), 0), [accounts]);
    const messageAccount = accounts.find((a) => a.id === selectedMessage?.account_id);

    if (!isActive) return null;

    return (
        <div className="flex h-full w-full overflow-hidden bg-t2-sub text-t2-ink">
            <MailSidebar
                accounts={accounts}
                filters={filters}
                rules={rules}
                loading={loadingMeta}
                selection={selection}
                folder={folder}
                folders={selectedAccountId ? folderCache[selectedAccountId] ?? [] : []}
                totalUnread={totalUnread}
                onSelect={select}
                onFolder={(name) => void openFolder(name)}
                onAddAccount={() => { setEditingAccount(null); setAccountModalOpen(true); }}
                onEditAccount={(a) => { setEditingAccount(a); setAccountModalOpen(true); }}
                onAddFilter={() => { setEditingFilter(null); setFilterModalOpen(true); }}
                onEditFilter={(f) => { setEditingFilter(f); setFilterModalOpen(true); }}
                onAddRule={() => { setEditingRule(null); setRuleModalOpen(true); }}
                onEditRule={(r) => { setEditingRule(r); setRuleModalOpen(true); }}
                onToggleRule={(r) => void toggleRule(r)}
                onCreateFolder={async (name) => {
                    if (!selectedAccountId) return;
                    await createRemoteFolder(selectedAccountId, name);
                    await loadFolders(selectedAccountId, true);
                }}
            />

            <section className="flex w-96 shrink-0 flex-col border-r border-t2-line bg-t2-surface">
                <div className="space-y-2 border-b border-t2-line-soft p-3">
                    <div className="flex items-center gap-2">
                        <div className="relative flex-1">
                            <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-t2-ink-3" />
                            <input
                                type="text"
                                value={searchInput}
                                onChange={(e) => setSearchInput(e.target.value)}
                                placeholder="Mails durchsuchen..."
                                className="w-full rounded-xl border border-t2-line bg-t2-sub py-1.5 pl-8 pr-3 text-xs text-t2-ink outline-none focus:border-t2-ink-3"
                            />
                        </div>
                        <button
                            type="button"
                            onClick={handleSync}
                            disabled={syncing || accounts.length === 0}
                            title="Jetzt synchronisieren"
                            className="rounded-xl border border-t2-line bg-t2-sub p-1.5 text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink disabled:opacity-50 cursor-pointer"
                        >
                            <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} />
                        </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        {([['Ungelesen', onlyUnread, setOnlyUnread], ['Markiert', onlyStarred, setOnlyStarred]] as const).map(([label, on, set]) => (
                            <button
                                key={label}
                                type="button"
                                onClick={() => set((v: boolean) => !v)}
                                className={`rounded-lg border px-2 py-0.5 cursor-pointer ${on ? 'border-t2-ink bg-t2-ink text-t2-surface' : 'border-t2-line bg-t2-sub text-t2-ink-2 hover:bg-t2-hover'}`}
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                </div>

                {notice && <div role="status" className="border-b border-t2-line-soft bg-t2-sub px-3 py-2 text-xs text-t2-ink-2">{notice}</div>}
                {error && <div role="alert" className="border-b border-t2-line-soft bg-red-500/10 px-3 py-2 text-xs text-red-500">{error}</div>}

                <div className="flex-1 divide-y divide-t2-line-soft overflow-y-auto">
                    {loadingList && messages.length === 0 ? (
                        <div className="flex items-center justify-center py-12 text-xs text-t2-ink-3"><Loader2 size={16} className="mr-2 animate-spin" /> Lade Nachrichten...</div>
                    ) : messages.length === 0 ? (
                        <div className="px-4 py-12 text-center text-xs text-t2-ink-3">Keine Nachrichten gefunden.</div>
                    ) : (
                        messages.map((msg) => {
                            const isSelected = selectedMessage?.id === msg.id;
                            const bg = msg.highlighted ? highlightBackground(msg.highlight_color) : undefined;
                            return (
                                <div
                                    key={msg.id}
                                    className={`group relative transition-colors ${isSelected ? 'bg-t2-sub' : 'hover:bg-t2-hover'}`}
                                    style={!isSelected && bg ? { backgroundColor: bg } : undefined}
                                >
                                    <button type="button" onClick={() => void openMessage(msg)} className="flex w-full flex-col gap-1 px-3.5 py-2.5 text-left cursor-pointer">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="flex min-w-0 items-center gap-1.5 text-xs">
                                                {selection.kind !== 'account' && <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: msg.account_color || '#3B82F6' }} title={msg.account_label} />}
                                                <span className={`truncate ${msg.is_read ? 'text-t2-ink-2' : 'font-semibold text-t2-ink'}`}>{msg.from_name || msg.from_address}</span>
                                            </span>
                                            <span className="shrink-0 text-[11px] text-t2-ink-3">{formatMailDate(msg.received_at)}</span>
                                        </div>
                                        <div className="flex items-center justify-between gap-2">
                                            <span className={`truncate text-xs ${msg.is_read ? 'text-t2-ink-2' : 'font-semibold text-t2-ink'}`}>{msg.subject || '(Kein Betreff)'}</span>
                                            <div className="flex shrink-0 items-center gap-1 text-t2-ink-3">
                                                {msg.has_attachments && <Paperclip size={11} />}
                                                {msg.is_starred && <Star size={11} className="fill-amber-400 text-amber-400" />}
                                            </div>
                                        </div>
                                        <p className="line-clamp-1 text-[11px] text-t2-ink-3">{msg.snippet}</p>
                                    </button>
                                    <button
                                        type="button"
                                        title="Löschen"
                                        aria-label={`Mail „${msg.subject || 'ohne Betreff'}“ löschen`}
                                        onClick={() => void deleteMessage(msg)}
                                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg bg-t2-surface p-1.5 text-t2-ink-3 opacity-0 shadow-sm hover:text-red-500 group-hover:opacity-100 focus:opacity-100 cursor-pointer"
                                    >
                                        <Trash2 size={13} />
                                    </button>
                                </div>
                            );
                        })
                    )}
                </div>
            </section>

            <main className="flex min-w-0 flex-1 flex-col">
                {confirmDelete && (
                    <div role="alertdialog" aria-label="Endgültig löschen" className="flex items-center gap-3 border-b border-red-500/30 bg-red-500/10 px-6 py-2.5 text-xs text-t2-ink">
                        <span className="flex-1">Diese Mail liegt schon im Papierkorb. Endgültig löschen? Das lässt sich nicht rückgängig machen.</span>
                        <button type="button" onClick={() => void deleteMessage(confirmDelete, true)} className="rounded-lg bg-red-500 px-3 py-1 font-medium text-white hover:opacity-90 cursor-pointer">Endgültig löschen</button>
                        <button type="button" onClick={() => setConfirmDelete(null)} className="rounded-lg px-3 py-1 font-medium text-t2-ink-2 hover:bg-t2-hover cursor-pointer">Abbrechen</button>
                    </div>
                )}
                {loadingDetail ? (
                    <div className="flex flex-1 items-center justify-center text-xs text-t2-ink-3"><Loader2 size={18} className="mr-2 animate-spin" /> Nachricht wird geladen...</div>
                ) : !selectedMessage ? (
                    <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center text-t2-ink-3">
                        <Mail size={28} strokeWidth={1.5} />
                        <p className="text-sm font-medium text-t2-ink-2">Wähle eine E-Mail zum Lesen aus</p>
                        {accounts.length === 0 && (
                            <button type="button" onClick={() => { setEditingAccount(null); setAccountModalOpen(true); }} className="mt-2 rounded-xl bg-t2-ink px-4 py-2 text-xs font-medium text-t2-surface hover:opacity-90 cursor-pointer">
                                Erstes Postfach verbinden
                            </button>
                        )}
                    </div>
                ) : (
                    <MailReader
                        key={selectedMessage.id}
                        message={selectedMessage}
                        loadImagesByDefault={Boolean(messageAccount?.load_remote_images)}
                        folders={folderCache[selectedMessage.account_id] ?? []}
                        busy={acting}
                        onToggleRead={() => void toggleRead(selectedMessage)}
                        onToggleStar={() => void toggleStar(selectedMessage)}
                        onDelete={() => void deleteMessage(selectedMessage)}
                        onMove={(target) => void moveMessage(selectedMessage, target)}
                        rules={rules}
                        onApplyRule={(rule) => void applyRuleToMessage(selectedMessage, rule)}
                    />
                )}
            </main>

            <MailAccountModal open={accountModalOpen} account={editingAccount} onClose={() => setAccountModalOpen(false)} onSaved={() => { void loadMeta(); void loadMessages(); }} />
            <MailFilterModal open={filterModalOpen} filter={editingFilter} accounts={accounts} onClose={() => setFilterModalOpen(false)} onSaved={() => { void loadMeta(); void loadMessages(); }} />
            <MailRuleModal open={ruleModalOpen} rule={editingRule} accounts={accounts} onClose={() => setRuleModalOpen(false)} onSaved={() => void loadMeta()} />
        </div>
    );
}
