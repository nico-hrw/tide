"use client";

import { useEffect, useState } from 'react';
import { useDataStore } from '@/store/useDataStore';

// Per-note override for "Überschriften einklappen". Without an entry the global default applies.
// Local to this device, like the read-only setting in readOnlyNotes.ts.
const KEY = 'tide_heading_collapse_notes';
const EVENT = 'tide:heading-collapse-changed';

function readMap(): Record<string, boolean> {
    try {
        const parsed: unknown = JSON.parse(localStorage.getItem(KEY) || '{}');
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
        const out: Record<string, boolean> = {};
        for (const [id, v] of Object.entries(parsed)) if (typeof v === 'boolean') out[id] = v;
        return out;
    } catch {
        return {};
    }
}

/** Explicit per-note value, or undefined when the note follows the global default. */
export function headingCollapseOverride(id: string | null | undefined): boolean | undefined {
    return id ? readMap()[id] : undefined;
}

/** Sets the note's own value; `null` removes the override so the note follows the default again. */
export function setHeadingCollapseOverride(id: string, on: boolean | null): void {
    const map = readMap();
    if (on === null) delete map[id];
    else map[id] = on;
    localStorage.setItem(KEY, JSON.stringify(map));
    window.dispatchEvent(new Event(EVENT));
}

/** Effective setting for a note: its own value, otherwise the default from the general settings. */
export function useHeadingCollapse(id: string | null | undefined): boolean {
    const fallback = useDataStore((s) => s.headingCollapseDefault);
    const [override, setOverride] = useState(() => headingCollapseOverride(id));
    useEffect(() => {
        const update = () => setOverride(headingCollapseOverride(id));
        update();
        window.addEventListener(EVENT, update);
        return () => window.removeEventListener(EVENT, update);
    }, [id]);
    return override ?? fallback;
}
