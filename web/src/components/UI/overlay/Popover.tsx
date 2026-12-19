"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DT } from '@/lib/designTokens';
import { useEscapeStack, useIsMounted } from './Overlay';
import { useAutoClose, type AutoCloseView } from './useAutoClose';
import { CloseRing } from './CloseRing';

const GAP = 8;
/** Gap beside the anchor for placement 'right' (the old event popover offset). */
const SIDE_GAP = 12;
const MARGIN = 8;

type Placement = 'below' | 'right';

/** Viewport position for a popover of the given size; flips left when there is no room on the right. */
function placePopover(a: DOMRect, width: number, height: number, placement: Placement) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let left: number;
  let top: number;
  if (placement === 'right') {
    left = a.right + SIDE_GAP;
    if (left + width > vw - MARGIN) left = a.left - SIDE_GAP - width;
    top = a.top;
    if (top + height > vh - MARGIN) top = vh - height - MARGIN;
  } else {
    left = a.left;
    if (left + width > vw - MARGIN) left = a.right - width;
    top = a.bottom + GAP;
    if (top + height > vh - MARGIN) top = a.top - GAP - height;
  }
  left = Math.min(Math.max(MARGIN, left), Math.max(MARGIN, vw - width - MARGIN));
  top = Math.max(MARGIN, top);
  return { top, left };
}

export interface PopoverProps {
  open: boolean;
  /** May return false to refuse an auto-close; the timer then restarts. */
  onClose: () => void | boolean;
  anchor: HTMLElement | null;
  /** 'below' (default) hangs under the anchor; 'right' sits beside it. Both flip left when out of room. */
  placement?: Placement;
  /** Closes by itself when the pointer stays away (ring shown). Default on. */
  autoClose?: boolean;
  /** No surface, ring or scrolling of its own: the children draw their cards and get the timer for their ring. */
  bare?: boolean;
  children: React.ReactNode | ((timer: AutoCloseView) => React.ReactNode);
}

export function Popover({ open, onClose, anchor, placement = 'below', autoClose = true, bare = false, children }: PopoverProps) {
  // The position remembers the anchor and placement it was computed for; a stale one is ignored.
  const [placed, setPlaced] = useState<{ anchor: HTMLElement; placement: Placement; top: number; left: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const mounted = useIsMounted();

  const active = open && mounted && anchor !== null;
  const pos = placed && anchor && placed.anchor === anchor && placed.placement === placement ? placed : null;
  useEscapeStack(active, onClose);
  const timer = useAutoClose({
    enabled: active && autoClose && pos !== null,
    targetRef: ref,
    onClose,
  });

  useLayoutEffect(() => {
    if (!active || !anchor || !ref.current) return;
    const place = () => {
      if (!ref.current) return;
      const { width, height } = ref.current.getBoundingClientRect();
      const next = placePopover(anchor.getBoundingClientRect(), width, height, placement);
      setPlaced((prev) => (
        prev && prev.anchor === anchor && prev.placement === placement && prev.top === next.top && prev.left === next.left
          ? prev
          : { anchor, placement, ...next }
      ));
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    // Content that grows or shrinks (expanded sections, pickers) is placed again.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    observer?.observe(ref.current);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      observer?.disconnect();
    };
  }, [active, anchor, placement]);

  useEffect(() => {
    if (!active) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (ref.current?.contains(target) || anchor?.contains(target)) return;
      if (
        target instanceof Element &&
        target.closest('[role="dialog"], [role="alertdialog"], [data-popover-extra]')
      ) {
        return;
      }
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
      onMouseDown={(e) => e.stopPropagation()}
      className={`fixed z-[1000] pointer-events-auto text-t2-ink ${pos ? 'animate-in fade-in zoom-in-95 duration-150' : ''} ${bare ? '' : 'border'}`.trim()}
      style={bare ? {
        top: pos?.top ?? 0,
        left: pos?.left ?? 0,
        visibility: pos ? 'visible' : 'hidden',
        fontSize: DT.overlay.bodySize,
      } : {
        top: pos?.top ?? 0,
        left: pos?.left ?? 0,
        visibility: pos ? 'visible' : 'hidden',
        background: DT.overlay.surface,
        borderColor: DT.overlay.border,
        borderRadius: DT.overlay.radius,
        boxShadow: DT.overlay.shadow,
        fontSize: DT.overlay.bodySize,
        maxHeight: 'calc(100vh - 16px)',
        overflowY: 'auto',
      }}
    >
      {autoClose && !bare && (
        <div className="absolute" style={{ top: 6, right: 6 }}>
          <CloseRing remaining={timer.remaining} ceiling={timer.ceiling} />
        </div>
      )}
      {typeof children === 'function' ? children(timer) : children}
    </div>,
    document.body,
  );
}

export default Popover;
