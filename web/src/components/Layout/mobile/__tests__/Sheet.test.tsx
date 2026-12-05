import { afterEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { mount, flush } from '@/components/UI/overlay/__tests__/dialogTestHelpers';
import { Sheet } from '@/components/UI/overlay';
import BottomSheet from '../../BottomSheet';

const roots: Root[] = [];
const open = async (el: React.ReactElement) => { const r = await mount(el); roots.push(r); return r; };
afterEach(async () => {
    await act(async () => { roots.splice(0).forEach((r) => r.unmount()); });
    document.body.innerHTML = '';
    document.body.style.overflow = '';
});

const longContent = <div data-testid="long" style={{ height: 4000 }}>lang</div>;

describe('Sheet', () => {
    it('lets the content area scroll', async () => {
        await open(<Sheet open onClose={() => {}} title="Titel">{longContent}</Sheet>);
        const content = document.querySelector('[data-testid="long"]')!.parentElement as HTMLElement;
        expect(content.className).toContain('overflow-y-auto');
    });

    it('locks body scroll while open and releases it on close', async () => {
        const root = await open(<Sheet open onClose={() => {}} title="T">{longContent}</Sheet>);
        expect(document.body.style.overflow).toBe('hidden');
        await act(async () => root.render(<Sheet open={false} onClose={() => {}} title="T">{longContent}</Sheet>));
        await flush();
        expect(document.body.style.overflow).not.toBe('hidden');
    });

    it('closes on Escape', async () => {
        const onClose = vi.fn();
        await open(<Sheet open onClose={onClose} title="T">{longContent}</Sheet>);
        await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('renders title, footer and the grab handle bottom-anchored', async () => {
        await open(<Sheet open onClose={() => {}} title="Mein Titel" footer={<button>Ok</button>}>x</Sheet>);
        const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
        expect(dialog.className).toContain('bottom-0');
        expect(dialog.textContent).toContain('Mein Titel');
        expect(dialog.textContent).toContain('Ok');
        expect(dialog.querySelector('[data-sheet-handle]')).not.toBeNull();
    });

    it('BottomSheet keeps its props and wraps Sheet', async () => {
        const onClose = vi.fn();
        await open(<BottomSheet isOpen onClose={onClose} title="Alt" snapHeight="50vh">inhalt</BottomSheet>);
        const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
        expect(dialog.textContent).toContain('Alt');
        expect(dialog.style.maxHeight).toBe('50vh');
        await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
        expect(onClose).toHaveBeenCalled();
    });
});
