'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Trash2, X } from 'lucide-react';
import {
    createMailRule,
    deleteMailRule,
    listRemoteFolders,
    testMailRule,
    updateMailRule,
    type MailAccount,
    type MailExpr,
    type MailFolderInfo,
    type MailRule,
    type MailRuleActions,
    type MailRuleTestResult,
} from '@/lib/mailApi';
import { ensureNotificationPermission } from '@/lib/deviceNotify';
import { checkExpr, describeActions, describeExpr, emptyExpr, HIGHLIGHT_CHOICES } from '@/lib/mailRules';
import RuleBuilder from './RuleBuilder';
import NotesTargetPicker from './NotesTargetPicker';
import ApplyRulePanel from './ApplyRulePanel';

interface MailRuleModalProps {
    open: boolean;
    rule: MailRule | null;
    accounts: MailAccount[];
    onClose: () => void;
    onSaved: () => void;
}

const COLORS = ['#6366F1', '#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#EC4899'];
const HIGHLIGHT_COLORS = ['#FACC15', '#FB923C', '#F87171', '#34D399', '#60A5FA', '#C084FC'];
const field = 'w-full rounded-lg border border-t2-line bg-t2-sub px-3 py-1.5 text-sm text-t2-ink outline-none focus:border-t2-ink-3';

