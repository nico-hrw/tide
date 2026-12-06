import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import React, { act, useMemo, useState } from 'react';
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

    it('schnellere Bewegung bei gleichem Abstand leert R stärker', () => {
        const slow = createAutoCloseState(6);
        const fast = createAutoCloseState(6);
        stepAutoClose(slow, 0.1, 100, 100);
        stepAutoClose(fast, 0.1, 100, 3000);
        expect(fast.R).toBeLessThan(slow.R);
    });

    it('größerer Abstand bei gleicher Geschwindigkeit leert R stärker', () => {
        const near = createAutoCloseState(6);
        const far = createAutoCloseState(6);
        stepAutoClose(near, 0.1, 50, 500);
        stepAutoClose(far, 0.1, 800, 500);
        expect(far.R).toBeLessThan(near.R);
    });

    it('R wird beim Zurückkehren auf C begrenzt', () => {
        const s = createAutoCloseState(6);
        s.C = 2;
        stepAutoClose(s, 0.1, 100, -3000);
        expect(s.R).toBeLessThanOrEqual(s.C);
    });

    it('gibt true zurück, wenn R oder C 0 erreicht, sonst false', () => {
        const a = createAutoCloseState(6);
        expect(stepAutoClose(a, 0.1, 100, 0)).toBe(false);
        const r = createAutoCloseState(6);
        r.R = 0.05;
        expect(stepAutoClose(r, 0.1, 100, 0)).toBe(true);
        const c = createAutoCloseState(6);
        c.C = 0.05;
        expect(stepAutoClose(c, 0.1, 100, -3000)).toBe(true);
    });

    it('C ist der erste Timer, der schließt: Schließzeit entspricht der Basis', () => {
        const s = createAutoCloseState(6);
        let t = 0;
        let closed = false;
        while (!closed && t < 10) {
            closed = stepAutoClose(s, 0.01, 1000, -600);
            t += 0.01;
        }
        expect(closed).toBe(true);
        expect(t).toBeCloseTo(6, 1);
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

    function Probe({ enabled, onClose }: { enabled: boolean; onClose: () => void | boolean }) {
        const [el, setEl] = useState<HTMLDivElement | null>(null);
        const targetRef = useMemo(() => ({ current: el }), [el]);
        const view = useAutoClose({ enabled, targetRef, onClose });
        return React.createElement('div', { ref: setEl, 'data-remaining': view.remaining, 'data-ceiling': view.ceiling },
            React.createElement('input', { 'aria-label': 'feld' }));
    }

    function render(enabled: boolean, onClose: () => void | boolean) {
        host = document.createElement('div');
        document.body.appendChild(host);
        root = createRoot(host);
        act(() => { root!.render(React.createElement(Probe, { enabled, onClose })); });
    }

    /** happy-dom lays nothing out: the target rect is 0/0/0/0, so (x, 0) is x px away. */
    function pointerMove(x: number, pointerType = 'mouse') {
        act(() => { window.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: 0, pointerType })); });
    }

    const probe = () => host!.querySelector('div') as HTMLElement;

    it('ruft onClose einmal, wenn R nach der ersten Mausbewegung 0 erreicht', () => {
        const onClose = vi.fn();
        render(true, onClose);
        pointerMove(AUTO_CLOSE.nearPx + 1);
        act(() => { vi.advanceTimersByTime(2000); });
        expect(onClose).not.toHaveBeenCalled();
        act(() => { vi.advanceTimersByTime(1000); });
        expect(onClose).toHaveBeenCalledTimes(1);
        act(() => { vi.advanceTimersByTime(3000); });
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('Touch-Schutz: ohne Maus-pointermove läuft nichts ab (10 s)', () => {
        const onClose = vi.fn();
        render(true, onClose);
        act(() => { vi.advanceTimersByTime(10000); });
        expect(onClose).not.toHaveBeenCalled();
        expect(Number(probe().dataset.remaining)).toBe(1);
    });

    it('Touch-Schutz: pointermove von Touch startet den Timer nicht', () => {
        const onClose = vi.fn();
        render(true, onClose);
        pointerMove(1000, 'touch');
        act(() => { vi.advanceTimersByTime(10000); });
        expect(onClose).not.toHaveBeenCalled();
    });

    it('Fokus im Overlay pausiert R und C; verlässt der Fokus es, läuft der Timer weiter', () => {
        const onClose = vi.fn();
        render(true, onClose);
        const input = probe().querySelector('input') as HTMLInputElement;
        act(() => { input.focus(); });
        pointerMove(1000);
        act(() => { vi.advanceTimersByTime(10000); });
        expect(onClose).not.toHaveBeenCalled();
        expect(Number(probe().dataset.remaining)).toBe(1);
        act(() => { input.blur(); });
        act(() => { vi.advanceTimersByTime(10000); });
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('onClose gibt false zurück: R und C springen auf voll und der Timer läuft neu', () => {
        const onClose = vi.fn(() => false);
        render(true, onClose);
        pointerMove(1000);
        let steps = 0;
        while (onClose.mock.calls.length === 0 && steps++ < 1000) act(() => { vi.advanceTimersByTime(16); });
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(Number(probe().dataset.remaining)).toBe(1);
        expect(Number(probe().dataset.ceiling)).toBe(1);
        act(() => { vi.advanceTimersByTime(7000); });
        expect(onClose.mock.calls.length).toBeGreaterThan(1);
    });

    it('räumt beim Unmount Listener und Animation-Frame auf', () => {
        const remove = vi.spyOn(window, 'removeEventListener');
        const cancel = vi.spyOn(globalThis, 'cancelAnimationFrame');
        render(true, vi.fn());
        act(() => { root!.unmount(); });
        root = null;
        expect(remove.mock.calls.some(([type]) => type === 'pointermove')).toBe(true);
        expect(cancel).toHaveBeenCalled();
        remove.mockRestore();
        cancel.mockRestore();
    });

    it('enabled auf false stoppt onClose', () => {
        const onClose = vi.fn();
        render(true, onClose);
        pointerMove(AUTO_CLOSE.nearPx + 1);
        act(() => { vi.advanceTimersByTime(2000); });
        act(() => { root!.render(React.createElement(Probe, { enabled: false, onClose })); });
        act(() => { vi.advanceTimersByTime(10000); });
        expect(onClose).not.toHaveBeenCalled();
    });

    it('ruft onClose nicht auf, solange enabled false ist', () => {
        const onClose = vi.fn();
        render(false, onClose);
        act(() => { vi.advanceTimersByTime(10000); });
        expect(onClose).not.toHaveBeenCalled();
    });
});
