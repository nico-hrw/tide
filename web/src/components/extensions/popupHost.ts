import { createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { DT } from '@/lib/designTokens';

/** Panel look shared by the dropdown popups, built from the t2 palette and the design shadow. */
export const POPUP_PANEL: Record<string, string | number> = {
    position: 'fixed',
    zIndex: 1000,
    background: 'var(--t2-surface)',
    color: 'var(--t2-ink)',
    border: '0.5px solid var(--t2-line)',
    borderRadius: 10,
    boxShadow: DT.shadowE2,
    padding: 4,
    fontSize: 13,
};

const open = new Map<string, () => void>();

/** Closes the popup with this id, if one is open. */
export function closePopup(id: string): void {
    open.get(id)?.();
}

/**
 * Mounts a React popup into the body. Closes on a click outside it; the render function gets `close` for its own
 * actions. Only one popup per id is open at a time.
 */
export function openPopup(id: string, render: (close: () => void) => ReactElement): void {
    closePopup(id);
    const host = document.createElement('div');
    host.dataset.popup = id;
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    const onDown = (e: MouseEvent) => {
        if (!host.contains(e.target as globalThis.Node)) close();
    };
    const close = () => {
        document.removeEventListener('mousedown', onDown, true);
        if (open.get(id) === close) open.delete(id);
        setTimeout(() => { root.unmount(); host.remove(); }, 0);
    };
    open.set(id, close);
    root.render(createElement(PopupFrame, null, render(close)));
    setTimeout(() => document.addEventListener('mousedown', onDown, true), 0);
}

/** Keyframes for the chip-style popups; rendered once per popup so the open animation needs no stylesheet. */
const KEYFRAMES = '@keyframes tideDropdownIn{from{opacity:0;transform:translateY(-4px) scale(.97)}to{opacity:1;transform:none}}';

function PopupFrame({ children }: { children: ReactElement }) {
    return createElement('div', null, createElement('style', null, KEYFRAMES), children);
}
