"use client";

import React from 'react';
import { motion } from 'framer-motion';
import { Overlay } from './Overlay';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  footer?: React.ReactNode;
  /** Maximum height of the sheet (default 90vh). */
  maxHeight?: string;
  /** Wraps children in a scrolling area (default true). Turn off when children bring their own scroll area. */
  scrollBody?: boolean;
  /** Extra classes for the sheet surface. */
  className?: string;
  /** Extra inline style for the sheet surface (colors, padding). */
  style?: React.CSSProperties;
  /** Accessible name when no title is given. */
  ariaLabel?: string;
  closeOnBackdrop?: boolean;
  children: React.ReactNode;
}

/** Bottom-anchored sheet on the shared overlay: portal, Escape stack, scroll lock. */
export function Sheet({
  open,
  onClose,
  title,
  footer,
  maxHeight = '90vh',
  scrollBody = true,
  className = '',
  style,
  ariaLabel,
  closeOnBackdrop = true,
  children,
}: SheetProps) {
  return (
    <Overlay open={open} onClose={onClose} closeOnBackdrop={closeOnBackdrop}>
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : ariaLabel}
        className={`fixed bottom-0 left-0 right-0 rounded-t-[28px] flex flex-col overflow-hidden bg-t2-surface ${className}`}
        style={{ maxHeight, ...style }}
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', stiffness: 400, damping: 40 }}
      >
        <div className="flex justify-center pt-3 pb-1 shrink-0" data-sheet-handle>
          <div className="w-10 h-1 rounded-full bg-t2-line" />
        </div>
        {title && (
          <div className="px-6 pt-3 pb-2 shrink-0">
            <h2 className="text-lg font-bold text-t2-ink">{title}</h2>
          </div>
        )}
        {scrollBody ? <div className="flex-1 min-h-0 overflow-y-auto">{children}</div> : children}
        {footer && <div className="shrink-0 px-6 py-3">{footer}</div>}
      </motion.div>
    </Overlay>
  );
}

export default Sheet;
