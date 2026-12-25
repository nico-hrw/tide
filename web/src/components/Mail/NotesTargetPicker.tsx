'use client';

import React, { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDataStore } from '@/store/useDataStore';
import { workspaceDisplayName } from '@/lib/workspaceBadge';
import type { DataItem } from '@/store/slices/types';

const select = 'rounded-lg border border-t2-line bg-t2-sub px-2 py-1 text-xs text-t2-ink outline-none focus:border-t2-ink-3';

interface Option {
    id: string;
    label: string;
}

/** Folders of one workspace as a flat, indented list ("Uni / Semester 3"). */
export function folderOptions(items: readonly DataItem[], safe: string): Option[] {
    const folders = items.filter((i) => i.type === 'folder' && (i.safe ?? '') === safe);
    const byParent = new Map<string | null, DataItem[]>();
    for (const f of folders) {
        const key = f.parent_id && folders.some((p) => p.id === f.parent_id) ? f.parent_id : null;
        byParent.set(key, [...(byParent.get(key) ?? []), f]);
    }
    const out: Option[] = [];
    const walk = (parent: string | null, trail: string[], seen: Set<string>) => {
        for (const f of (byParent.get(parent) ?? []).slice().sort((a, b) => a.title.localeCompare(b.title, 'de'))) {
            if (seen.has(f.id)) continue;
            const path = [...trail, f.title || 'Ohne Namen'];
            out.push({ id: f.id, label: path.join(' / ') });
            walk(f.id, path, new Set(seen).add(f.id));
        }
    };
    walk(null, [], new Set());
    return out;
}

/** Choose a workspace and one of its folders; mails matching the rule are filed there as notes. */
export default function NotesTargetPicker({ value, onChange }: {
    value: { safe: string; folder_id: string };
    onChange: (next: { safe: string; folder_id: string }) => void;
}) {
    const { notes, availableSafes } = useDataStore(useShallow((s) => ({ notes: s.notes, availableSafes: s.availableSafes })));
    const safes = useMemo(() => (availableSafes.includes(value.safe) || !value.safe ? availableSafes : [...availableSafes, value.safe]), [availableSafes, value.safe]);
    const folders = useMemo(() => folderOptions(notes, value.safe), [notes, value.safe]);

    return (
        <div className="flex flex-wrap items-center gap-2 pl-6">
            <select
                aria-label="Workspace"
                className={select}
                value={value.safe}
                onChange={(e) => onChange({ safe: e.target.value, folder_id: '' })}
            >
                <option value="">Workspace wählen …</option>
                {safes.map((s) => (<option key={s} value={s}>{workspaceDisplayName(s)}</option>))}
            </select>
            <select
                aria-label="Notizordner"
                className={`${select} min-w-[160px]`}
                value={value.folder_id}
                disabled={!value.safe}
                onChange={(e) => onChange({ ...value, folder_id: e.target.value })}
            >
                <option value="">{folders.length || !value.safe ? 'Ordner wählen …' : 'Keine Ordner im Workspace'}</option>
                {folders.map((f) => (<option key={f.id} value={f.id}>{f.label}</option>))}
            </select>
        </div>
    );
}
