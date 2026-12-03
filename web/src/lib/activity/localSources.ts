import type { DataItem, TaskItem } from '@/store/slices/types';
import type { Activity } from './types';

/**
 * Entries Tide derives itself from data that is already on the client (recently edited notes, completed todos).
 * They are never sent to the server: note titles are end-to-end encrypted and only readable here.
 * Plugins do NOT need to report these.
 */

export const LOCAL_SOURCE = 'tide';
const WINDOW_DAYS = 14;
const MAX_LOCAL = 30;

function toMs(raw: unknown): number | null {
    if (typeof raw !== 'string' && typeof raw !== 'number') return null;
    const ms = new Date(raw).getTime();
    return Number.isFinite(ms) && ms > 0 ? ms : null;
}

const iso = (ms: number) => new Date(ms).toISOString();

export function deriveLocalActivities(
    notes: readonly DataItem[],
    tasks: readonly TaskItem[],
    nowMs: number = Date.now(),
): Activity[] {
    const since = nowMs - WINDOW_DAYS * 24 * 60 * 60 * 1000;
    const out: Activity[] = [];

    for (const note of notes) {
        if (note.isGroup || note.type === 'folder' || note.type === 'event') continue;
        const title = (note.title || '').trim();
        if (!title || title.startsWith('.')) continue;
        const updated = toMs(note.updated_at ?? note.updatedAt);
        if (updated === null || updated < since || updated > nowMs + 60_000) continue;
        const created = toMs(note.created_at ?? note.createdAt);
        const isNew = created !== null && Math.abs(updated - created) < 60_000;
        out.push({
            id: `local:note:${note.id}`,
            source: LOCAL_SOURCE,
            source_label: 'Notizen',
            type: isNew ? 'note.created' : 'note.updated',
            category: 'note',
            title: isNew ? `Notiz erstellt: ${title}` : `Notiz bearbeitet: ${title}`,
            occurred_at: iso(updated),
            created_at: iso(updated),
            updated_at: iso(updated),
            importance: 'normal',
            read: true,
            archived: false,
            links: [{ rel: 'open', target: { type: 'note', id: note.id } }],
            local: true,
        });
    }

    for (const task of tasks) {
        if (!task.isCompleted || task.isArchived) continue;
        const done = toMs(task.completedAt);
        if (done === null || done < since || done > nowMs + 60_000) continue;
        out.push({
            id: `local:todo:${task.id}`,
            source: LOCAL_SOURCE,
            source_label: 'Aufgaben',
            type: 'todo.completed',
            category: 'task',
            title: `Aufgabe erledigt: ${task.title}`,
            occurred_at: iso(done),
            created_at: iso(done),
            updated_at: iso(done),
            importance: 'low',
            read: true,
            archived: false,
            links: [{ rel: 'open', target: { type: 'view', id: 'todos' } }],
            local: true,
        });
    }

    return out.sort((a, b) => b.occurred_at.localeCompare(a.occurred_at)).slice(0, MAX_LOCAL);
}

/** Merges server and local entries newest first. */
export function mergeActivities(server: readonly Activity[], local: readonly Activity[]): Activity[] {
    return [...server, ...local].sort((a, b) => {
        const diff = b.occurred_at.localeCompare(a.occurred_at);
        return diff !== 0 ? diff : b.id.localeCompare(a.id);
    });
}
