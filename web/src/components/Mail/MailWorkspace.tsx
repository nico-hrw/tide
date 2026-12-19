'use client';

import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Loader2, Mail, Paperclip, RefreshCw, Search, Star, Trash2 } from 'lucide-react';
import { highlightBackground } from '@/lib/mailRules';
import MailAccountModal from './MailAccountModal';
import MailFilterModal from './MailFilterModal';
import MailReader from './MailReader';
import MailRuleModal from './MailRuleModal';
import MailSidebar from './MailSidebar';
import { formatMailDate, useMailWorkspace } from './useMailWorkspace';

interface MailWorkspaceProps {
    isActive: boolean;
}

export default function MailWorkspace({ isActive }: MailWorkspaceProps) {
    const {
        accounts,
        filters,
        rules,
        folderCache,
        messages,
        selectedMessage,
        selection,
        selectedAccountId,
        folder,
        searchInput,
        setSearchInput,
        onlyUnread,
        setOnlyUnread,
        onlyStarred,
        setOnlyStarred,
        loadingMeta,
        loadingList,
        loadingDetail,
        acting,
        syncing,
        error,
        notice,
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
        createFolder,
    } = useMailWorkspace(isActive);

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
                onCreateFolder={createFolder}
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
                        <AnimatePresence initial={false}>
                            {messages.map((msg) => {
                                const isSelected = selectedMessage?.id === msg.id;
                                const bg = msg.highlighted ? highlightBackground(msg.highlight_color) : undefined;
                                return (
                                    <motion.div
                                        key={msg.id}
                                        layout="position"
                                        initial={{ opacity: 0 }}
                                        animate={{ opacity: 1 }}
                                        exit={{ opacity: 0, height: 0, overflow: 'hidden' }}
                                        transition={{ duration: 0.15, ease: [0.2, 0.8, 0.2, 1] }}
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
                                            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg bg-t2-surface p-1.5 text-t2-ink-3 opacity-0 shadow-sm transition-opacity duration-150 hover:text-red-500 group-hover:opacity-100 focus:opacity-100 cursor-pointer"
                                        >
                                            <Trash2 size={13} />
                                        </button>
                                    </motion.div>
                                );
                            })}
                        </AnimatePresence>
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
                    <div key={selectedMessage.id} className="flex min-h-0 flex-1 flex-col animate-in fade-in duration-150">
                        <MailReader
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
                    </div>
                )}
            </main>

            <MailAccountModal open={accountModalOpen} account={editingAccount} onClose={() => setAccountModalOpen(false)} onSaved={() => { void loadMeta(); void loadMessages(); }} />
            <MailFilterModal open={filterModalOpen} filter={editingFilter} accounts={accounts} onClose={() => setFilterModalOpen(false)} onSaved={() => { void loadMeta(); void loadMessages(); }} />
            <MailRuleModal open={ruleModalOpen} rule={editingRule} accounts={accounts} onClose={() => setRuleModalOpen(false)} onSaved={() => void loadMeta()} />
        </div>
    );
}
