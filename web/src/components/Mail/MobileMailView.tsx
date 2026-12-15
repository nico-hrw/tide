'use client';

import React, { useMemo, useState } from 'react';
import {
    Archive, ArrowLeft, ChevronDown, FileText, Filter, Folder, FolderPlus, Inbox, Loader2, Mail,
    Menu, Paperclip, Pencil, Plus, RefreshCw, Rss, Search, Send, ShieldAlert, Star, Trash2, Workflow, X,
} from 'lucide-react';
import type { MailFolderInfo } from '@/lib/mailApi';
import { describeActions, highlightBackground } from '@/lib/mailRules';
import MailAccountModal from './MailAccountModal';
import MailFilterModal from './MailFilterModal';
import MailReader from './MailReader';
import MailRuleModal from './MailRuleModal';
import { formatMailDate, useMailWorkspace } from './useMailWorkspace';

interface MobileMailViewProps {
    isActive: boolean;
    onBack: () => void;
}

const FOLDER_ICON: Record<string, React.ComponentType<{ size?: number; className?: string }>> = {
    inbox: Inbox, junk: ShieldAlert, trash: Trash2, sent: Send, drafts: FileText, archive: Archive,
};

const FOLDER_LABEL: Record<string, string> = {
    inbox: 'Posteingang', junk: 'Spam', trash: 'Papierkorb', sent: 'Gesendet', drafts: 'Entwürfe', archive: 'Archiv',
};

const FOLDER_ORDER = ['inbox', 'drafts', 'sent', 'archive', 'junk', 'trash'];

function sortFolders(list: MailFolderInfo[]): MailFolderInfo[] {
    const rank = (f: MailFolderInfo) => {
        const i = FOLDER_ORDER.indexOf(f.special ?? '');
        return i === -1 ? FOLDER_ORDER.length : i;
    };
    return [...list].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'de'));
}

