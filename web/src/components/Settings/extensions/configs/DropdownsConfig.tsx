"use client";

import React, { useEffect, useState } from 'react';
import { getDropdownRegistry } from '@/lib/dropdownRegistryInstance';
import { newDropdownDraft, type DropdownDef } from '@/lib/dropdownRegistry';
import { DropdownEditor } from '@/components/extensions/DropdownEditor';

/** Lists the user's dropdowns. Changes save automatically; "Neues Dropdown" adds one right away. */
export function DropdownsConfig() {
    const registry = getDropdownRegistry();
    const [defs, setDefs] = useState<DropdownDef[]>(registry.definitions());
    const [loadError, setLoadError] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const off = registry.subscribe(() => setDefs(registry.definitions()));
        registry.ensureLoaded().then(() => setLoadError(false)).catch(() => setLoadError(true));
        return off;
    }, [registry]);

    const save = async (def: DropdownDef) => {
        await registry.upsert(def);
        setError(null);
    };

    const add = () => {
        save(newDropdownDraft()).catch(() => setError('Speichern fehlgeschlagen. Bitte erneut versuchen.'));
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {loadError && <p role="alert" style={{ fontSize: 13, color: '#B42318' }}>Dropdowns konnten nicht geladen werden.</p>}
            {error && <p role="alert" style={{ fontSize: 13, color: '#B42318' }}>{error}</p>}
            {defs.map((def) => (
                <div key={def.id} style={{ border: '0.5px solid var(--t2-line)', borderRadius: 12, padding: '12px 16px', background: 'var(--t2-sub)' }}>
                    <DropdownEditor initial={def} autoSave onSubmit={save} />
                    <div style={{ marginTop: 8 }}>
                        <button
                            type="button"
                            onClick={() => registry.remove(def.id).catch(() => setError('Löschen fehlgeschlagen.'))}
                        >
                            Dropdown löschen
                        </button>
                    </div>
                </div>
            ))}
            <button type="button" onClick={add}>Neues Dropdown</button>
        </div>
    );
}
