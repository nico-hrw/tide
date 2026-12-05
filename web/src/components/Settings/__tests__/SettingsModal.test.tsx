import { describe, it, expect, vi, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useReportBusy } from '../ui/busy';

let reportSaving = true;
vi.mock('../pages/AboutPage', () => ({
    AboutPage: () => {
        useReportBusy(reportSaving);
        return <div>speichert</div>;
    },
}));

import SettingsModal from '../SettingsModal';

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
    reportSaving = true;
    act(() => { root?.unmount(); });
    host?.remove();
    root = null;
    host = null;
});

describe('SettingsModal', () => {
    it('Escape während ein Speichervorgang läuft (isBusy) schließt die Einstellungen nicht', () => {
        const onClose = vi.fn();
        render(<SettingsModal isOpen onClose={onClose} initialTab="about" enabledExtensions={[]} onToggleExtension={() => {}} />);
        pressEscape();
        expect(onClose).not.toHaveBeenCalled();
    });

    it('Escape schließt die Einstellungen, wenn nichts speichert', () => {
        reportSaving = false;
        const onClose = vi.fn();
        render(<SettingsModal isOpen onClose={onClose} initialTab="about" enabledExtensions={[]} onToggleExtension={() => {}} />);
        pressEscape();
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});
