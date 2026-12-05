import { describe, it, expect, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import ConfirmModal from '../ConfirmModal';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement | null = null;

function render(ui: React.ReactElement) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => { root!.render(ui); });
}

afterEach(() => {
    act(() => { root?.unmount(); });
    host?.remove();
    root = null;
    host = null;
});

describe('ConfirmModal', () => {
    it('zeigt das Warn-Icon rechts neben dem Titel', () => {
        render(<ConfirmModal isOpen title="Ganze Serie löschen?" message="x" onConfirm={() => {}} onCancel={() => {}} />);
        const heading = Array.from(document.body.querySelectorAll('h2')).find(
            (h) => h.textContent === 'Ganze Serie löschen?',
        );
        expect(heading).toBeDefined();
        expect(heading!.parentElement?.querySelector('[data-testid="confirm-icon"]')).not.toBeNull();
    });

    it('nutzt keine hart kodierte Gefahrfarbe', () => {
        render(<ConfirmModal isOpen title="t" message="m" onConfirm={() => {}} onCancel={() => {}} />);
        expect(document.body.innerHTML.toLowerCase()).not.toContain('#b42318');
    });
});
