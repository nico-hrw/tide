"use client";

import React from 'react';
import { PinUnlockCard } from './PinPromptModal';
import {
    NOTE_UNLOCKED_EVENT,
    NOTE_UNLOCK_CANCELLED_EVENT,
    clearLockedNote,
    useLockedNote,
} from '@/lib/noteLockState';

/**
 * Takes the place of the editor while the open note is waiting for its password. It belongs to the tab, so unlike a
 * popup it is always there when the tab is shown. Returns null for any other note.
 */
export function NoteLockPanel({ noteId, userEmail }: { noteId: string | null; userEmail?: string }) {
    const locked = useLockedNote();
    if (!locked || !noteId || locked.id !== noteId) return null;

    return (
        <div className="flex h-full min-h-[320px] w-full flex-1 items-center justify-center px-6 py-12">
            <PinUnlockCard
                layout="panel"
                item={locked}
                userEmail={userEmail}
                onUnlock={() => {
                    const id = locked.id;
                    clearLockedNote(id);
                    window.dispatchEvent(new CustomEvent(NOTE_UNLOCKED_EVENT, { detail: { id, title: locked.title } }));
                }}
                onCancel={() => {
                    const id = locked.id;
                    clearLockedNote(id);
                    window.dispatchEvent(new CustomEvent(NOTE_UNLOCK_CANCELLED_EVENT, { detail: { id } }));
                }}
            />
        </div>
    );
}

/** Whether the unlock panel stands in for the editor of this note. */
export function useNoteIsLocked(noteId: string | null): boolean {
    const locked = useLockedNote();
    return Boolean(locked && noteId && locked.id === noteId);
}

export default NoteLockPanel;
