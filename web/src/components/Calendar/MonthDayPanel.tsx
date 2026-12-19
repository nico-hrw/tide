"use client";

import React from 'react';
import { format } from 'date-fns';
import { de } from 'date-fns/locale';
import { Check, Clock, FileText, Pencil, Plus, X } from 'lucide-react';
import { motion } from 'framer-motion';
import { getEventGroupIds } from '@/lib/calendarUtils';
import { resolveCategoryForPalette } from '@/lib/calendarColors';
import { useDataStore } from '@/store/useDataStore';
import type { CalendarColorPalette } from '@/store/slices/types';
import { resolveEventColor } from './CalendarEventItem';
import { getSpanDayProgress, isSpanningMonthEvent } from './monthSpanLayout';
import type { CalendarEvent } from './types';

type Theme = { id: string; title: string; effect?: string; color?: string };

const HATCH =
    "repeating-linear-gradient(135deg, transparent 0 7px, color-mix(in srgb, var(--t2-ink) 7%, transparent) 7px 8px)";

/** Fill and text colour of an event: resolved for the active calendar palette (matching DesktopAgendaView). */
export function eventColors(
    ev: CalendarEvent,
    themes: Theme[],
    palette: CalendarColorPalette = 'balsam',
): { bg: string; ink: string } {
    const matched = themes.find((t) => getEventGroupIds(ev).includes(t.id));
    const raw = resolveEventColor(ev.color) ?? ev.color ?? resolveEventColor(matched?.color) ?? matched?.color;
    const cat = resolveCategoryForPalette(raw, palette);
    return { bg: cat.bg, ink: cat.ink };
}

const timeLabel = (ev: CalendarEvent) =>
    ev.allDay ? 'Ganztägig' : `${format(new Date(ev.start), 'HH:mm')} – ${format(new Date(ev.end), 'HH:mm')}`;

