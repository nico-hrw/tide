"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DT } from '@/lib/designTokens';
import { useEscapeStack } from './Overlay';
import { useAutoClose } from './useAutoClose';
import { CloseRing } from './CloseRing';

const GAP = 8;
const MARGIN = 8;

export interface PopoverProps {
  open: boolean;
  onClose: () => void;
  anchor: HTMLElement | null;
  /** Closes by itself when the pointer stays away (ring shown). Default on. */
  autoClose?: boolean;
  children: React.ReactNode;
}

export function Popover({ open, onClose, anchor, autoClose = true, children }: PopoverProps) {
  const [mounted, setMounted] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => setMounted(true), []);

  const active = open && mounted && anchor !== null;
  useEscapeStack(active, onClose);
  const timer = useAutoClose({
    enabled: active && autoClose && pos !== null,
    targetRef: ref,
    onClose,
  });

  useLayoutEffect(() => {
    setPos(null);
    if (!active || !anchor || !ref.current) return;
    const place = () => {
      if (!ref.current) return;
      const a = anchor.getBoundingClientRect();
      const { width, height } = ref.current.getBoundingClientRect();
      let top = a.bottom + GAP;
      if (top + height > window.innerHeight - MARGIN) top = Math.max(MARGIN, a.top - GAP - height);
      const left = Math.min(Math.max(MARGIN, a.left), Math.max(MARGIN, window.innerWidth - width - MARGIN));
      setPos({ top, left });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [active, anchor]);

  useEffect(() => {
    if (!active) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (ref.current?.contains(target) || anchor?.contains(target)) return;
      onClose();
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [active, anchor, onClose]);

  if (!active) return null;

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      className="fixed z-[1000] border text-t2-ink"
      style={{
        top: pos?.top ?? 0,
        left: pos?.left ?? 0,
        visibility: pos ? 'visible' : 'hidden',
        background: DT.overlay.surface,
        borderColor: DT.overlay.border,
        borderRadius: DT.overlay.radius,
        boxShadow: DT.overlay.shadow,
        fontSize: DT.overlay.bodySize,
      }}
    >
      {autoClose && (
        <div className="absolute" style={{ top: 6, right: 6 }}>
          <CloseRing remaining={timer.remaining} ceiling={timer.ceiling} />
        </div>
      )}
      {children}
    </div>,
    document.body,
  );
}

export default Popover;
