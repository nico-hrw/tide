'use client';

import React, { useMemo, useState } from 'react';
import { Calendar, Check, Clock, Flag, ListTree, Plus, X } from 'lucide-react';
import { format } from 'date-fns';
import { de } from 'date-fns/locale';
import { Sheet, LoadingIndicator } from '@/components/UI/overlay';
import { DT } from '@/lib/designTokens';
import { CALENDAR_CATEGORIES, resolveCategory } from '@/lib/calendarColors';
import { pruneTagFilter } from '@/lib/tagFilter';
import { defaultTagIds, needsNoTagConfirm } from '@/lib/tagPrompt';
import { createTargetSafe } from '@/lib/todoSafes';
import type { Tag } from '@/lib/tags';
import { paletteFor } from './eventPalette';
import { ColorDrop } from '@/components/Calendar/eventForm/ColorDrop';
import { DatePanel } from '@/components/Calendar/eventForm/DatePanel';
import { AllDaySwitch, SeriesRows, WorkspaceRow, seriesEndIso } from '@/components/Calendar/EventPopoverParts';
import { TagPicker } from '@/components/Tags/TagPicker';
import { useTagCreate } from '@/components/Tags/useTagCreate';
import NoTagConfirm from '@/components/Tags/NoTagConfirm';
import { buildRecurrenceRule, type Priority, type RecurrenceType } from '@/components/Todo/types';
import { useDataStore } from '@/store/useDataStore';

type Panel = 'date' | 'until';
type PriorityChoice = 'none' | Priority;

const DEFAULT_TODO_COLOR = '#10b981';

const PRIORITY_OPTIONS: ReadonlyArray<{ id: PriorityChoice; label: string }> = [
  { id: 'none', label: 'Keine' },
  { id: 'low', label: 'Niedrig' },
  { id: 'medium', label: 'Mittel' },
  { id: 'high', label: 'Hoch' },
];

export interface TodoCreatePayload {
  title: string;
  description?: string;
  priority?: Priority;
  dueDate?: string;
  scheduledDate?: string;
  color?: string;
  safe?: string;
  tags?: string[];
  recurrence?: RecurrenceType;
  recurrence_rule?: string;
  recurrence_end?: string;
  showInCalendar?: boolean;
  parentId?: string;
  subtasks?: string[];
}

export interface MobileTodoCreateSheetProps {
  initialDate?: Date;
  themes?: Tag[];
  onSave: (task: TodoCreatePayload) => Promise<void> | void;
  onDismiss: () => void;
}

