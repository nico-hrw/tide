'use client';

import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
    Archive, ArrowLeft, ChevronDown, FileText, Filter, Folder, FolderPlus, Inbox, ListFilter, Loader2, Mail,
    MoreHorizontal, Paperclip, Pencil, Plus, RefreshCw, Rss, Search, Send, ShieldAlert, SlidersHorizontal, Star, Trash2, Workflow,
} from 'lucide-react';
import type { MailFolderInfo } from '@/lib/mailApi';
import { describeActions, highlightBackground } from '@/lib/mailRules';
import { useBackLayer } from '@/lib/useBackLayer';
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
    const [sheetTab, setSheetTab] = useState<'accounts' | 'filters' | 'rules'>('accounts');
    const [readerMoreOpen, setReaderMoreOpen] = useState(false);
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

    const showReader = Boolean(m.selectedMessage || m.loadingDetail);
    const closeReader = () => {
        m.setSelectedMessage(null);
        m.setLoadingDetail(false);
        m.setConfirmDelete(null);
        setReaderMoreOpen(false);
    };

    useBackLayer(isActive && showReader, closeReader);
    useBackLayer(isActive && sheetOpen, () => setSheetOpen(false));
    useBackLayer(isActive && readerMoreOpen, () => setReaderMoreOpen(false));
    useBackLayer(isActive && m.accountModalOpen, () => m.setAccountModalOpen(false));
    useBackLayer(isActive && m.filterModalOpen, () => m.setFilterModalOpen(false));
    useBackLayer(isActive && m.ruleModalOpen, () => m.setRuleModalOpen(false));

    if (!isActive) return null;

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

    const selected = m.selectedMessage;
    const applicableRules = selected
        ? m.rules.filter((r) => r.account_ids.length === 0 || r.account_ids.includes(selected.account_id))
        : [];

    return (
        <div className="flex h-full w-full flex-col overflow-hidden bg-t2-sub text-t2-ink">
            {showReader ? (
                <motion.div
                    key="mobile-mail-reader"
                    initial={{ x: 24, opacity: 0 }}
                    animate={{ x: 0, opacity: 1 }}
                    transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
                    className="flex h-full w-full min-h-0 flex-col"
                >
                    <header
                        className="sticky top-0 z-20 flex shrink-0 items-center justify-between border-b border-t2-line-soft bg-t2-surface px-2 pb-1.5"
                        style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 6px)' }}
                    >
                        <button
                            type="button"
                            onClick={closeReader}
                            aria-label="Zurück zur Liste"
                            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
                        >
                            <ArrowLeft size={20} />
                        </button>

                        {selected && (
                            <div className="relative">
                                <button
                                    type="button"
                                    aria-label="Weitere Aktionen"
                                    aria-expanded={readerMoreOpen}
                                    onClick={() => setReaderMoreOpen((v) => !v)}
                                    className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
                                >
                                    <MoreHorizontal size={20} />
                                </button>
                                {readerMoreOpen && (
                                    <div
                                        role="menu"
                                        className="absolute right-0 top-full z-30 mt-1 w-56 overflow-hidden rounded-2xl border border-t2-line bg-t2-surface p-1.5 shadow-[var(--shadow-float)]"
                                    >
                                        <button
                                            type="button"
                                            role="menuitem"
                                            onClick={() => {
                                                setReaderMoreOpen(false);
                                                void m.moveMessage(selected, '@spam');
                                            }}
                                            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-t2-ink hover:bg-t2-hover cursor-pointer"
                                        >
                                            <ShieldAlert size={14} className="text-t2-ink-3" />
                                            <span>In Spam verschieben</span>
                                        </button>
                                        {applicableRules.length > 0 && (
                                            <div className="my-1 border-t border-t2-line-soft pt-1">
                                                <div className="flex items-center gap-1.5 px-3 py-1 text-[10.5px] font-semibold uppercase tracking-wide text-t2-ink-3">
                                                    <ListFilter size={11} /> Regel anwenden
                                                </div>
                                                {applicableRules.map((r) => (
                                                    <button
                                                        key={r.id}
                                                        type="button"
                                                        role="menuitem"
                                                        onClick={() => {
                                                            setReaderMoreOpen(false);
                                                            void m.applyRuleToMessage(selected, r);
                                                        }}
                                                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs text-t2-ink hover:bg-t2-hover cursor-pointer"
                                                    >
                                                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: r.color }} />
                                                        <span className="truncate">{r.name}</span>
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        )}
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

                    <div className="flex-1 min-h-0 overflow-hidden">
                        {m.loadingDetail || !selected ? (
                            <div className="flex h-full min-h-[240px] items-center justify-center bg-t2-surface text-xs text-t2-ink-3">
                                <Loader2 size={18} className="mr-2 animate-spin" /> Nachricht wird geladen...
                            </div>
                        ) : (
                            <MailReader
                                key={selected.id}
                                message={selected}
                                loadImagesByDefault={Boolean(m.messageAccount?.load_remote_images)}
                                folders={m.folderCache[selected.account_id] ?? []}
                                busy={m.acting}
                                compactMobile
                                onToggleRead={() => void m.toggleRead(selected)}
                                onToggleStar={() => void m.toggleStar(selected)}
                                onDelete={() => void m.deleteMessage(selected)}
                                onMove={(target) => void m.moveMessage(selected, target)}
                                rules={m.rules}
                                onApplyRule={(rule) => void m.applyRuleToMessage(selected, rule)}
                            />
                        )}
                    </div>
                </motion.div>
            ) : (
                <>
                    <header
                        className="sticky top-0 z-10 shrink-0 border-b border-t2-line-soft bg-t2-surface"
                        style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 6px)' }}
                    >
                        <div className="flex items-center justify-between gap-1.5 px-2.5 pb-1.5">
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
                                onClick={() => { setSheetTab('accounts'); setSheetOpen(true); }}
                                className="flex min-w-0 items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-center hover:bg-t2-hover cursor-pointer"
                            >
                                <span className="truncate text-[15px] font-bold text-t2-ink">{headerTitle}</span>
                                {m.totalUnread > 0 && m.selection.kind === 'all' && (
                                    <span className="shrink-0 text-[12px] font-semibold text-t2-ink-3 tabular-nums">
                                        {m.totalUnread}
                                    </span>
                                )}
                                <ChevronDown size={14} className="shrink-0 text-t2-ink-3" />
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

                        <div className="space-y-2 px-3 pb-2.5 pt-1">
                            <div className="relative">
                                <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-t2-ink-3" />
                                <input
                                    type="text"
                                    value={m.searchInput}
                                    onChange={(e) => m.setSearchInput(e.target.value)}
                                    placeholder="Mails durchsuchen..."
                                    className="w-full rounded-xl bg-t2-sub py-2 pl-9 pr-3 text-sm text-t2-ink outline-none placeholder:text-t2-ink-3"
                                />
                            </div>
                            <div className="flex items-center gap-1.5 text-xs">
                                <button
                                    type="button"
                                    onClick={() => { m.setOnlyUnread(false); m.setOnlyStarred(false); }}
                                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-semibold cursor-pointer ${
                                        !m.onlyUnread && !m.onlyStarred
                                            ? 'border-t2-ink bg-t2-ink text-t2-surface'
                                            : 'border-t2-line text-t2-ink-2 hover:bg-t2-hover'
                                    }`}
                                >
                                    <Inbox size={12} />
                                    <span>Alle</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => m.setOnlyUnread((v) => !v)}
                                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-semibold cursor-pointer ${
                                        m.onlyUnread
                                            ? 'border-t2-ink bg-t2-ink text-t2-surface'
                                            : 'border-t2-line text-t2-ink-2 hover:bg-t2-hover'
                                    }`}
                                >
                                    <Mail size={12} />
                                    <span>Ungelesen</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => m.setOnlyStarred((v) => !v)}
                                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-semibold cursor-pointer ${
                                        m.onlyStarred
                                            ? 'border-t2-ink bg-t2-ink text-t2-surface'
                                            : 'border-t2-line text-t2-ink-2 hover:bg-t2-hover'
                                    }`}
                                >
                                    <Star size={12} />
                                    <span>Markiert</span>
                                </button>
                                <button
                                    type="button"
                                    aria-label="Filter und Regeln öffnen"
                                    onClick={() => { setSheetTab('filters'); setSheetOpen(true); }}
                                    className="ml-auto grid h-7 w-7 shrink-0 place-items-center rounded-full border border-t2-line text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
                                >
                                    <SlidersHorizontal size={13} />
                                </button>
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
                                        className={`relative flex w-full flex-col gap-0.5 px-4 py-3 text-left transition-colors hover:bg-t2-hover active:bg-t2-sub cursor-pointer ${
                                            !msg.is_read ? 'bg-t2-sub/45' : ''
                                        }`}
                                        style={bg ? { backgroundColor: bg } : undefined}
                                    >
                                        {!msg.is_read && (
                                            <span
                                                aria-hidden="true"
                                                className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r bg-t2-ink"
                                            />
                                        )}
                                        <div className="flex items-center justify-between gap-2">
                                            <span className={`truncate text-[13px] ${msg.is_read ? 'font-medium text-t2-ink-3' : 'font-bold text-t2-ink'}`}>
                                                {msg.from_name || msg.from_address}
                                            </span>
                                            <span className={`shrink-0 text-xs tabular-nums ${msg.is_read ? 'text-t2-ink-3' : 'font-semibold text-t2-ink'}`}>
                                                {formatMailDate(msg.received_at)}
                                            </span>
                                        </div>
                                        <div className="flex items-center justify-between gap-2">
                                            <span className={`truncate text-[13px] ${msg.is_read ? 'text-t2-ink-2' : 'font-semibold text-t2-ink'}`}>
                                                {msg.subject || '(Kein Betreff)'}
                                            </span>
                                            <div className="flex shrink-0 items-center gap-1.5 text-t2-ink-3">
                                                {msg.has_attachments && <Paperclip size={13} />}
                                                {msg.is_starred && <Star size={13} className="fill-amber-400 text-amber-500" />}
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

            <AnimatePresence>
                {sheetOpen && (
                    <motion.div
                        key="mail-sheet-backdrop"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.18 }}
                        className="fixed inset-0 z-[90] bg-[color-mix(in_srgb,var(--t2-ink)_35%,transparent)]"
                        onClick={() => setSheetOpen(false)}
                        aria-hidden="true"
                    />
                )}
                {sheetOpen && (
                    <motion.div
                        key="mail-sheet-drawer"
                        role="dialog"
                        aria-modal="true"
                        aria-label="Postfächer, Ordner, Filter und Regeln"
                        initial={{ y: '100%' }}
                        animate={{ y: 0 }}
                        exit={{ y: '100%' }}
                        transition={{ type: 'spring', stiffness: 400, damping: 38 }}
                        className="fixed inset-x-0 bottom-0 z-[95] flex max-h-[82dvh] flex-col rounded-t-[24px] border-t border-t2-line bg-t2-surface px-3.5 pt-2"
                        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 18px)' }}
                    >
                        <div className="mx-auto mb-2.5 h-1 w-9 rounded-full bg-t2-line" aria-hidden="true" />

                        <div className="mb-3 grid grid-cols-3 gap-1 rounded-xl bg-t2-sub p-1">
                            {([
                                ['accounts', 'Postfächer'],
                                ['filters', 'Filter'],
                                ['rules', 'Regeln'],
                            ] as const).map(([id, label]) => (
                                <button
                                    key={id}
                                    type="button"
                                    onClick={() => setSheetTab(id)}
                                    className={`rounded-lg py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                                        sheetTab === id
                                            ? 'bg-t2-surface text-t2-ink shadow-xs'
                                            : 'text-t2-ink-3 hover:text-t2-ink'
                                    }`}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>

                        <div className="flex-1 overflow-y-auto">
                            {sheetTab === 'accounts' && (
                                <div className="space-y-1">
                                    <button
                                        type="button"
                                        onClick={() => { m.select({ kind: 'all' }); setSheetOpen(false); }}
                                        className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-[13.5px] cursor-pointer ${
                                            m.selection.kind === 'all' ? 'bg-t2-sub font-bold text-t2-ink' : 'text-t2-ink-2 hover:bg-t2-hover'
                                        }`}
                                    >
                                        <span>Alle Postfächer</span>
                                        {m.totalUnread > 0 && (
                                            <span className="text-xs font-semibold text-t2-ink-3 tabular-nums">{m.totalUnread}</span>
                                        )}
                                    </button>

                                    {m.accounts.map((acc) => {
                                        const active = m.selection.kind === 'account' && m.selection.accountId === acc.id;
                                        const tintBg = acc.color ? `color-mix(in srgb, ${acc.color} ${active ? 16 : 9}%, transparent)` : undefined;
                                        return (
                                            <div key={acc.id} className="space-y-1">
                                                <div
                                                    className={`flex items-center justify-between rounded-xl px-3 py-2.5 text-[13.5px] ${
                                                        active ? 'font-bold text-t2-ink' : 'text-t2-ink hover:opacity-90'
                                                    }`}
                                                    style={tintBg ? { backgroundColor: tintBg } : undefined}
                                                >
                                                    <button
                                                        type="button"
                                                        onClick={() => { m.select({ kind: 'account', accountId: acc.id }); setSheetOpen(false); }}
                                                        className="min-w-0 flex-1 truncate text-left cursor-pointer"
                                                    >
                                                        {acc.label}
                                                    </button>
                                                    <div className="flex items-center gap-1.5 shrink-0">
                                                        {acc.unread_count > 0 && (
                                                            <span className="text-xs font-semibold text-t2-ink-3 tabular-nums">{acc.unread_count}</span>
                                                        )}
                                                        <button
                                                            type="button"
                                                            aria-label={`Postfach ${acc.label} bearbeiten`}
                                                            onClick={() => { setSheetOpen(false); m.setEditingAccount(acc); m.setAccountModalOpen(true); }}
                                                            className="rounded-lg p-1 text-t2-ink-3 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
                                                        >
                                                            <Pencil size={13} />
                                                        </button>
                                                    </div>
                                                </div>

                                                {active && (
                                                    <div className="ml-3 space-y-0.5 border-l border-t2-line-soft pl-2.5">
                                                        {selectedAccountFolders.map((f) => {
                                                            const Icon = FOLDER_ICON[f.special ?? ''] ?? Folder;
                                                            const isFolderActive = (m.folder || 'INBOX').toLowerCase() === f.name.toLowerCase();
                                                            return (
                                                                <button
                                                                    key={f.name}
                                                                    type="button"
                                                                    onClick={() => { void m.openFolder(f.name); setSheetOpen(false); }}
                                                                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs cursor-pointer ${isFolderActive ? 'bg-t2-sub font-semibold text-t2-ink' : 'text-t2-ink-2 hover:bg-t2-hover'}`}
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

                                    <button
                                        type="button"
                                        onClick={() => { setSheetOpen(false); m.setEditingAccount(null); m.setAccountModalOpen(true); }}
                                        className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-t2-line py-2.5 text-xs font-semibold text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
                                    >
                                        <Plus size={14} /> Postfach hinzufügen
                                    </button>
                                </div>
                            )}

                            {sheetTab === 'filters' && (
                                <div className="space-y-1">
                                    {m.filters.length === 0 ? (
                                        <div className="px-3 py-6 text-center text-xs text-t2-ink-3">Noch keine Filter gespeichert</div>
                                    ) : m.filters.map((flt) => {
                                        const active = m.selection.kind === 'filter' && m.selection.filterId === flt.id;
                                        const tintBg = flt.color ? `color-mix(in srgb, ${flt.color} ${active ? 16 : 9}%, transparent)` : undefined;
                                        return (
                                            <div
                                                key={flt.id}
                                                className={`flex items-center justify-between rounded-xl px-3 py-2.5 text-[13.5px] ${active ? 'font-bold text-t2-ink' : 'text-t2-ink'}`}
                                                style={tintBg ? { backgroundColor: tintBg } : undefined}
                                            >
                                                <button
                                                    type="button"
                                                    onClick={() => { m.select({ kind: 'filter', filterId: flt.id }); setSheetOpen(false); }}
                                                    className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                                                >
                                                    <Filter size={13} className="shrink-0 text-t2-ink-3" />
                                                    <span className="truncate">{flt.name}</span>
                                                    {flt.show_in_feed && <Rss size={12} className="shrink-0 text-t2-ink-3" />}
                                                </button>
                                                <button
                                                    type="button"
                                                    aria-label={`Filter ${flt.name} bearbeiten`}
                                                    onClick={() => { setSheetOpen(false); m.setEditingFilter(flt); m.setFilterModalOpen(true); }}
                                                    className="rounded-lg p-1 text-t2-ink-3 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
                                                >
                                                    <Pencil size={13} />
                                                </button>
                                            </div>
                                        );
                                    })}
                                    <button
                                        type="button"
                                        onClick={() => { setSheetOpen(false); m.setEditingFilter(null); m.setFilterModalOpen(true); }}
                                        className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-t2-line py-2.5 text-xs font-semibold text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
                                    >
                                        <Plus size={14} /> Filter anlegen
                                    </button>
                                </div>
                            )}

                            {sheetTab === 'rules' && (
                                <div className="space-y-1">
                                    {m.rules.length === 0 ? (
                                        <div className="px-3 py-6 text-center text-xs text-t2-ink-3">Noch keine Regeln angelegt</div>
                                    ) : m.rules.map((r) => {
                                        const tintBg = r.color ? `color-mix(in srgb, ${r.color} 9%, transparent)` : undefined;
                                        return (
                                            <div
                                                key={r.id}
                                                className="flex items-center justify-between rounded-xl px-3 py-2.5 text-[13.5px] text-t2-ink"
                                                style={tintBg ? { backgroundColor: tintBg } : undefined}
                                            >
                                                <button
                                                    type="button"
                                                    title={describeActions(r.actions)}
                                                    onClick={() => { setSheetOpen(false); m.setEditingRule(r); m.setRuleModalOpen(true); }}
                                                    className={`flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer ${r.enabled ? '' : 'opacity-50'}`}
                                                >
                                                    <Workflow size={13} className="shrink-0 text-t2-ink-3" />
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
                                        );
                                    })}
                                    <button
                                        type="button"
                                        onClick={() => { setSheetOpen(false); m.setEditingRule(null); m.setRuleModalOpen(true); }}
                                        className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-t2-line py-2.5 text-xs font-semibold text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
                                    >
                                        <Plus size={14} /> Neue Regel
                                    </button>
                                </div>
                            )}
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>

            <MailAccountModal open={m.accountModalOpen} account={m.editingAccount} onClose={() => m.setAccountModalOpen(false)} onSaved={() => { void m.loadMeta(); void m.loadMessages(); }} />
            <MailFilterModal open={m.filterModalOpen} filter={m.editingFilter} accounts={m.accounts} onClose={() => m.setFilterModalOpen(false)} onSaved={() => { void m.loadMeta(); void m.loadMessages(); }} />
            <MailRuleModal open={m.ruleModalOpen} rule={m.editingRule} accounts={m.accounts} onClose={() => m.setRuleModalOpen(false)} onSaved={() => void m.loadMeta()} />
        </div>
    );
}
