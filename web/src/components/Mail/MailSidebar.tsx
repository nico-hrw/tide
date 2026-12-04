'use client';

import React, { useState } from 'react';
import {
    Archive, ChevronRight, FileText, Filter, Folder, FolderPlus, Inbox, Mail, Pencil, Plus, Rss, Send, ShieldAlert, Trash2, Workflow,
} from 'lucide-react';
import type { MailAccount, MailFilter, MailFolderInfo, MailRule } from '@/lib/mailApi';
import { describeActions } from '@/lib/mailRules';

export type MailSelection =
    | { kind: 'all' }
    | { kind: 'account'; accountId: string }
    | { kind: 'filter'; filterId: string };

interface MailSidebarProps {
    accounts: MailAccount[];
    filters: MailFilter[];
    rules: MailRule[];
    loading: boolean;
    selection: MailSelection;
    folder: string;
    /** Folders of the selected mailbox (from the server). */
    folders: MailFolderInfo[];
    totalUnread: number;
    onSelect: (s: MailSelection) => void;
    onFolder: (name: string) => void;
    onAddAccount: () => void;
    onEditAccount: (a: MailAccount) => void;
    onAddFilter: () => void;
    onEditFilter: (f: MailFilter) => void;
    onAddRule: () => void;
    onEditRule: (r: MailRule) => void;
    onToggleRule: (r: MailRule) => void;
    onCreateFolder: (name: string) => Promise<void>;
}

const FOLDER_ICON: Record<string, React.ComponentType<{ size?: number; className?: string }>> = {
    inbox: Inbox, junk: ShieldAlert, trash: Trash2, sent: Send, drafts: FileText, archive: Archive,
};

const FOLDER_LABEL: Record<string, string> = { inbox: 'Posteingang', junk: 'Spam', trash: 'Papierkorb', sent: 'Gesendet', drafts: 'Entwürfe', archive: 'Archiv' };
const FOLDER_ORDER = ['inbox', 'drafts', 'sent', 'archive', 'junk', 'trash'];

function sortFolders(list: MailFolderInfo[]): MailFolderInfo[] {
    const rank = (f: MailFolderInfo) => { const i = FOLDER_ORDER.indexOf(f.special ?? ''); return i === -1 ? FOLDER_ORDER.length : i; };
    return [...list].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'de'));
}

const sectionTitle = 'flex items-center justify-between px-2.5 text-[11px] font-semibold uppercase tracking-wide text-t2-ink-3';
const addButton = 'rounded p-1 hover:bg-t2-hover hover:text-t2-ink cursor-pointer';

