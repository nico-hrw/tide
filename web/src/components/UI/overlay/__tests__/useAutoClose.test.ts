import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import React, { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useAutoClose, stepAutoClose, createAutoCloseState, AUTO_CLOSE } from '../useAutoClose';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('stepAutoClose', () => {
    it('Entfernen mit hoher Geschwindigkeit: R sinkt schneller als die Echtzeit', () => {
        const s = createAutoCloseState(6);
        stepAutoClose(s, 0.1, 100, 2000);
        expect(6 - s.R).toBeGreaterThan(0.1);
    });

    it('Zurückkehren: R steigt, aber langsamer als es sank', () => {
        const s = createAutoCloseState(6);
        stepAutoClose(s, 0.1, 100, 2000);
        const drained = 6 - s.R;
        const before = s.R;
        stepAutoClose(s, 0.1, 100, -2000);
        const refilled = s.R - before;
        expect(refilled).toBeGreaterThan(0);
        expect(refilled).toBeLessThan(drained);
    });

    it('Nah am Popup (d <= 24 px): R und C bleiben stehen', () => {
        const s = createAutoCloseState(6);
        stepAutoClose(s, 0.1, 100, 2000);
        const { R, C } = s;
        stepAutoClose(s, 0.5, AUTO_CLOSE.nearPx, 2000);
        expect(s.R).toBe(R);
        expect(s.C).toBe(C);
    });

    it('Auf dem Popup mit C < 0,75 s: C wird auf 0,75 s gesetzt', () => {
        const s = createAutoCloseState(6);
        s.C = 0.2;
        s.R = 0.2;
        stepAutoClose(s, 0.016, 0, 0);
        expect(s.C).toBe(AUTO_CLOSE.graceS);
    });

    it('R wird auf C begrenzt und C läuft in Echtzeit ab', () => {
        const s = createAutoCloseState(6);
        stepAutoClose(s, 1, 100, 0);
        expect(s.C).toBeCloseTo(5, 5);
        expect(s.R).toBeLessThanOrEqual(s.C);
    });
});

describe('useAutoClose', () => {
    let root: Root | null = null;
    let host: HTMLElement | null = null;

    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => {
        act(() => { root?.unmount(); });
        host?.remove();
        root = null;
        host = null;
        vi.useRealTimers();
    });

    function Probe({ enabled, onClose }: { enabled: boolean; onClose: () => void }) {
        const ref = useRef<HTMLDivElement>(null);
        useAutoClose({ enabled, targetRef: ref, onClose });
        return React.createElement('div', { ref });
    }

    function render(enabled: boolean, onClose: () => void) {
        host = document.createElement('div');
        document.body.appendChild(host);
        root = createRoot(host);
        act(() => { root!.render(React.createElement(Probe, { enabled, onClose })); });
    }

    it('ruft onClose einmal, wenn C ohne Mausbewegung 0 erreicht', () => {
        const onClose = vi.fn();
        render(true, onClose);
        act(() => { vi.advanceTimersByTime(5000); });
        expect(onClose).not.toHaveBeenCalled();
        act(() => { vi.advanceTimersByTime(2000); });
        expect(onClose).toHaveBeenCalledTimes(1);
        act(() => { vi.advanceTimersByTime(3000); });
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('ruft onClose nicht auf, solange enabled false ist', () => {
        const onClose = vi.fn();
        render(false, onClose);
        act(() => { vi.advanceTimersByTime(10000); });
        expect(onClose).not.toHaveBeenCalled();
    });
});
