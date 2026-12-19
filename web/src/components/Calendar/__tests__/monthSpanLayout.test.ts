import { describe, expect, it } from "vitest";
import { getSpanDayProgress, isSpanningMonthEvent, layoutWeekSpans } from "../monthSpanLayout";
import type { CalendarEvent } from "../types";

const mkDay = (d: number) => new Date(2026, 11, d, 0, 0, 0, 0); // Dec 2026

function mkEv(overrides: Partial<CalendarEvent> & { id: string; start: string; end: string }): CalendarEvent {
    return {
        title: overrides.id,
        ...overrides,
    };
}

describe("monthSpanLayout", () => {
    it("identifies all-day and multi-day events as spanning, excluding tasks and single-day midnight-ending events", () => {
        expect(isSpanningMonthEvent(mkEv({ id: "a", start: "2026-12-18T00:00:00", end: "2026-12-18T23:59:59", allDay: true }))).toBe(true);
        expect(isSpanningMonthEvent(mkEv({ id: "b", start: "2026-12-14T09:00:00", end: "2026-12-17T18:00:00" }))).toBe(true);
        expect(isSpanningMonthEvent(mkEv({ id: "c", start: "2026-12-14T22:00:00", end: "2026-12-15T00:00:00" }))).toBe(false);
        expect(isSpanningMonthEvent(mkEv({ id: "t", start: "2026-12-14T00:00:00", end: "2026-12-17T00:00:00", allDay: true, is_task: true }))).toBe(false);
    });

    it("stacks overlapping multi-day spans into non-colliding lanes and sets wrap flags", () => {
        const weekDays = [14, 15, 16, 17, 18, 19, 20].map(mkDay);
        const span1 = mkEv({ id: "s1", title: "Prüfungswoche", start: "2026-12-14T00:00:00", end: "2026-12-17T23:59:59", allDay: true });
        const span2 = mkEv({ id: "s2", title: "Projekt-Sprint", start: "2026-12-16T00:00:00", end: "2026-12-22T23:59:59", allDay: true });

        const allDayMap = new Map<string, CalendarEvent[]>([
            ["2026-12-14", [span1]],
            ["2026-12-16", [span1, span2]],
        ]);
        const timedMap = new Map<string, CalendarEvent[]>();

        const res = layoutWeekSpans(weekDays, { timedMap, allDayMap }, () => false);
        expect(res.laneCount).toBe(2);
        expect(res.segments).toHaveLength(2);

        const seg1 = res.segments.find((s) => s.event.id === "s1")!;
        const seg2 = res.segments.find((s) => s.event.id === "s2")!;

        expect(seg1).toMatchObject({ colStart: 0, colSpan: 4, lane: 1, wrapLeft: false, wrapRight: false, totalDays: 4 });
        expect(seg2).toMatchObject({ colStart: 2, colSpan: 5, lane: 0, wrapLeft: false, wrapRight: true, totalDays: 7 });
    });

    it("computes multi-day progress for a given day", () => {
        const ev = mkEv({ id: "s", start: "2026-12-24T00:00:00", end: "2026-12-29T23:59:59", allDay: true });
        expect(getSpanDayProgress(ev, mkDay(26))).toEqual({ dayNum: 3, totalDays: 6 });

        const single = mkEv({ id: "one", start: "2026-12-18T00:00:00", end: "2026-12-18T23:59:59", allDay: true });
        expect(getSpanDayProgress(single, mkDay(18))).toBeNull();
    });
});