export default function MailSidebar(p: MailSidebarProps) {
    const [creating, setCreating] = useState(false);
    const [showCustom, setShowCustom] = useState(false);
    const [folderName, setFolderName] = useState('');
    const [folderError, setFolderError] = useState<string | null>(null);

    const submitFolder = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!folderName.trim()) return;
        setFolderError(null);
        try {
            await p.onCreateFolder(folderName.trim());
            setFolderName('');
            setCreating(false);
        } catch (err) {
            setFolderError(err instanceof Error ? err.message : 'Ordner konnte nicht angelegt werden');
        }
    };

    return (
        <aside className="flex w-64 shrink-0 flex-col border-r border-t2-line bg-t2-surface">
            <div className="flex items-center justify-between border-b border-t2-line-soft px-4 py-3">
                <div className="flex items-center gap-2 text-sm font-semibold"><Mail size={16} /><span>Postfächer</span></div>
                <button type="button" onClick={p.onAddAccount} title="Postfach hinzufügen" className="rounded-lg p-1.5 text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"><Plus size={15} /></button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-2 py-2">
                <div className="space-y-0.5">
                    <button
                        type="button"
                        onClick={() => p.onSelect({ kind: 'all' })}
                        className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium cursor-pointer ${p.selection.kind === 'all' ? 'bg-t2-sub text-t2-ink' : 'text-t2-ink-2 hover:bg-t2-hover'}`}
                    >
                        <span className="flex items-center gap-2"><Inbox size={14} /> Alle Postfächer</span>
                        {p.totalUnread > 0 && <span className="rounded-full bg-t2-ink px-1.5 py-0.5 text-[11px] font-semibold text-t2-surface">{p.totalUnread}</span>}
                    </button>

                    {p.accounts.map((acc) => {
                        const active = p.selection.kind === 'account' && p.selection.accountId === acc.id;
                        return (
                            <div key={acc.id}>
                                <div className={`group flex items-center justify-between rounded-xl px-2.5 py-1.5 text-xs ${active ? 'bg-t2-sub font-medium text-t2-ink' : 'text-t2-ink-2 hover:bg-t2-hover'}`}>
                                    <button type="button" onClick={() => p.onSelect({ kind: 'account', accountId: acc.id })} className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer">
                                        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: acc.color }} />
                                        <span className="truncate">{acc.label}</span>
                                    </button>
                                    <div className="flex items-center gap-1">
                                        {acc.unread_count > 0 && <span className="rounded-full bg-t2-stage px-1.5 py-0.5 text-[11px] text-t2-ink">{acc.unread_count}</span>}
                                        <button type="button" onClick={() => p.onEditAccount(acc)} title="Postfach bearbeiten" className="rounded p-1 opacity-0 hover:bg-t2-stage group-hover:opacity-100 cursor-pointer"><Pencil size={12} /></button>
                                    </div>
                                </div>

                                {active && (
                                    <div className="ml-3 mt-0.5 space-y-0.5 border-l border-t2-line-soft pl-2">
                                        {(() => {
                                            const current = (p.folder || 'INBOX').toLowerCase();
                                            const sorted = sortFolders(p.folders);
                                            const system = sorted.filter((f) => f.special);
                                            const custom = sorted.filter((f) => !f.special);
                                            // Custom folders stay behind a toggle unless the open one is among them.
                                            const customOpen = showCustom || custom.some((f) => f.name.toLowerCase() === current);
                                            const renderFolder = (f: MailFolderInfo) => {
                                                const Icon = FOLDER_ICON[f.special ?? ''] ?? Folder;
                                                const on = current === f.name.toLowerCase();
                                                return (
                                                    <button key={f.name} type="button" onClick={() => p.onFolder(f.name)} className={`flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-xs cursor-pointer ${on ? 'bg-t2-sub font-medium text-t2-ink' : 'text-t2-ink-2 hover:bg-t2-hover'}`}>
                                                        <Icon size={12} className="shrink-0 text-t2-ink-3" />
                                                        <span className="truncate">{FOLDER_LABEL[f.special ?? ''] ?? f.name}</span>
                                                    </button>
                                                );
                                            };
                                            return (
                                                <>
                                                    {system.map(renderFolder)}
                                                    {custom.length > 0 && (
                                                        <button type="button" onClick={() => setShowCustom((v) => !v)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-[11px] text-t2-ink-3 hover:bg-t2-hover hover:text-t2-ink cursor-pointer">
                                                            <ChevronRight size={12} className={`shrink-0 transition-transform ${customOpen ? 'rotate-90' : ''}`} />
                                                            {customOpen ? 'Weniger anzeigen' : `${custom.length} weitere Ordner`}
                                                        </button>
                                                    )}
                                                    {customOpen && custom.map(renderFolder)}
                                                </>
                                            );
                                        })()}
                                        {creating ? (
                                            <form onSubmit={submitFolder} className="px-1 pb-1">
                                                <input
                                                    autoFocus
                                                    value={folderName}
                                                    onChange={(e) => setFolderName(e.target.value)}
                                                    onKeyDown={(e) => { if (e.key === 'Escape') { setCreating(false); setFolderError(null); } }}
                                                    placeholder="Ordnername"
                                                    aria-label="Neuer Ordner"
                                                    className="w-full rounded-lg border border-t2-line bg-t2-sub px-2 py-1 text-xs text-t2-ink outline-none focus:border-t2-ink-3"
                                                />
                                                {folderError && <div className="mt-1 text-[11px] text-red-500">{folderError}</div>}
                                            </form>
                                        ) : (
                                            <button type="button" onClick={() => setCreating(true)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-xs text-t2-ink-3 hover:bg-t2-hover hover:text-t2-ink cursor-pointer">
                                                <FolderPlus size={12} /> Neuer Ordner
                                            </button>
                                        )}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                    {!p.loading && p.accounts.length === 0 && <div className="px-2.5 py-3 text-xs text-t2-ink-3">Noch kein Postfach verbunden.</div>}
                </div>

                <div className="space-y-1">
                    <div className={sectionTitle}>
                        <span>Regeln</span>
                        <button type="button" onClick={p.onAddRule} title="Regel erstellen" className={addButton}><Plus size={13} /></button>
                    </div>
                    {p.rules.map((r) => (
                        <div key={r.id} className="group flex items-center justify-between rounded-xl px-2.5 py-1.5 text-xs text-t2-ink-2 hover:bg-t2-hover">
                            <button type="button" onClick={() => p.onEditRule(r)} title={describeActions(r.actions)} className={`flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer ${r.enabled ? '' : 'opacity-50'}`}>
                                <Workflow size={12} style={{ color: r.color }} />
                                <span className="truncate">{r.name}</span>
                                {r.actions.show_in_feed && <span title="Im Aktivitäts-Feed" className="text-t2-ink-3"><Rss size={11} /></span>}
                            </button>
                            <button type="button" role="switch" aria-checked={r.enabled} aria-label={`Regel ${r.name} ${r.enabled ? 'ausschalten' : 'einschalten'}`} onClick={() => p.onToggleRule(r)} className={`ml-1 h-4 w-7 shrink-0 rounded-full p-0.5 transition-colors cursor-pointer ${r.enabled ? 'bg-t2-ink' : 'bg-t2-line'}`}>
                                <span className={`block h-3 w-3 rounded-full bg-t2-surface transition-transform ${r.enabled ? 'translate-x-3' : ''}`} />
                            </button>
                        </div>
                    ))}
                    {p.rules.length === 0 && <div className="px-2.5 text-[11px] leading-snug text-t2-ink-3">Regeln sortieren neue Mails: verschieben, hervorheben, benachrichtigen oder im Feed zeigen.</div>}
                </div>

                <div className="space-y-1">
                    <div className={sectionTitle}>
                        <span>Gespeicherte Suchen</span>
                        <button type="button" onClick={p.onAddFilter} title="Suche speichern" className={addButton}><Plus size={13} /></button>
                    </div>
                    {p.filters.map((flt) => {
                        const active = p.selection.kind === 'filter' && p.selection.filterId === flt.id;
                        return (
                            <div key={flt.id} className={`group flex items-center justify-between rounded-xl px-2.5 py-1.5 text-xs ${active ? 'bg-t2-sub font-medium text-t2-ink' : 'text-t2-ink-2 hover:bg-t2-hover'}`}>
                                <button type="button" onClick={() => p.onSelect({ kind: 'filter', filterId: flt.id })} className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer">
                                    <Filter size={12} style={{ color: flt.color }} />
                                    <span className="truncate">{flt.name}</span>
                                    {flt.show_in_feed && <span title="Im Aktivitäts-Feed aktiv" className="text-t2-ink-3"><Rss size={11} /></span>}
                                </button>
                                <button type="button" onClick={() => p.onEditFilter(flt)} title="Suche bearbeiten" className="rounded p-1 opacity-0 hover:bg-t2-stage group-hover:opacity-100 cursor-pointer"><Pencil size={12} /></button>
                            </div>
                        );
                    })}
                </div>
            </div>
        </aside>
    );
}
