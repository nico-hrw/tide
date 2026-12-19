"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { motion } from "framer-motion";
import { format } from "date-fns";
import { de } from "date-fns/locale";
import { MoreHorizontal } from "lucide-react";
import { getEventGroupIds } from "../../lib/calendarUtils";
import { isFromOtherWorkspace } from "@/lib/todoSafes";
import { DT } from "@/lib/designTokens";
import { useHiddenExternal } from "@/lib/hiddenExternal";
import { useDataStore } from "@/store/useDataStore";
import { TagPicker } from "@/components/Tags/TagPicker";
import { NoTagConfirm } from "@/components/Tags/NoTagConfirm";
import { useTagCreate } from "@/components/Tags/useTagCreate";
import { isInsideTagPickerPanel } from "@/components/Tags/tagPickerPanelMarker";
import { Popover } from "@/components/UI/overlay/Popover";
import { CALENDAR_CATEGORIES, CALENDAR_PALETTES, resolveCategoryForPalette } from "@/lib/calendarColors";
import { EventPrivateToggle } from "./EventPrivateToggle";
import { EventMentionField } from "./EventMentionField";
import { AllDaySwitch, SeriesRows, WorkspaceRow, seriesEndIso } from "./EventPopoverParts";
import { ColorDrop } from "./eventForm/ColorDrop";
import { DayBar, dayBarEvents } from "./eventForm/DayBar";
import { DatePanel } from "./eventForm/DatePanel";
import { TimePanel } from "./eventForm/TimePanel";
import { EventActions } from "./eventForm/EventActions";
import { EventRing } from "./eventForm/EventRing";
import { SideCard } from "./eventForm/SideCard";
import { formatTimeInput, moveToDay, withEndTime, withStartTime } from "./eventForm/dateInput";

type SidePanel = "actions" | "date" | "time" | "until";
export interface EventPopoverEvent {
    id: string;
    title: string;
    start: string;
    end: string;
    description?: string;
    parent_id?: string | null;
    groupIds?: string[];
    safe?: string;
    linkedSafes?: string[];
    color?: string;
    effect?: string;
    allDay?: boolean;
    recurrence?: 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';
    recurrence_rule?: string;
    recurrence_end?: string;
    exdates?: string[];
    completed_dates?: string[];
    is_task?: boolean;
    is_completed?: boolean;
    is_cancelled?: boolean;
    shading?: number;
    tags?: string[];
    /** Event lock: excluded from calendar share rules. */
    private?: boolean;
    is_important?: boolean;
}

export interface EventPopoverProps {
    event: EventPopoverEvent;
    rect: DOMRect;
    themes: Array<{ id: string; title: string; effect?: string; color?: string }>;
    onEventSave: (id: string, updates: Partial<EventPopoverEvent>, options?: { strict?: boolean }) => void | Promise<void>;
    onEventDelete?: (id: string) => void;
    /** Opens the share dialog for this event. */
    onEventShare?: (e: React.MouseEvent, id: string) => void;
    onClose: () => void;
    enabledExtensions: string[];
    /** Ask "Ohne Tag speichern?" in place of closing (set by the host for untagged new events). */
    showNoTagConfirm?: boolean;
    onNoTagConfirm?: () => void;
    onNoTagChoose?: () => void;
}

