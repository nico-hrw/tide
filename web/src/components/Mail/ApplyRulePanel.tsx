'use client';

import React, { useEffect, useState } from 'react';
import { Loader2, Play } from 'lucide-react';
import { applyMailRule, listRemoteFolders, type MailAccount, type MailFolderInfo, type MailRule } from '@/lib/mailApi';

const MAX_MAILS = 1000;
const select = 'rounded-lg border border-t2-line bg-t2-sub px-2 py-1 text-xs text-t2-ink outline-none focus:border-t2-ink-3';

/** Apply a saved rule by hand to a mailbox folder (rules otherwise only run on new mail). */
export default function ApplyRulePanel({ rule, accounts, beforeApply }: { rule: MailRule; accounts: MailAccount[]; beforeApply: () => Promise<string | null> }) {
    const candidates = accounts.filter((a) => rule.account_ids.length === 0 || rule.account_ids.includes(a.id));
    const [accountId, setAccountId] = useState(candidates[0]?.id ?? '');
    const [folder, setFolder] = useState('INBOX');
    const [folders, setFolders] = useState<MailFolderInfo[]>([]);
    const [limit, setLimit] = useState(100);
    const [running, setRunning] = useState(false);
    const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

    useEffect(() => {
        if (!accountId) return;
        let cancelled = false;
        void listRemoteFolders(accountId).then((f) => { if (!cancelled) setFolders(f); }).catch(() => { if (!cancelled) setFolders([]); });
        return () => { cancelled = true; };
    }, [accountId]);

    if (candidates.length === 0) return null;

    const run = async () => {
        setRunning(true);
        setMessage(null);
        try {
            const problem = await beforeApply(); // saves what the dialog shows, so the saved rule is the one applied
            if (problem) { setMessage({ text: problem, error: true }); return; }
            const r = await applyMailRule(rule.id, { accountId, folder, limit: Math.min(MAX_MAILS, Math.max(1, Math.round(limit) || 1)) });
            const base = `${r.checked} Mails geprüft, ${r.matched} passen, bei ${r.applied} wurde etwas geändert.`;
            setMessage({ text: r.errors.length ? `${base} ${r.errors.join(' ')}` : base, error: r.errors.length > 0 });
        } catch (err) {
            setMessage({ text: err instanceof Error ? err.message : 'Regel konnte nicht angewendet werden', error: true });
        } finally {
            setRunning(false);
        }
    };

    return (
        <section className="space-y-2 rounded-xl border border-t2-line-soft bg-t2-sub/60 p-3">
            <h3 className="text-xs font-semibold text-t2-ink">Jetzt auf vorhandene Mails anwenden</h3>
            <div className="flex flex-wrap items-center gap-2">
                <select aria-label="Postfach" className={select} value={accountId} onChange={(e) => { setAccountId(e.target.value); setFolder('INBOX'); }}>
                    {candidates.map((a) => (<option key={a.id} value={a.id}>{a.label || a.email}</option>))}
                </select>
                <select aria-label="Ordner" className={select} value={folder} onChange={(e) => setFolder(e.target.value)}>
                    <option value="INBOX">Posteingang</option>
                    {folders.filter((f) => f.special !== 'inbox' && f.name.toUpperCase() !== 'INBOX').map((f) => (<option key={f.name} value={f.name}>{f.name}</option>))}
                </select>
                <label className="flex items-center gap-1.5 text-xs text-t2-ink-2">
                    die letzten
                    <input aria-label="Anzahl Mails" type="number" min={1} max={MAX_MAILS} value={limit} onChange={(e) => setLimit(Number(e.target.value))} className={`${select} w-[72px]`} />
                    Mails
                </label>
                <button type="button" onClick={() => void run()} disabled={running} className="flex items-center gap-1.5 rounded-lg border border-t2-line px-3 py-1 text-xs font-medium text-t2-ink hover:bg-t2-hover disabled:opacity-50 cursor-pointer">
                    {running ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />} Anwenden
                </button>
            </div>
            <p className="text-[11px] text-t2-ink-3">Fehlende ältere Mails holt Tide dafür vom Server (höchstens 1000, damit der Speicher klein bleibt). Für alle Mails braucht es eine richtige Mail-App. Es gibt dabei keine Benachrichtigungen. Die Regel wird vorher mit deinen aktuellen Änderungen gespeichert.</p>
            {message && <p role="status" className={`text-[11px] ${message.error ? 'text-red-500' : 'text-t2-ink-2'}`}>{message.text}</p>}
        </section>
    );
}
