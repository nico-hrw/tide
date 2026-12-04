"use client";

import { useEffect, useState } from 'react';

// Notes set to read-only on this device. Local only: it does not change sharing or the server.
const KEY = 'tide_readonly_notes';
const EVENT = 'tide:readonly-changed';

function readIds(): string[] {
    try {
        const parsed: unknown = JSON.parse(localStorage.getItem(KEY) || '[]');
        return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
        return [];
    }
}

export function isReadOnlyNote(id: string | null | undefined): boolean {
    return !!id && readIds().includes(id);
}

export function setReadOnlyNote(id: string, on: boolean): void {
    const ids = readIds().filter((x) => x !== id);
    if (on) ids.push(id);
    localStorage.setItem(KEY, JSON.stringify(ids));
    window.dispatchEvent(new Event(EVENT));
}

/** Whether a note is read-only on this device; updates when the setting changes. */
export function useReadOnlyNote(id: string | null | undefined): boolean {
    const [value, setValue] = useState(() => isReadOnlyNote(id));
    useEffect(() => {
        const update = () => setValue(isReadOnlyNote(id));
        update();
        window.addEventListener(EVENT, update);
        return () => window.removeEventListener(EVENT, update);
    }, [id]);
    return value;
}
