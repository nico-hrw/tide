'use client';

import React, { useMemo, useRef, useState } from 'react';
import { Sheet } from '@/components/UI/overlay';
import { Check, MoreHorizontal, X } from 'lucide-react';
import { format } from 'date-fns';
import { de } from 'date-fns/locale';
import { DT } from '@/lib/designTokens';
import { CALENDAR_CATEGORIES, resolveCategory } from '@/lib/calendarColors';
import { paletteFor } from './eventPalette';
import { RichDescriptionField } from '@/components/Editor/RichDescriptionField';
import { isRichDocEmpty, parseRichDoc, type RichDoc } from '@/lib/richDescription';
import { EventPrivateToggle } from '@/components/Calendar/EventPrivateToggle';
import { AllDaySwitch, SeriesRows, WorkspaceRow, seriesEndIso } from '@/components/Calendar/EventPopoverParts';
import { ColorDrop } from '@/components/Calendar/eventForm/ColorDrop';
import { DayBar, dayBarEvents } from '@/components/Calendar/eventForm/DayBar';
import { DatePanel } from '@/components/Calendar/eventForm/DatePanel';
import { TimePanel } from '@/components/Calendar/eventForm/TimePanel';
import { EventActions } from '@/components/Calendar/eventForm/EventActions';
import { formatTimeInput, moveToDay, withEndTime, withStartTime } from '@/components/Calendar/eventForm/dateInput';
import { TagPicker } from '@/components/Tags/TagPicker';
import { useTagCreate } from '@/components/Tags/useTagCreate';
import { createMentionSession, discardMentionSession } from '@/lib/eventMentionShare';
import { useDataStore } from '@/store/useDataStore';

type Freq = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';
type Panel = 'actions' | 'date' | 'time' | 'until';

export interface MobileEventPatch {
  is_important?: boolean;
  is_task?: boolean;
  is_completed?: boolean;
}

export interface MobileEditEventSheetProps {
  event: {
    id: string;
    title?: string;
    start: Date | string;
    end?: Date | string;
    allDay?: boolean;
    safe?: string;
    color?: string;
    description?: string;
    description_doc?: unknown;
    parent_id?: string | null;
    groupIds?: string[];
    recurrence?: Freq;
    recurrence_rule?: string;
    recurrence_end?: string;
    is_task?: boolean;
    is_important?: boolean;
    linkedTaskId?: string;
    is_completed?: boolean;
    private?: boolean;
    is_cancelled?: boolean;
  };
  /** Cancels this entry (or, on a repeating one, this day), or takes the cancellation back. */
  onToggleCancel?: (id: string, cancelled: boolean) => void;
  onSave: (
    id: string,
    start: Date,
    end: Date,
    meta: {
      title: string;
      color: string;
      allDay?: boolean;
      safe?: string;
      description?: string;
      description_doc?: unknown;
      parent_id?: string | null;
      groupIds?: string[];
      recurrence?: Freq;
      recurrence_rule?: string;
      recurrence_end?: string;
    }
  ) => void;
  onDismiss: () => void;
  onDelete?: (id: string) => void;
  /** Favorite and todo save at once, independent of Fertig. */
  onPatch?: (id: string, patch: MobileEventPatch) => void;
  /** Opens the share dialog; the sheet saves and closes first. */
  onShare?: (e: React.MouseEvent, id: string) => void;
  /** Strict save of `private` (rejects on failure); the lock saves at once, independent of Fertig/Cancel. */
  onSetPrivate?: (id: string, value: boolean) => Promise<void>;
  themes?: Array<{ id: string; title: string; color?: string; effect?: string }>;
}

/** Liest Frequenz und Intervall aus Feld oder RRULE, z. B. „FREQ=WEEKLY;INTERVAL=3“. */
function parseRecurrence(event: MobileEditEventSheetProps['event']): { freq: Freq; interval: number } {
  const rule = event.recurrence_rule || '';
  const freqMatch = rule.match(/FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)/i);
  const intMatch = rule.match(/INTERVAL=(\d+)/i);
  const interval = intMatch ? Math.max(1, parseInt(intMatch[1], 10)) : 1;
  if (event.recurrence && event.recurrence !== 'none') return { freq: event.recurrence, interval };
  if (freqMatch) return { freq: freqMatch[1].toLowerCase() as Freq, interval };
  return { freq: 'none', interval: 1 };
}

