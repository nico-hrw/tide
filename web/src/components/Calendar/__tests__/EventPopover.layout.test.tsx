import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useDataStore } from '@/store/useDataStore';
import { timeBarGeometry } from '../EventPopoverParts';
import EventPopover, { type EventPopoverEvent } from '../EventPopover';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fixtureEvent: EventPopoverEvent = {
  id: 'e1',
  title: 'Vorlesung',
  start: '2026-01-05T09:00:00',
  end: '2026-01-05T17:00:00',
  safe: 'Studium',
  recurrence_rule: 'FREQ=WEEKLY;INTERVAL=1',
  groupIds: ['t1'],
};

let root: Root;
let host: HTMLDivElement;

function renderPopover(event: EventPopoverEvent) {
  act(() => root.render(
    <EventPopover
      event={event}
      rect={new DOMRect(100, 100, 80, 40)}
      themes={[{ id: 't1', title: 'Arbeit' }]}
      onEventSave={vi.fn()}
      onEventDelete={vi.fn()}
      onEventShare={vi.fn()}
      onClose={vi.fn()}
      enabledExtensions={[]}
    />,
  ));
}

beforeEach(() => {
  useDataStore.setState({ availableSafes: ['main', 'Studium'], activeSafes: ['Studium'], language: 'de' } as never);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
});

const popover = () => document.querySelector('[role="dialog"]') as HTMLElement;

describe('EventPopover layout (Fassung 5)', () => {
  it('shows the workspace as a bordered select button with listbox popup', () => {
    renderPopover(fixtureEvent);
    const btn = Array.from(popover().querySelectorAll('button')).find((b) => /Studium/.test(b.textContent ?? '')) as HTMLButtonElement;
    expect(btn).toBeTruthy();
    expect(btn.getAttribute('aria-haspopup')).toBe('listbox');
  });

  it('uses the singular unit at interval 1', () => {
    renderPopover({ ...fixtureEvent, recurrence_rule: 'FREQ=WEEKLY;INTERVAL=1' });
    const units = Array.from(popover().querySelectorAll('span')).map((s) => s.textContent);
    expect(units).toContain('Woche');
    expect(units).not.toContain('Wochen');
  });

  it('uses the plural unit at interval 2', () => {
    renderPopover({ ...fixtureEvent, recurrence_rule: 'FREQ=WEEKLY;INTERVAL=2' });
    const units = Array.from(popover().querySelectorAll('span')).map((s) => s.textContent);
    expect(units).toContain('Wochen');
    expect(popover().textContent).not.toContain('Woche(n)');
  });

  it('saves by itself: no footer, header has date, options and close', () => {
    renderPopover(fixtureEvent);
    const labels = Array.from(popover().querySelectorAll('button')).map((b) => b.textContent?.trim());
    expect(labels).not.toContain('Mehr');
    expect(labels).not.toContain('Speichern');
    for (const name of ['Datum ändern', 'Optionen', 'Schließen']) {
      expect(popover().querySelector(`button[aria-label="${name}"]`)).not.toBeNull();
    }
  });

  it('places the duration bar from the 24 h band (09:00-17:00 starts at 37.5%)', () => {
    renderPopover(fixtureEvent);
    const bar = popover().querySelector('[data-testid="time-bar"]') as HTMLElement;
    expect(bar.style.left).toBe('37.5%');
    expect(parseFloat(bar.style.width)).toBeCloseTo(33.33, 1);
  });

  it('computes the bar proportionally to the 24 h band', () => {
    const g = timeBarGeometry(9 * 60, 8 * 60);
    expect(g.left).toBeCloseTo(37.5, 2);
    expect(g.width).toBeCloseTo(33.33, 1);
  });

  it('writes the duration under the bar', () => {
    renderPopover({ ...fixtureEvent, end: '2026-01-05T09:30:00' });
    expect((popover().querySelector('[data-testid="time-bar"]') as HTMLElement).textContent).toBe('');
    expect(popover().querySelector('[data-testid="duration-label"]')?.textContent).toBe('30 min');
  });

  it('draws events of other workspaces apart from those of the active one', () => {
    useDataStore.setState({ events: [
      { id: 'a', start: '2026-01-05T07:00:00', end: '2026-01-05T08:00:00', safe: 'Studium' },
      { id: 'b', start: '2026-01-05T18:00:00', end: '2026-01-05T19:00:00', safe: 'main' },
    ] } as never);
    renderPopover(fixtureEvent);
    const external = Array.from(popover().querySelectorAll('[data-testid="time-bar-other"]')).map((e) => e.getAttribute('data-external'));
    expect(external).toEqual(['false', 'true']);
    useDataStore.setState({ events: [] } as never);
  });

  const side = () => popover().querySelector('[data-testid="event-side-card"]') as HTMLElement | null;
  const click = (selector: string) => act(() => (popover().querySelector(selector) as HTMLButtonElement).click());

  it('shows the options beside the popup, publishing disabled and delete in danger colour', () => {
    renderPopover(fixtureEvent);
    const items = Array.from(side()!.querySelectorAll('button'));
    const find = (t: string) => items.find((i) => i.textContent?.includes(t));
    expect(items.map((i) => i.textContent).slice(0, 5)).toEqual(['Favorit', 'Todo', 'Absagen', 'Veröffentlichen', 'Teilen']);
    expect(find('Veröffentlichen')?.disabled).toBe(true);
    expect(find('Löschen')?.getAttribute('style')).toContain('#b42318');
    click('button[aria-label="Optionen"]');
    expect(side()).toBeNull();
  });

  it('turns the side card into the date and the time choice', () => {
    renderPopover(fixtureEvent);
    click('button[aria-label="Datum ändern"]');
    expect(side()!.querySelector<HTMLInputElement>('input[aria-label="Datum"]')?.value).toBe('05.01.2026');
    const time = Array.from(popover().querySelectorAll<HTMLButtonElement>('[role="radio"]')).find((b) => b.textContent === '09:00 – 17:00')!;
    act(() => time.click());
    expect(side()!.querySelector<HTMLInputElement>('input[aria-label="Beginn"]')?.value).toBe('09:00');
  });

  it('shows tags as #-boxes and a dashed + Tag button', () => {
    renderPopover(fixtureEvent);
    expect(popover().querySelector('[data-tag-chip]')?.textContent).toContain('#Arbeit');
    const add = popover().querySelector('button[aria-label="Tag hinzufügen"]') as HTMLElement;
    expect(add.className).toContain('border-dashed');
    expect(add.textContent).toContain('Tag');
  });

  it('has the note placeholder', () => {
    renderPopover(fixtureEvent);
    expect(popover().querySelector('textarea[placeholder="Notiz schreiben …"]')).not.toBeNull();
  });
});
