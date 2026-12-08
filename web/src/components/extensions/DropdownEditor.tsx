"use client";

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DROPDOWN_PALETTE, newOption, type DropdownDef } from '@/lib/dropdownRegistry';

interface Props {
    initial: DropdownDef;
    /** Button label when the editor saves on submit (popup creation). */
    submitLabel?: string;
    /** Saves on every change after a short pause instead of on a button (settings). */
    autoSave?: boolean;
    onSubmit: (def: DropdownDef) => Promise<void> | void;
    onCancel?: () => void;
}

const SAVE_DELAY_MS = 400;
const SAVE_ERROR = 'Speichern fehlgeschlagen. Bitte erneut versuchen.';

/** Trimmed copy that is safe to store. */
function cleanDef(def: DropdownDef): DropdownDef {
    return {
        ...def,
        name: def.name.trim(),
        options: def.options.map((o) => ({ ...o, label: o.label.trim() })),
    };
}

function isComplete(def: DropdownDef): boolean {
    return def.name.trim() !== '' && def.options.length > 0 && def.options.every((o) => o.label.trim() !== '');
}

const keyOf = (def: DropdownDef) => JSON.stringify(cleanDef(def));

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
                style={{ width: 28, height: 28, borderRadius: '50%', background: value, border: '0.5px solid var(--t2-line)', cursor: 'pointer', padding: 0 }}
            />
            {open && (
                <div
                    role="listbox"
                    aria-label={`Farben für ${label}`}
                    style={{
                        position: 'absolute', top: 34, left: 0, zIndex: 10, display: 'grid',
                        gridTemplateColumns: 'repeat(4, 24px)', gap: 6, padding: 8, width: 'max-content',
                        background: 'var(--t2-surface)', border: '0.5px solid var(--t2-line)', borderRadius: 8,
                        boxShadow: '0px 8px 24px rgba(0, 0, 0, 0.12)',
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
                                border: c === value ? '2px solid var(--t2-ink)' : '0.5px solid var(--t2-line)',
                            }}
                        />
                    ))}
                    <label style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--t2-ink-2)' }}>
                        Eigene Farbe
                        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
                    </label>
                </div>
            )}
        </div>
    );
}

/** Edits the name and the options of one dropdown. Every option has its own color. */
export function DropdownEditor({ initial, submitLabel, autoSave = false, onSubmit, onCancel }: Props) {
    const [draft, setDraft] = useState<DropdownDef>(initial);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const submitRef = useRef(onSubmit);
    useEffect(() => { submitRef.current = onSubmit; });
    const sentKey = useRef(keyOf(initial));
    const pendingDef = useRef<DropdownDef | null>(null);

    /** Sends the pending change, if it differs from what was saved last. */
    const flushPending = useCallback(() => {
        const def = pendingDef.current;
        if (!def) return;
        pendingDef.current = null;
        const key = keyOf(def);
        if (key === sentKey.current) return;
        sentKey.current = key;
        Promise.resolve()
            .then(() => submitRef.current(cleanDef(def)))
            .then(() => setError(null), () => {
                sentKey.current = '';
                setError(SAVE_ERROR);
            });
    }, []);

    // Autosave: a change is sent after a short pause; a pending change is sent when the editor closes.
    useEffect(() => {
        if (!autoSave || !isComplete(draft)) return;
        pendingDef.current = draft;
        const timer = setTimeout(flushPending, SAVE_DELAY_MS);
        return () => clearTimeout(timer);
    }, [draft, autoSave, flushPending]);

    useEffect(() => () => flushPending(), [flushPending]);

    const setOption = (id: string, patch: Partial<DropdownDef['options'][number]>) =>
        setDraft((d) => ({ ...d, options: d.options.map((o) => (o.id === id ? { ...o, ...patch } : o)) }));

    const submit = async () => {
        if (!isComplete(draft) || busy) return;
        setBusy(true);
        setError(null);
        try {
            await onSubmit(cleanDef(draft));
        } catch {
            setError(SAVE_ERROR);
        } finally {
            setBusy(false);
        }
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {error && <p role="alert" style={{ fontSize: 13, color: '#B42318' }}>{error}</p>}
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
                {!autoSave && (
                    <div style={{ display: 'flex', gap: 8 }}>
                        {onCancel && <button type="button" onClick={onCancel}>Abbrechen</button>}
                        <button type="button" disabled={!isComplete(draft) || busy} onClick={submit}>{submitLabel ?? 'Speichern'}</button>
                    </div>
                )}
            </div>
        </div>
    );
}