function parseLocalDate(dateStr: string): Date | null {
  if (!dateStr) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return null;
  const parsed = new Date(y, m - 1, d);
  return isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Neues To-Do am Handy: dieselben Bausteine wie MobileEditEventSheet, angepasst für Aufgaben.
 */
export const MobileTodoCreateSheet: React.FC<MobileTodoCreateSheetProps> = ({
  initialDate,
  themes = [],
  onSave,
  onDismiss,
}) => {
  const createTag = useTagCreate();
  const activeSafes = useDataStore((s) => s.activeSafes);
  const defaultSafe = useDataStore((s) => s.defaultSafe);
  const todoTagFilter = useDataStore((s) => s.todoTagFilter);
  const calendarColorPalette = useDataStore((s) => s.calendarColorPalette);

  const fallbackDate = useMemo(
    () => (initialDate ? new Date(initialDate) : new Date()),
    [initialDate],
  );
  const knownTagIds = useMemo(() => new Set(themes.map((t) => t.id)), [themes]);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState(DEFAULT_TODO_COLOR);
  const [dueDateStr, setDueDateStr] = useState(() => format(fallbackDate, 'yyyy-MM-dd'));
  const [hasTime, setHasTime] = useState(false);
  const [dueTimeStr, setDueTimeStr] = useState('');
  const [priority, setPriority] = useState<PriorityChoice>('medium');
  const [showInCalendar, setShowInCalendar] = useState(true);
  const [safe, setSafe] = useState(() => createTargetSafe(defaultSafe, activeSafes));
  const [tagIds, setTagIds] = useState<string[]>(() =>
    defaultTagIds(pruneTagFilter(todoTagFilter, new Set(themes.map((t) => t.id)))),
  );
  const [noTagPrompt, setNoTagPrompt] = useState(false);
  const [noTagConfirmed, setNoTagConfirmed] = useState(false);
  const [freq, setFreq] = useState<RecurrenceType>('none');
  const [interval, setInterval] = useState(1);
  const [endIso, setEndIso] = useState('');
  const [panel, setPanel] = useState<Panel | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [parentId, setParentId] = useState<string>('');
  const [subtasks, setSubtasks] = useState<string[]>([]);
  const [subtaskDraft, setSubtaskDraft] = useState('');
  const tasks = useDataStore((s) => s.tasks);
  const parentCandidates = useMemo(
    () => tasks.filter((t) => !t.parentId && !t.isCompleted && !t.isArchived),
    [tasks]
  );

  const addSubtaskDraft = () => {
    const clean = subtaskDraft.trim();
    if (!clean) return;
    setSubtasks((prev) => [...prev, clean]);
    setSubtaskDraft('');
  };

  const pal = paletteFor(color, calendarColorPalette);
  const colors = CALENDAR_CATEGORIES.map((c) => ({
    key: c.key,
    name: c.name,
    bg: paletteFor(c.key, calendarColorPalette).bg,
  }));
  const dueDateObj = useMemo(() => parseLocalDate(dueDateStr), [dueDateStr]);
  const done = () => setPanel(null);

  const handleTagsChange = (ids: string[]) => {
    setTagIds(ids);
    if (ids.length > 0) setNoTagPrompt(false);
  };

  const save = async (skipNoTagPrompt = false) => {
    const cleanTitle = title.trim();
    if (!cleanTitle || isSubmitting) return;
    if (!skipNoTagPrompt && needsNoTagConfirm(tagIds, noTagConfirmed)) {
      setNoTagPrompt(true);
      return;
    }

    const finalDueDate = dueDateStr
      ? hasTime && dueTimeStr
        ? `${dueDateStr}T${dueTimeStr}:00`
        : dueDateStr
      : undefined;

    const recurrenceRule =
      freq === 'none'
        ? undefined
        : interval > 1
        ? `FREQ=${freq.toUpperCase()};INTERVAL=${interval}`
        : buildRecurrenceRule(freq);

    const cleanDescription = description.trim();

    try {
      setIsSubmitting(true);
      await onSave({
        title: cleanTitle,
        ...(cleanDescription ? { description: cleanDescription } : {}),
        ...(priority !== 'none' ? { priority } : {}),
        dueDate: finalDueDate,
        scheduledDate: finalDueDate,
        color,
        safe,
        ...(tagIds.length > 0 ? { tags: tagIds } : {}),
        ...(freq !== 'none'
          ? {
              recurrence: freq,
              recurrence_rule: recurrenceRule,
              ...(endIso ? { recurrence_end: endIso } : {}),
            }
          : {}),
        showInCalendar,
        ...(parentId ? { parentId } : subtasks.length > 0 ? { subtasks } : {}),
      });
      onDismiss();
    } catch (err) {
      console.error('[MobileTodoCreateSheet] Error creating todo:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleNoTagConfirm = () => {
    setNoTagConfirmed(true);
    setNoTagPrompt(false);
    void save(true);
  };

  const panelContent =
    panel === 'date' ? (
      <div className="flex flex-col gap-2">
        <DatePanel
          key="date"
          label="Fälligkeitsdatum"
          value={dueDateObj}
          fallback={fallbackDate}
          accent={pal}
          onPick={(day) => setDueDateStr(format(day, 'yyyy-MM-dd'))}
          onDone={done}
        />
        <button
          type="button"
          onClick={() => {
            setDueDateStr('');
            setHasTime(false);
            setDueTimeStr('');
            done();
          }}
          className="h-[34px] rounded-[10px] bg-t2-sub text-xs font-bold text-t2-ink cursor-pointer"
        >
          Ohne Datum
        </button>
      </div>
    ) : panel === 'until' ? (
      <DatePanel
        key="until"
        label="Serie endet am"
        value={endIso ? new Date(endIso) : null}
        fallback={dueDateObj ?? fallbackDate}
        accent={pal}
        onPick={(day) => setEndIso(seriesEndIso(day))}
        onClear={() => {
          setEndIso('');
          done();
        }}
        onDone={done}
      />
    ) : null;

  return (
    <Sheet
      open
      onClose={onDismiss}
      ariaLabel="Neues To-Do"
      maxHeight="92vh"
      scrollBody={false}
      style={{
        background: 'var(--t2-bg)',
        paddingBottom: 'max(20px, calc(env(safe-area-inset-bottom) + 12px))',
      }}
    >
      <div className="flex items-center justify-between px-5 pb-2 shrink-0">
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Schließen"
          className="grid h-9 w-9 place-items-center rounded-full text-t2-ink-2 cursor-pointer"
        >
          <X size={18} />
        </button>
        <span className="text-[15px] font-bold text-t2-ink">Neues To-Do</span>
        <button
          type="submit"
          form="create-todo-form"
          disabled={!title.trim() || isSubmitting}
          aria-label="Speichern"
          className="grid h-9 w-9 place-items-center rounded-full text-t2-ink disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
        >
          {isSubmitting ? <LoadingIndicator size="xs" /> : <Check size={18} strokeWidth={2.5} />}
        </button>
      </div>

      <form
        id="create-todo-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="flex-1 min-h-0 overflow-y-auto px-5 pb-4 flex flex-col gap-4"
      >
        <div className="shrink-0">
          <div
            className="rounded-[22px] pb-[22px] pl-[22px] pr-3.5 pt-3.5 transition-colors duration-[350ms]"
            style={{ background: pal.bg, color: pal.ink }}
          >
            <div className="flex items-center">
              <button
                type="button"
                aria-label="Datum ändern"
                onClick={() => setPanel('date')}
                className="mr-auto h-9 text-xs font-extrabold uppercase tracking-[0.08em] cursor-pointer"
              >
                {dueDateObj ? format(dueDateObj, 'EEEEEE · d. MMMM', { locale: de }) : 'Ohne Datum'}
              </button>
            </div>
            <div className="mt-2">
              <div className="shrink-0 rounded-[20px] border border-t2-line px-3.5 py-2.5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-[13px] font-medium text-t2-ink">
              <ListTree size={14} className="text-t2-ink-3" />
              Übergeordnetes To-Do
            </span>
            <select
              aria-label="Übergeordnetes To-Do"
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="max-w-[170px] truncate rounded-lg border border-t2-line bg-transparent px-2 py-1 text-[12px] text-t2-ink outline-none"
            >
              <option value="">Keines (Haupt-To-Do)</option>
              {parentCandidates.map((t) => (
                <option key={t.id} value={t.id}>{t.title}</option>
              ))}
            </select>
          </div>

          {!parentId && (
            <div className="flex flex-col gap-1.5 border-t border-t2-line pt-2.5">
              {subtasks.map((sub, idx) => (
                <div key={`${sub}-${idx}`} className="flex items-center justify-between gap-2 rounded-lg bg-t2-surface px-2.5 py-1.5 text-[13px] text-t2-ink">
                  <span className="truncate">{sub}</span>
                  <button
                    type="button"
                    aria-label="Untertodo entfernen"
                    onClick={() => setSubtasks((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-t2-ink-3 hover:text-t2-ink cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={subtaskDraft}
                  onChange={(e) => setSubtaskDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addSubtaskDraft();
                    }
                  }}
                  placeholder="Untertodo hinzufügen"
                  aria-label="Untertodo hinzufügen"
                  className="flex-1 bg-transparent text-[13px] text-t2-ink placeholder:text-t2-ink-3 outline-none"
                />
                <button
                  type="button"
                  onClick={addSubtaskDraft}
                  disabled={!subtaskDraft.trim()}
                  aria-label="Untertodo zur Liste hinzufügen"
                  className="grid h-7 w-7 place-items-center rounded-full text-t2-ink-2 hover:bg-t2-hover disabled:opacity-30 cursor-pointer"
                >
                  <Plus size={15} />
                </button>
              </div>
            </div>
          )}
        </div>

        <textarea
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void save();
                  }
                }}
                aria-label="Titel"
                placeholder="Was steht an?"
                rows={2}
                enterKeyHint="done"
                className="block w-full min-w-0 resize-none bg-transparent text-[23px] font-extrabold leading-tight outline-none placeholder:opacity-60"
                style={{ color: pal.ink }}
              />
            </div>
          </div>
          <ColorDrop
            colors={colors}
            selectedKey={resolveCategory(color).key}
            onSelect={(key) => {
              const hex = CALENDAR_CATEGORIES.find((c) => c.key === key)?.hex;
              if (hex) setColor(hex);
            }}
            surface="var(--t2-bg)"
          />
        </div>

        <div className="flex flex-col gap-2.5 shrink-0">
          <AllDaySwitch
            allDay={!hasTime}
            timeLabel={hasTime ? dueTimeStr || 'Uhrzeit' : 'Uhrzeit'}
            disabled={!dueDateStr}
            onAllDay={() => {
              setHasTime(false);
              setDueTimeStr('');
            }}
            onTime={() => {
              setHasTime(true);
              if (!dueTimeStr) setDueTimeStr('09:00');
            }}
          />

          {hasTime && dueDateStr && (
            <div className="flex items-center justify-between rounded-[16px] border border-t2-line px-3.5 py-2.5 text-[13px]">
              <span className="flex items-center gap-2 font-bold text-t2-ink">
                <Clock size={15} className="shrink-0 text-t2-ink-3" aria-hidden="true" />
                Uhrzeit
              </span>
              <input
                type="time"
                aria-label="Uhrzeit"
                value={dueTimeStr}
                onChange={(e) => setDueTimeStr(e.target.value)}
                className="bg-transparent text-right text-[14px] font-bold text-t2-ink outline-none cursor-pointer"
              />
            </div>
          )}

          <div className="flex items-center justify-between gap-2 rounded-[16px] border border-t2-line px-3.5 py-2">
            <span className="flex items-center gap-2 text-[13px] font-bold text-t2-ink">
              <Flag size={15} className="shrink-0 text-t2-ink-3" aria-hidden="true" />
              Priorität
            </span>
            <div role="radiogroup" aria-label="Priorität" className="flex items-center gap-1 rounded-full bg-t2-sub p-1">
              {PRIORITY_OPTIONS.map((opt) => {
                const active = priority === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setPriority(opt.id)}
                    className={`rounded-full px-2.5 py-1 text-[12px] font-bold transition-colors cursor-pointer ${
                      active ? 'bg-t2-ink text-t2-bg' : 'text-t2-ink-2'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={showInCalendar}
            onClick={() => setShowInCalendar((v) => !v)}
            className="flex items-center justify-between rounded-[16px] border border-t2-line px-3.5 py-2.5 text-[13px] cursor-pointer"
          >
            <span className="flex items-center gap-2 font-bold text-t2-ink">
              <Calendar size={15} className="shrink-0 text-t2-ink-3" aria-hidden="true" />
              Im Kalender
            </span>
            <span
              className={`relative inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors ${
                showInCalendar ? 'bg-t2-accent' : 'bg-t2-sub border border-t2-line'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full bg-t2-surface shadow-xs transition-transform ${
                  showInCalendar ? 'translate-x-5' : 'translate-x-1'
                }`}
              />
            </span>
          </button>
        </div>

        <div className="shrink-0 rounded-[20px] border border-t2-line px-3.5">
          <div className="border-b border-t2-line">
            <WorkspaceRow safe={safe} onChange={setSafe} />
          </div>
          <div className="border-b border-t2-line py-2.5 flex flex-col gap-2.5">
            <TagPicker
              tags={themes}
              value={tagIds.filter((id) => knownTagIds.has(id))}
              onChange={handleTagsChange}
              onCreate={createTag}
              variant="box"
            />
            {noTagPrompt && (
              <NoTagConfirm
                onConfirm={handleNoTagConfirm}
                onChoose={() => setNoTagPrompt(false)}
              />
            )}
          </div>
          <SeriesRows
            freq={freq}
            interval={interval}
            endIso={endIso}
            onFreq={(next) => setFreq(next as RecurrenceType)}
            onInterval={setInterval}
            onEnd={setEndIso}
            onOpenCalendar={() => setPanel('until')}
          />
        </div>

        <div className="shrink-0 rounded-[20px] border border-t2-line px-3.5 py-2.5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-[13px] font-medium text-t2-ink">
              <ListTree size={14} className="text-t2-ink-3" />
              Übergeordnetes To-Do
            </span>
            <select
              aria-label="Übergeordnetes To-Do"
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="max-w-[170px] truncate rounded-lg border border-t2-line bg-transparent px-2 py-1 text-[12px] text-t2-ink outline-none"
            >
              <option value="">Keines (Haupt-To-Do)</option>
              {parentCandidates.map((t) => (
                <option key={t.id} value={t.id}>{t.title}</option>
              ))}
            </select>
          </div>

          {!parentId && (
            <div className="flex flex-col gap-1.5 border-t border-t2-line pt-2.5">
              {subtasks.map((sub, idx) => (
                <div key={`${sub}-${idx}`} className="flex items-center justify-between gap-2 rounded-lg bg-t2-surface px-2.5 py-1.5 text-[13px] text-t2-ink">
                  <span className="truncate">{sub}</span>
                  <button
                    type="button"
                    aria-label="Untertodo entfernen"
                    onClick={() => setSubtasks((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-t2-ink-3 hover:text-t2-ink cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={subtaskDraft}
                  onChange={(e) => setSubtaskDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addSubtaskDraft();
                    }
                  }}
                  placeholder="Untertodo hinzufügen"
                  aria-label="Untertodo hinzufügen"
                  className="flex-1 bg-transparent text-[13px] text-t2-ink placeholder:text-t2-ink-3 outline-none"
                />
                <button
                  type="button"
                  onClick={addSubtaskDraft}
                  disabled={!subtaskDraft.trim()}
                  aria-label="Untertodo zur Liste hinzufügen"
                  className="grid h-7 w-7 place-items-center rounded-full text-t2-ink-2 hover:bg-t2-hover disabled:opacity-30 cursor-pointer"
                >
                  <Plus size={15} />
                </button>
              </div>
            </div>
          )}
        </div>

        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Notiz"
          aria-label="Notiz"
          rows={3}
          className="w-full shrink-0 resize-none rounded-[20px] border border-t2-line bg-transparent px-3.5 py-3 text-[14px] text-t2-ink placeholder:text-t2-ink-3 outline-none focus:border-t2-ink"
        />
      </form>

      {panelContent && (
        <div
          data-testid="todo-panel-backdrop"
          className="absolute inset-0 z-20 flex items-center justify-center p-4 animate-in fade-in duration-200"
          style={{ background: DT.overlay.backdrop }}
          onClick={(e) => {
            if (e.target === e.currentTarget) done();
          }}
        >
          <div
            className="w-[300px] max-h-full overflow-y-auto rounded-3xl bg-t2-surface p-4 animate-in zoom-in-95 duration-200"
            style={{ boxShadow: DT.overlay.shadow }}
          >
            {panelContent}
          </div>
        </div>
      )}
    </Sheet>
  );
};

export default MobileTodoCreateSheet;
