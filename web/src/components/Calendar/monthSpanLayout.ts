import { addDays, differenceInCalendarDays, format, startOfDay } from "date-fns";
import type { CalendarEvent } from "./types";

export interface MonthSpanSegment {
    key: string;
    event: CalendarEvent;
    /** 0-indexed column within the 7-day week row */
    colStart: number;
    /** Number of columns spanned within this week row (1..7) */
    colSpan: number;
    /** 0-indexed vertical lane within this week row */
    lane: number;
    wrapLeft: boolean;
    wrapRight: boolean;
    totalDays: number;
}

function getEffectiveEndDay(ev: CalendarEvent): Date {
    const start = new Date(ev.start);
    const end = new Date(ev.end);
    if (isNaN(end.getTime())) return startOfDay(start);
    if (ev.allDay) return startOfDay(end);
    const endsAtExactMidnight =
        end.getHours() === 0 &&
        end.getMinutes() === 0 &&
        end.getSeconds() === 0 &&
        end.getMilliseconds() === 0;
    const adjusted = endsAtExactMidnight ? addDays(end, -1) : end;
    const startDay = startOfDay(start);
    const endDay = startOfDay(adjusted);
    return endDay < startDay ? startDay : endDay;
}

export function eventSpanKey(ev: CalendarEvent): string {
    return `${ev.id}|${ev.start}`;
}

export function isSpanningMonthEvent(ev: CalendarEvent): boolean {
    if (ev.is_task) return false;
    if (ev.allDay) return true;
    const startDay = startOfDay(new Date(ev.start));
    const endDay = getEffectiveEndDay(ev);
    return differenceInCalendarDays(endDay, startDay) >= 1;
}

export function getSpanDayProgress(ev: CalendarEvent, day: Date): { dayNum: number; totalDays: number } | null {
    const startDay = startOfDay(new Date(ev.start));
    const endDay = getEffectiveEndDay(ev);
    const totalDays = differenceInCalendarDays(endDay, startDay) + 1;
    if (totalDays <= 1) return null;
    const dayNum = Math.min(totalDays, Math.max(1, differenceInCalendarDays(startOfDay(day), startDay) + 1));
    return { dayNum, totalDays };
}

export function layoutWeekSpans(
    weekDays: Date[],
    eventsByDay: { timedMap: Map<string, CalendarEvent[]>; allDayMap: Map<string, CalendarEvent[]> },
    isExcluded: (e: CalendarEvent) => boolean,
): { segments: MonthSpanSegment[]; laneCount: number; spanEventKeys: Set<string> } {
    if (weekDays.length === 0) {
        return { segments: [], laneCount: 0, spanEventKeys: new Set() };
    }
    const weekStartDay = startOfDay(weekDays[0]);
    const weekLen = weekDays.length;
    const unique = new Map<string, CalendarEvent>();

    for (const day of weekDays) {
        const key = format(day, "yyyy-MM-dd");
        const dayItems = [
            ...(eventsByDay.allDayMap.get(key) || []),
            ...(eventsByDay.timedMap.get(key) || []),
        ];
        for (const ev of dayItems) {
            if (isExcluded(ev) || !isSpanningMonthEvent(ev)) continue;
            const k = eventSpanKey(ev);
            if (!unique.has(k)) unique.set(k, ev);
        }
    }

    const rawSegments: Omit<MonthSpanSegment, "lane">[] = [];
    for (const [key, ev] of unique.entries()) {
        const evStartDay = startOfDay(new Date(ev.start));
        const evEndDay = getEffectiveEndDay(ev);
        const rawStart = differenceInCalendarDays(evStartDay, weekStartDay);
        const rawEnd = differenceInCalendarDays(evEndDay, weekStartDay);
        const clampedStart = Math.max(0, rawStart);
        const clampedEnd = Math.min(weekLen - 1, rawEnd);
        if (clampedEnd < clampedStart) continue;

        rawSegments.push({
            key,
            event: ev,
            colStart: clampedStart,
            colSpan: clampedEnd - clampedStart + 1,
            wrapLeft: rawStart < 0,
            wrapRight: rawEnd >= weekLen,
            totalDays: Math.max(1, differenceInCalendarDays(evEndDay, evStartDay) + 1),
        });
    }

    rawSegments.sort(
        (a, b) =>
            b.colSpan - a.colSpan ||
            a.colStart - b.colStart ||
            (a.event.title || "").localeCompare(b.event.title || ""),
    );

    const lanes: Omit<MonthSpanSegment, "lane">[][] = [];
    const segments: MonthSpanSegment[] = [];

    for (const seg of rawSegments) {
        let laneIdx = 0;
        while (
            lanes[laneIdx]?.some(
                (other) =>
                    !(seg.colStart + seg.colSpan <= other.colStart || seg.colStart >= other.colStart + other.colSpan),
            )
        ) {
            laneIdx++;
        }
        if (!lanes[laneIdx]) lanes[laneIdx] = [];
        lanes[laneIdx].push(seg);
        segments.push({ ...seg, lane: laneIdx });
    }

    return {
        segments,
        laneCount: lanes.length,
        spanEventKeys: new Set(unique.keys()),
    };
}
