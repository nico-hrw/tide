import { afterEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { mount } from '@/components/UI/overlay/__tests__/dialogTestHelpers';
vi.mock('framer-motion', async () => {
    const React = await import('react');
    const MOTION_PROPS = ['initial', 'animate', 'exit', 'transition'];
    const strip = (props: Record<string, unknown>) => Object.fromEntries(Object.entries(props).filter(([k]) => !MOTION_PROPS.includes(k)));
    return {
        motion: { div: (props: Record<string, unknown>) => React.createElement('div', strip(props)) },
        AnimatePresence: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
    };
});

import { Overlay } from '@/components/UI/overlay';
import { MobileFilterPopover } from '../MobileFilterPopover';
import { EventSheet } from '../MobileBottomSheets';

const roots: Root[] = [];
const open = async (el: React.ReactElement) => { const r = await mount(el); roots.push(r); return r; };
afterEach(async () => {
    await act(async () => { roots.splice(0).forEach((r) => r.unmount()); });
    document.body.innerHTML = '';
    document.body.style.overflow = '';
});

describe('non-modal mobile layers', () => {
    it('Overlay backdrop none is transparent and does not lock scroll', async () => {
        await open(<Overlay open onClose={() => {}} backdrop="none"><div>x</div></Overlay>);
        const layer = document.body.querySelector('div.fixed') as HTMLElement;
        expect(layer.style.background).toBe('transparent');
        expect(document.body.style.overflow).not.toBe('hidden');
    });

    it('filter popover has no dim backdrop and no scroll lock', async () => {
        await open(<MobileFilterPopover isOpen onClose={() => {}} selectedPriority={null} selectedStatus={null} dateFilter="all" selectedTag={null} />);
        const layer = document.body.querySelector('div.fixed.inset-0') as HTMLElement;
        expect(layer.style.background).toBe('transparent');
        expect(document.body.style.overflow).not.toBe('hidden');
    });

    it('EventSheet has no backdrop, no scroll lock, and ignores Escape', async () => {
        const onDismiss = vi.fn();
        await open(<EventSheet event={{ id: 'e', title: 'T', start: new Date().toISOString() }} now={new Date()} onDelete={() => {}} onDismiss={onDismiss} />);
        expect(document.body.style.overflow).not.toBe('hidden');
        expect(document.body.querySelector('div.fixed.inset-0')).toBeNull();
        await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
        expect(onDismiss).not.toHaveBeenCalled();
    });
});
