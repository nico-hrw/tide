
import React, { useState, useRef } from 'react';
import { format, addMonths, subMonths, startOfMonth, endOfMonth, eachDayOfInterval, startOfWeek, endOfWeek, isSameMonth, isToday, isSameDay } from 'date-fns';
import { de } from 'date-fns/locale';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { motion } from 'framer-motion';
import { useDataStore, useWeekStartsOn } from '@/store/useDataStore';
import { rotateWeekdayLabels } from '@/lib/calendarWeeks';

export interface MiniCalendarProps {
    selectedDate?: Date;
    onSelect?: (date: Date) => void;
    onMonthChange?: (date: Date) => void;
    events?: Array<{ start: string; color?: string; allDay?: boolean }>;
    hideVisibleRangeHighlight?: boolean;
}

export default function MiniCalendar({ selectedDate, onSelect, onMonthChange, events, hideVisibleRangeHighlight }: MiniCalendarProps) {
    const [currentDateInternal, setCurrentDateInternal] = useState(new Date());
    const [dir, setDir] = useState<-1 | 1>(1);
    const touchStartX = useRef<number | null>(null);
    const touchGridX = useRef<number | null>(null);
    const touchGridY = useRef<number | null>(null);

    const visibleCalendarRange = useDataStore(s => s.visibleCalendarRange);
    const weekStartsOn = useWeekStartsOn();

    const effectiveRange = React.useMemo(() => {
        if (visibleCalendarRange) return visibleCalendarRange;
        const baseDate = selectedDate || new Date();
        return {
            start: format(startOfWeek(baseDate, { weekStartsOn }), "yyyy-MM-dd"),
            end: format(endOfWeek(baseDate, { weekStartsOn }), "yyyy-MM-dd"),
        };
    }, [visibleCalendarRange, selectedDate, weekStartsOn]);

    React.useEffect(() => {
        if (selectedDate && !isSameMonth(selectedDate, currentDateInternal)) {
            setDir(selectedDate.getTime() >= currentDateInternal.getTime() ? 1 : -1);
            setCurrentDateInternal(selectedDate);
        }
    }, [selectedDate]);

    const displayDate = currentDateInternal;
    const monthKey = format(displayDate, "yyyy-MM");

    const nextMonth = () => {
        const next = addMonths(displayDate, 1);
        setDir(1);
        setCurrentDateInternal(next);
        onMonthChange?.(next);
    };
    const prevMonth = () => {
        const prev = subMonths(displayDate, 1);
        setDir(-1);
        setCurrentDateInternal(prev);
        onMonthChange?.(prev);
    };

    const monthStart = startOfMonth(displayDate);
    const monthEnd = endOfMonth(monthStart);
    const startDate = startOfWeek(monthStart, { weekStartsOn });
    const endDate = endOfWeek(monthEnd, { weekStartsOn });

    const dateFormat = "d";
    const days = eachDayOfInterval({ start: startDate, end: endDate });

    const weekDays = rotateWeekdayLabels(['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'], weekStartsOn);

    return (
        <div
            className="p-3 py-2 bg-transparent select-none cursor-pointer overflow-hidden"
            onClick={() => onSelect?.(new Date())}
            title="Zu Heute"
        >
            <div
                className="flex items-center justify-between mb-1.5 select-none"
                onWheel={(e) => {
                    e.stopPropagation();
                    if (e.deltaY > 0 || e.deltaX > 0) nextMonth();
                    else if (e.deltaY < 0 || e.deltaX < 0) prevMonth();
                }}
                onTouchStart={(e) => {
                    touchStartX.current = e.touches[0].clientX;
                }}
                onTouchEnd={(e) => {
                    if (touchStartX.current === null) return;
                    const dx = e.changedTouches[0].clientX - touchStartX.current;
                    touchStartX.current = null;
                    if (dx < -30) nextMonth();
                    else if (dx > 30) prevMonth();
                }}
            >
                <span className="text-[13px] font-semibold text-t2-ink  cursor-ew-resize py-0.5" title="Wischen oder Scrollen zum Wechseln">
                    {format(displayDate, "MMMM yyyy", { locale: de })}
                </span>
                <div className="flex gap-1">
                    <button
                        onClick={(e) => { e.stopPropagation(); prevMonth(); }}
                        className="p-1 hover:bg-t2-hover  rounded-full transition-colors"
                        title="Vorheriger Monat"
                    >
                        <ChevronLeft size={13} className="text-t2-ink-2  hover:text-t2-ink " />
                    </button>
                    <button
                        onClick={(e) => { e.stopPropagation(); nextMonth(); }}
                        className="p-1 hover:bg-t2-hover  rounded-full transition-colors"
                        title="Nächster Monat"
                    >
                        <ChevronRight size={13} className="text-t2-ink-2  hover:text-t2-ink " />
                    </button>
                </div>
            </div>

            {/* Subtle divider line */}
            <div className="h-px bg-t2-hover  mb-2" />

            <div className="grid grid-cols-7 gap-0.5 text-center mb-1">
                {weekDays.map(day => (
                    <div key={day} className="text-[11px] font-semibold text-t2-ink-2  uppercase tracking-[0.5px]">
                        {day}
                    </div>
                ))}
            </div>

            <motion.div
                key={monthKey}
                initial={{ opacity: 0, x: dir * 14 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
                className="grid grid-cols-7 gap-0.5 text-center"
                onTouchStart={(e) => {
                    touchGridX.current = e.touches[0].clientX;
                    touchGridY.current = e.touches[0].clientY;
                }}
                onTouchEnd={(e) => {
                    if (touchGridX.current === null || touchGridY.current === null) return;
                    const dx = e.changedTouches[0].clientX - touchGridX.current;
                    const dy = Math.abs(e.changedTouches[0].clientY - touchGridY.current);
                    touchGridX.current = null;
                    touchGridY.current = null;
                    if (Math.abs(dx) > 35 && dy < 35) {
                        if (dx < 0) nextMonth();
                        else prevMonth();
                    }
                }}
            >
                {days.map((day) => {
                    const dayIso = format(day, "yyyy-MM-dd");
                    const isCurrentMonth = isSameMonth(day, monthStart);
                    const isDayToday = isToday(day);
                    const isSelectedDay = selectedDate ? isSameDay(day, selectedDate) : false;

                    const dayEvents = (events || []).filter(e => {
                        try { return e.start.startsWith(dayIso); } catch { return false; }
                    });
                    const hasEvents = dayEvents.length > 0;

                    const isVisibleInGrid = !hideVisibleRangeHighlight && effectiveRange
                        ? (dayIso >= effectiveRange.start && dayIso <= effectiveRange.end)
                        : false;

                    const isStartOfVisible = isVisibleInGrid && (effectiveRange?.start === dayIso || day.getDay() === 1);
                    const isEndOfVisible = isVisibleInGrid && (effectiveRange?.end === dayIso || day.getDay() === 0);

                    const stripRounded = isStartOfVisible && isEndOfVisible
                        ? "rounded-md"
                        : isStartOfVisible
                        ? "rounded-l-md rounded-r-none"
                        : isEndOfVisible
                        ? "rounded-r-md rounded-l-none"
                        : "rounded-none";

                    let className = "text-[11px] h-7 flex flex-col items-center justify-center cursor-pointer transition-all relative mx-auto";

                    if (isDayToday) {
                        className += " w-7 bg-t2-accent text-t2-accent-ink font-bold rounded-full shadow-xs";
                        if (isVisibleInGrid) {
                            className += " ring-2 ring-t2-accent ";
                        }
                    } else if (isSelectedDay) {
                        className += " w-7 bg-t2-sub text-t2-accent  font-bold rounded-full ring-1.5 ring-t2-accent";
                    } else if (isVisibleInGrid) {
                        className += ` w-full bg-t2-sub  text-t2-accent  font-semibold ring-1 ring-t2-accent  hover:bg-purple-500/35 dark:hover:bg-purple-500/45 ${stripRounded}`;
                        if (!isCurrentMonth) {
                            className += " opacity-70";
                        }
                    } else if (!isCurrentMonth) {
                        className += " w-7 text-t2-ink-3  font-medium rounded-full hover:bg-t2-hover ";
                    } else {
                        className += " w-7 text-t2-ink  font-medium rounded-full hover:bg-t2-hover ";
                    }

                    return (
                        <motion.div
                            key={day.toISOString()}
                            initial={false}
                            animate={isSelectedDay ? { scale: [0.85, 1.05, 1] } : { scale: 1 }}
                            transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
                            onClick={(e) => { e.stopPropagation(); onSelect?.(day); }}
                            className={className}
                        >
                            <span className={hasEvents ? "leading-none -mt-0.5" : "leading-none"}>
                                {format(day, dateFormat)}
                            </span>
                            {hasEvents && (
                                <div className="flex items-center justify-center gap-0.5 mt-0.5">
                                    {dayEvents.slice(0, 3).map((ev, i) => (
                                        <span
                                            key={i}
                                            className="w-1 h-1 rounded-full shrink-0"
                                            style={{
                                                background: isDayToday
                                                    ? '#ffffff'
                                                    : (ev.color || '#3B82F6')
                                            }}
                                        />
                                    ))}
                                </div>
                            )}
                        </motion.div>
                    );
                })}
            </motion.div>
        </div>
    );
}
