"use client";

import React, { useId, useRef } from 'react';
import { X } from 'lucide-react';
import { DT } from '@/lib/designTokens';
import { Overlay } from './Overlay';
import { useAutoClose } from './useAutoClose';
import { CloseRing } from './CloseRing';

const SIZE_CLASS = {
  sm: 'max-w-[360px]',
  md: 'max-w-[520px]',
  lg: 'max-w-[720px]',
  xl: 'max-w-[1060px]',
} as const;

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  footer?: React.ReactNode;
  size?: keyof typeof SIZE_CLASS;
  /** While true, Escape and backdrop clicks do not close the dialog. */
  isBusy?: boolean;
  /** Rendered right of the title, in the title row. */
  icon?: React.ReactNode;
  /** Closes by itself when the pointer stays away (ring shown). Default off. */
  autoClose?: boolean;
  /** Shows an X close button (default true). Ignored while autoClose is on. */
  showCloseButton?: boolean;
  /** Extra classes for the dialog surface. */
  className?: string;
  /** Extra classes for the body area. */
  bodyClassName?: string;
  /** Renders children directly on the surface, without head, body and footer areas. `title` is then only the accessible name. */
  bare?: boolean;
  children: React.ReactNode;
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  footer,
  size = 'md',
  isBusy = false,
  icon,
  autoClose = false,
  showCloseButton = true,
  className = '',
  bodyClassName = '',
  bare = false,
  children,
}: DialogProps) {
  const ref = useRef<HTMLDivElement>(null);
  const timer = useAutoClose({
    enabled: open && autoClose && !isBusy,
    targetRef: ref,
    onClose,
  });
  const titleId = useId();
  const descriptionId = useId();
  const { padding } = DT.overlay;

  return (
    <Overlay open={open} onClose={isBusy ? () => {} : onClose} closeOnBackdrop={!isBusy}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={bare && typeof title === 'string' ? title : undefined}
        aria-labelledby={!bare && title ? titleId : undefined}
        aria-describedby={description ? descriptionId : undefined}
        aria-busy={isBusy || undefined}
        className={`relative w-full ${SIZE_CLASS[size]} max-h-[calc(100vh-64px)] flex flex-col overflow-hidden border animate-in fade-in zoom-in-95 duration-150 ${className}`.trim()}
        style={{
          background: DT.overlay.surface,
          borderColor: DT.overlay.border,
          borderRadius: DT.overlay.radius,
          boxShadow: DT.overlay.shadow,
        }}
      >
        {/* Ring and X share the top 6 / right 6 corner: autoClose shows the ring, otherwise the X. */}
        {bare ? (
          children
        ) : (
          <>
            {autoClose ? (
              <div className="absolute" style={{ top: 6, right: 6 }}>
                <CloseRing remaining={timer.remaining} ceiling={timer.ceiling} />
              </div>
            ) : (
              showCloseButton && (
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isBusy}
                  aria-label="Close dialog"
                  className="absolute flex items-center justify-center border cursor-pointer text-t2-ink transition-all duration-150 hover:bg-t2-hover active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed"
                  style={{
                    top: 6,
                    right: 6,
                    width: 44,
                    height: 44,
                    borderRadius: 12,
                    borderColor: DT.overlay.border,
                  }}
                >
                  <X size={20} strokeWidth={1.7} />
                </button>
              )
            )}
            <div className="shrink-0" style={{ padding: padding.head }}>
              <div className="flex items-center justify-between gap-4">
                {title && (
                  <h2
                    id={titleId}
                    className="min-w-0 font-semibold text-t2-ink"
                    style={{ fontSize: DT.overlay.titleSize, lineHeight: 1.3 }}
                  >
                    {title}
                  </h2>
                )}
                {icon && <div className="shrink-0">{icon}</div>}
              </div>
              {description && (
                <p
                  id={descriptionId}
                  className="mt-1 text-t2-ink-2"
                  style={{ fontSize: DT.overlay.descriptionSize }}
                >
                  {description}
                </p>
              )}
            </div>
            <div
              className={`flex-1 overflow-y-auto text-t2-ink ${bodyClassName}`.trim()}
              style={{ padding: padding.body, fontSize: DT.overlay.bodySize }}
            >
              {children}
            </div>
            {footer && (
              <div
                className="shrink-0 flex items-center justify-end gap-3"
                style={{ padding: padding.foot }}
              >
                {footer}
              </div>
            )}
          </>
        )}
      </div>
    </Overlay>
  );
}

export default Dialog;
