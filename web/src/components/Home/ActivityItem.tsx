"use client";

import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { FileText, Image as ImageIcon, Music, Paperclip, Video } from "lucide-react";
import { getSafeColor } from "@/lib/designTokens";
import { formatActivityFullDate, formatActivityTime, type ActivityDayLabel } from "@/lib/activity/dates";
import {
    activityLinkLabel, formatAttachmentSize, isSafeMediaUrl, openableAttachmentUrl, primaryActivityLink, resolveActivityLink,
} from "@/lib/activity/links";
import type { Activity, ActivityActor, ActivityAttachment, ActivityLink } from "@/lib/activity/types";
import { ActivityBody } from "./ActivityBody";
import { ActivityTypeIcon } from "./ActivityTypeIcon";

export interface ActivityItemProps {
    activity: Activity;
    /** Day label shown left of the card; only the first card of a day gets one. */
    dayLabel: ActivityDayLabel | null;
    onFollow: (link: ActivityLink) => void;
    onSetRead: (id: string, read: boolean) => void;
    onArchive: (id: string) => void;
    onRemove: (id: string) => void;
}

const initials = (name: string) =>
    name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("") || "?";

/** Only entries with a person behind them get a picture; calendar, notes and todo entries have none. */
function ActorAvatar({ actor }: { actor?: ActivityActor }) {
    const label = actor?.name || actor?.email;
    if (!actor || actor.kind === "system" || !label) return <div className="h-10 w-10" aria-hidden="true" />;
    const image = isSafeMediaUrl(actor.avatar_url) ? actor.avatar_url : null;
    return (
        <span
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-cover bg-center text-[14px] font-bold text-white"
            style={{ backgroundColor: getSafeColor(label), backgroundImage: image ? `url("${image}")` : undefined }}
            title={actor.email ? `${label} <${actor.email}>` : label}
            aria-hidden="true"
        >
            {!image && initials(label)}
        </span>
    );
}

function DayLabel({ label }: { label: ActivityDayLabel | null }) {
    if (!label) return null;
    return (
        <div className="flex flex-col items-center pt-3.5 text-t2-ink">
            {label.kind === "word" ? (
                <span className="text-[11px] font-extrabold uppercase tracking-[0.08em]">{label.text}</span>
            ) : (
                <>
                    <b className="text-[18px] font-bold leading-none">{label.top}</b>
                    <small className="mt-[3px] text-[11px] font-bold uppercase tracking-[0.08em] text-t2-ink-3">{label.bottom}</small>
                </>
            )}
        </div>
    );
}

function AttachmentIcon({ kind }: { kind: ActivityAttachment["kind"] }) {
    const Icon = kind === "image" ? ImageIcon : kind === "audio" ? Music : kind === "video" ? Video : kind === "document" ? FileText : Paperclip;
    return <Icon size={14} className="shrink-0 text-t2-ink-3" aria-hidden="true" />;
}

function AttachmentChip({ att }: { att: ActivityAttachment }) {
    const url = openableAttachmentUrl(att);
    const size = formatAttachmentSize(att.size);
    const thumb = isSafeMediaUrl(att.thumbnail_url) ? att.thumbnail_url : null;
    const inner = (
        <>
            {thumb ? (
                <span className="h-6 w-6 shrink-0 rounded bg-cover bg-center" style={{ backgroundImage: `url("${thumb}")` }} aria-hidden="true" />
            ) : (
                <AttachmentIcon kind={att.kind} />
            )}
            <span className="max-w-[220px] truncate">{att.name}</span>
            {size && <span className="text-t2-ink-3">{size}</span>}
        </>
    );
    const cls = "inline-flex items-center gap-2 rounded-md border border-t2-line px-2.5 py-1 text-[12px] text-t2-ink-2";
    return url ? (
        <a href={url} target="_blank" rel="noopener noreferrer" className={`${cls} hover:bg-t2-hover`}>{inner}</a>
    ) : (
        <span className={cls}>{inner}</span>
    );
}

