'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Rss, Trash2, X } from 'lucide-react';
import DT from '@/lib/designTokens';
import {
    createMailFilter,
    deleteMailFilter,
    updateMailFilter,
    type MailAccount,
    type MailExpr,
    type MailFilter,
} from '@/lib/mailApi';
import { checkExpr, describeExpr, emptyExpr } from '@/lib/mailRules';
import RuleBuilder from './RuleBuilder';

interface MailFilterModalProps {
    open: boolean;
    filter: MailFilter | null;
    accounts: MailAccount[];
    onClose: () => void;
    onSaved: () => void;
}

const FILTER_COLORS = ['#6366F1', '#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#EC4899'];

/** Saved search: the same condition builder as mail rules, without actions. */
export default function MailFilterModal({ open, filter, accounts, onClose, onSaved }: MailFilterModalProps) {
    const [name, setName] = useState('');
    const [color, setColor] = useState(FILTER_COLORS[0]);
    const [accountIds, setAccountIds] = useState<string[]>([]);
    const [folder, setFolder] = useState('');
    const [expr, setExpr] = useState<MailExpr>(emptyExpr());
    const [showInFeed, setShowInFeed] = useState(true);

    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!open) return;
        if (filter) {
            setName(filter.name);
            setColor(filter.color || FILTER_COLORS[0]);
            setAccountIds(filter.account_ids || []);
            setFolder(filter.folder || '');
            setExpr(filter.condition ?? emptyExpr());
            setShowInFeed(filter.show_in_feed);
        } else {
            setName('');
            setColor(FILTER_COLORS[0]);
            setAccountIds([]);
            setFolder('');
            setExpr(emptyExpr());
            setShowInFeed(true);
        }
        setError(null);
    }, [open, filter]);

    const summary = useMemo(() => `WENN ${describeExpr(expr)}`, [expr]);

    if (!open) return null;

    const toggleAccount = (id: string) => {
        setAccountIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
    };

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        const problem = checkExpr(expr);
        if (problem) {
            setError(problem);
            return;
        }
        setSaving(true);
        setError(null);
        try {
            const payload = {
                name: name.trim(),
                color,
                account_ids: accountIds,
                folder: folder.trim(),
                condition: expr,
                show_in_feed: showInFeed,
            };
            if (filter) {
                await updateMailFilter(filter.id, payload);
            } else {
                await createMailFilter(payload);
            }
            onSaved();
            onClose();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Suche konnte nicht gespeichert werden');
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async () => {
        if (!filter) return;
        setSaving(true);
        setError(null);
        try {
            await deleteMailFilter(filter.id);
            onSaved();
            onClose();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Löschen fehlgeschlagen');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[900] flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs">
            <div
                className="flex max-h-[90vh] w-full max-w-xl flex-col border border-t2-line bg-t2-surface p-6 text-t2-ink shadow-xl"
                style={{ borderRadius: DT.modal.radius }}
            >
                <div className="mb-4 flex items-center justify-between">
                    <h2 className="text-base font-semibold">
                        {filter ? 'Suche bearbeiten' : 'Neue Suche erstellen'}
                    </h2>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-lg p-1.5 text-t2-ink-3 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
                        aria-label="Schließen"
                    >
                        <X size={16} />
                    </button>
                </div>

                <form onSubmit={handleSave} className="flex min-h-0 flex-col gap-3.5 overflow-y-auto text-sm">
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="mb-1 block text-xs font-medium text-t2-ink-2">Name der Suche</label>
                            <input
                                type="text"
                                required
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                placeholder="z. B. Rechnungen, Uni Wichtig"
                                className="w-full rounded-lg border border-t2-line bg-t2-sub px-3 py-1.5 text-sm text-t2-ink outline-none focus:border-t2-ink-3"
                            />
                        </div>
                        <div>
                            <label className="mb-1 block text-xs font-medium text-t2-ink-2">Badge-Farbe</label>
                            <div className="flex h-[34px] items-center gap-2">
                                {FILTER_COLORS.map((swatch) => (
                                    <button
                                        key={swatch}
                                        type="button"
                                        onClick={() => setColor(swatch)}
                                        className={`h-6 w-6 rounded-full border-2 transition-transform cursor-pointer ${
                                            color === swatch ? 'scale-110 border-t2-ink' : 'border-transparent'
                                        }`}
                                        style={{ backgroundColor: swatch }}
                                        aria-label={`Farbe ${swatch}`}
                                    />
                                ))}
                            </div>
                        </div>
                    </div>

                    {accounts.length > 0 && (
                        <div>
                            <label className="mb-1 block text-xs font-medium text-t2-ink-2">
                                Postfächer (leer = alle Postfächer)
                            </label>
                            <div className="flex flex-wrap gap-1.5">
                                {accounts.map((acc) => {
                                    const active = accountIds.includes(acc.id);
                                    return (
                                        <button
                                            key={acc.id}
                                            type="button"
                                            onClick={() => toggleAccount(acc.id)}
                                            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs cursor-pointer ${
                                                active
                                                    ? 'border-t2-ink bg-t2-ink text-t2-surface'
                                                    : 'border-t2-line bg-t2-sub text-t2-ink-2 hover:bg-t2-hover'
                                            }`}
                                        >
                                            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: acc.color }} />
                                            {acc.label}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    <div>
                        <label className="mb-1 block text-xs font-medium text-t2-ink-2">Ordner (optional, leer = alle)</label>
                        <input
                            type="text"
                            value={folder}
                            onChange={(e) => setFolder(e.target.value)}
                            placeholder="z. B. INBOX"
                            className="w-full rounded-lg border border-t2-line bg-t2-sub px-3 py-1.5 text-sm text-t2-ink outline-none focus:border-t2-ink-3"
                        />
                    </div>

                    <div>
                        <label className="mb-1 block text-xs font-medium text-t2-ink-2">Bedingungen</label>
                        <RuleBuilder value={expr} onChange={(next) => { setExpr(next); setError(null); }} />
                    </div>

                    <div className="rounded-lg bg-t2-sub px-3 py-2 text-xs leading-relaxed text-t2-ink-2">{summary}</div>

                    <label className="flex items-center gap-2 text-xs font-medium text-t2-ink cursor-pointer">
                        <input type="checkbox" checked={showInFeed} onChange={(e) => setShowInFeed(e.target.checked)} />
                        <Rss size={13} /> Im Aktivitäts-Feed anzeigen
                    </label>

                    {error && <div className="rounded-lg bg-red-500/15 px-3 py-2 text-xs text-red-500">{error}</div>}

                    <div className="flex items-center justify-between pt-2">
                        <div>
                            {filter && (
                                <button
                                    type="button"
                                    onClick={handleDelete}
                                    disabled={saving}
                                    className="flex items-center gap-1 rounded-lg border border-red-500/30 px-3 py-1.5 text-xs font-medium text-red-500 hover:bg-red-500/10 cursor-pointer"
                                >
                                    <Trash2 size={13} /> Löschen
                                </button>
                            )}
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={onClose}
                                className="rounded-lg px-3 py-1.5 text-xs font-medium text-t2-ink-2 hover:bg-t2-hover cursor-pointer"
                            >
                                Abbrechen
                            </button>
                            <button
                                type="submit"
                                disabled={saving}
                                className="flex items-center gap-1.5 rounded-lg bg-t2-ink px-4 py-1.5 text-xs font-medium text-t2-surface hover:opacity-90 disabled:opacity-50 cursor-pointer"
                            >
                                {saving && <Loader2 size={13} className="animate-spin" />}
                                Speichern
                            </button>
                        </div>
                    </div>
                </form>
            </div>
        </div>
    );
}
