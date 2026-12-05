"use client";

import React from 'react';
import { Dialog, type DialogProps } from './overlay';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  /** Tailwind max-width class; mapped to the nearest Dialog size. */
  maxWidth?: string;
  /** Kept for API compatibility; Dialog owns the surface styling. */
  className?: string;
  /** Kept for API compatibility; Dialog owns the body styling. */
  bodyClassName?: string;
  /** Kept for API compatibility; Dialog closes via Escape and backdrop. */
  showCloseButton?: boolean;
}

function sizeFor(maxWidth: string): NonNullable<DialogProps['size']> {
  const px = Number(/(\d+)px/.exec(maxWidth)?.[1]);
  if (!px) return 'md';
  if (px <= 400) return 'sm';
  if (px <= 600) return 'md';
  return 'lg';
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  description,
  children,
  footer,
  maxWidth = 'max-w-[520px]',
}) => (
  <Dialog
    open={isOpen}
    onClose={onClose}
    title={title ?? ''}
    description={description}
    footer={footer}
    size={sizeFor(maxWidth)}
  >
    {children}
  </Dialog>
);

export default Modal;
