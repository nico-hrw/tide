import { format, isSameDay, startOfDay, subDays } from 'date-fns';
import { de } from 'date-fns/locale';
import type { Activity } from './types';

/** How a day is labelled left of the feed, in the style of the Todo date strip. */
export type ActivityDayLabel =
    | { kind: 'word'; text: 'heute' | 'gestern' }
    | { kind: 'stack'; top: string; bottom: string };

/** Up to this many days back the second line is the weekday ("Di"); older days show the month ("Nov"). */
const WEEKDAY_WINDOW_DAYS = 5;

export function activityDayLabel(day: Date, now: Date = new Date()): ActivityDayLabel {
    if (isSameDay(day, now)) return { kind: 'word', text: 'heute' };
    if (isSameDay(day, subDays(now, 1))) return { kind: 'word', text: 'gestern' };
    const top = `${format(day, 'd')}.`;
    const recent = startOfDay(day).getTime() >= startOfDay(subDays(now, WEEKDAY_WINDOW_DAYS)).getTime();
    const bottom = recent
        ? format(day, 'EEEEEE', { locale: de }).replace(/\.$/, '')
        : format(day, 'MMM', { locale: de }).replace(/\.$/, '');
    return { kind: 'stack', top, bottom };
}

export interface ActivityDayGroup {
    dayKey: string;
    day: Date;
    items: Activity[];
}

/** Groups newest-first activities by local calendar day; the first item of each group carries the day label. */
export function groupActivitiesByDay(items: readonly Activity[]): ActivityDayGroup[] {
    const groups: ActivityDayGroup[] = [];
    for (const item of items) {
        const when = new Date(item.occurred_at);
        if (Number.isNaN(when.getTime())) continue;
        const dayKey = format(when, 'yyyy-MM-dd');
        const last = groups[groups.length - 1];
        if (last && last.dayKey === dayKey) last.items.push(item);
        else groups.push({ dayKey, day: startOfDay(when), items: [item] });
    }
    return groups;
}

export function formatActivityTime(iso: string): string {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : format(d, 'HH:mm');
}

export function formatActivityFullDate(iso: string): string {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : format(d, "EEEE, d. MMMM yyyy 'um' HH:mm", { locale: de });
}
