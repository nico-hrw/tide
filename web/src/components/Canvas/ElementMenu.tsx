"use client";

import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

/**
 * Right-click menu for notes and their floating elements. Light, monochrome, same tokens as the rest of the app.
 * It closes on Escape, on a click or press outside, and when the pointer has left it for a moment.
 */
export function ElementMenu({ x, y, minWidth = 200, onClose, children }: {
    x: number;
    y: number;
    minWidth?: number;
    onClose: () => void;
    children: React.ReactNode;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const leaveTimer = useRef<number | null>(null);

    useEffect(() => {
        const onDown = (e: PointerEvent) => {
            if (!ref.current?.contains(e.target as Node)) onClose();
        };
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('pointerdown', onDown, true);
        window.addEventListener('keydown', onKey);
        return () => {
            window.removeEventListener('pointerdown', onDown, true);
            window.removeEventListener('keydown', onKey);
            if (leaveTimer.current) window.clearTimeout(leaveTimer.current);
        };
    }, [onClose]);

    // Rendered in <body>, outside the editor and the canvas. The press is stopped here, so nothing underneath
    // (text, image, element) receives the click.
    const stop = (e: React.SyntheticEvent) => e.stopPropagation();
    const menu = (
        <div
            ref={ref}
            role="menu"
            className="fixed z-[10000] rounded-xl border border-t2-line bg-t2-surface p-1.5 text-[13px] text-t2-ink shadow-lg animate-in fade-in zoom-in-95 duration-150"
            style={{ left: x, top: y, minWidth }}
            onContextMenu={(e) => { e.preventDefault(); stop(e); }}
            onMouseDown={stop}
            onPointerDown={stop}
            onMouseEnter={() => { if (leaveTimer.current) { window.clearTimeout(leaveTimer.current); leaveTimer.current = null; } }}
            onMouseLeave={() => { leaveTimer.current = window.setTimeout(onClose, 300); }}
        >
            {children}
        </div>
    );
    if (typeof document === 'undefined') return null;
    return createPortal(menu, document.body);
}

/** One row of ElementMenu. Icons are passed in monochrome; `active` marks the current state. */
export function ElementMenuItem({ icon, label, onSelect, active, danger, disabled, title }: {
    icon?: React.ReactNode;
    label: string;
    onSelect: () => void;
    active?: boolean;
    danger?: boolean;
    disabled?: boolean;
    title?: string;
}) {
    return (
        <button
            type="button"
            role="menuitem"
            title={title}
            aria-disabled={disabled || undefined}
            disabled={disabled}
            onClick={(e) => { e.stopPropagation(); if (!disabled) onSelect(); }}
            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer hover:bg-t2-hover'
            } ${danger ? 'text-red-500' : ''}`}
        >
            <span className={`flex h-4 w-4 shrink-0 items-center justify-center ${danger ? '' : 'text-t2-ink-2'}`}>{icon}</span>
            <span className="flex-1 truncate">{label}</span>
            {active && <span className="text-[11px] text-t2-ink-3">aktiv</span>}
        </button>
    );
}

export function ElementMenuSeparator() {
    return <div className="mx-2 my-1 h-px bg-t2-line-soft" />;
}
