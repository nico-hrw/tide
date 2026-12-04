'use client';

import { useEffect, useRef, type RefObject } from 'react';
import { distanceToRect, getMousePos, trackMouse } from '@/lib/mousePosition';
import { defaultPopupTimerConfig, initialPopupTimer, popupTimerProgress, stepPopupTimer } from '@/lib/popupTimer';

interface UsePopupTimerOptions {
    /** The popup element(s). Flyouts inside them mark themselves with `data-popup-part` and count as part of the popup. */
    refs: RefObject<HTMLElement | null>[];
    /** Called when a timer has run out or the user clicks outside. May refuse by doing nothing; the timer then restarts. */
    onExpire: () => void;
    enabled?: boolean;
    /** Timer A (reactive) in ms: from "mouse far away" until closing */
    duration?: number;
    /** Timer B (ceiling) in ms: total open time, independent of the mouse */
    ceiling?: number;
}

export const POPUP_RING_RADIUS = { reactive: 7, ceiling: 3.5 } as const;

function isTextField(el: Element | null): boolean {
    if (!el) return false;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable;
}

/** Flyouts and open lists inside a popup belong to it, even where they reach beyond its box. */
const PART_SELECTOR = '[data-popup-part],[role="listbox"],[role="menu"]';

function rectsOf(el: HTMLElement): DOMRect[] {
    const parts = Array.from(el.querySelectorAll<HTMLElement>(PART_SELECTOR));
    return [el.getBoundingClientRect(), ...parts.map((p) => p.getBoundingClientRect())];
}

/**
 * The one close-timer system for popups, menus and messages (see lib/popupTimer.ts). Two timers: A reacts to the
 * mouse, B is a lenient ceiling. Put `reactiveRef` / `ceilingRef` on the two circles of <PopupTimerRing>; they are
 * updated every frame without re-rendering. Holds while a text field inside the popup has focus, never expires
 * without a mouse (touch), and a click outside the popup closes it right away.
 */
export function usePopupTimer({ refs, onExpire, enabled = true, duration = 2200, ceiling = 5000 }: UsePopupTimerOptions) {
    const reactiveRef = useRef<SVGCircleElement>(null);
    const ceilingRef = useRef<SVGCircleElement>(null);
    const latest = useRef({ refs, onExpire });
    useEffect(() => {
        latest.current = { refs, onExpire };
    });

    useEffect(() => {
        if (!enabled) return;
        trackMouse();
        const cfg = defaultPopupTimerConfig(duration, ceiling);
        let state = initialPopupTimer(cfg);
        let shownA = 1; // eased ring values, so they glide instead of jumping
        let shownB = 1;
        let last = performance.now();
        let raf = 0;

        const setRing = (el: SVGCircleElement | null, r: number, value: number) => {
            if (!el) return;
            const c = 2 * Math.PI * r;
            el.style.strokeDasharray = String(c);
            el.style.strokeDashoffset = String(c * (1 - value));
        };

        const onPointerDown = (e: MouseEvent) => {
            const target = e.target as Node | null;
            const inside = latest.current.refs.some((r) => {
                const el = r.current;
                return el !== null && target !== null && el.contains(target);
            });
            const inPart = target instanceof Element && target.closest(PART_SELECTOR) !== null;
            if (!inside && !inPart) latest.current.onExpire();
        };
        document.addEventListener('mousedown', onPointerDown, true);

        const tick = (now: number) => {
            const dt = Math.min(now - last, 100); // a background tab must not burn the timer in one step
            last = now;
            const els = latest.current.refs.map((r) => r.current).filter((el): el is HTMLElement => el !== null);
            const mouse = getMousePos();
            let distance: number | null = null;
            if (mouse && els.length > 0) {
                distance = Math.min(...els.flatMap(rectsOf).map((r) => distanceToRect(mouse, r)));
            }
            const active = document.activeElement;
            const hold = els.some((el) => active !== null && el.contains(active) && isTextField(active));
            const r = stepPopupTimer(state, dt, distance, cfg, hold);
            state = r.state;
            if (r.expired) {
                // Closing may be refused (e.g. a question is pending); then the timers start over instead of freezing.
                latest.current.onExpire();
                state = initialPopupTimer(cfg);
                shownA = 1;
                shownB = 1;
            }
            const target = popupTimerProgress(state, cfg);
            const ease = 1 - Math.exp(-dt / 120);
            shownA += (target.reactive - shownA) * ease;
            shownB += (target.ceiling - shownB) * ease;
            setRing(reactiveRef.current, POPUP_RING_RADIUS.reactive, shownA);
            setRing(ceilingRef.current, POPUP_RING_RADIUS.ceiling, shownB);
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => {
            cancelAnimationFrame(raf);
            document.removeEventListener('mousedown', onPointerDown, true);
        };
    }, [enabled, duration, ceiling]);

    return { reactiveRef, ceilingRef };
}
