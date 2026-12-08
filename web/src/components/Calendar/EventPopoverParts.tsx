"use client";

import React, { useEffect, useRef, useState } from "react";
import { CalendarDays, Check, ChevronDown, Folder, Minus, Plus, Repeat } from "lucide-react";
import { useDataStore } from "@/store/useDataStore";
import { normalizeSafe } from "@/lib/todoSafes";
import { formatDateInput, parseDateInput } from "./eventForm/dateInput";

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

/** Position and size of the duration bar on the 24-hour band, in percent. */
export function timeBarGeometry(startMin: number, durationMin: number): { left: number; width: number } {
    const width = Math.min(Math.max(durationMin, 0), MINUTES_PER_DAY - startMin);
    return { left: (startMin / MINUTES_PER_DAY) * 100, width: (width / MINUTES_PER_DAY) * 100 };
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

/** Ganztägig / Uhrzeit switch. Choosing the time side (again) opens the time choice. */
export function AllDaySwitch({ allDay, timeLabel, disabled, onAllDay, onTime }: {
    allDay: boolean; timeLabel: string; disabled?: boolean; onAllDay: () => void; onTime: () => void;
}) {
    const seg = (on: boolean) => `h-9 flex-1 whitespace-nowrap rounded-full text-[13px] font-bold disabled:opacity-50 cursor-pointer ${on ? "bg-t2-ink text-t2-bg" : "text-t2-ink-2"}`;
    return (
        <div role="radiogroup" aria-label="Zeit" className="flex rounded-full bg-t2-sub p-1">
            <button type="button" role="radio" aria-checked={allDay} disabled={disabled} onClick={onAllDay} className={seg(allDay)}>Ganztägig</button>
            <button type="button" role="radio" aria-checked={!allDay} disabled={disabled} onClick={onTime} className={seg(!allDay)}>{timeLabel}</button>
        </div>
    );
}

const workspaceLabel = (s: string) => (s === "main" ? "Standard" : s);
const LIST = "absolute right-0 z-[600] min-w-[12rem] rounded-xl border border-t2-line bg-t2-surface p-1 shadow-lg";
const OPTION = "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] font-semibold text-t2-ink hover:bg-t2-hover cursor-pointer";

/** Workspace as a row of the details box: label left, current one with chevron right. */
export function WorkspaceRow({ safe, onChange }: { safe: string; onChange: (safe: string) => void }) {
    const available = useDataStore((s) => s.availableSafes);
    const [open, setOpen] = useState(false);
    const ref = useOutsideClose(open, () => setOpen(false));
    const home = normalizeSafe(safe || "main");
    const all = Array.from(new Set([...(available ?? []), home].map(normalizeSafe)));
    return (
        <div ref={ref} className="relative">
            <button type="button" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((v) => !v)}
                className="flex h-[46px] w-full items-center gap-2.5 text-left text-[13px] text-t2-ink cursor-pointer">
                <Folder size={16} className="shrink-0 text-t2-ink-3" aria-hidden="true" />
                <span className="mr-auto font-bold">Workspace</span>
                <span className="truncate font-semibold text-t2-ink-2">{workspaceLabel(home)}</span>
                <ChevronDown size={14} className="shrink-0 text-t2-ink-3" aria-hidden="true" />
            </button>
            {open && (
                <div role="listbox" aria-label="Workspace wählen" className={`${LIST} top-full -mt-1`}>
                    {all.map((s) => (
                        <button key={s} type="button" role="option" aria-selected={s === home} className={OPTION}
                            onClick={() => { onChange(s); setOpen(false); }}>
                            <span className="truncate">{workspaceLabel(s)}</span>
                            {s === home && <Check size={12} className="shrink-0 text-t2-accent" />}
                        </button>
                    ))}
                </div>
            )}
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

const FIELD = "flex h-9 items-center rounded-[10px] bg-t2-sub text-t2-ink focus-within:ring-2 focus-within:ring-t2-ink";
const FIELD_BUTTON = "grid h-9 w-9 place-items-center text-t2-ink-2 cursor-pointer";

export interface SeriesRowsProps {
    freq: string;
    interval: number;
    /** ISO date-time of the last day, or ''. */
    endIso: string;
    onFreq: (freq: string) => void;
    onInterval: (interval: number) => void;
    onEnd: (iso: string) => void;
    onOpenCalendar: () => void;
}

/** The last day of a series counts until its end. */
export function seriesEndIso(day: Date): string {
    const d = new Date(day);
    d.setHours(23, 59, 59, 999);
    return d.toISOString();
}

/** Series: frequency, then "every N …" and the end date, both typeable. */
export function SeriesRows({ freq, interval, endIso, onFreq, onInterval, onEnd, onOpenCalendar }: SeriesRowsProps) {
    const [open, setOpen] = useState(false);
    const ref = useOutsideClose(open, () => setOpen(false));
    const [every, setEvery] = useState<string | null>(null);
    const [until, setUntil] = useState<string | null>(null);
    const current = FREQ_OPTIONS.find((o) => o.value === freq);
    const setStep = (n: number) => { setEvery(null); onInterval(Math.min(99, Math.max(1, n))); };
    const commitUntil = () => {
        if (until === null) return;
        const day = parseDateInput(until, new Date().getFullYear(), true);
        if (day) onEnd(seriesEndIso(day));
        else if (!until.trim()) onEnd("");
        setUntil(null);
    };
    return (
        <div>
            <div ref={ref} className="relative flex h-[46px] items-center gap-2.5 text-[13px]">
                <Repeat size={16} className="shrink-0 text-t2-ink-3" aria-hidden="true" />
                <span className="mr-auto font-bold text-t2-ink">Serie</span>
                <button type="button" aria-label="Wiederholung" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((v) => !v)}
                    className="flex h-full items-center gap-1.5 font-semibold text-t2-ink-2 hover:text-t2-ink cursor-pointer">
                    {current?.label ?? "Nie"}
                    <ChevronDown size={14} className="text-t2-ink-3" aria-hidden="true" />
                </button>
                {open && (
                    <div role="listbox" aria-label="Wiederholung wählen" className={`${LIST} bottom-full`}>
                        {FREQ_OPTIONS.map((o) => (
                            <button key={o.value} type="button" role="option" aria-selected={o.value === freq} className={OPTION}
                                onClick={() => { onFreq(o.value); setOpen(false); }}>
                                {o.label}
                                {o.value === freq && <Check size={12} className="shrink-0 text-t2-accent" />}
                            </button>
                        ))}
                    </div>
                )}
            </div>
            {freq !== "none" && (
                <div className="flex flex-col gap-2 pb-3 pt-0.5 text-[13px] text-t2-ink-2">
                    <div className="flex items-center gap-2.5">
                        <span className="w-16">Alle</span>
                        <span className={FIELD}>
                            <button type="button" aria-label="Intervall verringern" className={FIELD_BUTTON} onClick={() => setStep(interval - 1)}><Minus size={14} /></button>
                            <input type="text" inputMode="numeric" aria-label="Intervall" value={every ?? String(interval)}
                                onFocus={(e) => e.currentTarget.select()}
                                onChange={(e) => {
                                    const text = e.target.value.replace(/\D/g, "").slice(0, 2);
                                    setEvery(text);
                                    if (Number(text) >= 1) onInterval(Number(text));
                                }}
                                onBlur={() => setEvery(null)}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
                                    if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); setStep(interval + (e.key === "ArrowUp" ? 1 : -1)); }
                                }}
                                className="w-9 bg-transparent text-center text-sm font-extrabold outline-none" />
                            <button type="button" aria-label="Intervall erhöhen" className={FIELD_BUTTON} onClick={() => setStep(interval + 1)}><Plus size={14} /></button>
                        </span>
                        <span>{unitLabel(freq, interval)}</span>
                    </div>
                    <div className="flex items-center gap-2.5">
                        <span className="w-16">Endet am</span>
                        <span className={FIELD}>
                            <input type="text" aria-label="Serie endet am" placeholder="Nie"
                                value={until ?? (endIso ? formatDateInput(new Date(endIso)) : "")}
                                onFocus={(e) => e.currentTarget.select()}
                                onChange={(e) => setUntil(e.target.value)}
                                onBlur={commitUntil}
                                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
                                className="w-[110px] bg-transparent pl-3 text-[13px] font-bold outline-none" />
                            <button type="button" aria-label="Kalender öffnen" className={FIELD_BUTTON} onClick={onOpenCalendar}><CalendarDays size={15} /></button>
                        </span>
                    </div>
                </div>
            )}
        </div>
    );
}
