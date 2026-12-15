'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, FolderInput, ListFilter, ImageOff, Loader2, Mail as MailIcon, MailOpen, Paperclip, ShieldAlert, Star, Trash2 } from 'lucide-react';
import { getSafeColor } from '@/lib/designTokens';
import type { MailFolderInfo, MailMessageDetail, MailRule } from '@/lib/mailApi';
import { buildMailSrcDoc, hasRemoteImages, initials, splitTextLinks } from '@/lib/mailHtml';

interface MailReaderProps {
    message: MailMessageDetail;
    /** Opt-in of the mailbox: remote images are loaded without asking. */
    loadImagesByDefault: boolean;
    folders: MailFolderInfo[];
    busy?: boolean;
    onToggleRead: () => void;
    onToggleStar: () => void;
    onDelete: () => void;
    onMove: (folder: string) => void;
    /** Saved rules that can be applied to this mail by hand. */
    rules?: MailRule[];
    onApplyRule?: (rule: MailRule) => void;
}

function formatFullDate(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** One reader per message (the parent sets key={message.id}), so "load images once" and the open menu reset themselves. */

/** HTML in a sandboxed iframe (no scripts) that grows with its content, so the page scrolls instead of the frame. */
function MailHtmlFrame({ html, allowImages, title }: { html: string; allowImages: boolean; title: string }) {
    const ref = useRef<HTMLIFrameElement>(null);
    const [height, setHeight] = useState(240);
    const srcDoc = useMemo(() => buildMailSrcDoc(html, allowImages), [html, allowImages]);

    const measure = () => {
        const doc = ref.current?.contentDocument;
        if (doc?.documentElement) setHeight(Math.max(120, doc.documentElement.scrollHeight + 4));
    };
    useEffect(() => {
        const frame = ref.current;
        if (!frame) return;
        const t = window.setTimeout(measure, 400); // images that load late
        return () => window.clearTimeout(t);
    }, [srcDoc]);

    return (
        <iframe
            ref={ref}
            title={title}
            // No scripts. allow-same-origin only lets us measure the height; links open in a new tab.
            sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="no-referrer"
            srcDoc={srcDoc}
            onLoad={measure}
            style={{ height }}
            className="block w-full border-0 bg-white"
        />
    );
}

function IconButton({ label, onClick, active, danger, children }: { label: string; onClick: () => void; active?: boolean; danger?: boolean; children: React.ReactNode }) {
    return (
        <button
            type="button"
            title={label}
            aria-label={label}
            onClick={onClick}
            className={`rounded-lg p-2 transition-colors cursor-pointer ${
                danger ? 'text-t2-ink-2 hover:bg-red-500/10 hover:text-red-500' : active ? 'text-amber-500 hover:bg-t2-hover' : 'text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink'
            }`}
        >
            {children}
        </button>
    );
}

export default function MailReader({ message: m, loadImagesByDefault, folders, busy, onToggleRead, onToggleStar, onDelete, onMove, rules = [], onApplyRule }: MailReaderProps) {
    const [imagesOnce, setImagesOnce] = useState(false);
    const [moveOpen, setMoveOpen] = useState(false);
    const [rulesOpen, setRulesOpen] = useState(false);
    const applicable = rules.filter((r) => r.account_ids.length === 0 || r.account_ids.includes(m.account_id));

    const sender = m.from_name || m.from_address;
    const remote = Boolean(m.body_html) && hasRemoteImages(m.body_html ?? '');
    const allowImages = loadImagesByDefault || imagesOnce;
    const targets = folders.filter((f) => f.special !== 'inbox' && f.name !== m.folder);

    return (
        <article className="flex h-full min-h-0 flex-col bg-t2-sub">
            <header className="border-b border-t2-line bg-t2-surface px-4 pb-4 pt-5 md:px-8">
                <div className="mx-auto flex max-w-3xl items-start justify-between gap-4">
                    <h1 className="text-[22px] font-semibold leading-snug tracking-[-0.01em] text-t2-ink">{m.subject || '(Kein Betreff)'}</h1>
                    <div className="relative flex shrink-0 items-center">
                        <IconButton label={m.is_read ? 'Als ungelesen markieren' : 'Als gelesen markieren'} onClick={onToggleRead}>
                            {m.is_read ? <MailIcon size={16} /> : <MailOpen size={16} />}
                        </IconButton>
                        <IconButton label={m.is_starred ? 'Markierung entfernen' : 'Markieren'} onClick={onToggleStar} active={m.is_starred}>
                            <Star size={16} className={m.is_starred ? 'fill-amber-400' : ''} />
                        </IconButton>
                        <IconButton label="In den Spam-Ordner verschieben" onClick={() => onMove('@spam')}><ShieldAlert size={16} /></IconButton>
                        <IconButton label="In einen Ordner verschieben" onClick={() => { setMoveOpen((v) => !v); setRulesOpen(false); }}><FolderInput size={16} /></IconButton>
                        {onApplyRule && (
                            <IconButton label="Regel auf diese Mail anwenden" onClick={() => { setRulesOpen((v) => !v); setMoveOpen(false); }}><ListFilter size={16} /></IconButton>
                        )}
                        <IconButton label="Löschen" onClick={onDelete} danger><Trash2 size={16} /></IconButton>
                        {rulesOpen && onApplyRule && (
                            <div role="menu" className="absolute right-0 top-full z-20 mt-1 max-h-64 w-60 overflow-y-auto rounded-xl border border-t2-line bg-t2-surface p-1 shadow-lg">
                                {applicable.length === 0 ? (
                                    <div className="px-3 py-2 text-xs text-t2-ink-3">Keine Regel für dieses Postfach</div>
                                ) : applicable.map((r) => (
                                    <button key={r.id} type="button" role="menuitem" onClick={() => { setRulesOpen(false); onApplyRule(r); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-xs text-t2-ink hover:bg-t2-hover cursor-pointer">
                                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: r.color }} /> <span className="truncate">{r.name}</span>
                                    </button>
                                ))}
                            </div>
                        )}
                        {moveOpen && (
                            <div role="menu" className="absolute right-0 top-full z-20 mt-1 max-h-64 w-56 overflow-y-auto rounded-xl border border-t2-line bg-t2-surface p-1 shadow-lg">
                                {targets.length === 0 ? (
                                    <div className="px-3 py-2 text-xs text-t2-ink-3">Keine weiteren Ordner</div>
                                ) : targets.map((f) => (
                                    <button key={f.name} type="button" role="menuitem" onClick={() => { setMoveOpen(false); onMove(f.name); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-xs text-t2-ink hover:bg-t2-hover cursor-pointer">
                                        <Archive size={13} className="text-t2-ink-3" /> <span className="truncate">{f.name}</span>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                </div>

                <div className="mx-auto mt-4 flex max-w-3xl items-center gap-3">
                    <span
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-bold text-white"
                        style={{ backgroundColor: getSafeColor(sender) }}
                        aria-hidden="true"
                    >
                        {initials(sender)}
                    </span>
                    <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-t2-ink">
                            {sender}
                            {m.from_name && <span className="ml-1.5 font-normal text-t2-ink-3">&lt;{m.from_address}&gt;</span>}
                        </div>
                        <div className="truncate text-xs text-t2-ink-3">
                            An {m.to_addresses.length ? m.to_addresses.join(', ') : 'mich'}
                        </div>
                    </div>
                    <div className="shrink-0 text-right text-xs text-t2-ink-3">
                        <div>{formatFullDate(m.received_at)}</div>
                        <div className="mt-1 inline-flex items-center gap-1.5">
                            {m.has_attachments && <Paperclip size={12} aria-label="Hat Anhänge" />}
                            <span className="rounded-md px-1.5 py-0.5 text-[11px] font-medium text-white" style={{ backgroundColor: m.account_color || '#3B82F6' }}>
                                {m.account_label || 'Postfach'}
                            </span>
                        </div>
                    </div>
                </div>
            </header>

            <div className="relative min-h-0 flex-1 overflow-y-auto bg-white md:bg-transparent px-0 py-0 md:px-8 md:py-6">
                {busy && <div className="absolute inset-0 z-10 grid place-items-center bg-t2-sub/60"><Loader2 className="animate-spin text-t2-ink-3" size={20} /></div>}
                <div className="mx-auto max-w-3xl">
                    {m.body_html && remote && !allowImages && (
                        <div role="status" className="mx-3 mt-3 mb-2 md:mx-0 md:mt-0 md:mb-3 flex items-center gap-3 rounded-xl border border-t2-line bg-t2-surface px-4 py-2.5 text-xs text-t2-ink-2">
                            <ImageOff size={15} className="shrink-0 text-t2-ink-3" />
                            <span className="flex-1">Bilder aus dem Internet sind blockiert. So sieht der Absender nicht, dass du die Mail gelesen hast.</span>
                            <button type="button" onClick={() => setImagesOnce(true)} className="rounded-lg border border-t2-line px-2.5 py-1 font-medium text-t2-ink hover:bg-t2-hover cursor-pointer">Bilder laden</button>
                        </div>
                    )}
                    <div className="bg-white">
                        {m.body_html ? (
                            <div className="px-3 py-3 md:p-6"><MailHtmlFrame html={m.body_html} allowImages={allowImages} title={m.subject || 'E-Mail-Inhalt'} /></div>
                        ) : (
                            <div className="whitespace-pre-wrap break-words px-3 py-3 md:p-6 text-[14.5px] leading-[1.65] text-gray-800">
                                {splitTextLinks(m.body_text || m.snippet || '(Kein Inhalt)').map((part, i) =>
                                    part.href ? (
                                        <a key={i} href={part.href} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline-offset-2 hover:underline">{part.text}</a>
                                    ) : (
                                        <React.Fragment key={i}>{part.text}</React.Fragment>
                                    ),
                                )}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </article>
    );
}
