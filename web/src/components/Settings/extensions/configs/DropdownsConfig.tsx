"use client";

import React, { useEffect, useState } from 'react';
import { getDropdownRegistry } from '@/lib/dropdownRegistryInstance';
import { newDropdownDraft, type DropdownDef } from '@/lib/dropdownRegistry';
import { DropdownEditor } from '@/components/extensions/DropdownEditor';

/** Lists the user's dropdowns. Each one is edited with name, options and a color per option, saved explicitly. */
export function DropdownsConfig() {
    const registry = getDropdownRegistry();
    const [defs, setDefs] = useState<DropdownDef[]>(registry.definitions());
    const [creating, setCreating] = useState<DropdownDef | null>(null);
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

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {loadError && <p role="alert" style={{ fontSize: 13, color: 'var(--text-danger)' }}>Dropdowns konnten nicht geladen werden.</p>}
            {error && <p role="alert" style={{ fontSize: 13, color: 'var(--text-danger)' }}>{error}</p>}
            {defs.map((def) => (
                <div key={def.id} style={{ border: '0.5px solid var(--border)', borderRadius: 12, padding: '12px 16px', background: 'var(--surface-2)' }}>
                    <DropdownEditor
                        initial={def}
                        submitLabel="Speichern"
                        onSubmit={save}
                    />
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
            {creating ? (
                <div style={{ border: '0.5px solid var(--border)', borderRadius: 12, padding: '12px 16px', background: 'var(--surface-2)' }}>
                    <DropdownEditor
                        initial={creating}
                        submitLabel="Anlegen"
                        onCancel={() => setCreating(null)}
                        onSubmit={async (def) => {
                            await save(def);
                            setCreating(null);
                        }}
                    />
                </div>
            ) : (
                <button type="button" onClick={() => setCreating(newDropdownDraft())}>Neues Dropdown</button>
            )}
        </div>
    );
}
