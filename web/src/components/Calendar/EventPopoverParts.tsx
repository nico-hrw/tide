"use client";

import React, { useEffect, useRef, useState } from "react";
import { format } from "date-fns";
import { Ban, Check, ChevronDown, Eye, EyeOff, Folder, MoreHorizontal, Repeat, Share2, Star, Trash2, X } from "lucide-react";
import { DT } from "@/lib/designTokens";
import { useDataStore } from "@/store/useDataStore";
import { normalizeSafe } from "@/lib/todoSafes";

/** Frame of every input-like field in the popover. */
export const FIELD_STYLE: React.CSSProperties = { borderColor: DT.borderControl };
export const FIELD_CLASS = "border rounded-xl bg-transparent text-[13px] text-t2-ink";

const MINUTES_PER_DAY = 1440;

/** 1 -> singular, anything else -> plural (Tag/Tage, Woche/Wochen, Monat/Monate, Jahr/Jahre). */
export function unitLabel(freq: string, interval: number): string {
    const one = interval === 1;
    switch (freq) {
        case "daily": return one ? "Tag" : "Tage";
        case "weekly": return one ? "Woche" : "Wochen";
        case "monthly": return one ? "Monat" : "Monate";
        default: return one ? "Jahr" : "Jahre";
    }
}

export function formatDuration(minutes: number): string {
    if (minutes < 60) return `${minutes} min`;
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m > 0 ? `${h} h ${m} min` : `${h} h`;
}

function useOutsideClose(open: boolean, close: () => void) {
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
        document.addEventListener("mousedown", onDown);
        return () => document.removeEventListener("mousedown", onDown);
    }, [open, close]);
    return ref;
}

const workspaceLabel = (s: string) => (s === "main" ? "Standard" : s);

