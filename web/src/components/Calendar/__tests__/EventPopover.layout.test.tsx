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

  it('has footer with Mehr and Speichern and no divider lines', () => {
    renderPopover(fixtureEvent);
    expect(popover().querySelector('hr')).toBeNull();
    const dividers = Array.from(popover().querySelectorAll('*')).filter((el) =>
      (el.getAttribute('class') ?? '').split(/\s+/).some((c) => ['border-t', 'border-b', 'h-px', 'divide-y'].includes(c)));
    expect(dividers).toHaveLength(0);
    const labels = Array.from(popover().querySelectorAll('button')).map((b) => b.textContent?.trim());
    expect(labels).toContain('Mehr');
    expect(labels).toContain('Speichern');
  });

  it('keeps only menu and close in the header', () => {
    renderPopover(fixtureEvent);
    expect(popover().querySelector('button[aria-label="Menü"]')).not.toBeNull();
    expect(popover().querySelector('button[aria-label="Schließen"]')).not.toBeNull();
    expect(popover().querySelector('button[title="Löschen"]')).toBeNull();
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
});
