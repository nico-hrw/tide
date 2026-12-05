"use client";

import React, { useId } from 'react';
import { DT } from '@/lib/designTokens';
import { Overlay } from './Overlay';

const SIZE_CLASS = {
  sm: 'max-w-[360px]',
  md: 'max-w-[520px]',
  lg: 'max-w-[720px]',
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
  children,
}: DialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const { padding } = DT.overlay;

  return (
    <Overlay open={open} onClose={isBusy ? () => {} : onClose} closeOnBackdrop={!isBusy}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        aria-busy={isBusy || undefined}
        className={`w-full ${SIZE_CLASS[size]} max-h-[calc(100vh-64px)] flex flex-col overflow-hidden border`}
        style={{
          background: DT.overlay.surface,
          borderColor: DT.overlay.border,
          borderRadius: DT.overlay.radius,
          boxShadow: DT.overlay.shadow,
        }}
      >
        <div className="shrink-0" style={{ padding: padding.head }}>
          <div className="flex items-center justify-between gap-4">
            <h2
              id={titleId}
              className="min-w-0 font-semibold text-t2-ink"
              style={{ fontSize: DT.overlay.titleSize, lineHeight: 1.3 }}
            >
              {title}
            </h2>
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
          className="flex-1 overflow-y-auto text-t2-ink"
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
      </div>
    </Overlay>
  );
}

export default Dialog;
