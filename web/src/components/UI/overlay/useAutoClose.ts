"use client";

import { useEffect, useRef, useState, type RefObject } from 'react';

/** Starting values from the popup spec ("Schließmechanismus"); tune against real mouse movement. */
export const AUTO_CLOSE = {
  baseMs: 3000,
  nearPx: 24,
  graceS: 0.75,
  distDivisor: 200,
  speedAwayDivisor: 500,
  speedTowardDivisor: 300,
} as const;

/** Longest time step per frame; a hidden tab must not drain both timers in one step. */
const MAX_DT_S = 0.1;

/** Re-render only when a displayed value moved by more than this fraction. */
const RENDER_EPSILON = 0.002;

export interface AutoCloseState {
  /** Reactive timer in seconds. */
  R: number;
  /** Ceiling in seconds. */
  C: number;
}

export function createAutoCloseState(baseS: number): AutoCloseState {
  return { R: baseS, C: baseS };
}

/**
 * Advances both timers by dt seconds.
 * d: distance of the pointer to the target in px (0 = inside).
 * rate: signed px/s change of d (positive = moving away).
 * Returns true when the popup should close.
 */
export function stepAutoClose(s: AutoCloseState, dt: number, d: number, rate: number): boolean {
  if (d <= AUTO_CLOSE.nearPx) {
    if (d === 0 && s.C < AUTO_CLOSE.graceS) s.C = AUTO_CLOSE.graceS;
    s.R = Math.min(s.R, s.C);
    return false;
  }
  if (rate < 0) {
    s.R += Math.min(1, -rate / AUTO_CLOSE.speedTowardDivisor) * dt;
  } else {
    s.R -= (1 + d / AUTO_CLOSE.distDivisor + rate / AUTO_CLOSE.speedAwayDivisor) * dt;
  }
  s.C -= dt;
  s.R = Math.max(0, Math.min(s.R, s.C));
  return s.C <= 0 || s.R <= 0;
}

export function distanceToRect(x: number, y: number, r: DOMRect): number {
  const dx = Math.max(r.left - x, 0, x - r.right);
  const dy = Math.max(r.top - y, 0, y - r.bottom);
  return Math.hypot(dx, dy);
}

export interface UseAutoCloseOptions {
  enabled: boolean;
  targetRef: RefObject<HTMLElement | null>;
  /** Return false to refuse the close: R and C then start again from the base value. */
  onClose: () => void | boolean;
  baseMs?: number;
}

export interface AutoCloseView {
  /** R / base, 0..1: the filled arc of the ring. */
  remaining: number;
  /** C / base, 0..1: the area beyond it is the dashed track. */
  ceiling: number;
}

export function useAutoClose({
  enabled,
  targetRef,
  onClose,
  baseMs = AUTO_CLOSE.baseMs,
}: UseAutoCloseOptions): AutoCloseView {
  const [view, setView] = useState<AutoCloseView>({ remaining: 1, ceiling: 1 });
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });

  useEffect(() => {
    if (!enabled) return;
    const baseS = baseMs / 1000;
    const state = createAutoCloseState(baseS);
    let pointer: { x: number; y: number } | null = null;
    // Touch guard: nothing drains until a real mouse has moved (touch devices never expire).
    let mouseSeen = false;
    let prevD: number | null = null;
    let last = performance.now();
    let frame = 0;
    let shown: AutoCloseView = { remaining: 1, ceiling: 1 };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') mouseSeen = true;
      pointer = { x: e.clientX, y: e.clientY };
    };

    const tick = (now: number) => {
      const dt = Math.min(MAX_DT_S, Math.max(0, (now - last) / 1000));
      last = now;
      const el = targetRef.current;
      // Hold while no mouse was seen yet or while focus is inside (typing).
      const focusInside = !!el && el.contains(document.activeElement);
      if (!mouseSeen || focusInside) {
        prevD = null;
        frame = requestAnimationFrame(tick);
        return;
      }
      let d = AUTO_CLOSE.nearPx + 1;
      if (el && pointer) {
        const { x, y } = pointer;
        // Parts placed outside the box itself (a side card) count as the popup too.
        const parts = [el, ...Array.from(el.querySelectorAll<HTMLElement>('[data-popover-extra]'))];
        d = Math.min(...parts.map((p) => distanceToRect(x, y, p.getBoundingClientRect())));
      }
      const rate = dt > 0 && prevD !== null ? (d - prevD) / dt : 0;
      prevD = d;

      if (dt > 0 && stepAutoClose(state, dt, d, rate)) {
        setView({ remaining: 0, ceiling: Math.max(0, state.C / baseS) });
        if (onCloseRef.current() !== false) return;
        // Refused: start again from full.
        state.R = baseS;
        state.C = baseS;
        prevD = null;
        shown = { remaining: 1, ceiling: 1 };
        setView(shown);
        frame = requestAnimationFrame(tick);
        return;
      }
      const next = { remaining: state.R / baseS, ceiling: state.C / baseS };
      if (
        Math.abs(next.remaining - shown.remaining) > RENDER_EPSILON ||
        Math.abs(next.ceiling - shown.ceiling) > RENDER_EPSILON
      ) {
        shown = next;
        setView(next);
      }
      frame = requestAnimationFrame(tick);
    };

    window.addEventListener('pointermove', onMove);
    frame = requestAnimationFrame(tick);
    return () => {
      window.removeEventListener('pointermove', onMove);
      cancelAnimationFrame(frame);
      // Start the next run from full, so a stale ring is not shown while the timer is off.
      setView({ remaining: 1, ceiling: 1 });
    };
  }, [enabled, baseMs, targetRef]);

  return view;
}
