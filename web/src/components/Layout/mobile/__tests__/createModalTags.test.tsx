import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MobileCreateModal, type MobileCreateModalProps } from '../MobileCreateModal';
import { useDataStore } from '@/store/useDataStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const THEMES = [{ id: 'a', title: 'Arbeit' }, { id: 'b', title: 'Privat' }];

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
function typeTitle(value: string) {
  setInputValue(document.querySelector('input[type="text"]') as HTMLInputElement, value);
}
function typeEventTitle(value: string) {
  setInputValue(document.querySelector('input[aria-label="Titel"]') as HTMLInputElement, value);
}
/** Submits the event popover the same way its „Fertig“ button does (form id edit-event-form). */
function submitEvent() {
  act(() => {
    document.getElementById('edit-event-form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
}
const button = (text: string) =>
  Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === text) as HTMLButtonElement;

type OnSaveEvent = NonNullable<MobileCreateModalProps['onSaveEvent']>;
type OnSaveTodo = NonNullable<MobileCreateModalProps['onSaveTodo']>;

function renderEventModal(onSaveEvent: OnSaveEvent) {
  act(() => {
    root.render(
      <MobileCreateModal isOpen mode="event" themes={THEMES} onClose={() => {}} onSaveEvent={onSaveEvent} />,
    );
  });
}

describe('MobileCreateModal event (edit popover)', () => {
  it('saves a new event from the popover without a tag prompt', () => {
    const onSave = vi.fn<OnSaveEvent>();
    renderEventModal(onSave);
    typeEventTitle('Meeting');
    submitEvent();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][2]).toMatchObject({ title: 'Meeting', groupIds: [], parent_id: null, color: '#8b5cf6' });
    expect(onSave.mock.calls[0][2].recurrence).toBeUndefined();
    expect(onSave.mock.calls[0][2].recurrence_rule).toBeUndefined();
  });

  it('names an untitled draft and ends one hour after the start', () => {
    const onSave = vi.fn<OnSaveEvent>();
    renderEventModal(onSave);
    submitEvent();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][2].title).toBe('Neuer Termin');
    const [start, end] = onSave.mock.calls[0];
    expect(end.getTime() - start.getTime()).toBe(3_600_000);
  });

  it('shows the Serie row and does not focus a text field on open', () => {
    renderEventModal(vi.fn<OnSaveEvent>());
    expect(document.querySelector('button[aria-label="Wiederholung"]')).not.toBeNull();
    expect(document.activeElement?.tagName).not.toBe('INPUT');
  });

  it('preselects pruned calendar filter tags as group', () => {
    useDataStore.getState().setCalendarTagFilter({ tagIds: ['b', 'gone'], untagged: false });
    const onSave = vi.fn<OnSaveEvent>();
    renderEventModal(onSave);
    typeEventTitle('Meeting');
    submitEvent();
    expect(onSave.mock.calls[0][2]).toMatchObject({ groupIds: ['b'], parent_id: 'b' });
    useDataStore.getState().setCalendarTagFilter({ tagIds: [], untagged: false });
  });
});

describe('MobileCreateModal todo preselect', () => {
  it('drops stale filter ids from the preselected tags', async () => {
    useDataStore.getState().setTodoTagFilter({ tagIds: ['a', 'gone'], untagged: false });
    const onSaveTodo = vi.fn<OnSaveTodo>();
    act(() => {
      root.render(
        <MobileCreateModal isOpen mode="todo" themes={THEMES} onClose={() => {}} onSaveTodo={onSaveTodo} />,
      );
    });
    typeTitle('Aufgabe');
    await act(async () => { button('Hinzufügen').click(); });
    expect(onSaveTodo).toHaveBeenCalledTimes(1);
    expect(onSaveTodo.mock.calls[0][0].tags).toEqual(['a']);
    useDataStore.getState().setTodoTagFilter({ tagIds: [], untagged: false });
  });
});
