'use client';

import React from 'react';
import { format } from 'date-fns';
import { isFromOtherWorkspace } from '@/lib/todoSafes';
import { formatDuration, timeBarGeometry } from '../EventPopoverParts';
import { minutesOfDay } from './dateInput';

export interface DayBarEvent { start: string; end: string; external: boolean }

/** The other timed events of that day; `external` marks those from a workspace that is not active. */
export function dayBarEvents(
    events: ReadonlyArray<{ id: string; start?: string | Date; end?: string | Date; allDay?: boolean; safe?: string }>,
    ownId: string,
    day: Date,
    activeSafes: readonly string[],
): DayBarEvent[] {
    const base = ownId.split('_')[0];
    const key = format(day, 'yyyy-MM-dd');
    return events
        .filter((e) => e.id !== ownId && e.id !== base && !e.allDay && e.start && e.end && format(new Date(e.start), 'yyyy-MM-dd') === key)
        .map((e) => ({
            start: new Date(e.start!).toISOString(),
            end: new Date(e.end!).toISOString(),
            external: isFromOtherWorkspace(e, activeSafes),
        }));
}

const HOURS = [0, 6, 12, 18, 24];
/** An hour label this close (in % of the bar) to the duration label is hidden. */
const LABEL_CLEARANCE = 15;

const durationMinutes = (start: Date, end: Date) => Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000));
const geometry = (start: Date, end: Date) => timeBarGeometry(minutesOfDay(start), durationMinutes(start, end));

/** The day as a 24-hour bar with the event in it and the duration below. */
export function DayBar({ start, end, allDay, color, others }: {
    start: Date; end: Date; allDay: boolean; color: string; others: DayBarEvent[];
}) {
    const own = allDay ? { left: 0, width: 100 } : geometry(start, end);
    const label = allDay ? 'Ganzer Tag' : formatDuration(durationMinutes(start, end));
    const labelAt = Math.min(89, Math.max(11, own.left + own.width / 2));
    return (
        <div>
            <div className="relative h-10 overflow-hidden rounded-[14px] bg-t2-stage">
                {others.map((o, i) => {
                    const g = geometry(new Date(o.start), new Date(o.end));
                    return (
                        <div
                            key={`${o.start}|${o.end}|${i}`}
                            data-testid="time-bar-other"
                            data-external={o.external}
                            className="absolute bottom-[11px] top-[11px] rounded-[9px]"
                            style={{
                                left: `${g.left}%`,
                                width: `${g.width}%`,
                                // Grey for other workspaces (the t2 colours take no opacity modifier).
                                background: o.external ? 'color-mix(in srgb, var(--t2-ink) 35%, transparent)' : 'var(--t2-ink)',
                            }}
                        />
                    );
                })}
                <div
                    data-testid="time-bar"
                    className="absolute bottom-1.5 top-1.5 rounded-[10px] shadow-sm transition-[left,width,background-color] duration-300"
                    style={{ left: `${own.left}%`, width: `${own.width}%`, backgroundColor: color }}
                />
            </div>
            <div className="relative mt-1 h-4 text-[11px] font-semibold text-t2-ink-3">
                {HOURS.map((h) => {
                    const at = (h / 24) * 100;
                    return (
                        <span
                            key={h}
                            aria-hidden="true"
                            className="absolute -translate-x-1/2 transition-opacity"
                            style={{ left: `${h === 0 ? 1.5 : h === 24 ? 97.5 : at}%`, opacity: Math.abs(at - labelAt) < LABEL_CLEARANCE ? 0 : 1 }}
                        >
                            {h}
                        </span>
                    );
                })}
                <span
                    data-testid="duration-label"
                    className="absolute -translate-x-1/2 whitespace-nowrap font-extrabold text-t2-ink transition-[left] duration-300"
                    style={{ left: `${labelAt}%` }}
                >
                    {label}
                </span>
            </div>
        </div>
    );
}
