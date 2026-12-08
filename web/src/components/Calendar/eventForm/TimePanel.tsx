'use client';

import React, { useState } from 'react';
import { formatTimeInput, minutesOfDay, parseTimeInput } from './dateInput';

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);
const pad = (n: number) => String(n).padStart(2, '0');
const CELL = 'h-[34px] rounded-[10px] text-[13px] font-semibold cursor-pointer';

type Side = 'start' | 'end';

export interface TimePanelProps {
    start: Date;
    end: Date;
    accent: { bg: string; ink: string };
    onStart: (minutes: number) => void;
    onEnd: (minutes: number) => void;
    onDone: () => void;
    autoFocusInput?: boolean;
}

/** Start and end time: typed ("930", "15:30") or picked from the hour and minute grid. */
export function TimePanel({ start, end, accent, onStart, onEnd, onDone, autoFocusInput }: TimePanelProps) {
    const [side, setSide] = useState<Side>('start');
    const [draft, setDraft] = useState<{ side: Side; text: string } | null>(null);
    const values: Record<Side, Date> = { start, end };
    const apply = (s: Side, minutes: number) => (s === 'start' ? onStart : onEnd)(minutes);
    const current = minutesOfDay(values[side]);
    const chip = (on: boolean) => ({ background: on ? accent.bg : 'var(--t2-sub)', color: on ? accent.ink : 'var(--t2-ink)' });
    const pick = (minutes: number) => { setDraft(null); apply(side, minutes); };

    return (
        <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between text-xs font-bold text-t2-ink-3">
                <span>Uhrzeit · tippen oder wählen</span>
                <button type="button" onClick={onDone} className="font-extrabold text-t2-ink cursor-pointer">Fertig</button>
            </div>
            <div className="flex gap-2">
                {(['start', 'end'] as const).map((s) => (
                    <label key={s} className="h-[60px] min-w-0 flex-1 rounded-2xl px-3 py-2" style={chip(side === s)}>
                        <span className="block text-[11px] font-bold">{s === 'start' ? 'Beginn' : 'Ende'}</span>
                        <input
                            type="text"
                            inputMode="numeric"
                            aria-label={s === 'start' ? 'Beginn' : 'Ende'}
                            autoFocus={autoFocusInput && s === 'start'}
                            value={draft?.side === s ? draft.text : formatTimeInput(values[s])}
                            onFocus={(e) => { e.currentTarget.select(); setSide(s); }}
                            onChange={(e) => {
                                setDraft({ side: s, text: e.target.value });
                                const minutes = parseTimeInput(e.target.value);
                                if (minutes !== null) apply(s, minutes);
                            }}
                            onBlur={(e) => {
                                const minutes = draft?.side === s ? parseTimeInput(e.target.value, true) : null;
                                if (minutes !== null && minutes !== minutesOfDay(values[s])) apply(s, minutes);
                                setDraft(null);
                            }}
                            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
                            className="w-full bg-transparent text-xl font-extrabold outline-none"
                        />
                    </label>
                ))}
            </div>
            <span className="text-[11px] font-bold text-t2-ink-3">Stunde</span>
            <div className="grid grid-cols-6 gap-[3px]">
                {HOURS.map((h) => (
                    <button key={h} type="button" aria-label={`Stunde ${pad(h)}`} onClick={() => pick(h * 60 + (current % 60))}
                        className={CELL} style={chip(Math.floor(current / 60) === h)}>
                        {pad(h)}
                    </button>
                ))}
            </div>
            <span className="text-[11px] font-bold text-t2-ink-3">Minute</span>
            <div className="grid grid-cols-6 gap-[3px]">
                {MINUTES.map((m) => (
                    <button key={m} type="button" aria-label={`Minute ${pad(m)}`} onClick={() => pick(Math.floor(current / 60) * 60 + m)}
                        className={CELL} style={chip(current % 60 === m)}>
                        {pad(m)}
                    </button>
                ))}
            </div>
        </div>
    );
}
