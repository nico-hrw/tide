"use client";

import React, { useEffect, useState } from 'react';
import { getDropdownRegistry } from '@/lib/dropdownRegistryInstance';
import { newDropdownDraft, type DropdownDef } from '@/lib/dropdownRegistry';
import { DropdownEditor } from './DropdownEditor';

type View =
    | { kind: 'root' }
    | { kind: 'pick'; mode: 'insert' | 'convert' }
    | { kind: 'create'; mode: 'insert' | 'convert' };

interface Props {
    x: number;
    y: number;
    hasSelection: boolean;
    /** Opens directly at the dropdown list ("/" command, bubble menu) instead of the root menu. */
    startMode?: 'insert' | 'convert';
    /** Inserts or converts with the chosen dropdown. Called once per action. */
    onApply: (def: DropdownDef) => void;
    onClose: () => void;
}

const panelStyle = (x: number, y: number): React.CSSProperties => ({
    position: 'fixed', top: y, left: x, zIndex: 1000, minWidth: 220, maxWidth: 320,
    background: 'var(--surface-popover)', border: '0.5px solid var(--border)', borderRadius: 8,
    boxShadow: 'var(--shadow-popover)', padding: 4, fontSize: 13, color: 'var(--text-primary)',
});

const itemStyle: React.CSSProperties = {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
    padding: '6px 8px', borderRadius: 6, cursor: 'pointer', width: '100%', background: 'none', border: 'none',
    color: 'var(--text-primary)', textAlign: 'left', font: 'inherit',
};

/**
 * Right-click menu of the editor: "Einfügen > Dropdown" and, with a selection, "Umwandeln > Dropdown". Choosing a
 * dropdown inserts or converts; "Neues Dropdown" opens the editor (name, options, colors) in the same popup.
 */
export function DropdownMenu({ x, y, hasSelection, startMode, onApply, onClose }: Props) {
    const registry = getDropdownRegistry();
    const [view, setView] = useState<View>(startMode ? { kind: 'pick', mode: startMode } : { kind: 'root' });
    const [defs, setDefs] = useState<DropdownDef[]>(registry.definitions());
    const [loadError, setLoadError] = useState(false);

    useEffect(() => {
        const off = registry.subscribe(() => setDefs(registry.definitions()));
        registry.ensureLoaded().then(() => setLoadError(false)).catch(() => setLoadError(true));
        return off;
    }, [registry]);

    const keepSelection = (e: React.MouseEvent) => e.preventDefault();
    const verb = (mode: 'insert' | 'convert') => (mode === 'insert' ? 'einfügen' : 'umwandeln');

    return (
        <div role="menu" style={panelStyle(x, y)} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
            {view.kind === 'root' && (
                <>
                    <button type="button" role="menuitem" style={itemStyle} onMouseDown={keepSelection}
                        onClick={() => setView({ kind: 'pick', mode: 'insert' })}>
                        <span>Einfügen</span><span aria-hidden>›</span>
                    </button>
                    {hasSelection && (
                        <button type="button" role="menuitem" style={itemStyle} onMouseDown={keepSelection}
                            onClick={() => setView({ kind: 'pick', mode: 'convert' })}>
                            <span>Auswahl umwandeln</span><span aria-hidden>›</span>
                        </button>
                    )}
                </>
            )}

            {view.kind === 'pick' && (
                <>
                    <button type="button" style={{ ...itemStyle, color: 'var(--text-secondary)' }} onMouseDown={keepSelection}
                        onClick={() => setView({ kind: 'root' })}>
                        <span>‹ Dropdown {verb(view.mode)}</span>
                    </button>
                    {loadError && <p role="alert" style={{ padding: '6px 8px', color: 'var(--text-danger)' }}>Dropdowns konnten nicht geladen werden.</p>}
                    {!loadError && defs.length === 0 && (
                        <p style={{ padding: '6px 8px', color: 'var(--text-secondary)' }}>Noch keine Dropdowns angelegt.</p>
                    )}
                    {defs.map((def) => (
                        <button key={def.id} type="button" role="menuitem" style={itemStyle} onMouseDown={keepSelection}
                            onClick={() => { onApply(def); onClose(); }}>
                            <span>{def.name}</span>
                            <span style={{ display: 'flex', gap: 3 }} aria-hidden>
                                {def.options.map((o) => (
                                    <span key={o.id} style={{ width: 8, height: 8, borderRadius: '50%', background: o.color }} />
                                ))}
                            </span>
                        </button>
                    ))}
                    <button type="button" role="menuitem" style={{ ...itemStyle, borderTop: '0.5px solid var(--border)' }}
                        onMouseDown={keepSelection} onClick={() => setView({ kind: 'create', mode: view.mode })}>
                        <span>Neues Dropdown…</span>
                    </button>
                </>
            )}

            {view.kind === 'create' && (
                <div style={{ padding: 8, width: 300 }}>
                    <DropdownEditor
                        initial={newDropdownDraft()}
                        submitLabel={view.mode === 'insert' ? 'Speichern und einfügen' : 'Speichern und umwandeln'}
                        onCancel={() => setView({ kind: 'pick', mode: view.mode })}
                        onSubmit={async (def) => {
                            await registry.upsert(def);
                            onApply(def);
                            onClose();
                        }}
                    />
                </div>
            )}
        </div>
    );
}
