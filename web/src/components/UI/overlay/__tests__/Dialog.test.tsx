import { describe, it, expect, vi, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Dialog } from '../Dialog';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement | null = null;

function render(ui: React.ReactElement) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => { root!.render(ui); });
}

function pressEscape() {
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
}

afterEach(() => {
    act(() => { root?.unmount(); });
    host?.remove();
    root = null;
    host = null;
});

describe('Dialog', () => {
    it('schließt auf Escape', () => {
        const onClose = vi.fn();
        render(<Dialog open onClose={onClose} title="Test">Inhalt</Dialog>);
        pressEscape();
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('schließt bei isBusy nicht auf Escape', () => {
        const onClose = vi.fn();
        render(<Dialog open isBusy onClose={onClose} title="Test">Inhalt</Dialog>);
        pressEscape();
        expect(onClose).not.toHaveBeenCalled();
    });

    it('verschachtelt: nur das oberste Overlay reagiert auf Escape', () => {
        const outer = vi.fn();
        const inner = vi.fn();
        render(
            <Dialog open onClose={outer} title="Außen">
                <Dialog open onClose={inner} title="Innen">Inhalt</Dialog>
            </Dialog>,
        );
        pressEscape();
        expect(inner).toHaveBeenCalledTimes(1);
        expect(outer).not.toHaveBeenCalled();
    });

    it('zeigt standardmäßig den X-Button und schließt per Klick', () => {
        const onClose = vi.fn();
        render(<Dialog open onClose={onClose} title="Test">Inhalt</Dialog>);
        const x = document.body.querySelector<HTMLButtonElement>('button[aria-label="Close dialog"]');
        expect(x).not.toBeNull();
        act(() => { x!.click(); });
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});
