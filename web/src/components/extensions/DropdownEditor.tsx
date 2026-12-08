"use client";

import React, { useState } from 'react';
import { DROPDOWN_PALETTE, newOption, type DropdownDef } from '@/lib/dropdownRegistry';

interface Props {
    initial: DropdownDef;
    submitLabel: string;
    onSubmit: (def: DropdownDef) => Promise<void> | void;
    onCancel?: () => void;
}

/** Color swatch that opens a grid of preset colors; the native picker stays available for any other color. */
function ColorField({ value, label, onChange }: { value: string; label: string; onChange: (color: string) => void }) {
    const [open, setOpen] = useState(false);
    return (
        <div style={{ position: 'relative' }}>
            <button
                type="button"
                aria-label={label}
                aria-expanded={open}
                onClick={() => setOpen((o) => !o)}
                style={{ width: 28, height: 28, borderRadius: '50%', background: value, border: '0.5px solid var(--border)', cursor: 'pointer', padding: 0 }}
            />
            {open && (
                <div
                    role="listbox"
                    aria-label={`Farben für ${label}`}
                    style={{
                        position: 'absolute', top: 34, left: 0, zIndex: 10, display: 'grid',
                        gridTemplateColumns: 'repeat(4, 24px)', gap: 6, padding: 8, width: 'max-content',
                        background: 'var(--surface-popover)', border: '0.5px solid var(--border)', borderRadius: 8,
                        boxShadow: 'var(--shadow-popover)',
                    }}
                >
                    {DROPDOWN_PALETTE.map((c) => (
                        <button
                            key={c}
                            type="button"
                            role="option"
                            aria-selected={c === value}
                            aria-label={c}
                            title={c}
                            onClick={() => { onChange(c); setOpen(false); }}
                            style={{
                                width: 24, height: 24, borderRadius: '50%', background: c, padding: 0, cursor: 'pointer',
                                border: c === value ? '2px solid var(--text-primary)' : '0.5px solid var(--border)',
                            }}
                        />
                    ))}
                    <label style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-secondary)' }}>
                        Eigene Farbe
                        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
                    </label>
                </div>
            )}
        </div>
    );
}

/** Edits the name and the options of one dropdown. Every option has its own color. */
export function DropdownEditor({ initial, submitLabel, onSubmit, onCancel }: Props) {
    const [draft, setDraft] = useState<DropdownDef>(initial);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const valid = draft.name.trim() !== '' && draft.options.length > 0 && draft.options.every((o) => o.label.trim() !== '');

    const setOption = (id: string, patch: Partial<DropdownDef['options'][number]>) =>
        setDraft((d) => ({ ...d, options: d.options.map((o) => (o.id === id ? { ...o, ...patch } : o)) }));

    const submit = async () => {
        if (!valid || busy) return;
        setBusy(true);
        setError(null);
        try {
            await onSubmit({
                ...draft,
                name: draft.name.trim(),
                options: draft.options.map((o) => ({ ...o, label: o.label.trim() })),
            });
        } catch {
            setError('Speichern fehlgeschlagen. Bitte erneut versuchen.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {error && <p role="alert" style={{ fontSize: 13, color: 'var(--text-danger)' }}>{error}</p>}
            <input
                aria-label="Name des Dropdowns"
                value={draft.name}
                onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                style={{ width: '100%' }}
            />
            {draft.options.map((opt, i) => (
                <div key={opt.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <ColorField
                        label={`Farbe von Option ${i + 1}`}
                        value={opt.color}
                        onChange={(color) => setOption(opt.id, { color })}
                    />
                    <input
                        aria-label={`Option ${i + 1}`}
                        value={opt.label}
                        onChange={(e) => setOption(opt.id, { label: e.target.value })}
                        style={{ flex: 1 }}
                    />
                    <button
                        type="button"
                        disabled={draft.options.length <= 1}
                        onClick={() => setDraft((d) => ({ ...d, options: d.options.filter((o) => o.id !== opt.id) }))}
                    >
                        Entfernen
                    </button>
                </div>
            ))}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between' }}>
                <button
                    type="button"
                    onClick={() => setDraft((d) => ({ ...d, options: [...d.options, newOption(d.options.length + 1)] }))}
                >
                    Option hinzufügen
                </button>
                <div style={{ display: 'flex', gap: 8 }}>
                    {onCancel && <button type="button" onClick={onCancel}>Abbrechen</button>}
                    <button type="button" disabled={!valid || busy} onClick={submit}>{submitLabel}</button>
                </div>
            </div>
        </div>
    );
}