export function ActivityItem({ activity: a, dayLabel, onFollow, onSetRead, onArchive, onRemove }: ActivityItemProps) {
    const [open, setOpen] = useState(false);
    const links = (a.links ?? []).filter((l) => resolveActivityLink(l));
    const primary = primaryActivityLink(a.links);
    const attachments = a.attachments ?? [];
    const others = (a.participants ?? []).map((p) => p.name || p.email).filter(Boolean);
    const expandable = Boolean(a.body) || attachments.length > 0 || links.length > 1 || others.length > 0 || a.tags?.length;
    const interactive = expandable || primary !== null;
    const unread = !a.read && !a.local;

    const activate = () => {
        if (unread) onSetRead(a.id, true);
        if (expandable) setOpen((v) => !v);
        else if (primary) onFollow(primary);
    };
    const onKey = (e: React.KeyboardEvent) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activate(); }
    };

    return (
        <div className="relative mb-2 pl-[84px] min-[1460px]:pl-0">
            <div className="absolute left-0 top-0 w-[72px] min-[1460px]:right-full min-[1460px]:left-auto min-[1460px]:mr-4"><DayLabel label={dayLabel} /></div>
            <article
                role={interactive ? "button" : undefined}
                tabIndex={interactive ? 0 : undefined}
                aria-expanded={expandable ? open : undefined}
                onClick={interactive ? (e) => { if ((e.target as HTMLElement).closest("a,button")) return; activate(); } : undefined}
                onKeyDown={interactive ? onKey : undefined}
                className={`grid grid-cols-[40px_1fr_auto] items-start gap-3.5 rounded-[6px] border border-t2-line px-4 py-3.5 text-left transition-colors duration-300 ${
                    unread ? "bg-[color-mix(in_srgb,var(--t2-blue)_5%,var(--background))]" : "bg-[var(--background)]"
                } ${interactive ? "cursor-pointer hover:bg-t2-hover" : ""}`}
            >
                <ActorAvatar actor={a.actor} />
                <div className="min-w-0">
                    <div className={`text-[14px] text-t2-ink ${unread ? "font-semibold" : "font-medium"}`}>
                        <ActivityTypeIcon type={a.type} category={a.category} />
                        {a.title}
                    </div>
                    {a.summary && <div className={`mt-0.5 text-[13px] text-t2-ink-2 ${open ? "" : "line-clamp-2"}`}>{a.summary}</div>}

                    <AnimatePresence initial={false}>
                        {open && (
                            <motion.div
                                initial={{ height: 0, opacity: 0 }}
                                animate={{ height: "auto", opacity: 1 }}
                                exit={{ height: 0, opacity: 0 }}
                                transition={{ duration: 0.2, ease: "easeInOut" }}
                                className="overflow-hidden"
                            >
                                <div className="pt-3 space-y-3 cursor-default" onClick={(e) => e.stopPropagation()}>
                                    {a.body && <ActivityBody body={a.body} format={a.body_format} />}
                                    {attachments.length > 0 && (
                                        <div className="flex flex-wrap gap-2">{attachments.map((att, i) => <AttachmentChip key={att.id ?? `${att.name}-${i}`} att={att} />)}</div>
                                    )}
                                    {links.length > 0 && (
                                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
                                            {links.map((l, i) => (
                                                <button key={i} type="button" onClick={() => onFollow(l)} className="cursor-pointer text-t2-blue hover:underline">
                                                    {activityLinkLabel(l)}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                    <div className="text-[12px] text-t2-ink-3">
                                        {[
                                            a.actor?.name ? `Von ${a.actor.name}${a.actor.email ? ` <${a.actor.email}>` : ""}` : a.actor?.email ? `Von ${a.actor.email}` : "",
                                            others.length ? `Mit ${others.join(", ")}` : "",
                                            a.source_label ?? a.source,
                                            formatActivityFullDate(a.occurred_at),
                                            a.importance === "high" ? "Wichtig" : "",
                                            a.tags?.length ? a.tags.map((t) => `#${t}`).join(" ") : "",
                                        ].filter(Boolean).join(" · ")}
                                    </div>
                                    {!a.local && (
                                        <div className="flex gap-4 text-[12px] text-t2-ink-3">
                                            <button type="button" onClick={() => onSetRead(a.id, !a.read)} className="cursor-pointer hover:text-t2-ink">
                                                {a.read ? "Als ungelesen markieren" : "Als gelesen markieren"}
                                            </button>
                                            <button type="button" onClick={() => onArchive(a.id)} className="cursor-pointer hover:text-t2-ink">Ausblenden</button>
                                            <button type="button" onClick={() => onRemove(a.id)} className="cursor-pointer hover:text-t2-ink">Entfernen</button>
                                        </div>
                                    )}
                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>
                <time dateTime={a.occurred_at} className="pt-0.5 text-[12px] text-t2-ink-3">{formatActivityTime(a.occurred_at)}</time>
            </article>
        </div>
    );
}