export default function MailRuleModal({ open, rule, accounts, onClose, onSaved }: MailRuleModalProps) {
    const [name, setName] = useState('');
    const [color, setColor] = useState(COLORS[0]);
    const [accountIds, setAccountIds] = useState<string[]>([]);
    const [expr, setExpr] = useState<MailExpr>(emptyExpr());
    const [actions, setActions] = useState<MailRuleActions>({ show_in_feed: true });
    const [stop, setStop] = useState(false);
    const [moveMode, setMoveMode] = useState<'none' | 'spam' | 'folder'>('none');
    const [folders, setFolders] = useState<MailFolderInfo[]>([]);
    const [testing, setTesting] = useState(false);
    const [testResult, setTestResult] = useState<MailRuleTestResult | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notifyHint, setNotifyHint] = useState<string | null>(null);

    useEffect(() => {
        if (!open) return;
        setName(rule?.name ?? '');
        setColor(rule?.color || COLORS[0]);
        setAccountIds(rule?.account_ids ?? []);
        setExpr(rule?.expression ?? emptyExpr());
        setActions(rule?.actions ?? { show_in_feed: true });
        setStop(rule?.stop_processing ?? false);
        const mv = rule?.actions.move_to_folder;
        setMoveMode(!mv ? 'none' : mv === '@spam' ? 'spam' : 'folder');
        setTestResult(null);
        setError(null);
    }, [open, rule]);

    // Folder suggestions come from the first mailbox the rule applies to.
    const firstAccountId = accountIds[0] ?? accounts[0]?.id;
    useEffect(() => {
        if (!open || !firstAccountId) return;
        let cancelled = false;
        void listRemoteFolders(firstAccountId).then((f) => { if (!cancelled) setFolders(f); }).catch(() => { if (!cancelled) setFolders([]); });
        return () => { cancelled = true; };
    }, [open, firstAccountId]);

    const summary = useMemo(() => `WENN ${describeExpr(expr)}${describeActions(actions) ? ` DANN ${describeActions(actions)}` : ''}`, [expr, actions]);

    if (!open) return null;

    const patchActions = (patch: Partial<MailRuleActions>) => setActions((a) => ({ ...a, ...patch }));
    const toggleAccount = (id: string) => setAccountIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

    const runTest = async () => {
        const problem = checkExpr(expr);
        if (problem) { setError(problem); return; }
        setTesting(true);
        setError(null);
        try {
            setTestResult(await testMailRule(expr, accountIds));
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Test fehlgeschlagen');
        } finally {
            setTesting(false);
        }
    };

    /** Saves the dialog's current state in place; returns a problem text or null. */
    const saveDraft = async (): Promise<string | null> => {
        if (!rule) return 'Speichere die Regel zuerst.';
        const problem = checkExpr(expr) ?? (actions.save_to_notes && (!actions.save_to_notes.safe || !actions.save_to_notes.folder_id) ? 'Wähle Workspace und Ordner für die Notizen.' : null);
        if (problem) return problem;
        try {
            await updateMailRule(rule.id, { name: name.trim() || rule.name, color, account_ids: accountIds, expression: expr, actions, stop_processing: stop });
            onSaved();
            return null;
        } catch (err) {
            return err instanceof Error ? err.message : 'Regel konnte nicht gespeichert werden';
        }
    };

    const save = async (e: React.FormEvent) => {
        e.preventDefault();
        const noteProblem = actions.save_to_notes && (!actions.save_to_notes.safe || !actions.save_to_notes.folder_id) ? 'Wähle Workspace und Ordner für die Notizen.' : null;
        const problem = noteProblem ?? !name.trim() ? 'Bitte gib der Regel einen Namen.' : checkExpr(expr) ?? (describeActions(actions) ? null : 'Wähle mindestens eine Aktion.');
        if (problem) { setError(problem); return; }
        setSaving(true);
        setError(null);
        try {
            const payload = { name: name.trim(), color, account_ids: accountIds, expression: expr, actions, stop_processing: stop };
            if (rule) await updateMailRule(rule.id, payload);
            else await createMailRule(payload);
            onSaved();
            onClose();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Regel konnte nicht gespeichert werden');
        } finally {
            setSaving(false);
        }
    };

    const remove = async () => {
        if (!rule) return;
        setSaving(true);
        try {
            await deleteMailRule(rule.id);
            onSaved();
            onClose();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Regel konnte nicht gelöscht werden');
        } finally {
            setSaving(false);
        }
    };

    const hl = actions.highlight;
    const hlChoice = hl ? (hl.until_read ? 'read' : String(hl.hours ?? 24)) : '';

    return (
        <div className="fixed inset-0 z-[900] flex items-center justify-center bg-black/30 p-4" role="dialog" aria-modal="true" aria-label="Regel">
            <div className="flex max-h-[92vh] w-full max-w-3xl flex-col rounded-2xl border border-t2-line bg-t2-surface shadow-2xl">
                <div className="flex items-center justify-between border-b border-t2-line-soft px-5 py-3.5">
                    <h2 className="text-sm font-semibold text-t2-ink">{rule ? 'Regel bearbeiten' : 'Neue Regel'}</h2>
                    <button type="button" aria-label="Schließen" onClick={onClose} className="rounded-lg p-1.5 text-t2-ink-3 hover:bg-t2-hover cursor-pointer"><X size={16} /></button>
                </div>

                <form onSubmit={save} className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
                    <div className="grid grid-cols-[1fr_auto] items-end gap-3">
                        <div>
                            <label className="mb-1 block text-xs font-medium text-t2-ink-2">Name</label>
                            <input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Professoren" maxLength={80} />
                        </div>
                        <div className="flex items-center gap-1.5 pb-1.5">
                            {COLORS.map((c) => (
                                <button key={c} type="button" aria-label={`Farbe ${c}`} onClick={() => setColor(c)} className={`h-5 w-5 rounded-full cursor-pointer ${color === c ? 'ring-2 ring-t2-ink ring-offset-1 ring-offset-t2-surface' : ''}`} style={{ backgroundColor: c }} />
                            ))}
                        </div>
                    </div>

                    {accounts.length > 1 && (
                        <div>
                            <label className="mb-1 block text-xs font-medium text-t2-ink-2">Gilt für</label>
                            <div className="flex flex-wrap gap-2 text-xs text-t2-ink-2">
                                <span className={`rounded-lg border px-2 py-1 ${accountIds.length === 0 ? 'border-t2-ink text-t2-ink' : 'border-t2-line'}`}>
                                    <button type="button" className="cursor-pointer" onClick={() => setAccountIds([])}>Alle Postfächer</button>
                                </span>
                                {accounts.map((a) => (
                                    <label key={a.id} className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 cursor-pointer ${accountIds.includes(a.id) ? 'border-t2-ink text-t2-ink' : 'border-t2-line'}`}>
                                        <input type="checkbox" checked={accountIds.includes(a.id)} onChange={() => toggleAccount(a.id)} />
                                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: a.color }} /> {a.label}
                                    </label>
                                ))}
                            </div>
                        </div>
                    )}

                    <section>
                        <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-t2-ink-3">Wenn</h3>
                        <RuleBuilder value={expr} onChange={(next) => { setExpr(next); setTestResult(null); }} />
                        <div className="mt-2 flex items-center gap-3">
                            <button type="button" onClick={() => void runTest()} disabled={testing} className="flex items-center gap-1.5 rounded-lg border border-t2-line px-2.5 py-1 text-xs font-medium text-t2-ink-2 hover:bg-t2-hover disabled:opacity-50 cursor-pointer">
                                {testing && <Loader2 size={12} className="animate-spin" />} An letzten Mails testen
                            </button>
                            {testResult && (
                                <span className="text-xs text-t2-ink-2">
                                    {testResult.matched} von {testResult.checked} Mails passen
                                </span>
                            )}
                        </div>
                        {testResult && testResult.samples.length > 0 && (
                            <ul className="mt-2 space-y-0.5 rounded-lg bg-t2-sub px-3 py-2 text-xs text-t2-ink-2">
                                {testResult.samples.map((s, i) => (
                                    <li key={i} className="truncate"><span className="font-medium text-t2-ink">{s.from_name || s.from_address}</span> · {s.subject || '(Kein Betreff)'}</li>
                                ))}
                            </ul>
                        )}
                    </section>

                    <section className="space-y-3">
                        <h3 className="text-xs font-bold uppercase tracking-wide text-t2-ink-3">Dann</h3>

                        <div className="flex flex-wrap items-center gap-2 text-xs text-t2-ink-2">
                            <span className="w-24 shrink-0">Verschieben</span>
                            <select
                                className="rounded-lg border border-t2-line bg-t2-sub px-2 py-1 text-xs text-t2-ink outline-none"
                                value={moveMode}
                                onChange={(e) => {
                                    const mode = e.target.value as 'none' | 'spam' | 'folder';
                                    setMoveMode(mode);
                                    patchActions({ move_to_folder: mode === 'none' ? undefined : mode === 'spam' ? '@spam' : folders.find((f) => f.special !== 'inbox')?.name ?? '' });
                                }}
                            >
                                <option value="none">nicht verschieben</option>
                                <option value="spam">in den Spam-Ordner</option>
                                <option value="folder">in einen Ordner …</option>
                            </select>
                            {moveMode === 'folder' && (
                                <>
                                    <input
                                        list="mail-rule-folders"
                                        className="min-w-[160px] rounded-lg border border-t2-line bg-t2-sub px-2 py-1 text-xs text-t2-ink outline-none"
                                        value={actions.move_to_folder ?? ''}
                                        placeholder="Ordnername"
                                        onChange={(e) => patchActions({ move_to_folder: e.target.value })}
                                    />
                                    <datalist id="mail-rule-folders">
                                        {folders.filter((f) => f.special !== 'inbox').map((f) => <option key={f.name} value={f.name} />)}
                                    </datalist>
                                </>
                            )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs text-t2-ink-2">
                            <label className="flex w-24 shrink-0 items-center gap-2 cursor-pointer">
                                <input type="checkbox" checked={Boolean(hl)} onChange={(e) => patchActions({ highlight: e.target.checked ? { color: HIGHLIGHT_COLORS[0], hours: 24 } : undefined })} />
                                Hervorheben
                            </label>
                            {hl && (
                                <>
                                    <div className="flex items-center gap-1">
                                        {HIGHLIGHT_COLORS.map((c) => (
                                            <button key={c} type="button" aria-label={`Hervorhebung ${c}`} onClick={() => patchActions({ highlight: { ...hl, color: c } })} className={`h-4 w-4 rounded-full cursor-pointer ${hl.color === c ? 'ring-2 ring-t2-ink ring-offset-1 ring-offset-t2-surface' : ''}`} style={{ backgroundColor: c }} />
                                        ))}
                                    </div>
                                    <span>für</span>
                                    <select
                                        className="rounded-lg border border-t2-line bg-t2-sub px-2 py-1 text-xs text-t2-ink outline-none"
                                        value={hlChoice}
                                        onChange={(e) => patchActions({ highlight: e.target.value === 'read' ? { color: hl.color, until_read: true } : { color: hl.color, hours: Number(e.target.value) } })}
                                    >
                                        {HIGHLIGHT_CHOICES.map((c) => (
                                            <option key={c.label} value={c.untilRead ? 'read' : String(c.hours)}>{c.label}</option>
                                        ))}
                                    </select>
                                </>
                            )}
                        </div>

                        <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs text-t2-ink-2">
                            <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={Boolean(actions.notify)} onChange={(e) => { patchActions({ notify: e.target.checked }); if (e.target.checked) void ensureNotificationPermission().then((ok) => setNotifyHint(ok ? null : 'Benachrichtigungen sind in diesem Browser nicht erlaubt. Erlaube sie in den Browser-Einstellungen für diese Seite.')); else setNotifyHint(null); }} /> Benachrichtigung aufs Handy</label>
                            <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={Boolean(actions.show_in_feed)} onChange={(e) => patchActions({ show_in_feed: e.target.checked })} /> Im Aktivitäts-Feed zeigen</label>
                            <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={Boolean(actions.mark_read)} onChange={(e) => patchActions({ mark_read: e.target.checked })} /> Als gelesen markieren</label>
                            <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={Boolean(actions.star)} onChange={(e) => patchActions({ star: e.target.checked })} /> Markieren (Stern)</label>
                        </div>

                        <div className="space-y-2 text-xs text-t2-ink-2">
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input type="checkbox" checked={Boolean(actions.save_to_notes)} onChange={(e) => patchActions({ save_to_notes: e.target.checked ? { safe: '', folder_id: '' } : undefined })} />
                                Als Notiz in einem Notizordner ablegen
                            </label>
                            {actions.save_to_notes && (
                                <>
                                    <NotesTargetPicker value={actions.save_to_notes} onChange={(next) => patchActions({ save_to_notes: next })} />
                                    <p className="pl-6 text-[11px] text-t2-ink-3">Die Mail erscheint dann als Notiz mit Link zur Mail und nicht mehr einzeln im Aktivitäts-Feed. In anderen Notizen kannst du sie per @ verlinken.</p>
                                </>
                            )}
                        </div>

                        {notifyHint && <p className="text-[11px] text-amber-600">{notifyHint}</p>}
                        {actions.notify && <p className="text-[11px] text-t2-ink-3">Die Benachrichtigung kommt, solange Tide (oder die Android-App) geöffnet ist. Einen Push bei geschlossener App gibt es noch nicht.</p>}
                        <label className="flex items-center gap-2 text-xs text-t2-ink-2 cursor-pointer">
                            <input type="checkbox" checked={stop} onChange={(e) => setStop(e.target.checked)} /> Danach keine weiteren Regeln mehr prüfen
                        </label>
                    </section>

                    {rule && <ApplyRulePanel key={rule.id} rule={rule} accounts={accounts} beforeApply={saveDraft} />}

                    <p className="rounded-lg bg-t2-sub px-3 py-2 text-xs leading-relaxed text-t2-ink-2">{summary}</p>
                    <p className="text-[11px] text-t2-ink-3">Regeln laufen bei neuen Mails im Posteingang. Auf vorhandene Mails kannst du sie in der Regelliste von Hand anwenden.</p>

                    {error && <div role="alert" className="rounded-lg bg-red-500/15 px-3 py-2 text-xs text-red-500">{error}</div>}

                    <div className="flex items-center justify-between pt-1">
                        <div>
                            {rule && (
                                <button type="button" onClick={() => void remove()} disabled={saving} className="flex items-center gap-1 rounded-lg border border-red-500/30 px-3 py-1.5 text-xs font-medium text-red-500 hover:bg-red-500/10 cursor-pointer">
                                    <Trash2 size={13} /> Löschen
                                </button>
                            )}
                        </div>
                        <div className="flex items-center gap-2">
                            <button type="button" onClick={onClose} className="rounded-lg px-3 py-1.5 text-xs font-medium text-t2-ink-2 hover:bg-t2-hover cursor-pointer">Abbrechen</button>
                            <button type="submit" disabled={saving} className="flex items-center gap-1.5 rounded-lg bg-t2-ink px-4 py-1.5 text-xs font-medium text-t2-surface hover:opacity-90 disabled:opacity-50 cursor-pointer">
                                {saving && <Loader2 size={13} className="animate-spin" />} Speichern
                            </button>
                        </div>
                    </div>
                </form>
            </div>
        </div>
    );
}
