'use client';

import React, { useCallback, useState } from 'react';
import { format } from 'date-fns';
import { de } from 'date-fns/locale';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { formatDateInput, parseDateInput } from './dateInput';

const YEARS = Array.from({ length: 151 }, (_, i) => 1950 + i);
const MONTHS = Array.from({ length: 12 }, (_, i) => i);
const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

const HEAD = 'h-8 rounded-[10px] px-2 text-[15px] font-extrabold hover:bg-t2-hover cursor-pointer';
const ARROW = 'grid h-8 w-8 place-items-center rounded-full hover:bg-t2-hover cursor-pointer';

export interface DatePanelProps {
    label: string;
    value: Date | null;
    /** Month shown and year assumed when there is no value yet. */
    fallback: Date;
    accent: { bg: string; ink: string };
    onPick: (day: Date) => void;
    /** Offers "Ohne Ende". */
    onClear?: () => void;
    onDone: () => void;
    autoFocusInput?: boolean;
}

/** Date choice: typed field, month grid, month and (scrollable) year selection. */
export function DatePanel({ label, value, fallback, accent, onPick, onClear, onDone, autoFocusInput }: DatePanelProps) {
    const base = value ?? fallback;
    const [view, setView] = useState({ year: base.getFullYear(), month: base.getMonth() });
    const [mode, setMode] = useState<'days' | 'months' | 'years'>('days');
    const [draft, setDraft] = useState<string | null>(null);

    const show = (day: Date) => setView({ year: day.getFullYear(), month: day.getMonth() });
    const step = (n: number) => show(mode === 'days'
        ? new Date(view.year, view.month + n, 1)
        : new Date(view.year + n, view.month, 1));
    const lead = (new Date(view.year, view.month, 1).getDay() + 6) % 7;
    const days = Array.from({ length: 42 }, (_, i) => new Date(view.year, view.month, 1 - lead + i));
    const selected = value ? formatDateInput(value) : '';

    // Opens the year list at the shown year.
    const yearList = useCallback((el: HTMLDivElement | null) => {
        const on = el?.querySelector<HTMLElement>('[aria-pressed="true"]');
        if (el && on) el.scrollTop = on.offsetTop - el.offsetTop - 92;
    }, []);

    const chip = (on: boolean) => ({ background: on ? accent.bg : 'var(--t2-sub)', color: on ? accent.ink : 'var(--t2-ink)' });

    const choose = (day: Date) => { onPick(day); show(day); };
    const commit = () => {
        if (draft === null) return;
        const day = parseDateInput(draft, base.getFullYear(), true);
        if (day) choose(day); else if (!draft.trim()) onClear?.();
        setDraft(null);
    };

    return (
        <div className="flex flex-col gap-2.5">
            <div className="flex items-center gap-2.5">
                <input
                    type="text"
                    aria-label={label}
                    placeholder="TT.MM.JJJJ"
                    autoFocus={autoFocusInput}
                    value={draft ?? selected}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => {
                        setDraft(e.target.value);
                        const day = parseDateInput(e.target.value, base.getFullYear());
                        if (day) choose(day);
                    }}
                    onBlur={commit}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
                    className="h-10 min-w-0 flex-1 rounded-[10px] bg-t2-sub px-3 text-sm font-extrabold text-t2-ink outline-none focus:ring-2 focus:ring-t2-ink"
                />
                <button type="button" onClick={onDone} className="text-xs font-extrabold text-t2-ink cursor-pointer">Fertig</button>
            </div>
            <div className="flex items-center text-t2-ink">
                <button type="button" aria-label="Monat wählen" className={HEAD} onClick={() => setMode(mode === 'months' ? 'days' : 'months')}>
                    {format(new Date(view.year, view.month, 1), 'LLLL', { locale: de })}
                </button>
                <button type="button" aria-label="Jahr wählen" className={`${HEAD} mr-auto`} onClick={() => setMode(mode === 'years' ? 'days' : 'years')}>
                    {view.year}
                </button>
                <button type="button" aria-label="Zurück" className={ARROW} onClick={() => step(-1)}><ChevronLeft size={16} /></button>
                <button type="button" aria-label="Weiter" className={ARROW} onClick={() => step(1)}><ChevronRight size={16} /></button>
            </div>
            <div className="h-[236px]">
                {mode === 'days' && (
                    <div className="animate-in fade-in duration-200">
                        <div className="grid h-5 grid-cols-7 text-center text-[11px] font-bold text-t2-ink-3">
                            {WEEKDAYS.map((w) => <span key={w}>{w}</span>)}
                        </div>
                        <div className="grid grid-cols-7 gap-0.5">
                            {days.map((d) => {
                                const on = formatDateInput(d) === selected;
                                return (
                                    <button
                                        key={d.getTime()}
                                        type="button"
                                        aria-label={formatDateInput(d)}
                                        aria-pressed={on}
                                        onClick={() => onPick(d)}
                                        className={`h-[34px] rounded-full text-[13px] font-semibold cursor-pointer ${d.getMonth() === view.month ? '' : 'opacity-45'}`}
                                        style={{ background: on ? accent.bg : 'transparent', color: on ? accent.ink : 'var(--t2-ink)' }}
                                    >
                                        {d.getDate()}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}
                {mode === 'months' && (
                    <div className="grid grid-cols-3 gap-1.5 animate-in fade-in duration-200">
                        {MONTHS.map((m) => (
                            <button
                                key={m}
                                type="button"
                                aria-pressed={m === view.month}
                                onClick={() => { setView({ ...view, month: m }); setMode('days'); }}
                                className="h-[52px] rounded-[14px] text-[13px] font-bold cursor-pointer"
                                style={chip(m === view.month)}
                            >
                                {format(new Date(view.year, m, 1), 'LLL', { locale: de })}
                            </button>
                        ))}
                    </div>
                )}
                {mode === 'years' && (
                    <div ref={yearList} className="grid h-[236px] grid-cols-3 content-start gap-1.5 overflow-y-scroll pr-1.5 [scrollbar-color:var(--t2-ink-3)_var(--t2-sub)] [scrollbar-width:thin]">
                        {YEARS.map((y) => (
                            <button
                                key={y}
                                type="button"
                                aria-pressed={y === view.year}
                                onClick={() => { setView({ ...view, year: y }); setMode('months'); }}
                                className="h-10 rounded-[10px] text-[13px] font-bold cursor-pointer"
                                style={chip(y === view.year)}
                            >
                                {y}
                            </button>
                        ))}
                    </div>
                )}
            </div>
            {onClear && (
                <button type="button" onClick={onClear} className="h-[34px] rounded-[10px] bg-t2-sub text-xs font-bold text-t2-ink cursor-pointer">Ohne Ende</button>
            )}
        </div>
    );
}
