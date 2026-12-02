import { useSyncExternalStore } from 'react';
import type { PinDialogItem } from '@/lib/dialogHost';

/**
 * The note that is open but cannot be read yet because its password is missing. The note area shows an unlock panel
 * for it (it belongs to the tab, so it cannot get lost like a popup). In memory only.
 */
let locked: PinDialogItem | null = null;
const listeners = new Set<() => void>();

function emit(): void {
    listeners.forEach((fn) => fn());
}

export function setLockedNote(item: PinDialogItem): void {
    locked = item;
    emit();
}

export function clearLockedNote(id?: string): void {
    if (locked && (!id || locked.id === id)) {
        locked = null;
        emit();
    }
}

export function getLockedNote(): PinDialogItem | null {
    return locked;
}

function subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => {
        listeners.delete(fn);
    };
}

export function useLockedNote(): PinDialogItem | null {
    return useSyncExternalStore(subscribe, getLockedNote, () => null);
}

/** Fired by the unlock panel once the password is right: the loader reads the note again. */
export const NOTE_UNLOCKED_EVENT = 'tide:note-unlocked';
/** Fired when the unlock panel is dismissed: the tab closes and the previous one comes back. */
export const NOTE_UNLOCK_CANCELLED_EVENT = 'tide:note-unlock-cancelled';