/** Day list that slides in next to the month grid on desktop & tablet: grouped spans, timed events, and todos. */
export function MonthDayPanel({
    day,
    events,
    themes,
    selectedId,
    onSelect,
    onOpenDay,
    onClose,
    onTaskToggle,
    onEventCreate,
    onEventClick,
    holidayName,
}: {
    day: Date;
    events: CalendarEvent[];
    themes: Theme[];
    selectedId: string | null;
    onSelect: (ev: CalendarEvent) => void;
    onOpenDay: () => void;
    onClose: () => void;
    onTaskToggle?: (id: string, isCompleted: boolean) => void;
    onEventCreate?: (day: Date) => void;
    onEventClick?: (ev: CalendarEvent, rect: DOMRect) => void;
    holidayName?: string;
}) {
    const calendarColorPalette = useDataStore((s) => s.calendarColorPalette || 'balsam');
    const tasks = events.filter((e) => e.is_task);
    const nonTasks = events.filter((e) => !e.is_task);
    const spanning = nonTasks
        .filter((e) => isSpanningMonthEvent(e))
        .sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    const timed = nonTasks
        .filter((e) => !isSpanningMonthEvent(e))
        .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime() || (a.title || '').localeCompare(b.title || ''));

    const renderEventCard = (ev: CalendarEvent, idx: number, isSpan: boolean) => {
        const c = eventColors(ev, themes, calendarColorPalette);
        const active = ev.id === selectedId;
        const isCancelled = !!ev.is_cancelled;
        const isCompleted = !!ev.is_completed;
        const progress = isSpan ? getSpanDayProgress(ev, day) : null;

        return (
            <motion.button
                key={`${ev.id}-${ev.start}`}
                type="button"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16, delay: Math.min(idx * 0.025, 0.15) }}
                onClick={(e) => {
                    if (onEventClick) onEventClick(ev, e.currentTarget.getBoundingClientRect());
                    else onSelect(ev);
                }}
                style={isCancelled ? undefined : { background: c.bg, color: c.ink }}
                className={`w-full shrink-0 rounded-[14px] px-3.5 py-2.5 text-left transition-all hover:brightness-[0.95] cursor-pointer ${
                    isCancelled
                        ? 'border border-dashed border-t2-line bg-t2-sub text-t2-ink-2 opacity-65 line-through'
                        : ''
                } ${isCompleted && !isCancelled ? 'opacity-60' : ''} ${
                    active ? 'shadow-[0_0_0_2px_var(--t2-bg),0_0_0_4px_var(--t2-ink)]' : ''
                }`}
            >
                <div className="flex items-center justify-between gap-2">
                    <span className={`truncate text-[13.5px] font-semibold leading-tight ${isCompleted ? 'line-through' : ''}`}>
                        {ev.title || 'Ohne Titel'}
                    </span>
                    {progress && (
                        <span
                            className="shrink-0 rounded-[6px] px-[7px] py-px text-[11px] font-semibold tabular-nums"
                            style={{ backgroundColor: 'color-mix(in srgb, currentColor 18%, transparent)' }}
                        >
                            Tag {progress.dayNum}/{progress.totalDays}
                        </span>
                    )}
                </div>
                <div className="mt-0.5 text-[12px] font-medium opacity-80 tabular-nums">
                    {progress
                        ? `${format(new Date(ev.start), 'd. MMM', { locale: de })} – ${format(new Date(ev.end), 'd. MMM', { locale: de })}`
                        : timeLabel(ev)}
                    {isCancelled ? ' · Abgesagt' : ''}
                </div>
            </motion.button>
        );
    };

    return (
        <div className="flex h-full w-full flex-col border-l border-t2-line bg-t2-surface overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-t2-line-soft px-4 py-3">
                <button type="button" onClick={onOpenDay} className="min-w-0 text-left cursor-pointer" title="Tagesansicht öffnen">
                    <div className="truncate text-[15px] font-bold text-t2-ink">{format(day, 'EEEE', { locale: de })}</div>
                    <div className="flex items-center gap-2 text-xs text-t2-ink-3">
                        <span>{format(day, 'd. MMMM yyyy', { locale: de })}</span>
                        {holidayName && (
                            <span className="truncate rounded px-1.5 py-0.5 text-[10.5px] font-semibold bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400">
                                {holidayName}
                            </span>
                        )}
                    </div>
                </button>
                <div className="flex items-center gap-1 shrink-0">
                    {onEventCreate && (
                        <button
                            type="button"
                            onClick={() => onEventCreate(day)}
                            title="Termin hinzufügen"
                            className="grid h-8 w-8 place-items-center rounded-full text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
                        >
                            <Plus size={16} />
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Schließen"
                        className="grid h-8 w-8 place-items-center rounded-full text-t2-ink-3 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
                    >
                        <X size={16} />
                    </button>
                </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-4">
                {spanning.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                        <div className="px-1 text-[10.5px] font-bold uppercase tracking-wider text-t2-ink-3">
                            Mehrtägig &amp; Ganztägig
                        </div>
                        {spanning.map((ev, idx) => renderEventCard(ev, idx, true))}
                    </div>
                )}

                <div className="flex flex-col gap-1.5">
                    <div className="px-1 text-[10.5px] font-bold uppercase tracking-wider text-t2-ink-3">
                        Termine ({timed.length})
                    </div>
                    {timed.length === 0 ? (
                        <p className="px-1 py-2 text-xs text-t2-ink-3">Keine zeitgebundenen Termine</p>
                    ) : (
                        timed.map((ev, idx) => renderEventCard(ev, idx + spanning.length, false))
                    )}
                </div>

                {tasks.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                        <div className="px-1 text-[10.5px] font-bold uppercase tracking-wider text-t2-ink-3">
                            Todos ({tasks.length})
                        </div>
                        {tasks.map((task) => {
                            const done = !!task.is_completed;
                            return (
                                <button
                                    key={task.id}
                                    type="button"
                                    onClick={() => onTaskToggle?.(task.id, done)}
                                    style={{ backgroundImage: HATCH }}
                                    className={`flex items-center gap-2.5 rounded-[10px] bg-t2-surface px-3 py-2 text-left text-[13px] font-medium text-t2-ink shadow-[0_0_0_1px_var(--t2-line)] hover:bg-t2-hover transition-colors cursor-pointer ${
                                        done ? 'text-t2-ink-3 line-through' : ''
                                    }`}
                                >
                                    <span
                                        className={`grid h-[17px] w-[17px] shrink-0 place-items-center rounded-full ${
                                            done ? 'bg-t2-ink text-t2-bg' : 'shadow-[inset_0_0_0_1.5px_var(--t2-ink-3)]'
                                        }`}
                                    >
                                        {done && <Check size={10} strokeWidth={3} />}
                                    </span>
                                    <span className="truncate">{task.title || 'Ohne Titel'}</span>
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>

            <button
                type="button"
                onClick={onOpenDay}
                className="border-t border-t2-line-soft px-4 py-2.5 text-xs font-semibold text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink cursor-pointer"
            >
                Tagesansicht öffnen
            </button>
        </div>
    );
}

/** A few details of the selected event, shown under the month grid. */
export function MonthEventInfo({
    event, themes, onEdit, onClose,
}: {
    event: CalendarEvent;
    themes: Theme[];
    onEdit: (rect: DOMRect) => void;
    onClose: () => void;
}) {
    const calendarColorPalette = useDataStore((s) => s.calendarColorPalette || 'balsam');
    const c = eventColors(event, themes, calendarColorPalette);
    const tags = themes.filter((t) => getEventGroupIds(event).includes(t.id));
    return (
        <div className="mx-3 mb-3 rounded-2xl border border-t2-line bg-t2-surface p-3.5 shadow-md">
            <div className="flex items-start gap-2.5">
                <span className="mt-1 h-3 w-3 shrink-0 rounded-full" style={{ background: c.bg }} />
                <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-bold text-t2-ink">{event.title || 'Ohne Titel'}</div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-xs text-t2-ink-2 tabular-nums">
                        <Clock size={12} />{format(new Date(event.start), 'd. MMM', { locale: de })} · {timeLabel(event)}
                    </div>
                    {event.description && (
                        <div className="mt-1.5 flex items-start gap-1.5 text-xs text-t2-ink-2">
                            <FileText size={12} className="mt-0.5 shrink-0" />
                            <span className="line-clamp-2">{event.description}</span>
                        </div>
                    )}
                    {tags.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                            {tags.map((t) => <span key={t.id} className="text-xs font-medium text-t2-ink-2">#{t.title}</span>)}
                        </div>
                    )}
                </div>
                <button
                    type="button"
                    onClick={(e) => onEdit(e.currentTarget.getBoundingClientRect())}
                    className="inline-flex items-center gap-1.5 rounded-full bg-t2-ink px-3 py-1.5 text-xs font-semibold text-t2-bg cursor-pointer"
                >
                    <Pencil size={12} />Bearbeiten
                </button>
                <button type="button" onClick={onClose} aria-label="Schließen" className="grid h-7 w-7 place-items-center rounded-full text-t2-ink-3 hover:bg-t2-hover cursor-pointer">
                    <X size={14} />
                </button>
            </div>
        </div>
    );
}