/** Workspace as a bordered select: folder icon, name and chevron. */
export function WorkspaceSelect({ safe, onChange }: { safe: string; onChange: (safe: string) => void }) {
    const available = useDataStore((s) => s.availableSafes);
    const [open, setOpen] = useState(false);
    const ref = useOutsideClose(open, () => setOpen(false));
    const home = normalizeSafe(safe || "main");
    const all = Array.from(new Set([...(available ?? []), home].map(normalizeSafe)));
    return (
        <div ref={ref} className="relative">
            <button
                type="button"
                aria-haspopup="listbox"
                aria-expanded={open}
                onClick={() => setOpen((v) => !v)}
                style={FIELD_STYLE}
                className={`${FIELD_CLASS} w-full h-9 px-3 flex items-center gap-2 text-left hover:bg-t2-hover cursor-pointer`}
            >
                <Folder size={14} className="text-t2-ink-3 shrink-0" aria-hidden="true" />
                <span className="flex-1 truncate font-medium">{workspaceLabel(home)}</span>
                <ChevronDown size={14} className="text-t2-ink-3 shrink-0" aria-hidden="true" />
            </button>
            {open && (
                <div role="listbox" aria-label="Workspace wählen" className="absolute left-0 right-0 top-full z-[600] mt-1 rounded-xl border border-t2-line bg-t2-surface p-1 shadow-lg">
                    {all.map((s) => (
                        <button
                            key={s}
                            type="button"
                            role="option"
                            aria-selected={s === home}
                            onClick={() => { onChange(s); setOpen(false); }}
                            className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[13px] text-t2-ink hover:bg-t2-hover cursor-pointer"
                        >
                            <span className="truncate">{workspaceLabel(s)}</span>
                            {s === home && <Check size={12} className="text-t2-accent shrink-0" />}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}

/** Position and size of the duration bar on the 24-hour band, in percent. */
export function timeBarGeometry(startMin: number, durationMin: number): { left: number; width: number } {
    const width = Math.min(Math.max(durationMin, 0), MINUTES_PER_DAY - startMin);
    return { left: (startMin / MINUTES_PER_DAY) * 100, width: (width / MINUTES_PER_DAY) * 100 };
}

const BAR_TRACK_PX = 220;

/** True when the label fits in the bar (about 7 px per character plus padding on a ~220 px track). */
export function durationFitsInBar(widthPercent: number, label: string): boolean {
    return (widthPercent / 100) * BAR_TRACK_PX >= label.length * 7 + 12;
}

/** Date row and a time line on a 24-hour band: times outside the bar, duration centered in it.
 *  `others` are the other events of the day: drawn as black blobs behind the event's own blob (`color`/`ink`). */
export function TimeBand({ start, end, allDay, cancelled, color, ink, others = [], showDate = true }: {
    start: string; end: string; allDay?: boolean; cancelled: boolean;
    color?: string; ink?: string; others?: Array<{ start: string; end: string }>; showDate?: boolean;
}) {
    const s = new Date(start);
    const e = new Date(end);
    const startMin = s.getHours() * 60 + s.getMinutes();
    const duration = Math.max(0, Math.round((e.getTime() - s.getTime()) / 60000));
    const { left, width } = timeBarGeometry(startMin, duration);
    const label = formatDuration(duration);
    const inside = durationFitsInBar(width, label);
    const otherBlobs = others.map((o) => {
        const os = new Date(o.start);
        const oe = new Date(o.end);
        const oStart = os.getHours() * 60 + os.getMinutes();
        const oDur = Math.max(0, Math.round((oe.getTime() - os.getTime()) / 60000));
        return { key: `${o.start}|${o.end}`, ...timeBarGeometry(oStart, oDur) };
    });
    return (
        <div className="flex flex-col gap-2">
            {(showDate || cancelled) && (
                <div className="flex items-center gap-2 text-[13px] font-semibold text-t2-ink">
                    {showDate && <span>{format(s, "d. MMM yyyy")}</span>}
                    {cancelled && <span className="text-[11px] font-bold uppercase tracking-wider text-t2-now">Abgesagt</span>}
                </div>
            )}
            {allDay ? (
                <span className="self-start text-[11px] font-bold uppercase tracking-wider bg-t2-stage px-2 py-0.5 rounded-full text-t2-ink-2">Ganztägig</span>
            ) : (
                <div className="flex items-center gap-2 text-xs font-medium text-t2-ink-2">
                    <span className="tabular-nums">{format(s, "HH:mm")}</span>
                    <div className="relative h-6 flex-1 rounded-full bg-t2-stage overflow-hidden">
                        {otherBlobs.map((b) => (
                            <div
                                key={b.key}
                                data-testid="time-bar-other"
                                className="absolute top-0.5 bottom-0.5 rounded-[7px] bg-t2-ink"
                                style={{ left: `${b.left}%`, width: `${b.width}%` }}
                            />
                        ))}
                        <div
                            data-testid="time-bar"
                            className="absolute top-0 bottom-0 rounded-[7px] flex items-center justify-center text-[11px] font-bold whitespace-nowrap shadow-sm"
                            style={{ left: `${left}%`, width: `${width}%`, backgroundColor: color ?? 'var(--t2-accent)', color: ink ?? 'var(--t2-accent-ink)' }}
                        >
                            {inside ? label : null}
                        </div>
                    </div>
                    <span className="tabular-nums">{format(e, "HH:mm")}</span>
                    {!inside && <span data-testid="duration-outside" className="text-[11px] font-bold text-t2-accent whitespace-nowrap">{label}</span>}
                </div>
            )}
        </div>
    );
}

/** One labelled row of the popup: label left, control right, hairline below. */
export function PopupRow({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="flex items-center gap-3 min-h-[38px]">
            <span className="w-[84px] shrink-0 text-[13px] text-t2-ink-3">{label}</span>
            <div className="flex-1 min-w-0 flex items-center justify-end">{children}</div>
        </div>
    );
}

/** Ganztägig / Uhrzeit segmented switch (same control as the mobile edit sheet). */
export function AllDaySwitch({ allDay, timeLabel, disabled, onChange }: { allDay: boolean; timeLabel: string; disabled?: boolean; onChange: (allDay: boolean) => void }) {
    const seg = (on: boolean) => `rounded-full px-2.5 py-1 text-[12px] font-semibold whitespace-nowrap disabled:opacity-50 ${on ? 'bg-t2-ink text-t2-bg' : 'text-t2-ink-3'}`;
    return (
        <div role="radiogroup" aria-label="Zeit" className="flex rounded-full bg-t2-sub p-[3px]">
            <button type="button" role="radio" aria-checked={allDay} disabled={disabled} onClick={() => onChange(true)} className={seg(allDay)}>Ganztägig</button>
            <button type="button" role="radio" aria-checked={!allDay} disabled={disabled} onClick={() => onChange(false)} className={seg(!allDay)}>{timeLabel}</button>
        </div>
    );
}

const FREQ_OPTIONS = [
    { value: "none", label: "Nie" },
    { value: "daily", label: "Täglich" },
    { value: "weekly", label: "Wöchentlich" },
    { value: "monthly", label: "Monatlich" },
    { value: "yearly", label: "Jährlich" },
];

export interface RecurrenceBlockProps {
    freq: string;
    interval: number;
    recurrenceEnd: string;
    onChange: (freq: string, interval: number) => void;
    onEndChange: (iso: string) => void;
    onEndCommit: () => void;
}

/** Serie as a bordered block: icon, name and frequency select, then interval and end date as bordered fields. */
export function RecurrenceBlock({ freq, interval, recurrenceEnd, onChange, onEndChange, onEndCommit }: RecurrenceBlockProps) {
    const [open, setOpen] = useState(false);
    const ref = useOutsideClose(open, () => setOpen(false));
    const current = FREQ_OPTIONS.find((o) => o.value === freq);
    return (
        <div style={FIELD_STYLE} className="border rounded-2xl p-3 flex flex-col gap-3">
            <div ref={ref} className="relative flex items-center gap-2">
                <Repeat size={14} className="text-t2-ink-3 shrink-0" aria-hidden="true" />
                <span className="text-[13px] font-semibold text-t2-ink">Serie</span>
                <button
                    type="button"
                    aria-haspopup="listbox"
                    aria-expanded={open}
                    onClick={() => setOpen((v) => !v)}
                    className="ml-auto flex items-center gap-1 text-[13px] font-medium text-t2-ink-2 hover:text-t2-ink cursor-pointer"
                >
                    {current?.label ?? "Nie"}
                    <ChevronDown size={12} className={`transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
                </button>
                {open && (
                    <div role="listbox" className="absolute right-0 top-full z-[600] mt-1 min-w-[10rem] rounded-xl border border-t2-line bg-t2-surface p-1 shadow-lg">
                        {FREQ_OPTIONS.map((o) => (
                            <button
                                key={o.value}
                                type="button"
                                role="option"
                                aria-selected={o.value === freq}
                                onClick={() => { onChange(o.value, interval); setOpen(false); }}
                                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[13px] text-t2-ink hover:bg-t2-hover cursor-pointer"
                            >
                                {o.label}
                                {o.value === freq && <Check size={12} className="text-t2-accent shrink-0" />}
                            </button>
                        ))}
                    </div>
                )}
            </div>
            {freq !== "none" && (
                <>
                    <div className="flex items-center gap-2 text-[13px] text-t2-ink-2">
                        <span>Alle</span>
                        <input
                            type="number"
                            min="1"
                            max="99"
                            aria-label="Intervall"
                            value={interval}
                            onChange={(e) => {
                                let v = parseInt(e.target.value, 10);
                                if (isNaN(v) || v < 1) v = 1;
                                onChange(freq, v);
                            }}
                            style={FIELD_STYLE}
                            className={`${FIELD_CLASS} w-14 h-8 text-center font-bold outline-none focus:ring-1 focus:ring-t2-accent`}
                        />
                        <span>{unitLabel(freq, interval)}</span>
                    </div>
                    <div className="flex flex-col gap-1">
                        <span className="text-[11px] font-bold text-t2-ink-3 uppercase tracking-widest">Endet am</span>
                        <div className="relative flex items-center">
                            <input
                                type="date"
                                aria-label="Enddatum"
                                value={recurrenceEnd ? format(new Date(recurrenceEnd), "yyyy-MM-dd") : ""}
                                onChange={(e) => {
                                    if (e.target.value) {
                                        const d = new Date(e.target.value);
                                        d.setHours(23, 59, 59, 999);
                                        onEndChange(d.toISOString());
                                    } else onEndChange("");
                                }}
                                onBlur={onEndCommit}
                                style={FIELD_STYLE}
                                className={`${FIELD_CLASS} h-9 px-3 w-full font-medium outline-none [color-scheme:light_dark] cursor-pointer`}
                            />
                            {recurrenceEnd && (
                                <button
                                    type="button"
                                    onClick={() => { onEndChange(""); onEndCommit(); }}
                                    className="absolute right-9 text-t2-ink-3 hover:text-t2-ink-2 p-0.5 rounded-full"
                                    title="Datum löschen"
                                >
                                    <X size={12} />
                                </button>
                            )}
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}

export interface EventMenuProps {
    isImportant: boolean;
    isCancelled: boolean;
    isOccurrence: boolean;
    onToggleImportant: () => void;
    onToggleCancel: () => void;
    onShare?: (e: React.MouseEvent) => void;
    onDelete?: () => void;
    external?: { hidden: boolean; onToggle: () => void };
}

const ITEM = "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] text-t2-ink hover:bg-t2-hover cursor-pointer";

/** The ⋯ menu: Favorit, Als belegt markieren, Teilen and, set apart by spacing, Löschen in danger color. */
export function EventMenu({ isImportant, isCancelled, isOccurrence, onToggleImportant, onToggleCancel, onShare, onDelete, external }: EventMenuProps) {
    const [open, setOpen] = useState(false);
    const ref = useOutsideClose(open, () => setOpen(false));
    const pick = (fn: () => void) => () => { setOpen(false); fn(); };
    return (
        <div ref={ref} className="relative">
            <button
                type="button"
                aria-label="Menü"
                aria-haspopup="menu"
                aria-expanded={open}
                onClick={() => setOpen((v) => !v)}
                className="w-8 h-8 grid place-items-center rounded-full text-t2-ink-3 hover:text-t2-ink-2 hover:bg-t2-hover transition-all cursor-pointer"
            >
                <MoreHorizontal size={16} />
            </button>
            {open && (
                <div role="menu" className="absolute right-0 top-full z-[600] mt-1 min-w-[13rem] rounded-xl border border-t2-line bg-t2-surface p-1 shadow-lg">
                    <button type="button" role="menuitem" className={ITEM} onClick={pick(onToggleImportant)}>
                        <Star size={14} className={isImportant ? "fill-current" : ""} />{isImportant ? "Favorit entfernen" : "Favorit"}
                    </button>
                    <button type="button" role="menuitem" disabled title="Noch nicht verfügbar" className={`${ITEM} opacity-50 cursor-not-allowed`}>
                        <Ban size={14} />Als belegt markieren
                    </button>
                    <button type="button" role="menuitem" className={ITEM} onClick={pick(onToggleCancel)}>
                        <Ban size={14} />{isCancelled ? (isOccurrence ? "Absage aufheben" : "Absage rückgängig") : (isOccurrence ? "Diesen Termin absagen" : "Termin absagen")}
                    </button>
                    {onShare && (
                        <button type="button" role="menuitem" className={ITEM} onClick={(e) => { setOpen(false); onShare(e); }}>
                            <Share2 size={14} />Teilen
                        </button>
                    )}
                    {external && (
                        <button type="button" role="menuitem" className={ITEM} onClick={pick(external.onToggle)}>
                            {external.hidden ? <Eye size={14} /> : <EyeOff size={14} />}
                            {external.hidden ? "In diesem Workspace einblenden" : "In diesem Workspace ausblenden"}
                        </button>
                    )}
                    {onDelete && (
                        <button type="button" role="menuitem" className={`${ITEM} mt-2`} style={{ color: DT.danger }} onClick={pick(onDelete)}>
                            <Trash2 size={14} />Löschen
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}
