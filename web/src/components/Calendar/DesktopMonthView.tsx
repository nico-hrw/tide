import React, { useMemo, useRef, useState } from "react";
import {
    format,
    startOfMonth,
    endOfMonth,
    startOfWeek,
    endOfWeek,
    eachDayOfInterval,
    getISOWeek,
    isSameMonth,
    isToday,
    isSameDay,
} from "date-fns";
import { Plus, CheckSquare, Square } from "lucide-react";
import { motion } from "framer-motion";
import { getHolidayForDate } from "@/lib/holidays";
import { useJobEventMatcher } from "@/hooks/useJobEventMatcher";
import { useDataStore, useWeekStartsOn } from "@/store/useDataStore";
import { MonthDayPanel, MonthEventInfo, eventColors } from "./MonthDayPanel";
import { rotateWeekdayLabels } from "@/lib/calendarWeeks";
import { sortMonthEvents } from "./monthEventOrder";
import { eventSpanKey, layoutWeekSpans } from "./monthSpanLayout";
import { useSlotCreateGesture } from "@/hooks/useSlotCreateGesture";
import { resolveMonthCellSlot } from "./slotResolvers";
import type { CalendarEvent } from "./types";

interface DesktopMonthViewProps {
    currentDate: Date;
    eventsByDay: { timedMap: Map<string, CalendarEvent[]>; allDayMap: Map<string, CalendarEvent[]> };
    onDayClick: (date: Date) => void;
    onEventClick: (event: CalendarEvent, rect: DOMRect) => void;
    onEventCreate?: (start: Date, end: Date, isAllDay?: boolean, extraMeta?: Record<string, unknown>) => Promise<string | null>;
    onTaskToggle?: (id: string, isCompleted: boolean) => void;
    themes?: { id: string; title: string; effect?: string; color?: string }[];
}

const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

