import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('@/lib/api', async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();
    return { ...actual, apiFetch: vi.fn(() => Promise.reject(new Error('offline'))) };
});

import FeedbackHost from '@/components/Feedback/FeedbackHost';
import { askConfirm } from '@/lib/feedback';
import { SearchOverlay } from '@/components/Workspaces/SearchOverlay';
import { TodoSplitModal } from '@/components/Todo/TodoSplitModal';
import BackupHistory from '@/components/BackupHistory';
import { CalendarImportModal } from '@/components/Calendar/CalendarImportModal';
import { VariablesModal } from '@/components/Variables/VariablesModal';
import SaveStatusMenu from '@/components/Editor/SaveStatusMenu';
import { NoteSettingsMenu } from '@/components/Workspaces/NoteSettingsMenu';
import type { TaskItem } from '@/store/useDataStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;

beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
});

afterEach(() => {
    act(() => root.unmount());
    host.remove();
});

const render = (ui: React.ReactElement) => act(() => { root.render(ui); });
const pressEscape = () => act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
const dialog = () => document.body.querySelector('[role="dialog"]');

describe('FeedbackHost question dialog', () => {
    it('resolves true on confirm and false on Escape', async () => {
        render(<FeedbackHost />);
        let answer: Promise<boolean> = Promise.resolve(false);
        act(() => { answer = askConfirm({ title: 'Löschen?', confirmLabel: 'Ja', tone: 'danger' }); });
        expect(dialog()).not.toBeNull();
        expect(document.activeElement?.textContent).toBe('Abbrechen');
        const ok = [...document.body.querySelectorAll('button')].find((b) => b.textContent === 'Ja')!;
        act(() => ok.click());
        await expect(answer).resolves.toBe(true);

        act(() => { answer = askConfirm({ title: 'Nochmal?' }); });
        pressEscape();
        await expect(answer).resolves.toBe(false);
        expect(dialog()).toBeNull();
    });
});

describe('remaining overlays open and close', () => {
    it('SearchOverlay closes on Escape', () => {
        const onClose = vi.fn();
        render(<SearchOverlay isOpen onClose={onClose} onSelectResult={() => {}} privateKey={null} publicKey={null} myId="" />);
        expect(dialog()).not.toBeNull();
        pressEscape();
        expect(onClose).toHaveBeenCalled();
    });

    it('TodoSplitModal opens on the dialog and closes on Escape', () => {
        const onClose = vi.fn();
        const parentTask = { id: 't1', title: 'Parent' } as unknown as TaskItem;
        render(<TodoSplitModal isOpen onClose={onClose} parentTask={parentTask} />);
        expect(dialog()?.textContent).toContain('Aufgabe aufteilen');
        pressEscape();
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('BackupHistory closes on Escape', () => {
        const onCancel = vi.fn();
        render(<BackupHistory fileId="f1" currentContent={{}} onRestore={() => {}} onCancel={onCancel} />);
        expect(dialog()).not.toBeNull();
        pressEscape();
        expect(onCancel).toHaveBeenCalledTimes(1);
    });

    it('CalendarImportModal closes on Escape', () => {
        const onClose = vi.fn();
        render(<CalendarImportModal isOpen onClose={onClose} />);
        expect(dialog()?.textContent).toContain('Kalender importieren');
        pressEscape();
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('VariablesModal closes on Escape', () => {
        const onClose = vi.fn();
        render(<VariablesModal isOpen onClose={onClose} />);
        expect(dialog()).not.toBeNull();
        pressEscape();
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('SaveStatusMenu hangs in a popover and closes on Escape', () => {
        const onClose = vi.fn();
        render(
            <div style={{ position: 'relative' }}>
                <SaveStatusMenu
                    fileId="f1" saveStatus="saved" isShared={false} isSharedByOwner={false}
                    isRecipient={false} isProtected={false}
                    onClose={onClose} onOpenShare={() => {}} onOpenSecurity={() => {}}
                />
            </div>,
        );
        expect(dialog()?.textContent).toContain('Dokument-Status');
        pressEscape();
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('NoteSettingsMenu hangs in a popover and closes on Escape', () => {
        const onClose = vi.fn();
        render(<div style={{ position: 'relative' }}><NoteSettingsMenu isOpen onClose={onClose} /></div>);
        expect(document.body.querySelector('[role="menu"]')).not.toBeNull();
        pressEscape();
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});
