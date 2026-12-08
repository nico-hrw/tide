"use client";

import React, { useEffect } from 'react';
import { inkOn, type DropdownDef, type DropdownOption } from '@/lib/dropdownRegistry';
import { POPUP_PANEL } from './popupHost';

interface Props {
    def: DropdownDef;
    selectedOptionId: string | null;
    x: number;
    y: number;
    onPick: (option: DropdownOption) => void;
    onClose: () => void;
}

/** Options of a dropdown chip, each shown in its own color, the way they appear in the text. */
export function DropdownOptionList({ def, selectedOptionId, x, y, onPick, onClose }: Props) {
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose]);

    return (
        <div
            role="listbox"
            aria-label={def.name}
            style={{
                ...POPUP_PANEL,
                left: x,
                top: y,
                minWidth: 180,
                animation: 'tideDropdownIn 140ms ease-out',
            } as React.CSSProperties}
        >
            {def.options.map((opt) => {
                const selected = opt.id === selectedOptionId;
                return (
                    <button
                        key={opt.id}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => onPick(opt)}
                        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, width: '100%', padding: '4px 6px', background: 'none', border: 'none', cursor: 'pointer', borderRadius: 6 }}
                    >
                        <span style={{ background: opt.color, color: inkOn(opt.color), borderRadius: 6, padding: '2px 10px', fontSize: 13 }}>
                            {opt.label}
                        </span>
                        {selected && <span aria-hidden style={{ color: 'var(--t2-ink-2)' }}>✓</span>}
                    </button>
                );
            })}
        </div>
    );
}