export default function DesktopMonthView({
    currentDate,
    eventsByDay,
    onDayClick,
    onEventClick,
    onEventCreate,
    onTaskToggle,
    themes = [],
}: DesktopMonthViewProps) {
    const { isJob } = useJobEventMatcher();
    const weekStartsOn = useWeekStartsOn();
    const weekdays = rotateWeekdayLabels(WEEKDAYS, weekStartsOn);

    const isJobOrUniEvent = (e: CalendarEvent) => isJob(e);

    const tablet = useDataStore((st) => st.navigationMode === "folders");
    const calendarColorPalette = useDataStore((st) => st.calendarColorPalette || "balsam");
    const [sel, setSel] = useState<{ day: Date; ev: CalendarEvent | null } | null>(null);
    const [hoveredSpanKey, setHoveredSpanKey] = useState<string | null>(null);

    const handleDay = (day: Date) => {
        setSel({ day, ev: null });
    };

    const dayEvents = (day: Date): CalendarEvent[] => {
        const key = format(day, "yyyy-MM-dd");
        return [...(eventsByDay.allDayMap.get(key) || []), ...(eventsByDay.timedMap.get(key) || [])].filter((e) => !isJobOrUniEvent(e));
    };

    const monthStart = startOfMonth(currentDate);
    const monthKey = format(monthStart, "yyyy-MM");
    const monthEnd = endOfMonth(monthStart);
    const startDate = startOfWeek(monthStart, { weekStartsOn });
    const endDate = endOfWeek(monthEnd, { weekStartsOn });

    const days = useMemo(() => eachDayOfInterval({ start: startDate, end: endDate }), [startDate.getTime(), endDate.getTime()]);
    const weeks = useMemo(() => {
        const out: Date[][] = [];
        for (let i = 0; i < days.length; i += 7) {
            out.push(days.slice(i, i + 7));
        }
        return out;
    }, [days]);

    const createOnDay = (day: Date) => {
        if (!onEventCreate) return;
        const start = new Date(day);
        start.setHours(9, 0, 0, 0);
        const end = new Date(day);
        end.setHours(10, 0, 0, 0);
        void onEventCreate(start, end, false);
    };

    const handleCreateOnDay = (e: React.MouseEvent, day: Date) => {
        e.stopPropagation();
        createOnDay(day);
    };

    const panelOpen = sel !== null;

    const gridRef = useRef<HTMLDivElement>(null);
    useSlotCreateGesture(
        gridRef,
        { resolve: resolveMonthCellSlot, onCreate: (hit) => { void onEventCreate?.(hit.start, hit.end, false); } },
        !!onEventCreate,
    );

    const selHoliday = sel ? getHolidayForDate(format(sel.day, "yyyy-MM-dd")) : undefined;

    return (
        <div className="flex-1 flex h-full min-h-0 select-none overflow-hidden bg-transparent">
            <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden bg-transparent transition-[flex-basis] duration-300">
                <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-t2-surface">
                    {/* Weekday Header with KW column */}
                    <div className="grid grid-cols-[34px_repeat(7,minmax(0,1fr))] border-t border-b border-t2-line bg-t2-surface z-10 shrink-0">
                            <div className="py-2 text-center text-[10px] font-bold uppercase tracking-wider text-t2-ink-3">
                                KW
                            </div>
                            {weekdays.map((wd) => (
                                <div
                                    key={wd}
                                    className={`py-2 text-center text-xs font-bold uppercase tracking-wider border-l border-t2-line-soft ${
                                        wd === "Sa" || wd === "So" ? "text-t2-ink-3" : "text-t2-ink"
                                    }`}
                                >
                                    {wd}
                                </div>
                            ))}
                        </div>

                        {/* Week Rows */}
                        <motion.div
                            ref={gridRef}
                            key={monthKey}
                            initial={{ opacity: 0.6 }}
                            animate={{ opacity: 1 }}
                            transition={{ duration: 0.16 }}
                            style={{ touchAction: "manipulation" }}
                            className="flex-1 min-h-0 flex flex-col overflow-y-auto"
                        >
                            {weeks.map((weekDays) => {
                                const weekKey = format(weekDays[0], "yyyy-MM-dd");
                                const isoWeek = getISOWeek(weekDays[0]);
                                const { segments, laneCount, spanEventKeys } = layoutWeekSpans(
                                    weekDays,
                                    eventsByDay,
                                    isJobOrUniEvent,
                                );
                                const laneRows = Array(laneCount).fill("22px").join(" ");
                                const evGridRow = 2 + laneCount;

                                return (
                                    <div
                                        key={weekKey}
                                        style={{
                                            gridTemplateRows: laneCount > 0 ? `auto ${laneRows} 1fr` : "auto 1fr",
                                        }}
                                        className="grid grid-cols-[34px_repeat(7,minmax(0,1fr))] flex-1 min-h-[104px] relative border-b border-t2-line-soft last:border-b-0"
                                    >
                                        {/* KW Column */}
                                        <div
                                            style={{ gridColumn: 1, gridRow: "1 / -1" }}
                                            className="flex items-start justify-center pt-2 text-[10.5px] font-semibold text-t2-ink-3 bg-t2-surface tabular-nums"
                                        >
                                            {isoWeek}
                                        </div>

                                        {/* Day Columns: Background + Header + Timed Events */}
                                        {weekDays.map((day, colIdx) => {
                                            const col = colIdx + 2;
                                            const dayKey = format(day, "yyyy-MM-dd");
                                            const isCurMonth = isSameMonth(day, currentDate);
                                            const isTod = isToday(day);
                                            const isWeekend = day.getDay() === 0 || day.getDay() === 6;
                                            const isSelected = panelOpen && sel && isSameDay(sel.day, day);
                                            const holiday = getHolidayForDate(dayKey);

                                            const timedRaw = (eventsByDay.timedMap.get(dayKey) || []).filter((e) => !isJobOrUniEvent(e));
                                            const allDayRaw = (eventsByDay.allDayMap.get(dayKey) || []).filter((e) => !isJobOrUniEvent(e));
                                            const allForDay = sortMonthEvents([...allDayRaw, ...timedRaw]);

                                            const tasks = allForDay.filter((e) => e.is_task);
                                            const hasTasks = tasks.length > 0;
                                            const allCompleted = hasTasks && tasks.every((t) => t.is_completed);

                                            const timedOnly = allForDay.filter(
                                                (e) => !e.is_task && !spanEventKeys.has(eventSpanKey(e)),
                                            );
                                            const maxTimed = laneCount >= 2 ? 2 : 3;
                                            const visibleTimed = timedOnly.slice(0, maxTimed);
                                            const hiddenCount = timedOnly.length - visibleTimed.length;

                                            return (
                                                <React.Fragment key={dayKey}>
                                                    {/* Background Column */}
                                                    <div
                                                        data-month-day={dayKey}
                                                        onClick={() => handleDay(day)}
                                                        style={{
                                                            gridColumn: col,
                                                            gridRow: "1 / -1",
                                                            ...(isTod && !isWeekend
                                                                ? {
                                                                      backgroundColor:
                                                                          "color-mix(in srgb, var(--t2-accent) 6%, var(--t2-surface))",
                                                                  }
                                                                : {}),
                                                            ...(isCurMonth && isWeekend
                                                                ? {
                                                                      backgroundImage:
                                                                          "repeating-linear-gradient(-45deg, transparent 0px, transparent 7px, color-mix(in srgb, var(--t2-line) 42%, transparent) 7px, color-mix(in srgb, var(--t2-line) 42%, transparent) 8px)",
                                                                  }
                                                                : {}),
                                                        }}
                                                        className={`group/day relative border-l border-t2-line-soft cursor-pointer transition-colors ${
                                                            isTod
                                                                ? isWeekend
                                                                    ? "bg-t2-sub z-[1]"
                                                                    : "bg-t2-surface z-[1]"
                                                                : !isCurMonth
                                                                ? "bg-t2-sub hover:bg-t2-hover"
                                                                : "bg-t2-surface hover:bg-t2-hover"
                                                        } ${isSelected ? "z-[2]" : ""}`}
                                                    >
                                                        {(isSelected || isTod) && (
                                                            <div
                                                                className="pointer-events-none absolute inset-[2px] rounded-lg"
                                                                style={{
                                                                    border: isSelected
                                                                        ? "1.5px solid color-mix(in srgb, var(--t2-ink) 28%, transparent)"
                                                                        : "1px solid color-mix(in srgb, var(--t2-accent) 28%, transparent)",
                                                                }}
                                                            />
                                                        )}
                                                    </div>

                                                    {/* Cell Header */}
                                                    <div
                                                        style={{ gridColumn: col, gridRow: 1 }}
                                                        className="pointer-events-none z-[2] flex items-center justify-between gap-1 px-1.5 pt-1.5 pb-1 min-w-0"
                                                    >
                                                        <div className="flex items-center gap-1 min-w-0">
                                                            <span
                                                                className={`inline-flex items-center justify-center w-[22px] h-[22px] rounded-full text-[11.5px] shrink-0 tabular-nums ${
                                                                    isTod
                                                                        ? "bg-t2-accent text-t2-accent-ink font-bold shadow-xs"
                                                                        : isCurMonth
                                                                        ? "text-t2-ink font-bold"
                                                                        : "text-t2-ink-3 font-medium"
                                                                }`}
                                                            >
                                                                {format(day, "d")}
                                                            </span>
                                                            {holiday && (
                                                                <span
                                                                    title={holiday.name}
                                                                    className="truncate rounded px-1 py-0.5 text-[10px] font-semibold bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400"
                                                                >
                                                                    {holiday.name}
                                                                </span>
                                                            )}
                                                        </div>

                                                        <div className="pointer-events-auto flex items-center gap-1 shrink-0">
                                                            {hasTasks && (
                                                                <button
                                                                    type="button"
                                                                    data-slot-ignore
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        if (onTaskToggle) {
                                                                            tasks.forEach((t) => onTaskToggle(t.id, !allCompleted));
                                                                        } else {
                                                                            handleDay(day);
                                                                        }
                                                                    }}
                                                                    title={
                                                                        allCompleted
                                                                            ? `Todos (${tasks.length}) erledigt – klicken zum Zurücksetzen`
                                                                            : `Todos: ${tasks.length} – klicken zum Abhaken`
                                                                    }
                                                                    className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold border border-t2-line bg-t2-sub text-t2-ink-2 hover:bg-t2-hover transition-colors cursor-pointer ${
                                                                        allCompleted ? "opacity-55 line-through" : ""
                                                                    }`}
                                                                >
                                                                    {allCompleted ? (
                                                                        <CheckSquare size={10} className="text-emerald-500 dark:text-emerald-400 shrink-0" />
                                                                    ) : (
                                                                        <Square size={10} className="text-t2-accent shrink-0" />
                                                                    )}
                                                                    <span className="tabular-nums">{tasks.length}</span>
                                                                </button>
                                                            )}
                                                            <button
                                                                type="button"
                                                                data-slot-ignore
                                                                onClick={(e) => handleCreateOnDay(e, day)}
                                                                title="Termin hinzufügen"
                                                                className="opacity-0 hover:opacity-100 focus:opacity-100 p-0.5 rounded-full text-t2-ink-3 hover:text-t2-ink hover:bg-t2-surface transition-opacity cursor-pointer"
                                                            >
                                                                <Plus size={13} strokeWidth={2.5} />
                                                            </button>
                                                        </div>
                                                    </div>

                                                    {/* Timed Events */}
                                                    <div
                                                        style={{ gridColumn: col, gridRow: evGridRow }}
                                                        className={`pointer-events-none z-[2] flex flex-col gap-[3px] px-1.5 pb-1.5 min-w-0 overflow-hidden ${
                                                            !isCurMonth ? "opacity-55" : ""
                                                        }`}
                                                    >
                                                        {visibleTimed.map((ev) => {
                                                            const isCompleted = !!ev.is_completed;
                                                            const isCancelled = !!ev.is_cancelled;
                                                            const colors = eventColors(ev, themes, calendarColorPalette);

                                                            return (
                                                                <div
                                                                    key={ev.id}
                                                                    data-slot-ignore
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        setSel({ day, ev });
                                                                    }}
                                                                    style={
                                                                        isCancelled
                                                                            ? undefined
                                                                            : {
                                                                                  background: colors.bg,
                                                                                  color: colors.ink,
                                                                              }
                                                                    }
                                                                    className={`pointer-events-auto flex shrink-0 items-center gap-1.5 px-2 py-[2.5px] min-h-[20px] rounded-lg text-[11px] leading-tight font-semibold truncate cursor-pointer transition-[filter] hover:brightness-[0.94] ${
                                                                        isCancelled
                                                                            ? "border border-dashed border-t2-line bg-t2-sub text-t2-ink-2 opacity-65 line-through"
                                                                            : ""
                                                                    } ${isCompleted && !isCancelled ? "opacity-60" : ""}`}
                                                                    title={`${ev.title} (${format(new Date(ev.start), "HH:mm")})`}
                                                                >
                                                                    <span className="text-[10.5px] font-semibold opacity-80 shrink-0 tabular-nums">
                                                                        {format(new Date(ev.start), "HH:mm")}
                                                                    </span>
                                                                    <span className={`truncate ${isCompleted ? "line-through" : ""}`}>
                                                                        {ev.title || "Ohne Titel"}
                                                                    </span>
                                                                </div>
                                                            );
                                                        })}

                                                        {hiddenCount > 0 && (
                                                            <div
                                                                data-slot-ignore
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    setSel({ day, ev: null });
                                                                }}
                                                                className="pointer-events-auto shrink-0 text-[10.5px] font-bold text-t2-accent hover:underline px-1 pt-0.5 cursor-pointer"
                                                            >
                                                                +{hiddenCount} weitere
                                                            </div>
                                                        )}
                                                    </div>
                                                </React.Fragment>
                                            );
                                        })}

                                        {/* Multi-Day & All-Day Soft Span Lanes */}
                                        {segments.map((seg) => {
                                            const colors = eventColors(seg.event, themes, calendarColorPalette);
                                            const isCancelled = !!seg.event.is_cancelled;
                                            const isCompleted = !!seg.event.is_completed;
                                            const isHovered = hoveredSpanKey === seg.key;
                                            const radiusClass = seg.wrapLeft && seg.wrapRight
                                                ? "rounded-none mx-0"
                                                : seg.wrapLeft
                                                ? "rounded-r-lg rounded-l-none ml-0 mr-1"
                                                : seg.wrapRight
                                                ? "rounded-l-lg rounded-r-none ml-1 mr-0"
                                                : "rounded-lg mx-1";

                                            return (
                                                <div
                                                    key={`${seg.key}-w${weekKey}`}
                                                    data-slot-ignore
                                                    onMouseEnter={() => setHoveredSpanKey(seg.key)}
                                                    onMouseLeave={() => setHoveredSpanKey(null)}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        setSel({ day: weekDays[seg.colStart], ev: seg.event });
                                                    }}
                                                    style={{
                                                        gridColumn: `${seg.colStart + 2} / span ${seg.colSpan}`,
                                                        gridRow: 2 + seg.lane,
                                                        ...(isCancelled
                                                            ? {}
                                                            : {
                                                                  background: colors.bg,
                                                                  color: colors.ink,
                                                              }),
                                                    }}
                                                    className={`z-[3] h-[20px] my-[1px] px-2 flex items-center justify-between gap-1.5 text-[11px] font-bold truncate cursor-pointer transition-[filter] ${radiusClass} ${
                                                        isCancelled
                                                            ? "border border-dashed border-t2-line bg-t2-sub text-t2-ink-2 opacity-65 line-through"
                                                            : ""
                                                    } ${isCompleted && !isCancelled ? "opacity-60 line-through" : ""} ${
                                                        isHovered ? "brightness-[0.93]" : "hover:brightness-[0.95]"
                                                    }`}
                                                    title={seg.event.title || "Ohne Titel"}
                                                >
                                                    <span className="truncate">
                                                        {seg.wrapLeft ? "← " : ""}
                                                        {seg.event.title || "Ohne Titel"}
                                                    </span>
                                                    {seg.wrapRight ? (
                                                        <span className="shrink-0 text-[10px] font-semibold opacity-80">
                                                            Fortsetzung →
                                                        </span>
                                                    ) : seg.totalDays > 1 ? (
                                                        <span className="shrink-0 text-[10px] font-semibold opacity-80 tabular-nums">
                                                            {seg.totalDays} Tage
                                                        </span>
                                                    ) : null}
                                                </div>
                                            );
                                        })}
                                    </div>
                                );
                            })}
                        </motion.div>
                </div>

                {/* Tablet selected event quick info under the calendar */}
                <div
                    className={`shrink-0 overflow-hidden transition-[max-height,opacity] duration-300 ease-out ${
                        tablet && panelOpen && sel?.ev ? "max-h-[260px] opacity-100" : "max-h-0 opacity-0"
                    }`}
                >
                    {tablet && sel?.ev && (
                        <MonthEventInfo
                            event={sel.ev}
                            themes={themes}
                            onEdit={(rect) => onEventClick(sel.ev as CalendarEvent, rect)}
                            onClose={() => setSel((cur) => (cur ? { ...cur, ev: null } : cur))}
                        />
                    )}
                </div>
            </div>

            {/* Split-Peek Day Panel (Desktop & Tablet) */}
            <div
                className={`shrink-0 overflow-hidden transition-[width,opacity] duration-300 ease-out ${
                    panelOpen ? "w-[340px] opacity-100" : "w-0 opacity-0"
                }`}
            >
                {sel && (
                    <MonthDayPanel
                        day={sel.day}
                        events={dayEvents(sel.day)}
                        themes={themes}
                        selectedId={sel.ev?.id ?? null}
                        holidayName={selHoliday?.name}
                        onSelect={(ev) => setSel({ day: sel.day, ev })}
                        onEventClick={tablet ? undefined : onEventClick}
                        onTaskToggle={onTaskToggle}
                        onEventCreate={onEventCreate ? createOnDay : undefined}
                        onOpenDay={() => {
                            const d = sel.day;
                            setSel(null);
                            onDayClick(d);
                        }}
                        onClose={() => setSel(null)}
                    />
                )}
            </div>
        </div>
    );
}
