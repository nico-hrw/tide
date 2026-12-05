"use client";

import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { DT } from '@/lib/designTokens';
import { Dialog, ButtonDanger, ButtonPrimary, ButtonSecondary } from '@/components/UI/overlay';

interface ConfirmModalProps {
    isOpen: boolean;
    title: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    isDestructive?: boolean;
    onConfirm: () => void;
    onCancel: () => void;
}

export default function ConfirmModal({
    isOpen,
    title,
    message,
    confirmText = "Bestätigen",
    cancelText = "Abbrechen",
    isDestructive = true,
    onConfirm,
    onCancel
}: ConfirmModalProps) {
    const ConfirmButton = isDestructive ? ButtonDanger : ButtonPrimary;

    return (
        <Dialog
            open={isOpen}
            onClose={onCancel}
            title={title}
            size="sm"
            autoClose
            icon={
                // closing animation pending confirmation
                <AlertTriangle
                    data-testid="confirm-icon"
                    className="w-6 h-6"
                    style={{ color: isDestructive ? DT.overlay.danger.bg : undefined }}
                    aria-hidden="true"
                />
            }
            footer={
                <>
                    <ButtonSecondary onClick={onCancel}>{cancelText}</ButtonSecondary>
                    <ConfirmButton onClick={onConfirm}>{confirmText}</ConfirmButton>
                </>
            }
        >
            <p className="text-left text-t2-ink-2 leading-relaxed">{message}</p>
        </Dialog>
    );
}
