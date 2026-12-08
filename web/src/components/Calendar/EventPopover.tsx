"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { format } from "date-fns";
import { X } from "lucide-react";
import { getEventGroupIds } from "../../lib/calendarUtils";
import { isFromOtherWorkspace } from "@/lib/todoSafes";
import { useHiddenExternal } from "@/lib/hiddenExternal";
import { useDataStore } from "@/store/useDataStore";
import { TagPicker } from "@/components/Tags/TagPicker";
import { NoTagConfirm } from "@/components/Tags/NoTagConfirm";
import { useTagCreate } from "@/components/Tags/useTagCreate";
import { isInsideTagPickerPanel } from "@/components/Tags/tagPickerPanelMarker";
import { Popover } from "@/components/UI/overlay/Popover";
import { ButtonPrimary } from "@/components/UI/overlay/ButtonDanger";
import { CALENDAR_CATEGORIES, categoryVar, resolveCategory } from "@/lib/calendarColors";
import { EventPrivateToggle } from "./EventPrivateToggle";
import { EventMentionField } from "./EventMentionField";
import { AllDaySwitch, EventMenu, FIELD_CLASS, FIELD_STYLE, PopupRow, RecurrenceBlock, TimeBand, WorkspaceSelect, formatDuration } from "./EventPopoverParts";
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
    const { hiddenIds: hiddenEventIds, hide: hideExternalEvent, unhide: unhideExternalEvent } = useHiddenExternal('event');
    const baseEventId = event.id.includes('_') ? event.id.split('_')[0] : event.id;
    const isExternalEvent = isFromOtherWorkspace(event, activeSafes ?? []);
    const isHiddenExternal = hiddenEventIds.has(baseEventId);
    // Other timed events of the same day, shown as black blobs on the time band
    const dayKey = format(new Date(event.start), 'yyyy-MM-dd');
    const dayOthers = (allEvents ?? [])
        .filter((o) => o.id !== event.id && o.id !== baseEventId && !o.allDay && format(new Date(o.start), 'yyyy-MM-dd') === dayKey)
        .map((o) => ({ start: o.start, end: o.end }));

    const [title, setTitle] = useState(event.title || '');
    const [description, setDescription] = useState(event.description || '');
    const [isImportant, setIsImportant] = useState(!!(event as any).is_important);
    const [isTask, setIsTask] = useState(!!event.is_task);
    const [isCompleted, setIsCompleted] = useState(!!event.is_completed);
    const [color, setColor] = useState(event.color || CALENDAR_CATEGORIES[0].key);
    const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>(getEventGroupIds(event));
    const [workspace, setWorkspace] = useState({ safe: event.safe || 'main', linkedSafes: event.linkedSafes ?? [] });
    const [isExpanded, setIsExpanded] = useState(false);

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
        setIsImportant(!!(event as any).is_important);
        setIsTask(!!event.is_task);
        setIsCompleted(!!event.is_completed);
        setColor(event.color || CALENDAR_CATEGORIES[0].key);
        setIsCancelled(isThisOccCancelledOrig);
        setSelectedGroupIds(getEventGroupIds(event));
        const parts = getRRuleParts(event);
        setFreq(parts.freq);
        setIntervalVal(parts.interval);
        setRecurrenceEnd(event.recurrence_end || '');
        setIsExpanded(false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [event.id, event.start]);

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
        if (isImportant !== !!(event as any).is_important && (updates as any).is_important === undefined) (updates as any).is_important = isImportant;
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
    // Ganztägig: the day from 00:00 to 23:59; back to timed: 09:00 for an hour (occurrences keep their times).
    const setAllDay = (next: boolean) => {
        if (isOccurrence || !!event.allDay === next) return;
        const s0 = new Date(event.start);
        const start = new Date(s0);
        const end = new Date(s0);
        if (next) {
            start.setHours(0, 0, 0, 0);
            end.setHours(23, 59, 0, 0);
        } else {
            start.setHours(9, 0, 0, 0);
            end.setTime(start.getTime() + 60 * 60000);
        }
        onEventSave(event.id, { allDay: next, start: start.toISOString(), end: end.toISOString() } as Partial<EventPopoverEvent>);
    };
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
    const accent = categoryVar(resolveCategory(color).key);

    return (
        <>
            <div
                ref={setAnchor}
                aria-hidden="true"
                className="fixed pointer-events-none"
                style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }}
            />
            <Popover open anchor={anchor} placement="right" onClose={handlePopoverClose} autoClose={!showNoTagConfirm}>
                <div
                    id="active-event-popover"
                    className="w-[344px] max-w-[calc(100vw-24px)] p-4 flex flex-col gap-3.5"
                    style={{ '--ev': accent } as React.CSSProperties}
                >
                    {/* Coloured header (like the mobile sheet): date, menu and close, title, time line */}
                    <div className="rounded-[18px] px-4 pt-3 pb-3.5 flex flex-col gap-1" style={{ background: resolveCategory(color).bg, color: resolveCategory(color).ink }}>
                        <div className="flex items-center gap-2">
                            <span className="flex-1 min-w-0 truncate text-[11px] font-bold uppercase tracking-[0.08em] opacity-75">
                                {format(new Date(event.start), "EEEE · d. MMMM")}
                            </span>
                            <div className="flex items-center shrink-0 -mr-1.5">
                                <EventMenu
                                    isImportant={isImportant}
                                    isCancelled={isCancelled}
                                    isOccurrence={isOccurrence}
                                    onToggleImportant={() => setIsImportant(!isImportant)}
                                    onToggleCancel={handleToggleCancel}
                                    onShare={onEventShare ? (e) => onEventShare(e, event.id) : undefined}
                                    onDelete={onEventDelete ? () => onEventDelete(event.id) : undefined}
                                    external={isExternalEvent ? {
                                        hidden: isHiddenExternal,
                                        onToggle: () => {
                                            if (isHiddenExternal) unhideExternalEvent(baseEventId);
                                            else { hideExternalEvent(baseEventId); onClose(); }
                                        },
                                    } : undefined}
                                />
                                <button
                                    type="button"
                                    aria-label="Schließen"
                                    title="Schließen"
                                    onClick={handleClose}
                                    className="w-8 h-8 grid place-items-center rounded-full opacity-75 hover:opacity-100 hover:bg-black/10 transition-all cursor-pointer"
                                >
                                    <X size={15} />
                                </button>
                            </div>
                        </div>
                        {/* Wraps instead of scrolling, so the whole title is readable here (cards show one line only). */}
                        <textarea
                            autoFocus
                            rows={1}
                            value={title}
                            onChange={(e) => setTitle(e.target.value.replace(/\n/g, ' '))}
                            onBlur={() => handleSave()}
                            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
                            className={`w-full min-w-0 max-h-24 resize-none [field-sizing:content] break-words text-[20px] leading-snug font-bold tracking-[-0.01em] bg-transparent border-none focus:ring-0 p-0 outline-none placeholder:opacity-60 ${isCancelled ? 'line-through' : ''}`}
                            style={{ color: resolveCategory(color).ink }}
                            placeholder="Was passiert?"
                        />
                        <div className="text-[13px] opacity-85">
                            {event.allDay ? 'Ganztägig' : `${format(new Date(event.start), 'HH:mm')} – ${format(new Date(event.end), 'HH:mm')} · ${formatDuration(Math.max(0, Math.round((new Date(event.end).getTime() - new Date(event.start).getTime()) / 60000)))}`}
                        </div>
                    </div>

                    {/* Inline rows: colour, all-day/time, workspace; the day bar sits under the time row */}
                    <div className="flex flex-col">
                        <PopupRow label="Farbe">
                            <div role="radiogroup" aria-label="Farbe" className="flex items-center gap-1.5">
                                {CALENDAR_CATEGORIES.map((cat) => {
                                    const selected = resolveCategory(color).key === cat.key;
                                    return (
                                        <button
                                            key={cat.key}
                                            type="button"
                                            role="radio"
                                            aria-checked={selected}
                                            aria-label={cat.name}
                                            title={cat.name}
                                            onClick={() => setColor(cat.key)}
                                            className={`h-5 w-5 rounded-full shrink-0 transition-transform hover:scale-110 ${selected ? 'ring-2 ring-t2-ink ring-offset-2 ring-offset-t2-surface' : ''}`}
                                            style={{ background: cat.bg }}
                                        />
                                    );
                                })}
                            </div>
                        </PopupRow>
                        {/* TEMP: Remove legacy shading effect. Next dev can remove this once old data is migrated. */}
                        {event.shading !== undefined && event.shading > 0 && (
                            <button
                                onClick={() => onEventSave(event.id, { shading: 0 })}
                                className="self-end text-[11px] text-t2-now px-2 py-1 rounded-lg font-bold uppercase tracking-wider"
                                title="Graustufe entfernen (Legacy)"
                            >
                                Graustufe entfernen
                            </button>
                        )}
                        <PopupRow label="Zeit">
                            <AllDaySwitch
                                allDay={!!event.allDay}
                                disabled={isOccurrence}
                                timeLabel={event.allDay ? 'Uhrzeit' : `${format(new Date(event.start), 'HH:mm')} – ${format(new Date(event.end), 'HH:mm')}`}
                                onChange={(next) => setAllDay(next)}
                            />
                        </PopupRow>
                        <div className="py-1">
                            <TimeBand start={event.start} end={event.end} allDay={event.allDay} cancelled={isCancelled}
                                color={resolveCategory(color).bg} ink={resolveCategory(color).ink} others={dayOthers} showDate={false} />
                        </div>
                        <PopupRow label="Workspace">
                            <div className="w-[176px]">
                                <WorkspaceSelect
                                    safe={workspace.safe}
                                    onChange={(safe) => { const next = { safe, linkedSafes: workspace.linkedSafes }; setWorkspace(next); handleSave(next); }}
                                />
                            </div>
                        </PopupRow>
                    </div>

                    <div className="flex flex-col gap-1.5">
                        <TagPicker tags={themes} value={pickerValue} onChange={updateGroupIds} onCreate={createTag} variant="box" />
                        {showNoTagConfirm && pickerValue.length === 0 && (
                            <NoTagConfirm onConfirm={() => onNoTagConfirm?.()} onChoose={() => onNoTagChoose?.()} />
                        )}
                    </div>

                    <RecurrenceBlock
                        freq={freq}
                        interval={interval}
                        recurrenceEnd={recurrenceEnd}
                        onChange={updateRecurrence}
                        onEndChange={setRecurrenceEnd}
                        onEndCommit={() => handleSave()}
                    />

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
                        className={`${FIELD_CLASS} w-full p-3 text-xs leading-relaxed text-t2-ink-2 focus:ring-1 focus:ring-t2-accent outline-none resize-none placeholder:text-t2-ink-3`}
                        style={FIELD_STYLE}
                    />

                    {isExpanded && (
                        <div className="flex flex-col gap-3 animate-in slide-in-from-top-2 duration-150">
                            <ToggleRow label="Als Aufgabe" on={isTask} onToggle={() => handleTaskToggle(!isTask)} />
                            {isTask && <ToggleRow label="Abgeschlossen" on={isCompleted} onToggle={() => setIsCompleted(!isCompleted)} />}
                            <EventPrivateToggle eventId={event.id} isPrivate={!!event.private} onChange={(next) => onEventSave(event.id, { private: next }, { strict: true })} />
                        </div>
                    )}

                    {/* Footer: 14 px below the note (the column gap), Mehr left, Speichern right */}
                    <div className="flex items-center justify-between">
                        <button
                            type="button"
                            aria-expanded={isExpanded}
                            onClick={() => setIsExpanded(!isExpanded)}
                            className="text-[13px] font-medium text-t2-ink-3 hover:text-t2-ink-2 transition-colors cursor-pointer"
                        >
                            Mehr
                        </button>
                        <ButtonPrimary onClick={handleClose}>Speichern</ButtonPrimary>
                    </div>
                </div>
            </Popover>
        </>
    );
}

function ToggleRow({ label, on, onToggle }: { label: string; on: boolean; onToggle: () => void }) {
    return (
        <button type="button" role="switch" aria-checked={on} onClick={onToggle} className="flex items-center justify-between text-left cursor-pointer">
            <span className="text-xs font-bold text-t2-ink">{label}</span>
            <span className={`relative w-8 h-5 rounded-full transition-all duration-300 ${on ? 'bg-t2-accent' : 'bg-t2-stage'}`}>
                <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-t2-surface shadow-sm transition-transform duration-300 ${on ? 'translate-x-3' : 'translate-x-0'}`} />
            </span>
        </button>
    );
}
