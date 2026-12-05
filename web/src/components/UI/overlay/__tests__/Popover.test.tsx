import { describe, it, expect, vi, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Popover } from '../Popover';
import type { Editor } from '@tiptap/react';
import ReferenceEditPopover from '@/components/Editor/ReferenceEditPopover';

vi.mock('@/store/useReferenceStore', () => ({
    useReferenceStore: { getState: () => ({ updateReference: vi.fn(), removeReference: vi.fn(), addReference: vi.fn() }) },
    getReferenceById: (id: string) => ({ id, term: 'Begriff', previewText: 'Text', color: 'blue', emoji: '', sourceNoteId: null }),
}));
vi.mock('@/components/Editor/ReferenceForm', () => ({
    default: () => <form data-testid="reference-form"><input aria-label="definition" /></form>,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement | null = null;

function rect(left: number, top: number, width: number, height: number): DOMRect {
    return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect;
}

/** Lays out the anchor and the popover surface (happy-dom has no layout). */
function layout(anchor: HTMLElement, anchorRect: DOMRect, size: { width: number; height: number }) {
    return vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this === anchor) return anchorRect;
        if (this.getAttribute('role') === 'dialog') return rect(0, 0, size.width, size.height);
        return rect(0, 0, 0, 0);
    });
}

function render(ui: React.ReactElement) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => { root!.render(ui); });
}

const surface = () => document.body.querySelector('[role="dialog"]') as HTMLElement;

afterEach(() => {
    act(() => { root?.unmount(); });
    host?.remove();
    root = null;
    host = null;
    vi.restoreAllMocks();
    document.body.innerHTML = '';
});

describe('Popover placement', () => {
    it('Anker am rechten Rand: Popover klappt nach links', () => {
        const anchor = document.createElement('span');
        document.body.appendChild(anchor);
        layout(anchor, rect(1000, 100, 0, 0), { width: 300, height: 200 });
        render(<Popover open anchor={anchor} onClose={() => {}} autoClose={false}>Inhalt</Popover>);
        const left = parseFloat(surface().style.left);
        expect(left + 300).toBeLessThanOrEqual(1000);
        expect(left).toBeGreaterThanOrEqual(8);
    });

    it('placement right: ohne Platz rechts links neben dem Anker', () => {
        const anchor = document.createElement('div');
        document.body.appendChild(anchor);
        layout(anchor, rect(800, 100, 200, 40), { width: 300, height: 200 });
        render(<Popover open anchor={anchor} placement="right" onClose={() => {}} autoClose={false}>Inhalt</Popover>);
        const left = parseFloat(surface().style.left);
        expect(left + 300).toBeLessThanOrEqual(800);
        expect(surface().style.top).toBe('100px');
    });

    it('placement right: mit Platz rechts rechts neben dem Anker', () => {
        const anchor = document.createElement('div');
        document.body.appendChild(anchor);
        layout(anchor, rect(100, 100, 200, 40), { width: 300, height: 200 });
        render(<Popover open anchor={anchor} placement="right" onClose={() => {}} autoClose={false}>Inhalt</Popover>);
        expect(parseFloat(surface().style.left)).toBeGreaterThanOrEqual(300);
    });

    it('höher als der Viewport: max-height mit Scroll, oben im Viewport', () => {
        const anchor = document.createElement('div');
        document.body.appendChild(anchor);
        layout(anchor, rect(100, 500, 200, 40), { width: 300, height: 2000 });
        render(<Popover open anchor={anchor} placement="right" onClose={() => {}} autoClose={false}>Inhalt</Popover>);
        expect(surface().style.maxHeight).toBe('calc(100vh - 16px)');
        expect(surface().style.overflowY).toBe('auto');
        expect(parseFloat(surface().style.top)).toBeGreaterThanOrEqual(8);
    });
});

describe('ReferenceEditPopover', () => {
    it('ist ein Formular ohne Auto-Close: Maus 10 s weit weg schließt es nicht', () => {
        vi.useFakeTimers();
        try {
            render(<ReferenceEditPopover editor={{} as Editor} />);
            act(() => {
                window.dispatchEvent(new CustomEvent('tide:reference-edit', { detail: { id: 'r1', rect: { left: 10, top: 10, bottom: 20 } } }));
            });
            expect(document.querySelector('[data-testid="reference-form"]')).not.toBeNull();
            act(() => { window.dispatchEvent(new PointerEvent('pointermove', { clientX: 1000, clientY: 700, pointerType: 'mouse' })); });
            act(() => { vi.advanceTimersByTime(10000); });
            expect(document.querySelector('[data-testid="reference-form"]')).not.toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });
});