export default function EventPopover({
    event,
    rect,
    themes,
    onEventSave,
    onEventDelete,
    onEventShare,
    onClose,
    showNoTagConfirm,
    onNoTagConfirm,
    onNoTagChoose,
}: EventPopoverProps) {
    const createTag = useTagCreate();
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    // The tag list is portaled outside the popover: a press there must not count as an outside press.
    const onTagPanelRef = useRef(false);
    useEffect(() => {
        const mark = (e: MouseEvent) => { onTagPanelRef.current = isInsideTagPickerPanel(e.target); };
        document.addEventListener('mousedown', mark, true);
        return () => document.removeEventListener('mousedown', mark, true);
    }, []);
    const activeSafes = useDataStore((s) => s.activeSafes);
    const allEvents = useDataStore((s) => s.events);
    const calendarColorPalette = useDataStore((s) => s.calendarColorPalette || 'balsam');
    const { hiddenIds: hiddenEventIds, hide: hideExternalEvent, unhide: unhideExternalEvent } = useHiddenExternal('event');
    const baseEventId = event.id.includes('_') ? event.id.split('_')[0] : event.id;
    const isExternalEvent = isFromOtherWorkspace(event, activeSafes ?? []);
    const isHiddenExternal = hiddenEventIds.has(baseEventId);
    const [title, setTitle] = useState(event.title || '');
    const [description, setDescription] = useState(event.description || '');
    const [isImportant, setIsImportant] = useState(!!event.is_important);
    const [isTask, setIsTask] = useState(!!event.is_task);
    const [isCompleted, setIsCompleted] = useState(!!event.is_completed);
    const [color, setColor] = useState(event.color || CALENDAR_CATEGORIES[0].key);
    const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>(getEventGroupIds(event));
    const [workspace, setWorkspace] = useState({ safe: event.safe || 'main', linkedSafes: event.linkedSafes ?? [] });
    const [side, setSide] = useState<SidePanel | null>(null);
    const [mainCard, setMainCard] = useState<HTMLDivElement | null>(null);
    // Shown at once, so quick picks (hour, then minute) build on each other before the store has the change.
    const [times, setTimes] = useState(() => ({ start: new Date(event.start), end: new Date(event.end) }));
    useEffect(() => { setTimes({ start: new Date(event.start), end: new Date(event.end) }); }, [event.id, event.start, event.end]);

    const getRRuleParts = (evt: EventPopoverEvent) => {
        const rule = evt.recurrence_rule || '';
        const match = String(rule || `FREQ=${(evt.recurrence && evt.recurrence !== 'none') ? evt.recurrence.toUpperCase() : 'NONE'};INTERVAL=1`).match(/FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY|NONE)(?:;INTERVAL=(\d+))?/i);
        return {
            freq: match ? match[1].toLowerCase() : 'none',
            interval: match && match[2] ? parseInt(match[2], 10) : 1
        };
    };

    const initialRRule = getRRuleParts(event);
    const [freq, setFreq] = useState(initialRRule.freq);
    const [interval, setIntervalVal] = useState(initialRRule.interval);
    const [recurrenceEnd, setRecurrenceEnd] = useState(event.recurrence_end || '');

    const isOccurrence = event.id.includes('_');
    const occurrenceDateKey = (() => {
        try {
            return format(new Date(event.start), "yyyy-MM-dd");
        } catch {
            return "";
        }
    })();
    const isThisOccCancelledOrig = (occurrenceDateKey ? event.exdates?.includes(occurrenceDateKey) : false) || !!event.is_cancelled;
    const [isCancelled, setIsCancelled] = useState(isThisOccCancelledOrig);
    const isThisOccCancelledRef = useRef(isThisOccCancelledOrig);
    useEffect(() => {
        isThisOccCancelledRef.current = isThisOccCancelledOrig;
        setIsCancelled(isThisOccCancelledOrig);
    }, [isThisOccCancelledOrig]);

    useEffect(() => {
        setTitle(event.title || '');
        setDescription(event.description || '');
        setIsImportant(!!event.is_important);
        setIsTask(!!event.is_task);
        setIsCompleted(!!event.is_completed);
        setColor(event.color || CALENDAR_CATEGORIES[0].key);
        setIsCancelled(isThisOccCancelledOrig);
        setSelectedGroupIds(getEventGroupIds(event));
        const parts = getRRuleParts(event);
        setFreq(parts.freq);
        setIntervalVal(parts.interval);
        setRecurrenceEnd(event.recurrence_end || '');
        setSide(null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [event.id]);

    // Always holds the latest handleSave so the unmount cleanup doesn't use a stale closure
    const handleSaveRef = useRef<(overrides?: Partial<EventPopoverEvent>) => void>(() => {});
    // Track whether handleClose already saved, to avoid a redundant save on unmount
    const savedOnCloseRef = useRef(false);

    const handleSave = useCallback((overrideUpdates?: Partial<EventPopoverEvent>) => {
        const updates: Partial<EventPopoverEvent> = { ...overrideUpdates };
        const safeTitle = typeof title === 'string' ? title : String(title ?? '');
        if (safeTitle !== (event.title || '') && updates.title === undefined) updates.title = safeTitle;
        if (description !== (event.description || '') && updates.description === undefined) updates.description = description;
        if (isTask !== !!event.is_task && updates.is_task === undefined) updates.is_task = isTask;
        if (isCompleted !== !!event.is_completed && updates.is_completed === undefined) updates.is_completed = isCompleted;
        if (isCancelled !== isThisOccCancelledRef.current && updates.is_cancelled === undefined) updates.is_cancelled = isCancelled;
        if (color !== event.color && updates.color === undefined) updates.color = color;
        if (isImportant !== !!event.is_important && updates.is_important === undefined) updates.is_important = isImportant;
        const newRecurrenceRule = freq === 'none' ? 'NONE' : `FREQ=${freq.toUpperCase()};INTERVAL=${interval}`;
        const currentRecurrenceRule = event.recurrence_rule || `FREQ=${(event.recurrence && event.recurrence !== 'none') ? event.recurrence.toUpperCase() : 'NONE'};INTERVAL=1`;
        if (newRecurrenceRule !== currentRecurrenceRule && (updates as any).recurrence_rule === undefined) (updates as any).recurrence_rule = newRecurrenceRule;
        if (recurrenceEnd !== (event.recurrence_end || '') && updates.recurrence_end === undefined) updates.recurrence_end = recurrenceEnd;

        const currentGroupIds = getEventGroupIds(event);
        if (JSON.stringify(selectedGroupIds) !== JSON.stringify(currentGroupIds) && updates.groupIds === undefined) {
            updates.groupIds = selectedGroupIds;
            if (updates.parent_id === undefined) {
                updates.parent_id = selectedGroupIds[0] || null;
            }
        } else if (updates.groupIds !== undefined && updates.parent_id === undefined) {
            updates.parent_id = updates.groupIds[0] || null;
        }

        if (updates.is_cancelled !== undefined) {
            isThisOccCancelledRef.current = updates.is_cancelled;
        }

        // Guard: on recurring instances (occurrences), start/end should not overwrite the base series start/end
        if (event.id.includes('_')) {
            delete updates.start;
            delete updates.end;
        }

        if (Object.keys(updates).length > 0) onEventSave(event.id, updates);
    }, [event, title, description, isImportant, isTask, isCompleted, isCancelled, color, freq, interval, recurrenceEnd, selectedGroupIds, onEventSave]);

    // Keep ref current so the unmount cleanup always calls the latest version
    useEffect(() => { handleSaveRef.current = handleSave; }, [handleSave]);

    useEffect(() => {
        const timer = setTimeout(() => handleSave(), 300);
        return () => clearTimeout(timer);
    }, [title, description, isImportant, isTask, isCompleted, isCancelled, color, freq, interval, recurrenceEnd, selectedGroupIds, handleSave]);

    // Save on unmount only when the popup was dismissed without the explicit close button
    // (scroll-away, click-outside). handleClose sets savedOnCloseRef to avoid a double-save.
    useEffect(() => { return () => { if (!savedOnCloseRef.current) handleSaveRef.current(); }; }, []);


    // Tell the event block it is the open one (black outline) while this popover exists
    useEffect(() => {
        window.dispatchEvent(new CustomEvent('tide:event-popover', { detail: { id: event.id } }));
        return () => { window.dispatchEvent(new CustomEvent('tide:event-popover', { detail: { id: null } })); };
    }, [event.id]);

    // A blocked close (no-tag prompt) keeps the popover open, so the unmount save must stay armed.
    useEffect(() => { if (showNoTagConfirm) savedOnCloseRef.current = false; }, [showNoTagConfirm]);
    const handleClose = () => { savedOnCloseRef.current = true; handleSave(); onClose(); };
    // Closes (and saves) by itself when the mouse stays away (ring in the corner); holds while the no-tag question is open.
    // A close refused because of the tag panel returns false, so the ring starts again from full.
    const handlePopoverClose = () => { if (onTagPanelRef.current) return false; handleClose(); };
    // Date and time save at once; occurrences keep their times (the series owns them).
    const saveTimes = (next: { start: Date; end: Date }, allDay?: boolean) => {
        if (isOccurrence) return;
        setTimes(next);
        onEventSave(event.id, { ...(allDay === undefined ? {} : { allDay }), start: next.start.toISOString(), end: next.end.toISOString() });
    };
    // Ganztägig: the day from 00:00 to 23:59; back to timed: 09:00 for an hour.
    const setAllDay = (next: boolean) => {
        if (!!event.allDay === next) return;
        const start = new Date(times.start);
        const end = new Date(times.start);
        if (next) {
            start.setHours(0, 0, 0, 0);
            end.setHours(23, 59, 0, 0);
        } else {
            start.setHours(9, 0, 0, 0);
            end.setHours(10, 0, 0, 0);
        }
        saveTimes({ start, end }, next);
    };
    const openTime = () => { setAllDay(false); setSide("time"); };
    const handleTaskToggle = (v: boolean) => { setIsTask(v); if (!v) setIsCompleted(false); };
    const handleToggleCancel = () => {
        const next = !isCancelled;
        setIsCancelled(next);
        isThisOccCancelledRef.current = next;
        handleSave({ is_cancelled: next });
    };
    const updateRecurrence = (newFreq: string, newInterval: number) => { setFreq(newFreq); setIntervalVal(newInterval); };
    const updateGroupIds = (next: string[]) => {
        setSelectedGroupIds(next);
        handleSave({ groupIds: next, parent_id: next[0] || null });
    };

    // Deleted/unknown tag ids are never shown in the picker (they are dropped on the next change).
    const pickerValue = selectedGroupIds.filter(id => themes.some(t => t.id === id));

    if (typeof document === 'undefined') return null;
    const paletteColors = CALENDAR_PALETTES[calendarColorPalette]?.colors ?? CALENDAR_CATEGORIES;
    const category = resolveCategoryForPalette(color, calendarColorPalette);
    const accent = { bg: category.bg, ink: category.ink };
    const done = () => setSide(null);

    const sidePanel = side === "date" ? (
        <DatePanel key="date" label="Datum" value={times.start} fallback={times.start} accent={accent} autoFocusInput
            onPick={(day) => saveTimes(moveToDay(times.start, times.end, day))} onDone={done} />
    ) : side === "until" ? (
        <DatePanel key="until" label="Serie endet am" value={recurrenceEnd ? new Date(recurrenceEnd) : null} fallback={times.start}
            accent={accent} autoFocusInput onPick={(day) => setRecurrenceEnd(seriesEndIso(day))}
            onClear={() => { setRecurrenceEnd(""); done(); }} onDone={done} />
    ) : side === "time" ? (
        <TimePanel start={times.start} end={times.end} accent={accent} autoFocusInput onDone={done}
            onStart={(m) => saveTimes(withStartTime(times.start, times.end, m))}
            onEnd={(m) => saveTimes(withEndTime(times.start, times.end, m))} />
    ) : (
        <EventActions
            favorite={{ on: isImportant, toggle: () => setIsImportant(!isImportant) }}
            todo={{ on: isTask, toggle: () => handleTaskToggle(!isTask) }}
            cancel={{ on: isCancelled, occurrence: isOccurrence, toggle: handleToggleCancel }}
            onShare={onEventShare ? (e) => onEventShare(e, event.id) : undefined}
            external={isExternalEvent ? {
                hidden: isHiddenExternal,
                onToggle: () => {
                    if (isHiddenExternal) unhideExternalEvent(baseEventId);
                    else { hideExternalEvent(baseEventId); onClose(); }
                },
            } : undefined}
            onDelete={onEventDelete ? () => onEventDelete(event.id) : undefined}
        >
            <EventPrivateToggle eventId={event.id} isPrivate={!!event.private} onChange={(next) => onEventSave(event.id, { private: next }, { strict: true })} />
            {/* TEMP: Remove legacy shading effect. Next dev can remove this once old data is migrated. */}
            {event.shading !== undefined && event.shading > 0 && (
                <button type="button" onClick={() => onEventSave(event.id, { shading: 0 })} title="Graustufe entfernen (Legacy)"
                    className="px-2 py-1 text-left text-[11px] font-bold uppercase tracking-wider text-t2-now cursor-pointer">
                    Graustufe entfernen
                </button>
            )}
        </EventActions>
    );

    return (
        <>
            <div
                ref={setAnchor}
                aria-hidden="true"
                className="fixed pointer-events-none"
                style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }}
            />
            <Popover open bare anchor={anchor} placement="right" onClose={handlePopoverClose} autoClose={!showNoTagConfirm}>
                {(timer) => (
                    <>
                        <div
                            id="active-event-popover"
                            ref={setMainCard}
                            className="flex w-[320px] max-w-[calc(100vw-24px)] flex-col gap-2.5 overflow-y-auto rounded-[24px] border border-t2-line bg-t2-surface p-3.5"
                            style={{ maxHeight: 'calc(100vh - 16px)', boxShadow: DT.overlay.shadow }}
                        >
                            <div className="shrink-0">
                                <div className="relative rounded-[18px] pb-3.5 pl-4 pr-2.5 pt-2.5 transition-colors duration-[350ms]" style={{ background: category.bg, color: category.ink }}>
                                    <EventRing remaining={timer.remaining} ceiling={timer.ceiling} onClose={handleClose} />
                                    <div className="flex items-center gap-0.5">
                                        <button type="button" aria-label="Datum ändern" disabled={isOccurrence} onClick={() => setSide("date")}
                                            className="mr-auto h-8 text-xs font-extrabold uppercase tracking-[0.08em] enabled:cursor-pointer">
                                            {format(times.start, "EEEEEE · d. MMMM", { locale: de })}
                                        </button>
                                        <button type="button" aria-label="Optionen" title="Optionen" aria-expanded={side !== null}
                                            onClick={() => setSide(side === "actions" ? null : "actions")}
                                            className="grid h-8 w-8 place-items-center rounded-full hover:bg-black/10 cursor-pointer">
                                            <MoreHorizontal size={18} />
                                        </button>
                                        <span className="w-[38px] shrink-0" />
                                    </div>
                                    <div className="mt-1 flex items-start gap-2.5 pr-2.5">
                                        {isTask && (
                                            <motion.button
                                                type="button"
                                                role="checkbox"
                                                aria-checked={isCompleted}
                                                aria-label="Erledigt"
                                                onClick={() => setIsCompleted(!isCompleted)}
                                                whileTap={{ scale: 0.88 }}
                                                animate={isCompleted ? { scale: [1, 1.18, 1] } : { scale: 1 }}
                                                transition={{ duration: 0.24, ease: 'easeOut' }}
                                                className="mt-1 grid h-[22px] w-[22px] shrink-0 place-items-center rounded-[7px] border-2 border-current cursor-pointer"
                                            >
                                                {isCompleted && (
                                                    <svg
                                                        width={14}
                                                        height={14}
                                                        viewBox="0 0 24 24"
                                                        fill="none"
                                                        stroke="currentColor"
                                                        strokeWidth={3}
                                                        strokeLinecap="round"
                                                        strokeLinejoin="round"
                                                        aria-hidden="true"
                                                    >
                                                        <motion.path
                                                            d="M4 12.5l5 5L20 6.5"
                                                            initial={{ pathLength: 0 }}
                                                            animate={{ pathLength: 1 }}
                                                            transition={{ duration: 0.18, ease: 'easeOut' }}
                                                        />
                                                    </svg>
                                                )}
                                            </motion.button>
                                        )}
                                        {/* Wraps instead of scrolling, so the whole title is readable here (cards show one line only). */}
                                        <textarea
                                            autoFocus
                                            aria-label="Titel"
                                            rows={1}
                                            value={title}
                                            onChange={(e) => setTitle(e.target.value.replace(/\n/g, ' '))}
                                            onBlur={() => handleSave()}
                                            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
                                            className={`max-h-24 w-full min-w-0 resize-none [field-sizing:content] break-words border-none bg-transparent p-0 text-[18px] font-extrabold leading-snug outline-none placeholder:opacity-60 focus:ring-0 ${isCancelled || isCompleted ? 'line-through' : ''}`}
                                            style={{ color: category.ink }}
                                            placeholder="Was passiert?"
                                        />
                                    </div>
                                </div>
                                <ColorDrop colors={paletteColors} selectedKey={category.key} onSelect={setColor} surface="var(--t2-surface)" />
                            </div>

                            <div className="flex flex-col gap-2.5">
                                <AllDaySwitch
                                    allDay={!!event.allDay}
                                    disabled={isOccurrence}
                                    timeLabel={event.allDay ? 'Uhrzeit' : `${formatTimeInput(times.start)} – ${formatTimeInput(times.end)}`}
                                    onAllDay={() => { setAllDay(true); if (side === "time") done(); }}
                                    onTime={openTime}
                                />
                                <DayBar start={times.start} end={times.end} allDay={!!event.allDay} color={category.bg}
                                    others={dayBarEvents(allEvents ?? [], event.id, times.start, activeSafes ?? [])} />
                                {isCancelled && <span className="text-[11px] font-bold uppercase tracking-wider text-t2-now">Abgesagt</span>}
                            </div>

                            <div className="rounded-[16px] border border-t2-line px-3">
                                <WorkspaceRow
                                    safe={workspace.safe}
                                    onChange={(safe) => { const next = { safe, linkedSafes: workspace.linkedSafes }; setWorkspace(next); handleSave(next); }}
                                />
                                <div className="flex flex-col gap-1.5 border-y border-t2-line py-2.5">
                                    <TagPicker tags={themes} value={pickerValue} onChange={updateGroupIds} onCreate={createTag} variant="box" />
                                    {showNoTagConfirm && pickerValue.length === 0 && (
                                        <NoTagConfirm onConfirm={() => onNoTagConfirm?.()} onChoose={() => onNoTagChoose?.()} />
                                    )}
                                </div>
                                <SeriesRows
                                    freq={freq}
                                    interval={interval}
                                    endIso={recurrenceEnd}
                                    onFreq={(next) => { updateRecurrence(next, interval); if (next === "none" && side === "until") done(); }}
                                    onInterval={(next) => updateRecurrence(freq, next)}
                                    onEnd={setRecurrenceEnd}
                                    onOpenCalendar={() => setSide("until")}
                                />
                            </div>

                            <EventMentionField
                                key={event.id}
                                eventId={event.id}
                                value={description}
                                onChange={setDescription}
                                onBlur={() => handleSave()}
                                isPrivate={!!event.private}
                                placeholder="Notiz schreiben …"
                                rows={2}
                                toastZIndex={1100}
                                className="w-full shrink-0 resize-none rounded-[16px] bg-t2-sub px-3.5 py-2.5 text-[12.5px] leading-relaxed text-t2-ink outline-none placeholder:text-t2-ink-3 focus:ring-1 focus:ring-t2-accent"
                            />
                        </div>
                        {side && (
                            <SideCard main={mainCard} panel={side} wide={side !== "actions"}>
                                {sidePanel}
                            </SideCard>
                        )}
                    </>
                )}
            </Popover>
        </>
    );
}
