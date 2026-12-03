'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Filter,
    Inbox,
    Loader2,
    Mail,
    MailOpen,
    Paperclip,
    Pencil,
    Plus,
    RefreshCw,
    Rss,
    Search,
    Star,
} from 'lucide-react';
import {
    getMailMessage,
    listMailAccounts,
    listMailFilters,
    listMailFolders,
    listMailMessages,
    syncAllMailAccounts,
    syncMailAccount,
    updateMailMessageFlags,
    type MailAccount,
    type MailFilter,
    type MailMessageDetail,
    type MailMessageSummary,
} from '@/lib/mailApi';
import MailAccountModal from './MailAccountModal';
import MailFilterModal from './MailFilterModal';

interface MailWorkspaceProps {
    isActive: boolean;
}

type Selection =
    | { kind: 'all' }
    | { kind: 'account'; accountId: string }
    | { kind: 'filter'; filterId: string };

function formatMailDate(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    const sameDay =
        d.getFullYear() === now.getFullYear() &&
        d.getMonth() === now.getMonth() &&
        d.getDate() === now.getDate();
    if (sameDay) {
        return d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
}

export default function MailWorkspace({ isActive }: MailWorkspaceProps) {
    const [accounts, setAccounts] = useState<MailAccount[]>([]);
    const [filters, setFilters] = useState<MailFilter[]>([]);
    const [folders, setFolders] = useState<string[]>([]);
    const [messages, setMessages] = useState<MailMessageSummary[]>([]);
    const [selectedMessage, setSelectedMessage] = useState<MailMessageDetail | null>(null);

    const [selection, setSelection] = useState<Selection>({ kind: 'all' });
    const [folder, setFolder] = useState<string>('');
    const [searchInput, setSearchInput] = useState('');
    const [debouncedQuery, setDebouncedQuery] = useState('');
    const [onlyUnread, setOnlyUnread] = useState(false);
    const [onlyStarred, setOnlyStarred] = useState(false);

    const [loadingMeta, setLoadingMeta] = useState(false);
    const [loadingList, setLoadingList] = useState(false);
    const [loadingDetail, setLoadingDetail] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [accountModalOpen, setAccountModalOpen] = useState(false);
    const [editingAccount, setEditingAccount] = useState<MailAccount | null>(null);
    const [filterModalOpen, setFilterModalOpen] = useState(false);
    const [editingFilter, setEditingFilter] = useState<MailFilter | null>(null);

    useEffect(() => {
        const timer = window.setTimeout(() => setDebouncedQuery(searchInput.trim()), 250);
        return () => window.clearTimeout(timer);
    }, [searchInput]);

    const loadMeta = useCallback(async () => {
        setLoadingMeta(true);
        try {
            const [accs, flts] = await Promise.all([listMailAccounts(), listMailFilters()]);
            setAccounts(accs);
            setFilters(flts);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Fehler beim Laden der Postfächer');
        } finally {
            setLoadingMeta(false);
        }
    }, []);

    useEffect(() => {
        if (isActive) {
            void loadMeta();
        }
    }, [isActive, loadMeta]);

    useEffect(() => {
        if (!isActive) return;
        const accId = selection.kind === 'account' ? selection.accountId : undefined;
        void listMailFolders(accId).then(setFolders).catch(() => setFolders([]));
    }, [isActive, selection]);

    const activeFilter = useMemo(() => {
        if (selection.kind !== 'filter') return null;
        return filters.find((f) => f.id === selection.filterId) ?? null;
    }, [selection, filters]);

    const loadMessages = useCallback(async () => {
        if (!isActive) return;
        setLoadingList(true);
        setError(null);
        try {
            const list = await listMailMessages({
                accountIds:
                    selection.kind === 'account'
                        ? [selection.accountId]
                        : activeFilter?.account_ids?.length
                          ? activeFilter.account_ids
                          : undefined,
                folder: folder || activeFilter?.folder || undefined,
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

    const openMessage = async (summary: MailMessageSummary) => {
        setLoadingDetail(true);
        try {
            const detail = await getMailMessage(summary.id);
            setSelectedMessage(detail);
            if (!summary.is_read) {
                await updateMailMessageFlags(summary.id, { is_read: true });
                setMessages((prev) => prev.map((m) => (m.id === summary.id ? { ...m, is_read: true } : m)));
                setAccounts((prev) =>
                    prev.map((a) =>
                        a.id === summary.account_id ? { ...a, unread_count: Math.max(0, a.unread_count - 1) } : a,
                    ),
                );
                setSelectedMessage((prev) => (prev ? { ...prev, is_read: true } : prev));
            }
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Nachricht konnte nicht geöffnet werden');
        } finally {
            setLoadingDetail(false);
        }
    };

    const toggleRead = async (msg: MailMessageSummary) => {
        const next = !msg.is_read;
        await updateMailMessageFlags(msg.id, { is_read: next });
        setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, is_read: next } : m)));
        if (selectedMessage?.id === msg.id) {
            setSelectedMessage((prev) => (prev ? { ...prev, is_read: next } : prev));
        }
        void loadMeta();
    };

    const toggleStar = async (msg: MailMessageSummary) => {
        const next = !msg.is_starred;
        await updateMailMessageFlags(msg.id, { is_starred: next });
        setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, is_starred: next } : m)));
        if (selectedMessage?.id === msg.id) {
            setSelectedMessage((prev) => (prev ? { ...prev, is_starred: next } : prev));
        }
    };

    const handleSync = async () => {
        setSyncing(true);
        setError(null);
        try {
            if (selection.kind === 'account') {
                const res = await syncMailAccount(selection.accountId);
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

    const totalUnread = useMemo(() => accounts.reduce((sum, a) => sum + (a.unread_count || 0), 0), [accounts]);

    if (!isActive) return null;

    return (
        <div className="flex h-full w-full overflow-hidden bg-t2-sub text-t2-ink">
            {/* Left column: Accounts & Saved Filters */}
            <aside className="flex w-64 shrink-0 flex-col border-r border-t2-line bg-t2-surface">
                <div className="flex items-center justify-between border-b border-t2-line-soft px-4 py-3">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                        <Mail size={16} />
                        <span>Postfächer</span>
                    </div>
                    <button
                        type="button"
                        onClick={() => {
                            setEditingAccount(null);
                            setAccountModalOpen(true);
                        }}
                        title="Postfach hinzufügen"
                        className="rounded-lg p-1.5 text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
                    >
                        <Plus size={15} />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto px-2 py-2 space-y-4">
                    {/* Unified + Separate Accounts */}
                    <div className="space-y-0.5">
                        <button
                            type="button"
                            onClick={() => {
                                setSelection({ kind: 'all' });
                                setFolder('');
                            }}
                            className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium cursor-pointer ${
                                selection.kind === 'all' ? 'bg-t2-sub text-t2-ink' : 'text-t2-ink-2 hover:bg-t2-hover'
                            }`}
                        >
                            <span className="flex items-center gap-2">
                                <Inbox size={14} />
                                Alle Postfächer
                            </span>
                            {totalUnread > 0 && (
                                <span className="rounded-full bg-t2-ink px-1.5 py-0.5 text-[10px] font-semibold text-t2-surface">
                                    {totalUnread}
                                </span>
                            )}
                        </button>

                        {accounts.map((acc) => {
                            const active = selection.kind === 'account' && selection.accountId === acc.id;
                            return (
                                <div
                                    key={acc.id}
                                    className={`group flex items-center justify-between rounded-xl px-2.5 py-1.5 text-xs ${
                                        active ? 'bg-t2-sub text-t2-ink font-medium' : 'text-t2-ink-2 hover:bg-t2-hover'
                                    }`}
                                >
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSelection({ kind: 'account', accountId: acc.id });
                                            setFolder('');
                                        }}
                                        className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                                    >
                                        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: acc.color }} />
                                        <span className="truncate">{acc.label}</span>
                                    </button>
                                    <div className="flex items-center gap-1">
                                        {acc.unread_count > 0 && (
                                            <span className="rounded-full bg-t2-stage px-1.5 py-0.5 text-[10px] text-t2-ink">
                                                {acc.unread_count}
                                            </span>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setEditingAccount(acc);
                                                setAccountModalOpen(true);
                                            }}
                                            title="Postfach bearbeiten"
                                            className="rounded p-1 opacity-0 group-hover:opacity-100 hover:bg-t2-stage cursor-pointer"
                                        >
                                            <Pencil size={12} />
                                        </button>
                                    </div>
                                </div>
                            );
                        })}

                        {!loadingMeta && accounts.length === 0 && (
                            <div className="px-2.5 py-3 text-xs text-t2-ink-3">
                                Noch kein Postfach verbunden.
                            </div>
                        )}
                    </div>

                    {/* Saved Filters */}
                    <div className="space-y-1">
                        <div className="flex items-center justify-between px-2.5 text-[11px] font-semibold uppercase tracking-wide text-t2-ink-3">
                            <span>Gespeicherte Filter</span>
                            <button
                                type="button"
                                onClick={() => {
                                    setEditingFilter(null);
                                    setFilterModalOpen(true);
                                }}
                                title="Filter erstellen"
                                className="rounded p-1 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
                            >
                                <Plus size={13} />
                            </button>
                        </div>

                        {filters.map((flt) => {
                            const active = selection.kind === 'filter' && selection.filterId === flt.id;
                            return (
                                <div
                                    key={flt.id}
                                    className={`group flex items-center justify-between rounded-xl px-2.5 py-1.5 text-xs ${
                                        active ? 'bg-t2-sub text-t2-ink font-medium' : 'text-t2-ink-2 hover:bg-t2-hover'
                                    }`}
                                >
                                    <button
                                        type="button"
                                        onClick={() => setSelection({ kind: 'filter', filterId: flt.id })}
                                        className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                                    >
                                        <Filter size={12} style={{ color: flt.color }} />
                                        <span className="truncate">{flt.name}</span>
                                        {flt.show_in_feed && (
                                            <span title="Im Aktivitäts-Feed aktiv" className="text-t2-ink-3">
                                                <Rss size={11} />
                                            </span>
                                        )}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setEditingFilter(flt);
                                            setFilterModalOpen(true);
                                        }}
                                        title="Filter bearbeiten"
                                        className="rounded p-1 opacity-0 group-hover:opacity-100 hover:bg-t2-stage cursor-pointer"
                                    >
                                        <Pencil size={12} />
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                </div>
            </aside>

            {/* Middle column: Search, Filter Chips & Message List */}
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
                        <button
                            type="button"
                            onClick={() => setOnlyUnread((v) => !v)}
                            className={`rounded-lg border px-2 py-0.5 cursor-pointer ${
                                onlyUnread
                                    ? 'border-t2-ink bg-t2-ink text-t2-surface'
                                    : 'border-t2-line bg-t2-sub text-t2-ink-2 hover:bg-t2-hover'
                            }`}
                        >
                            Ungelesen
                        </button>
                        <button
                            type="button"
                            onClick={() => setOnlyStarred((v) => !v)}
                            className={`rounded-lg border px-2 py-0.5 cursor-pointer ${
                                onlyStarred
                                    ? 'border-t2-ink bg-t2-ink text-t2-surface'
                                    : 'border-t2-line bg-t2-sub text-t2-ink-2 hover:bg-t2-hover'
                            }`}
                        >
                            Markiert
                        </button>
                        {folders.length > 1 && (
                            <select
                                value={folder}
                                onChange={(e) => setFolder(e.target.value)}
                                className="rounded-lg border border-t2-line bg-t2-sub px-2 py-0.5 text-t2-ink-2 outline-none"
                            >
                                <option value="">Alle Ordner</option>
                                {folders.map((f) => (
                                    <option key={f} value={f}>
                                        {f}
                                    </option>
                                ))}
                            </select>
                        )}
                    </div>
                </div>

                {error && <div className="border-b border-t2-line-soft bg-red-500/10 px-3 py-2 text-xs text-red-500">{error}</div>}

                <div className="flex-1 overflow-y-auto divide-y divide-t2-line-soft">
                    {loadingList && messages.length === 0 ? (
                        <div className="flex items-center justify-center py-12 text-xs text-t2-ink-3">
                            <Loader2 size={16} className="mr-2 animate-spin" /> Lade Nachrichten...
                        </div>
                    ) : messages.length === 0 ? (
                        <div className="px-4 py-12 text-center text-xs text-t2-ink-3">
                            Keine Nachrichten gefunden.
                        </div>
                    ) : (
                        messages.map((msg) => {
                            const isSelected = selectedMessage?.id === msg.id;
                            return (
                                <button
                                    key={msg.id}
                                    type="button"
                                    onClick={() => void openMessage(msg)}
                                    className={`flex w-full flex-col gap-1 px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                                        isSelected ? 'bg-t2-sub' : 'hover:bg-t2-hover'
                                    }`}
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="flex min-w-0 items-center gap-1.5 text-xs">
                                            {selection.kind !== 'account' && (
                                                <span
                                                    className="h-2 w-2 shrink-0 rounded-full"
                                                    style={{ backgroundColor: msg.account_color || '#3B82F6' }}
                                                    title={msg.account_label}
                                                />
                                            )}
                                            <span className={`truncate ${msg.is_read ? 'text-t2-ink-2' : 'font-semibold text-t2-ink'}`}>
                                                {msg.from_name || msg.from_address}
                                            </span>
                                        </span>
                                        <span className="shrink-0 text-[11px] text-t2-ink-3">
                                            {formatMailDate(msg.received_at)}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between gap-2">
                                        <span className={`truncate text-xs ${msg.is_read ? 'text-t2-ink-2' : 'font-semibold text-t2-ink'}`}>
                                            {msg.subject || '(Kein Betreff)'}
                                        </span>
                                        <div className="flex shrink-0 items-center gap-1 text-t2-ink-3">
                                            {msg.has_attachments && <Paperclip size={11} />}
                                            {msg.is_starred && <Star size={11} className="fill-amber-400 text-amber-400" />}
                                        </div>
                                    </div>
                                    <p className="line-clamp-1 text-[11px] text-t2-ink-3">{msg.snippet}</p>
                                </button>
                            );
                        })
                    )}
                </div>
            </section>

            {/* Right column: Message Reader */}
            <main className="flex min-w-0 flex-1 flex-col bg-t2-sub">
                {loadingDetail ? (
                    <div className="flex flex-1 items-center justify-center text-xs text-t2-ink-3">
                        <Loader2 size={18} className="mr-2 animate-spin" /> Nachricht wird geladen...
                    </div>
                ) : !selectedMessage ? (
                    <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center text-t2-ink-3">
                        <Mail size={28} strokeWidth={1.5} />
                        <p className="text-sm font-medium text-t2-ink-2">Wähle eine E-Mail zum Lesen aus</p>
                        {accounts.length === 0 && (
                            <button
                                type="button"
                                onClick={() => {
                                    setEditingAccount(null);
                                    setAccountModalOpen(true);
                                }}
                                className="mt-2 rounded-xl bg-t2-ink px-4 py-2 text-xs font-medium text-t2-surface hover:opacity-90 cursor-pointer"
                            >
                                Erstes Postfach verbinden
                            </button>
                        )}
                    </div>
                ) : (
                    <div className="flex h-full flex-col overflow-hidden">
                        <header className="border-b border-t2-line bg-t2-surface px-6 py-4">
                            <div className="mb-2 flex items-start justify-between gap-4">
                                <h1 className="text-base font-semibold text-t2-ink">
                                    {selectedMessage.subject || '(Kein Betreff)'}
                                </h1>
                                <div className="flex shrink-0 items-center gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => void toggleRead(selectedMessage)}
                                        title={selectedMessage.is_read ? 'Als ungelesen markieren' : 'Als gelesen markieren'}
                                        className="rounded-lg border border-t2-line bg-t2-sub p-1.5 text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
                                    >
                                        {selectedMessage.is_read ? <Mail size={14} /> : <MailOpen size={14} />}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => void toggleStar(selectedMessage)}
                                        title={selectedMessage.is_starred ? 'Markierung entfernen' : 'Markieren'}
                                        className="rounded-lg border border-t2-line bg-t2-sub p-1.5 text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
                                    >
                                        <Star
                                            size={14}
                                            className={selectedMessage.is_starred ? 'fill-amber-400 text-amber-400' : ''}
                                        />
                                    </button>
                                </div>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-t2-ink-2">
                                <div className="flex items-center gap-2">
                                    <span
                                        className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-white"
                                        style={{ backgroundColor: selectedMessage.account_color || '#3B82F6' }}
                                    >
                                        {selectedMessage.account_label || 'Postfach'}
                                    </span>
                                    <span className="font-medium text-t2-ink">
                                        {selectedMessage.from_name
                                            ? `${selectedMessage.from_name} <${selectedMessage.from_address}>`
                                            : selectedMessage.from_address}
                                    </span>
                                </div>
                                <span className="text-t2-ink-3">
                                    {new Date(selectedMessage.received_at).toLocaleString('de-DE')}
                                </span>
                            </div>
                        </header>

                        <div className="flex-1 overflow-y-auto p-6">
                            {selectedMessage.body_html ? (
                                <iframe
                                    title={selectedMessage.subject || 'E-Mail-Inhalt'}
                                    sandbox=""
                                    srcDoc={selectedMessage.body_html}
                                    className="h-full min-h-[420px] w-full rounded-xl border border-t2-line bg-white"
                                />
                            ) : (
                                <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-t2-ink">
                                    {selectedMessage.body_text || selectedMessage.snippet || '(Kein Inhalt)'}
                                </pre>
                            )}
                        </div>
                    </div>
                )}
            </main>

            <MailAccountModal
                open={accountModalOpen}
                account={editingAccount}
                onClose={() => setAccountModalOpen(false)}
                onSaved={() => {
                    void loadMeta();
                    void loadMessages();
                }}
            />

            <MailFilterModal
                open={filterModalOpen}
                filter={editingFilter}
                accounts={accounts}
                onClose={() => setFilterModalOpen(false)}
                onSaved={() => {
                    void loadMeta();
                    void loadMessages();
                }}
            />
        </div>
    );
}
