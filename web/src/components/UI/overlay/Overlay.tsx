"use client";

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DT } from '@/lib/designTokens';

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

/** Open overlays, oldest first. Only the last entry reacts to Escape. */
const stack: symbol[] = [];

/**
 * Registers an overlay on the stack while `active` and calls `onEscape`
 * when it is the topmost one and Escape is pressed.
 */
export function useEscapeStack(active: boolean, onEscape: () => void) {
  const handlerRef = useRef(onEscape);
  handlerRef.current = onEscape;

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
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const active = open && mounted;
  useEscapeStack(active, onClose);

  useEffect(() => {
    if (!active || backdrop === 'none') return;
    lockScroll();
    return unlockScroll;
  }, [active, backdrop]);

  if (!active) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center p-4 sm:p-6"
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
