// web/src/components/Layout/BottomSheet.tsx
"use client";

import React from 'react';
import { Sheet } from '@/components/UI/overlay';

interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  snapHeight?: string;
}

/** Thin wrapper around the shared Sheet; keeps the original props for existing callers. */
export default function BottomSheet({ isOpen, onClose, title, children, snapHeight = '90vh' }: BottomSheetProps) {
  return (
    <Sheet open={isOpen} onClose={onClose} title={title} maxHeight={snapHeight}>
      {children}
    </Sheet>
  );
}
