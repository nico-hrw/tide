/** Typed date and time input of the event forms, and what a change means for start/end. */

const MINUTE = 60_000;
/** Shortest event the end field can produce. */
const MIN_DURATION_MIN = 15;

const pad = (n: number) => String(n).padStart(2, '0');

export const minutesOfDay = (d: Date) => d.getHours() * 60 + d.getMinutes();
export const formatTimeInput = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const formatDateInput = (d: Date) => `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;

/** Minutes after midnight, or null. While typing only 4 digits (or hh:mm) count; `commit` also takes "9" and "930". */
export function parseTimeInput(text: string, commit = false): number | null {
  const x = text.trim();
  const m = x.match(commit ? /^(\d{1,2})(?:[:.]?(\d{2}))?$/ : /^(\d{2})[:.]?(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

/** Local midnight of "24.3.", "24.03.2027" or "240327". While typing only a four-digit year counts. */
export function parseDateInput(text: string, fallbackYear: number, commit = false): Date | null {
  const x = text.trim();
  const m = x.match(/^(\d{1,2})\.(\d{1,2})\.?(\d{2}|\d{4})?$/) ?? x.match(/^(\d{2})(\d{2})(\d{2}|\d{4})?$/);
  if (!m || (!commit && m[3]?.length !== 4)) return null;
  const year = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : fallbackYear;
  const day = Number(m[1]);
  const month = Number(m[2]) - 1;
  const date = new Date(year, month, day);
  return date.getDate() === day && date.getMonth() === month ? date : null;
}

function atMinutes(day: Date, minutes: number): Date {
  const d = new Date(day);
  d.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return d;
}

/** Same times on another day; a span over several days stays as long. */
export function moveToDay(start: Date, end: Date, day: Date): { start: Date; end: Date } {
  const next = atMinutes(day, minutesOfDay(start));
  const lastDay = new Date(day);
  const spanDays = Math.round((atMinutes(end, 0).getTime() - atMinutes(start, 0).getTime()) / (24 * 60 * MINUTE));
  lastDay.setDate(lastDay.getDate() + spanDays);
  return { start: next, end: atMinutes(lastDay, minutesOfDay(end)) };
}

/** A new start time keeps the duration. */
export function withStartTime(start: Date, end: Date, minutes: number): { start: Date; end: Date } {
  const next = atMinutes(start, minutes);
  return { start: next, end: new Date(next.getTime() + (end.getTime() - start.getTime())) };
}

/**
 * A new end time stays on the end day and never ends before the start. An end at midnight belongs to the
 * day before, and "00:00" on the start day means the midnight that closes it.
 */
export function withEndTime(start: Date, end: Date, minutes: number): { start: Date; end: Date } {
  const day = new Date(end);
  if (minutesOfDay(end) === 0 && end > start) day.setDate(day.getDate() - 1);
  const next = atMinutes(day, minutes);
  if (minutes === 0 && day.toDateString() === start.toDateString()) next.setDate(next.getDate() + 1);
  const earliest = start.getTime() + MIN_DURATION_MIN * MINUTE;
  return { start, end: next.getTime() < earliest ? new Date(earliest) : next };
}