function initialTimes(event: MobileEditEventSheetProps['event']): { start: Date; end: Date } {
  const parsed = new Date(event.start);
  const start = isNaN(parsed.getTime()) ? new Date() : parsed;
  const end = event.end ? new Date(event.end) : new Date(NaN);
  return { start, end: isNaN(end.getTime()) ? new Date(start.getTime() + 3_600_000) : end };
}

/**
 * Termin bearbeiten am Handy: dieselben Bausteine wie das Desktop-Popup. Was dort daneben steht
 * (Optionen, Datum, Uhrzeit), liegt hier als Popup über dem Blatt.
 */
export const MobileEditEventSheet = ({
  event,
  onSave,
  onDismiss,
  onDelete,
  onPatch,
  onShare,
  onSetPrivate,
  onToggleCancel,
  themes = [],
}: MobileEditEventSheetProps) => {
  const isDraft = event.id === '';
  const createTag = useTagCreate();
  const allEvents = useDataStore((s) => s.events);
  const activeSafes = useDataStore((s) => s.activeSafes);

  // The colour can be changed for every entry (stored as the category hex, like the create modal stores a hex).
  const [color, setColor] = useState(event.color);
  const pal = paletteFor(color);
  const [cancelled, setCancelled] = useState(!!event.is_cancelled);
  const [important, setImportant] = useState(!!event.is_important);
  const [isTask, setIsTask] = useState(!!event.is_task);
  const [completed, setCompleted] = useState(!!event.is_completed);
  const rec = parseRecurrence(event);
  // A draft is created on save; the sheet stays mounted during its exit animation, so it submits only once.
  const submittedRef = useRef(false);
  // Mentions share at the pick; closing without saving revokes those shares again.
  const mentionSession = useRef(createMentionSession()).current;
  const cancel = () => {
    if (!isDraft) void discardMentionSession(mentionSession, event.id, event.description || '');
    onDismiss();
  };

  const [isPrivate, setIsPrivate] = useState(!!event.private);
  const [title, setTitle] = useState(event.title || '');
  const [times, setTimes] = useState(() => initialTimes(event));
  const [allDay, setAllDay] = useState(!!event.allDay);
  const [safe, setSafe] = useState(event.safe || 'main');
  const [description, setDescription] = useState(event.description || '');
  const [richDoc, setRichDoc] = useState<RichDoc | null>(() => parseRichDoc(event.description_doc));
  const [groupIds, setGroupIds] = useState<string[]>(
    () => (event.groupIds?.length ? event.groupIds : event.parent_id ? [event.parent_id] : []),
  );
  const [freq, setFreq] = useState<Freq>(rec.freq);
  const [every, setEvery] = useState<number>(rec.interval);
  const [until, setUntil] = useState(event.recurrence_end || '');
  const [panel, setPanel] = useState<Panel | null>(null);

  const others = useMemo(
    () => dayBarEvents(allEvents ?? [], event.id, times.start, activeSafes ?? []),
    [allEvents, event.id, times.start, activeSafes],
  );

  /** Saves and closes; false when there is nothing to save (unnamed entry). */
  const save = (): boolean => {
    const cleanTitle = title.trim();
    // A draft (empty id) may stay unnamed; the save path names it.
    if (!cleanTitle && !isDraft) return false;
    if (isDraft && submittedRef.current) return false;

    const start = new Date(times.start);
    const end = new Date(times.end);
    if (allDay) {
      start.setHours(0, 0, 0, 0);
      end.setTime(start.getTime());
      end.setHours(23, 59, 0, 0);
    } else if (end <= start) {
      end.setTime(start.getTime() + 3_600_000);
    }
    if (isDraft) submittedRef.current = true;

    onSave(event.id, start, end, {
      title: cleanTitle,
      color: color || pal.bg,
      ...(allDay !== !!event.allDay ? { allDay } : {}),
      ...(safe !== (event.safe || 'main') ? { safe } : {}),
      // Empty strings clear the stored value (undefined would keep the old one).
      description: description.trim(),
      description_doc: richDoc && !isRichDocEmpty(richDoc) ? richDoc : null,
      parent_id: groupIds[0] ?? null,
      groupIds,
      recurrence: freq,
      recurrence_rule: freq !== 'none' ? `FREQ=${freq.toUpperCase()}${every > 1 ? `;INTERVAL=${every}` : ''}` : 'none',
      recurrence_end: freq !== 'none' ? until : '',
    });
    onDismiss();
    return true;
  };

  const colors = CALENDAR_CATEGORIES.map((c) => ({ key: c.key, name: c.name, bg: paletteFor(c.key).bg }));
  const done = () => setPanel(null);
  const patch = (next: MobileEventPatch) => onPatch?.(event.id, next);

  const panelContent = panel === 'date' ? (
    <DatePanel key="date" label="Datum" value={times.start} fallback={times.start} accent={pal}
      onPick={(day) => setTimes(moveToDay(times.start, times.end, day))} onDone={done} />
  ) : panel === 'until' ? (
    <DatePanel key="until" label="Serie endet am" value={until ? new Date(until) : null} fallback={times.start} accent={pal}
      onPick={(day) => setUntil(seriesEndIso(day))} onClear={() => { setUntil(''); done(); }} onDone={done} />
  ) : panel === 'time' ? (
    <TimePanel start={times.start} end={times.end} accent={pal} onDone={done}
      onStart={(m) => setTimes(withStartTime(times.start, times.end, m))}
      onEnd={(m) => setTimes(withEndTime(times.start, times.end, m))} />
  ) : panel === 'actions' ? (
    <EventActions
      favorite={onPatch ? { on: important, toggle: () => { setImportant(!important); patch({ is_important: !important }); } } : undefined}
      todo={onPatch && !event.linkedTaskId ? {
        on: isTask,
        toggle: () => {
          setIsTask(!isTask);
          if (isTask) setCompleted(false);
          patch(isTask ? { is_task: false, is_completed: false } : { is_task: true });
        },
      } : undefined}
      cancel={onToggleCancel ? {
        on: cancelled,
        occurrence: event.id.includes('_'),
        toggle: () => { setCancelled(!cancelled); onToggleCancel(event.id, !cancelled); },
      } : undefined}
      onShare={onShare ? (e) => { if (save()) onShare(e, event.id); } : undefined}
      onDelete={onDelete ? () => { onDelete(event.id); onDismiss(); } : undefined}
    >
      {onSetPrivate && (
        <EventPrivateToggle
          eventId={event.id}
          isPrivate={isPrivate}
          onChange={async (next) => { await onSetPrivate(event.id, next); setIsPrivate(next); }}
        />
      )}
    </EventActions>
  ) : null;

  return (
    <Sheet
      open
      onClose={cancel}
      ariaLabel="Termin"
      maxHeight="92vh"
      scrollBody={false}
      style={{ background: 'var(--t2-bg)', paddingBottom: 'max(20px, calc(env(safe-area-inset-bottom) + 12px))' }}
    >
        <div className="flex items-center justify-between px-5 pb-2 shrink-0">
          <button type="button" onClick={cancel} aria-label="Schließen" className="grid h-9 w-9 place-items-center rounded-full text-t2-ink-2">
            <X size={18} />
          </button>
          <span className="text-[15px] font-bold text-t2-ink">Termin</span>
          <button type="submit" form="edit-event-form" className="px-1 py-1.5 text-[15px] font-bold text-t2-ink">Fertig</button>
        </div>

        <form id="edit-event-form" onSubmit={(e) => { e.preventDefault(); save(); }} className="flex-1 min-h-0 overflow-y-auto px-5 pb-4 flex flex-col gap-4">
          <div className="shrink-0">
            <div className="rounded-[22px] pb-[22px] pl-[22px] pr-3.5 pt-3.5 transition-colors duration-[350ms]" style={{ background: pal.bg, color: pal.ink }}>
              <div className="flex items-center">
                <button type="button" aria-label="Datum ändern" onClick={() => setPanel('date')} className="mr-auto h-9 text-xs font-extrabold uppercase tracking-[0.08em]">
                  {format(times.start, 'EEEEEE · d. MMMM', { locale: de })}
                </button>
                {!isDraft && (
                  <button type="button" aria-label="Optionen" onClick={() => setPanel('actions')} className="grid h-9 w-9 place-items-center rounded-full">
                    <MoreHorizontal size={18} />
                  </button>
                )}
              </div>
              <div className="mt-2 flex items-center gap-2.5">
                {isTask && !event.linkedTaskId && onPatch && (
                  <button type="button" role="checkbox" aria-checked={completed} aria-label="Erledigt"
                    onClick={() => { setCompleted(!completed); patch({ is_completed: !completed }); }}
                    className="grid h-6 w-6 shrink-0 place-items-center rounded-[7px] border-2 border-current">
                    {completed && <Check size={15} strokeWidth={3} />}
                  </button>
                )}
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  aria-label="Titel"
                  placeholder="Titel"
                  enterKeyHint="done"
                  className={`block w-full min-w-0 bg-transparent text-[23px] font-extrabold leading-tight outline-none placeholder:opacity-60 ${cancelled || completed ? 'line-through' : ''}`}
                  style={{ color: pal.ink }}
                />
              </div>
            </div>
            <ColorDrop
              colors={colors}
              selectedKey={resolveCategory(color).key}
              onSelect={(key) => setColor(CALENDAR_CATEGORIES.find((c) => c.key === key)?.hex)}
              surface="var(--t2-bg)"
            />
          </div>

          <div className="flex flex-col gap-2.5">
            <AllDaySwitch
              allDay={allDay}
              timeLabel={allDay ? 'Uhrzeit' : `${formatTimeInput(times.start)} – ${formatTimeInput(times.end)}`}
              onAllDay={() => setAllDay(true)}
              onTime={() => { setAllDay(false); setPanel('time'); }}
            />
            <DayBar start={times.start} end={times.end} allDay={allDay} color={pal.bg} others={others} />
          </div>

          <div className="shrink-0 rounded-[20px] border border-t2-line px-3.5">
            {!isDraft && (
              <div className="border-b border-t2-line">
                <WorkspaceRow safe={safe} onChange={setSafe} />
              </div>
            )}
            <div className="border-b border-t2-line py-2.5">
              <TagPicker tags={themes} value={groupIds.filter((id) => themes.some((t) => t.id === id))} onChange={setGroupIds} onCreate={createTag} variant="box" />
            </div>
            <SeriesRows
              freq={freq}
              interval={every}
              endIso={until}
              onFreq={(next) => setFreq(next as Freq)}
              onInterval={setEvery}
              onEnd={setUntil}
              onOpenCalendar={() => setPanel('until')}
            />
          </div>

          <div className="shrink-0">
            <RichDescriptionField
              key={event.id}
              initial={parseRichDoc(event.description_doc)}
              fallbackText={event.description ?? ''}
              placeholder="Notiz"
              ariaLabel="Notiz"
              editable
              onCommit={() => undefined}
              onChange={(doc, plain) => { setRichDoc(doc); setDescription(plain); }}
              mentions={{ eventId: isDraft ? '' : event.id, isPrivate, session: mentionSession, toastZIndex: 200 }}
            />
          </div>
        </form>

        {panelContent && (
          <div
            data-testid="event-panel-backdrop"
            className="absolute inset-0 z-20 flex items-center justify-center p-4 animate-in fade-in duration-200"
            style={{ background: DT.overlay.backdrop }}
            onClick={(e) => { if (e.target === e.currentTarget) done(); }}
          >
            <div
              className={`max-h-full overflow-y-auto rounded-3xl bg-t2-surface animate-in zoom-in-95 duration-200 ${panel === 'actions' ? 'w-[260px] p-2.5' : 'w-[300px] p-4'}`}
              style={{ boxShadow: DT.overlay.shadow }}
            >
              {panelContent}
            </div>
          </div>
        )}
    </Sheet>
  );
};

export default MobileEditEventSheet;
