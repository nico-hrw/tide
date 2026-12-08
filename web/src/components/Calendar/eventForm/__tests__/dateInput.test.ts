import { describe, expect, it } from 'vitest';
import { moveToDay, parseDateInput, parseTimeInput, withEndTime, withStartTime } from '../dateInput';

const local = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()];

describe('parseTimeInput', () => {
  it('accepts complete values while typing', () => {
    expect(parseTimeInput('0930')).toBe(570);
    expect(parseTimeInput('15:30')).toBe(930);
  });
  it('waits for more digits unless committing', () => {
    expect(parseTimeInput('9')).toBeNull();
    expect(parseTimeInput('930')).toBeNull();
    expect(parseTimeInput('9', true)).toBe(540);
    expect(parseTimeInput('930', true)).toBe(570);
  });
  it('rejects impossible times', () => {
    expect(parseTimeInput('2460', true)).toBeNull();
    expect(parseTimeInput('abc', true)).toBeNull();
  });
});

describe('parseDateInput', () => {
  it('accepts a full date while typing', () => {
    expect(local(parseDateInput('24.03.2027', 2026)!)).toEqual([2027, 3, 24, 0, 0]);
  });
  it('accepts short forms only on commit', () => {
    expect(parseDateInput('5.1.', 2027)).toBeNull();
    expect(local(parseDateInput('5.1.', 2027, true)!)).toEqual([2027, 1, 5, 0, 0]);
    expect(local(parseDateInput('300627', 2026, true)!)).toEqual([2027, 6, 30, 0, 0]);
  });
  it('rejects days that do not exist', () => {
    expect(parseDateInput('31.2.2027', 2026, true)).toBeNull();
  });
});

describe('start and end changes', () => {
  const start = new Date(2026, 11, 8, 15, 0);
  const end = new Date(2026, 11, 8, 17, 40);

  it('moves both to another day and keeps the times', () => {
    const r = moveToDay(start, end, new Date(2027, 0, 5));
    expect(local(r.start)).toEqual([2027, 1, 5, 15, 0]);
    expect(local(r.end)).toEqual([2027, 1, 5, 17, 40]);
  });
  it('keeps the duration when the start changes', () => {
    const r = withStartTime(start, end, 9 * 60);
    expect(local(r.end)).toEqual([2026, 12, 8, 11, 40]);
  });
  it('never lets the end fall before the start', () => {
    const r = withEndTime(start, end, 9 * 60);
    expect(local(r.end)).toEqual([2026, 12, 8, 15, 15]);
  });
  it('treats midnight as the end of the start day', () => {
    const midnight = new Date(2026, 11, 9, 0, 0);
    expect(local(withEndTime(start, midnight, 17 * 60).end)).toEqual([2026, 12, 8, 17, 0]);
    expect(local(withEndTime(start, end, 0).end)).toEqual([2026, 12, 9, 0, 0]);
  });
});
