"use client";

import React from 'react';
import { useDataStore } from '@/store/useDataStore';
import { pruneTagFilter } from '@/lib/tagFilter';
import { defaultTagIds } from '@/lib/tagPrompt';
import { MobileEditEventSheet, type MobileEditEventSheetProps } from './MobileEventEditSheet';
import { MobileTodoCreateSheet } from './MobileTodoCreateSheet';
import { DRAFT_DEFAULT_TITLE, DRAFT_EVENT_COLOR } from './quickEditState';

export interface MobileCreateModalProps {
  isOpen: boolean;
  mode: 'event' | 'todo';
  initialDate?: Date;
  themes?: Array<{ id: string; title: string; color?: string; effect?: string }>;
  onClose: () => void;
  onSaveEvent?: (
    start: Date,
    end: Date,
    meta: {
      title: string;
      color: string;
      description?: string;
      parent_id?: string | null;
      groupIds?: string[];
      recurrence?: 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';
      recurrence_rule?: string;
      recurrence_end?: string;
    }
  ) => void;
  onSaveTodo?: (task: {
    title: string;
    description?: string;
    priority?: 'low' | 'medium' | 'high';
    dueDate?: string;
    scheduledDate?: string;
    color?: string;
    safe?: string;
    tags?: string[];
    recurrence?: 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';
    recurrence_rule?: string;
    recurrence_end?: string;
    showInCalendar?: boolean;
  }) => Promise<void> | void;
}

type EventSaveMeta = Parameters<NonNullable<MobileCreateModalProps['onSaveEvent']>>[2];

/** New event draft for the edit sheet: starts at the next quarter hour, lasts one hour. */
function eventDraft(base: Date, groupIds: string[]): MobileEditEventSheetProps['event'] {
  const start = new Date(base);
  start.setSeconds(0, 0);
  start.setMinutes(Math.ceil(base.getMinutes() / 15) * 15);
  return {
    id: '',
    title: '',
    start,
    end: new Date(start.getTime() + 3_600_000),
    color: DRAFT_EVENT_COLOR,
    groupIds,
    parent_id: groupIds[0] ?? null,
  };
}

/** The sheet stores "none" for no recurrence; the save path expects it unset. */
function toEventMeta(meta: EventSaveMeta): EventSaveMeta {
  return {
    ...meta,
    title: meta.title || DRAFT_DEFAULT_TITLE,
    recurrence: meta.recurrence === 'none' ? undefined : meta.recurrence,
    recurrence_rule: meta.recurrence_rule === 'none' ? undefined : meta.recurrence_rule,
    recurrence_end: meta.recurrence_end || undefined,
  };
}

export const MobileCreateModal: React.FC<MobileCreateModalProps> = ({
  isOpen,
  mode,
  initialDate,
  themes,
  onClose,
  onSaveEvent,
  onSaveTodo,
}) => {
  const calendarTagFilter = useDataStore((s) => s.calendarTagFilter);

  if (!isOpen) return null;

  const tagList = themes ?? [];
  const knownTagIds = new Set(tagList.map((t) => t.id));

  const handleCancel = () => {
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    onClose();
  };

  // Events use the same popover as editing an event (MobileEditEventSheet).
  if (mode === 'event') {
    const groupIds = defaultTagIds(pruneTagFilter(calendarTagFilter, knownTagIds));
    return (
      <MobileEditEventSheet
        event={eventDraft(initialDate ?? new Date(), groupIds)}
        themes={tagList}
        onDismiss={handleCancel}
        onSave={(_id, start, end, meta) => onSaveEvent?.(start, end, toEventMeta(meta))}
      />
    );
  }

  return (
    <MobileTodoCreateSheet
      initialDate={initialDate}
      themes={tagList}
      onDismiss={handleCancel}
      onSave={async (task) => {
        if (onSaveTodo) {
          await onSaveTodo(task);
        } else {
          await useDataStore.getState().addTask({
            ...task,
            isCompleted: false,
          });
        }
      }}
    />
  );
};

export default MobileCreateModal;