export default function MobileMailView({ isActive, onBack }: MobileMailViewProps) {
    const m = useMailWorkspace(isActive);
    const [sheetOpen, setSheetOpen] = useState(false);
    const [creatingFolder, setCreatingFolder] = useState(false);
    const [newFolderName, setNewFolderName] = useState('');
    const [folderError, setFolderError] = useState<string | null>(null);

    const selectedAccountFolders = useMemo(
        () => (m.selectedAccountId ? sortFolders(m.folderCache[m.selectedAccountId] ?? []) : []),
        [m.selectedAccountId, m.folderCache],
    );

    const headerTitle = useMemo(() => {
        if (m.selection.kind === 'filter') return m.activeFilter?.name ?? 'Filter';
        if (m.selection.kind === 'account') {
            const acc = m.accounts.find((a) => a.id === m.selectedAccountId);
            const accLabel = acc?.label ?? 'Postfach';
            if (!m.folder || m.folder.toLowerCase() === 'inbox') return accLabel;
            const match = selectedAccountFolders.find((f) => f.name.toLowerCase() === m.folder.toLowerCase());
            return `${accLabel} · ${FOLDER_LABEL[match?.special ?? m.folder.toLowerCase()] ?? m.folder}`;
        }
        return 'Alle Postfächer';
    }, [m.selection, m.selectedAccountId, m.activeFilter, m.accounts, m.folder, selectedAccountFolders]);

    if (!isActive) return null;

    const showReader = Boolean(m.selectedMessage || m.loadingDetail);

    const handleCreateFolder = async (e: React.FormEvent) => {
        e.preventDefault();
        const trimmed = newFolderName.trim();
        if (!trimmed) return;
        setFolderError(null);
        try {
            await m.createFolder(trimmed);
            setNewFolderName('');
            setCreatingFolder(false);
        } catch (err) {
            setFolderError(err instanceof Error ? err.message : 'Ordner konnte nicht angelegt werden');
        }
    };

    const closeReader = () => {
        m.setSelectedMessage(null);
        m.setLoadingDetail(false);
        m.setConfirmDelete(null);
    };

    const selected = m.selectedMessage;

    return (
        <div className="flex h-full w-full flex-col overflow-hidden bg-t2-sub text-t2-ink">
            {showReader ? (
                <>
                    <header
                        className="sticky top-0 z-10 flex shrink-0 items-center gap-2.5 border-b border-t2-line bg-t2-surface px-3 pb-2.5"
                        style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 10px)' }}
                    >
                        <button
                            type="button"
                            onClick={closeReader}
                            aria-label="Zurück zur Liste"
                            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
                        >
                            <ArrowLeft size={20} />
                        </button>
                        <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-semibold text-t2-ink">
                                {selected?.subject || (m.loadingDetail ? 'Nachricht wird geladen...' : '(Kein Betreff)')}
                            </div>
                            {selected && (
                                <div className="truncate text-xs text-t2-ink-3">{selected.from_name || selected.from_address}</div>
                            )}
                        </div>
                    </header>

                    {m.confirmDelete && (
                        <div role="alertdialog" aria-label="Endgültig löschen" className="flex flex-wrap items-center gap-2 border-b border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-t2-ink">
                            <span className="min-w-[200px] flex-1">Diese Mail liegt schon im Papierkorb. Endgültig löschen?</span>
                            <button type="button" onClick={() => { if (m.confirmDelete) void m.deleteMessage(m.confirmDelete, true); }} className="rounded-lg bg-red-500 px-3 py-1.5 font-medium text-white hover:opacity-90 cursor-pointer">
                                Endgültig löschen
                            </button>
                            <button type="button" onClick={() => m.setConfirmDelete(null)} className="rounded-lg px-3 py-1.5 font-medium text-t2-ink-2 hover:bg-t2-hover cursor-pointer">
                                Abbrechen
                            </button>
                        </div>
                    )}

                    <div className="flex-1 min-h-0 overflow-y-auto" style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
                        {m.loadingDetail || !selected ? (
                            <div className="flex h-full min-h-[240px] items-center justify-center text-xs text-t2-ink-3">
                                <Loader2 size={18} className="mr-2 animate-spin" /> Nachricht wird geladen...
                            </div>
                        ) : (
                            <MailReader
                                key={selected.id}
                                message={selected}
                                loadImagesByDefault={Boolean(m.messageAccount?.load_remote_images)}
                                folders={m.folderCache[selected.account_id] ?? []}
                                busy={m.acting}
                                onToggleRead={() => void m.toggleRead(selected)}
                                onToggleStar={() => void m.toggleStar(selected)}
                                onDelete={() => void m.deleteMessage(selected)}
                                onMove={(target) => void m.moveMessage(selected, target)}
                                rules={m.rules}
                                onApplyRule={(rule) => void m.applyRuleToMessage(selected, rule)}
                            />
                        )}
                    </div>
                </>
            ) : (
                <>
                    <header
                        className="sticky top-0 z-10 shrink-0 border-b border-t2-line bg-t2-surface"
                        style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 6px)' }}
                    >
                        <div className="flex items-center gap-1.5 px-2.5 pb-2">
                            <button
                                type="button"
                                onClick={onBack}
                                aria-label="Zurück"
                                className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
                            >
                                <ArrowLeft size={20} />
                            </button>

                            <button
                                type="button"
                                onClick={() => setSheetOpen(true)}
                                className="flex min-w-0 flex-1 items-center gap-1.5 rounded-xl px-2 py-2 text-left hover:bg-t2-hover cursor-pointer"
                            >
                                <Inbox size={16} className="shrink-0 text-t2-ink-2" />
                                <span className="truncate text-[15px] font-semibold text-t2-ink">{headerTitle}</span>
                                {m.totalUnread > 0 && m.selection.kind === 'all' && (
                                    <span className="shrink-0 rounded-full bg-t2-ink px-1.5 py-0.5 text-[11px] font-semibold text-t2-surface">
                                        {m.totalUnread}
                                    </span>
                                )}
                                <ChevronDown size={15} className="shrink-0 text-t2-ink-3" />
                            </button>

                            <button
                                type="button"
                                onClick={() => setSheetOpen(true)}
                                aria-label="Postfächer und Ordner öffnen"
                                className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
                            >
                                <Menu size={18} />
                            </button>

                            <button
                                type="button"
                                onClick={() => void m.handleSync()}
                                disabled={m.syncing || m.accounts.length === 0}
                                aria-label="Jetzt synchronisieren"
                                className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink disabled:opacity-50 cursor-pointer"
                            >
                                <RefreshCw size={18} className={m.syncing ? 'animate-spin' : ''} />
                            </button>
                        </div>

                        <div className="space-y-2 border-t border-t2-line-soft px-3 py-2.5">
                            <div className="relative">
                                <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-t2-ink-3" />
                                <input
                                    type="text"
                                    value={m.searchInput}
                                    onChange={(e) => m.setSearchInput(e.target.value)}
                                    placeholder="Mails durchsuchen..."
                                    className="w-full rounded-xl border border-t2-line bg-t2-sub py-2 pl-9 pr-3 text-sm text-t2-ink outline-none focus:border-t2-ink-3"
                                />
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                                {([['Ungelesen', m.onlyUnread, m.setOnlyUnread], ['Markiert', m.onlyStarred, m.setOnlyStarred]] as const).map(([label, on, set]) => (
                                    <button
                                        key={label}
                                        type="button"
                                        onClick={() => set((v: boolean) => !v)}
                                        className={`rounded-lg border px-3 py-1 font-medium cursor-pointer ${on ? 'border-t2-ink bg-t2-ink text-t2-surface' : 'border-t2-line bg-t2-sub text-t2-ink-2 hover:bg-t2-hover'}`}
                                    >
                                        {label}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </header>

                    {m.notice && <div role="status" className="border-b border-t2-line-soft bg-t2-surface px-4 py-2 text-xs text-t2-ink-2">{m.notice}</div>}
                    {m.error && <div role="alert" className="border-b border-t2-line-soft bg-red-500/10 px-4 py-2 text-xs text-red-500">{m.error}</div>}

                    <div
                        className="flex-1 min-h-0 divide-y divide-t2-line-soft overflow-y-auto bg-t2-surface"
                        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)' }}
                    >
                        {m.accounts.length === 0 && !m.loadingMeta && !m.loadingList ? (
                            <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center text-t2-ink-3">
                                <Mail size={32} strokeWidth={1.5} />
                                <p className="text-sm font-medium text-t2-ink-2">Noch kein Postfach verbunden</p>
                                <button
                                    type="button"
                                    onClick={() => { m.setEditingAccount(null); m.setAccountModalOpen(true); }}
                                    className="mt-1 rounded-xl bg-t2-ink px-4 py-2.5 text-xs font-medium text-t2-surface hover:opacity-90 cursor-pointer"
                                >
                                    Erstes Postfach verbinden
                                </button>
                            </div>
                        ) : m.loadingList && m.messages.length === 0 ? (
                            <div className="flex items-center justify-center py-14 text-xs text-t2-ink-3">
                                <Loader2 size={16} className="mr-2 animate-spin" /> Lade Nachrichten...
                            </div>
                        ) : m.messages.length === 0 ? (
                            <div className="px-6 py-14 text-center text-xs text-t2-ink-3">Keine Nachrichten gefunden.</div>
                        ) : (
                            m.messages.map((msg) => {
                                const bg = msg.highlighted ? highlightBackground(msg.highlight_color) : undefined;
                                return (
                                    <button
                                        key={msg.id}
                                        type="button"
                                        onClick={() => void m.openMessage(msg)}
                                        className="flex w-full flex-col gap-1 px-4 py-3.5 text-left transition-colors hover:bg-t2-hover active:bg-t2-sub cursor-pointer"
                                        style={bg ? { backgroundColor: bg } : undefined}
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="flex min-w-0 items-center gap-2 text-[13px]">
                                                {m.selection.kind !== 'account' && (
                                                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: msg.account_color || '#3B82F6' }} title={msg.account_label} />
                                                )}
                                                <span className={`truncate ${msg.is_read ? 'text-t2-ink-2' : 'font-semibold text-t2-ink'}`}>
                                                    {msg.from_name || msg.from_address}
                                                </span>
                                            </span>
                                            <span className="shrink-0 text-xs text-t2-ink-3">{formatMailDate(msg.received_at)}</span>
                                        </div>
                                        <div className="flex items-center justify-between gap-2">
                                            <span className={`truncate text-[13px] ${msg.is_read ? 'text-t2-ink-2' : 'font-semibold text-t2-ink'}`}>
                                                {msg.subject || '(Kein Betreff)'}
                                            </span>
                                            <div className="flex shrink-0 items-center gap-1.5 text-t2-ink-3">
                                                {msg.has_attachments && <Paperclip size={13} />}
                                                {msg.is_starred && <Star size={13} className="fill-amber-400 text-amber-400" />}
                                            </div>
                                        </div>
                                        {msg.snippet && <p className="line-clamp-1 text-xs text-t2-ink-3">{msg.snippet}</p>}
                                    </button>
                                );
                            })
                        )}
                    </div>
                </>
            )}

            {sheetOpen && (
                <div className="fixed inset-0 z-[90] flex flex-col justify-end">
                    <div className="absolute inset-0 bg-[color-mix(in_srgb,var(--t2-ink)_35%,transparent)]" onClick={() => setSheetOpen(false)} aria-hidden="true" />
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-label="Postfächer, Ordner, Filter und Regeln"
                        className="relative z-[95] flex max-h-[85dvh] flex-col rounded-t-[20px] border-t border-t2-line bg-t2-surface"
                        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)' }}
                    >
                        <div className="flex items-center justify-between border-b border-t2-line-soft px-4 py-3">
                            <span className="text-sm font-semibold text-t2-ink">Postfächer &amp; Ordner</span>
                            <button type="button" onClick={() => setSheetOpen(false)} aria-label="Schließen" className="grid h-8 w-8 place-items-center rounded-lg text-t2-ink-2 hover:bg-t2-hover cursor-pointer">
                                <X size={18} />
                            </button>
                        </div>

                        <div className="flex-1 space-y-5 overflow-y-auto px-3 py-3">
                            <section className="space-y-1">
                                <div className="flex items-center justify-between px-2 text-[11px] font-semibold uppercase tracking-wide text-t2-ink-3">
                                    <span>Postfächer</span>
                                    <button
                                        type="button"
                                        onClick={() => { setSheetOpen(false); m.setEditingAccount(null); m.setAccountModalOpen(true); }}
                                        className="flex items-center gap-1 rounded-lg px-2 py-1 text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
                                    >
                                        <Plus size={13} /> Postfach
                                    </button>
                                </div>

                                <button
                                    type="button"
                                    onClick={() => { m.select({ kind: 'all' }); setSheetOpen(false); }}
                                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium cursor-pointer ${m.selection.kind === 'all' ? 'bg-t2-sub text-t2-ink' : 'text-t2-ink-2 hover:bg-t2-hover'}`}
                                >
                                    <span className="flex items-center gap-2.5"><Inbox size={16} /> Alle Postfächer</span>
                                    {m.totalUnread > 0 && <span className="rounded-full bg-t2-ink px-2 py-0.5 text-xs font-semibold text-t2-surface">{m.totalUnread}</span>}
                                </button>

                                {m.accounts.map((acc) => {
                                    const active = m.selection.kind === 'account' && m.selection.accountId === acc.id;
                                    return (
                                        <div key={acc.id} className="space-y-1">
                                            <div className={`flex items-center justify-between rounded-xl px-3 py-2 text-sm ${active ? 'bg-t2-sub font-medium text-t2-ink' : 'text-t2-ink-2 hover:bg-t2-hover'}`}>
                                                <button
                                                    type="button"
                                                    onClick={() => { m.select({ kind: 'account', accountId: acc.id }); setSheetOpen(false); }}
                                                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                                                >
                                                    <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: acc.color }} />
                                                    <span className="truncate">{acc.label}</span>
                                                </button>
                                                <div className="flex items-center gap-1.5">
                                                    {acc.unread_count > 0 && <span className="rounded-full bg-t2-sub px-2 py-0.5 text-xs text-t2-ink">{acc.unread_count}</span>}
                                                    <button
                                                        type="button"
                                                        aria-label={`Postfach ${acc.label} bearbeiten`}
                                                        onClick={() => { setSheetOpen(false); m.setEditingAccount(acc); m.setAccountModalOpen(true); }}
                                                        className="rounded-lg p-1.5 text-t2-ink-3 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
                                                    >
                                                        <Pencil size={14} />
                                                    </button>
                                                </div>
                                            </div>

                                            {active && (
                                                <div className="ml-4 space-y-0.5 border-l border-t2-line-soft pl-2.5">
                                                    {selectedAccountFolders.map((f) => {
                                                        const Icon = FOLDER_ICON[f.special ?? ''] ?? Folder;
                                                        const isFolderActive = (m.folder || 'INBOX').toLowerCase() === f.name.toLowerCase();
                                                        return (
                                                            <button
                                                                key={f.name}
                                                                type="button"
                                                                onClick={() => { void m.openFolder(f.name); setSheetOpen(false); }}
                                                                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs cursor-pointer ${isFolderActive ? 'bg-t2-sub font-medium text-t2-ink' : 'text-t2-ink-2 hover:bg-t2-hover'}`}
                                                            >
                                                                <Icon size={14} className="shrink-0 text-t2-ink-3" />
                                                                <span className="truncate">{FOLDER_LABEL[f.special ?? ''] ?? f.name}</span>
                                                            </button>
                                                        );
                                                    })}
                                                    {creatingFolder ? (
                                                        <form onSubmit={handleCreateFolder} className="px-1 py-1">
                                                            <input
                                                                autoFocus
                                                                value={newFolderName}
                                                                onChange={(e) => setNewFolderName(e.target.value)}
                                                                onKeyDown={(e) => { if (e.key === 'Escape') { setCreatingFolder(false); setFolderError(null); } }}
                                                                placeholder="Ordnername"
                                                                aria-label="Neuer Ordner"
                                                                className="w-full rounded-lg border border-t2-line bg-t2-sub px-2.5 py-1.5 text-xs text-t2-ink outline-none focus:border-t2-ink-3"
                                                            />
                                                            {folderError && <div className="mt-1 text-[11px] text-red-500">{folderError}</div>}
                                                        </form>
                                                    ) : (
                                                        <button type="button" onClick={() => setCreatingFolder(true)} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-t2-ink-3 hover:bg-t2-hover hover:text-t2-ink cursor-pointer">
                                                            <FolderPlus size={14} /> Neuer Ordner
                                                        </button>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </section>

                            <section className="space-y-1">
                                <div className="flex items-center justify-between px-2 text-[11px] font-semibold uppercase tracking-wide text-t2-ink-3">
                                    <span>Gespeicherte Filter</span>
                                    <button
                                        type="button"
                                        onClick={() => { setSheetOpen(false); m.setEditingFilter(null); m.setFilterModalOpen(true); }}
                                        className="flex items-center gap-1 rounded-lg px-2 py-1 text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
                                    >
                                        <Plus size={13} /> Filter
                                    </button>
                                </div>
                                {m.filters.map((flt) => {
                                    const active = m.selection.kind === 'filter' && m.selection.filterId === flt.id;
                                    return (
                                        <div key={flt.id} className={`flex items-center justify-between rounded-xl px-3 py-2 text-sm ${active ? 'bg-t2-sub font-medium text-t2-ink' : 'text-t2-ink-2 hover:bg-t2-hover'}`}>
                                            <button
                                                type="button"
                                                onClick={() => { m.select({ kind: 'filter', filterId: flt.id }); setSheetOpen(false); }}
                                                className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                                            >
                                                <Filter size={14} style={{ color: flt.color }} />
                                                <span className="truncate">{flt.name}</span>
                                                {flt.show_in_feed && <Rss size={12} className="shrink-0 text-t2-ink-3" />}
                                            </button>
                                            <button
                                                type="button"
                                                aria-label={`Filter ${flt.name} bearbeiten`}
                                                onClick={() => { setSheetOpen(false); m.setEditingFilter(flt); m.setFilterModalOpen(true); }}
                                                className="rounded-lg p-1.5 text-t2-ink-3 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
                                            >
                                                <Pencil size={14} />
                                            </button>
                                        </div>
                                    );
                                })}
                            </section>

                            <section className="space-y-1">
                                <div className="flex items-center justify-between px-2 text-[11px] font-semibold uppercase tracking-wide text-t2-ink-3">
                                    <span>Regeln</span>
                                    <button
                                        type="button"
                                        onClick={() => { setSheetOpen(false); m.setEditingRule(null); m.setRuleModalOpen(true); }}
                                        className="flex items-center gap-1 rounded-lg px-2 py-1 text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
                                    >
                                        <Plus size={13} /> Regel
                                    </button>
                                </div>
                                {m.rules.map((r) => (
                                    <div key={r.id} className="flex items-center justify-between rounded-xl px-3 py-2 text-sm text-t2-ink-2 hover:bg-t2-hover">
                                        <button
                                            type="button"
                                            title={describeActions(r.actions)}
                                            onClick={() => { setSheetOpen(false); m.setEditingRule(r); m.setRuleModalOpen(true); }}
                                            className={`flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer ${r.enabled ? '' : 'opacity-50'}`}
                                        >
                                            <Workflow size={14} style={{ color: r.color }} />
                                            <span className="truncate">{r.name}</span>
                                        </button>
                                        <button
                                            type="button"
                                            role="switch"
                                            aria-checked={r.enabled}
                                            aria-label={`Regel ${r.name} ${r.enabled ? 'ausschalten' : 'einschalten'}`}
                                            onClick={() => void m.toggleRule(r)}
                                            className={`ml-2 h-5 w-9 shrink-0 rounded-full p-0.5 transition-colors cursor-pointer ${r.enabled ? 'bg-t2-ink' : 'bg-t2-line'}`}
                                        >
                                            <span className={`block h-4 w-4 rounded-full bg-t2-surface transition-transform ${r.enabled ? 'translate-x-4' : ''}`} />
                                        </button>
                                    </div>
                                ))}
                            </section>
                        </div>
                    </div>
                </div>
            )}

            <MailAccountModal open={m.accountModalOpen} account={m.editingAccount} onClose={() => m.setAccountModalOpen(false)} onSaved={() => { void m.loadMeta(); void m.loadMessages(); }} />
            <MailFilterModal open={m.filterModalOpen} filter={m.editingFilter} accounts={m.accounts} onClose={() => m.setFilterModalOpen(false)} onSaved={() => { void m.loadMeta(); void m.loadMessages(); }} />
            <MailRuleModal open={m.ruleModalOpen} rule={m.editingRule} accounts={m.accounts} onClose={() => m.setRuleModalOpen(false)} onSaved={() => void m.loadMeta()} />
        </div>
    );
}
