"use client";

import React, { useEffect, useState } from 'react';
import { getDropdownRegistry } from '@/lib/dropdownRegistryInstance';
import { newDropdownId, type DropdownDef } from '@/lib/dropdownRegistry';

/** Lists the user's dropdowns and edits name, color and options. Text fields save on blur, so typing does not write per key. */
export function DropdownsConfig() {
    const registry = getDropdownRegistry();
    const [defs, setDefs] = useState<DropdownDef[]>(registry.definitions());
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const off = registry.subscribe(() => setDefs(registry.definitions()));
        registry.ensureLoaded().catch(() => setError('Dropdowns konnten nicht geladen werden.'));
        return off;
    }, [registry]);

    const save = (def: DropdownDef) => {
        registry.upsert(def).catch(() => setError('Speichern fehlgeschlagen. Bitte erneut versuchen.'));
    };

    const add = () => {
        save({ id: newDropdownId(), name: 'Neues Dropdown', color: '#E6F1FB', options: [{ id: newDropdownId(), label: 'Option 1' }] });
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {error && <p role="alert" style={{ fontSize: 13, color: 'var(--text-danger)' }}>{error}</p>}
            {defs.map((def) => (
                <div key={def.id} style={{ border: '0.5px solid var(--border)', borderRadius: 12, padding: '12px 16px', background: 'var(--surface-2)' }}>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                        <input
                            aria-label="Name des Dropdowns"
                            defaultValue={def.name}
                            onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== def.name) save({ ...def, name: v }); }}
                            style={{ flex: 1 }}
                        />
                        <input
                            type="color"
                            aria-label="Farbe"
                            value={def.color}
                            onChange={(e) => save({ ...def, color: e.target.value })}
                        />
                        <button type="button" onClick={() => registry.remove(def.id).catch(() => setError('Löschen fehlgeschlagen.'))}>Löschen</button>
                    </div>
                    {def.options.map((opt, i) => (
                        <div key={opt.id} style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
                            <input
                                aria-label={`Option ${i + 1}`}
                                defaultValue={opt.label}
                                onBlur={(e) => {
                                    const v = e.target.value.trim();
                                    if (!v || v === opt.label) return;
                                    save({ ...def, options: def.options.map((o) => (o.id === opt.id ? { ...o, label: v } : o)) });
                                }}
                                style={{ flex: 1 }}
                            />
                            <button
                                type="button"
                                disabled={def.options.length <= 1}
                                onClick={() => save({ ...def, options: def.options.filter((o) => o.id !== opt.id) })}
                            >
                                Entfernen
                            </button>
                        </div>
                    ))}
                    <button type="button" onClick={() => save({ ...def, options: [...def.options, { id: newDropdownId(), label: `Option ${def.options.length + 1}` }] })}>
                        Option hinzufügen
                    </button>
                </div>
            ))}
            <button type="button" onClick={add}>Neues Dropdown</button>
        </div>
    );
}
