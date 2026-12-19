"use client";

import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { DT } from '@/lib/designTokens';

const noopSubscribe = () => () => {};

/** False during server rendering and the hydration pass, true on the client afterwards. */
export function useIsMounted(): boolean {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

let scrollLocks = 0;
let savedOverflow = '';

function lockScroll() {
  if (scrollLocks++ === 0) {
    savedOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
}

function unlockScroll() {
  if (--scrollLocks === 0) document.body.style.overflow = savedOverflow;
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Open overlays, oldest first. Only the last entry reacts to Escape. */
const stack: symbol[] = [];

/**
 * Registers an overlay on the stack while `active` and calls `onEscape`
 * when it is the topmost one and Escape is pressed.
 */
export function useEscapeStack(active: boolean, onEscape: () => void) {
  const handlerRef = useRef(onEscape);
  useLayoutEffect(() => { handlerRef.current = onEscape; });

  useEffect(() => {
    if (!active) return;
    const id = Symbol('overlay');
    stack.push(id);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || stack[stack.length - 1] !== id) return;
      handlerRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      const index = stack.indexOf(id);
      if (index !== -1) stack.splice(index, 1);
    };
  }, [active]);
}

export interface OverlayProps {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  closeOnBackdrop?: boolean;
  /** 'none' keeps the layer transparent and does not lock body scroll. Default 'dim'. */
  backdrop?: 'dim' | 'none';
}

export function Overlay({ open, onClose, children, closeOnBackdrop = true, backdrop = 'dim' }: OverlayProps) {
  const mounted = useIsMounted();

  const active = open && mounted;
  useEscapeStack(active, onClose);

  // Focus: remember the opener while rendering the open state (before any autoFocus inside moves focus),
  // move focus inside on open, give it back on close. Tab trapping is not done here.
  const containerRef = useRef<HTMLDivElement>(null);
  const [opener, setOpener] = useState<Element | null>(null);
  const [wasActive, setWasActive] = useState(false);
  if (active !== wasActive) {
    setWasActive(active);
    if (active) setOpener(document.activeElement);
  }

  useEffect(() => {
    const container = containerRef.current;
    if (!active || !container) return;
    if (!container.contains(document.activeElement)) {
      const first = container.querySelector<HTMLElement>(FOCUSABLE);
      // A text field would raise the iOS keyboard on open: focus the layer instead.
      const isField = first instanceof HTMLInputElement || first instanceof HTMLTextAreaElement || first instanceof HTMLSelectElement;
      (first && !isField ? first : container).focus({ preventScroll: true });
    }
    return () => {
      const current = document.activeElement;
      const lost = !current || current === document.body || container.contains(current);
      if (lost && opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [active, opener]);

  useEffect(() => {
    if (!active || backdrop === 'none') return;
    lockScroll();
    return unlockScroll;
  }, [active, backdrop]);

  if (!active) return null;

  return createPortal(
    <div
      ref={containerRef}
      tabIndex={-1}
      className="fixed inset-0 z-[1000] flex items-center justify-center p-4 sm:p-6 outline-none animate-in fade-in duration-150"
      style={{ background: backdrop === 'dim' ? DT.overlay.backdrop : 'transparent' }}
      onClick={closeOnBackdrop ? onClose : undefined}
    >
      <div onClick={(e) => e.stopPropagation()} className="contents">
        {children}
      </div>
    </div>,
    document.body,
  );
}

export default Overlay;
