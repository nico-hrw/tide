import type { DataItem, TaskItem } from '@/store/slices/types';
import type { NoteLogEntry } from './localLog';
import type { Activity } from './types';

/**
 * Entries Tide derives itself on the device: new notes, edits/shares/deletes from the local action log, completed
 * and overdue todos. They are never sent to the server (note titles are end-to-end encrypted and only readable
 * here). Plugins do NOT need to report these.
 */

export const LOCAL_SOURCE = 'tide';
const WINDOW_DAYS = 14;
const MAX_LOCAL = 40;
const DAY_MS = 24 * 60 * 60 * 1000;

function toMs(raw: unknown): number | null {
    if (typeof raw !== 'string' && typeof raw !== 'number') return null;
    const ms = new Date(raw).getTime();
    return Number.isFinite(ms) && ms > 0 ? ms : null;
}

const iso = (ms: number) => new Date(ms).toISOString();

const NOTE_ACTION_LABEL: Record<string, string> = { created: 'Erstellt', updated: 'Bearbeitet', shared: 'Geteilt', deleted: 'Gelöscht' };

function base(id: string, ms: number): Pick<Activity, 'id' | 'source' | 'created_at' | 'updated_at' | 'occurred_at' | 'importance' | 'read' | 'archived' | 'local'> {
    return { id, source: LOCAL_SOURCE, occurred_at: iso(ms), created_at: iso(ms), updated_at: iso(ms), importance: 'normal', read: true, archived: false, local: true };
}

function dueDay(raw: string | undefined): number | null {
    if (!raw) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
    const ms = toMs(raw);
    if (ms === null) return null;
    const d = new Date(ms);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function deriveLocalActivities(
    notes: readonly DataItem[],
    tasks: readonly TaskItem[],
    log: readonly NoteLogEntry[] = [],
    nowMs: number = Date.now(),
): Activity[] {
    const since = nowMs - WINDOW_DAYS * DAY_MS;
    const out: Activity[] = [];
    const byId = new Map(notes.map((n) => [n.id, n]));
    // Notes a mail rule filed from a mail stand for that mail; they are not news of their own.
    const isMailNote = (n: DataItem) => Boolean(n.mail ?? (n.metadata as { mail?: unknown } | undefined)?.mail);
    const visibleNote = (n: DataItem) => !n.isGroup && n.type !== 'folder' && n.type !== 'event' && !isMailNote(n) && !(n.title || '').trim().startsWith('.');

    // New notes: from the creation time, so merely opening an old note never shows up.
    for (const note of notes) {
        if (!visibleNote(note) || !(note.title || '').trim()) continue;
        const created = toMs(note.created_at ?? note.createdAt);
        if (created === null || created < since || created > nowMs + 60_000) continue;
        out.push({
            ...base(`local:note:created:${note.id}`, created), source_label: 'Notizen', type: 'note.created', category: 'note',
            title: note.title.trim(), summary: NOTE_ACTION_LABEL.created,
            links: [{ rel: 'open', target: { type: 'note', id: note.id } }],
        });
    }

    // Edits, shares and deletes come from the action log (real actions only, see localLog.ts).
    for (const entry of log) {
        if (entry.at < since || entry.at > nowMs + 60_000) continue;
        const note = byId.get(entry.ref);
        if (entry.action === 'deleted') {
            out.push({
                ...base(`local:note:deleted:${entry.ref}`, entry.at), source_label: 'Notizen', type: 'note.deleted', category: 'note',
                title: 'Notiz gelöscht', summary: NOTE_ACTION_LABEL.deleted,
            });
            continue;
        }
        if (!note || !visibleNote(note) || !(note.title || '').trim()) continue;
        out.push({
            ...base(`local:note:${entry.action}:${entry.ref}`, entry.at), source_label: 'Notizen', type: `note.${entry.action}`, category: 'note',
            title: note.title.trim(), summary: NOTE_ACTION_LABEL[entry.action],
            links: [{ rel: 'open', target: { type: 'note', id: note.id } }],
        });
    }

    for (const task of tasks) {
        if (task.isArchived || !task.title?.trim()) continue;
        if (task.isCompleted) {
            const done = toMs(task.completedAt);
            if (done === null || done < since || done > nowMs + 60_000) continue;
            out.push({
                ...base(`local:todo:done:${task.id}`, done), source_label: 'Aufgaben', type: 'todo.completed', category: 'task',
                title: task.title, summary: 'Erledigt', importance: 'low', links: [{ rel: 'open', target: { type: 'view', id: 'todos' } }],
            });
            continue;
        }
        // Open and past its day: it became overdue at the start of the following day.
        const due = dueDay(task.dueDate);
        if (due === null) continue;
        const overdueAt = due + DAY_MS;
        if (overdueAt > nowMs || overdueAt < since) continue;
        out.push({
            ...base(`local:todo:overdue:${task.id}`, overdueAt), source_label: 'Aufgaben', type: 'todo.overdue', category: 'task',
            title: task.title, summary: 'Überfällig', links: [{ rel: 'open', target: { type: 'view', id: 'todos' } }],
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
