/**
 * Log of what the user did to notes on this device (edited, shared, deleted). It feeds the Home activity feed.
 *
 * Opening or closing a note saves it automatically, so "the note was saved" says nothing about whether anyone
 * did anything. Entries are therefore written only at real actions: the word count changed (edited), the share
 * dialog succeeded, or the delete went through. Opening a note is deliberately NOT logged.
 *
 * Only note ids and times are stored, never titles (titles are end-to-end encrypted and are looked up from the
 * decrypted list when the feed is drawn). The log stays on this device and is wiped at sign-out.
 */

export type NoteLogAction = 'updated' | 'shared' | 'deleted';

export interface NoteLogEntry {
    action: NoteLogAction;
    /** Note id. */
    ref: string;
    /** Epoch ms of the latest occurrence. */
    at: number;
}

const KEY_PREFIX = 'tide_activity_log_v1:';
const MAX_ENTRIES = 300;
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
/** Typing into the same note for hours is one activity, not hundreds. */
const MERGE_WINDOW_MS = 30 * 60 * 1000;

export const ACTIVITY_LOG_EVENT = 'tide:activity-log';

function currentUserId(): string | null {
    try {
        return sessionStorage.getItem('tide_user_id') || localStorage.getItem('tide_user_id');
    } catch {
        return null;
    }
}

export function readNoteLog(userId: string | null = currentUserId(), now: number = Date.now()): NoteLogEntry[] {
    if (!userId) return [];
    try {
        const raw: unknown = JSON.parse(localStorage.getItem(KEY_PREFIX + userId) || '[]');
        if (!Array.isArray(raw)) return [];
        return raw.filter(
            (e): e is NoteLogEntry =>
                !!e && typeof e === 'object' &&
                ['updated', 'shared', 'deleted'].includes((e as NoteLogEntry).action) &&
                typeof (e as NoteLogEntry).ref === 'string' &&
                typeof (e as NoteLogEntry).at === 'number' &&
                now - (e as NoteLogEntry).at < KEEP_MS,
        );
    } catch {
        return [];
    }
}

/** Records one action. Edits of the same note within 30 minutes only move the existing entry's time. */
export function recordNoteAction(action: NoteLogAction, noteId: string, userId: string | null = currentUserId(), now: number = Date.now()): void {
    if (!userId || !noteId) return;
    try {
        const log = readNoteLog(userId, now);
        const same = log.find((e) => e.action === action && e.ref === noteId && now - e.at < MERGE_WINDOW_MS);
        if (same) same.at = now;
        else log.push({ action, ref: noteId, at: now });
        // A deleted note has no further edits or shares worth showing.
        const cleaned = action === 'deleted' ? log.filter((e) => e.ref !== noteId || e.action === 'deleted') : log;
        const trimmed = cleaned.sort((a, b) => b.at - a.at).slice(0, MAX_ENTRIES);
        localStorage.setItem(KEY_PREFIX + userId, JSON.stringify(trimmed));
        window.dispatchEvent(new Event(ACTIVITY_LOG_EVENT));
    } catch {
        // Storage may be full or blocked; the feed simply misses an entry.
    }
}
