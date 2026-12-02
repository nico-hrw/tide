"use client";

import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Lock, Eye, EyeOff, AlertCircle, Mail, RefreshCw, ArrowLeft } from 'lucide-react';
import { ItemSecuritySettings, verifyPin, recordItemUnlock } from '@/lib/pinSecurity';
import { apiFetch } from '@/lib/api';
import type { PinDialogItem } from '@/lib/dialogHost';

interface PinPromptModalProps {
    isOpen: boolean;
    onClose: () => void;
    item: PinDialogItem;
    userEmail?: string;
    onUnlock: (pin: string) => void;
    onOpenSecuritySettings?: () => void;
}

interface PinUnlockCardProps {
    item: PinDialogItem;
    userEmail?: string;
    /** Called with the verified password. */
    onUnlock: (pin: string) => void;
    onCancel: () => void;
    onOpenSecuritySettings?: () => void;
    /** `panel`: sits in the note area (no frame of its own). `card`: a framed dialog. */
    layout?: 'card' | 'panel';
}

const INPUT_CLASS =
    'w-full h-[44px] rounded-[10px] border border-t2-line bg-t2-surface text-t2-ink placeholder:text-t2-ink-3 text-sm transition-colors focus:outline-none focus:border-t2-ink-3 focus:ring-2 focus:ring-t2-line';
const PRIMARY_CLASS =
    'w-full h-[44px] rounded-[10px] bg-t2-accent text-t2-accent-ink font-semibold text-[14px] transition-opacity hover:opacity-90 disabled:opacity-40 flex items-center justify-center cursor-pointer focus:outline-none focus:ring-2 focus:ring-t2-line focus:ring-offset-2';
const GHOST_CLASS =
    'w-full h-[40px] rounded-[10px] text-t2-ink-2 hover:text-t2-ink hover:bg-t2-sub font-medium text-[13px] transition-colors flex items-center justify-center cursor-pointer focus:outline-none';

/** Password entry for a protected note or folder, with e-mail recovery. Used by the popup and by the note area. */
export function PinUnlockCard({ item, userEmail, onUnlock, onCancel, onOpenSecuritySettings, layout = 'card' }: PinUnlockCardProps) {
    const [pin, setPin] = useState('');
    const [showPin, setShowPin] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [isVerifying, setIsVerifying] = useState(false);

    // E-Mail Recovery flow
    const [showRecovery, setShowRecovery] = useState(false);
    const [recoveryStep, setRecoveryStep] = useState<'idle' | 'sending' | 'code_sent' | 'verifying' | 'success'>('idle');
    const [recoveryOtp, setRecoveryOtp] = useState('');
    const [recoveryMessage, setRecoveryMessage] = useState<string | null>(null);

    const securitySettings: ItemSecuritySettings | null =
        item.metadata?.security_settings ||
        (item.metadata?.has_custom_password ? {
            has_custom_password: true,
            pwd_salt: item.metadata.pwd_salt || '',
            pin_hash: item.metadata.pin_hash || '',
            frequency: item.metadata.frequency || 'session',
        } : null);

    const handleUnlock = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        setError(null);

        if (!pin) {
            setError('Bitte gib dein Passwort ein.');
            return;
        }

        setIsVerifying(true);
        try {
            if (securitySettings?.pwd_salt && securitySettings?.pin_hash) {
                const isValid = await verifyPin(pin, securitySettings.pwd_salt, securitySettings.pin_hash);
                if (!isValid) {
                    setError('Falsches Passwort. Bitte versuche es erneut.');
                    return;
                }
            }

            if (securitySettings) {
                recordItemUnlock(item.id, securitySettings, pin);
            }
            onUnlock(pin);
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : 'Fehler beim Überprüfen des Passworts.');
        } finally {
            setIsVerifying(false);
        }
    };

    const targetEmail = () => userEmail || localStorage.getItem('tide_user_email') || '';

    const handleRequestRecoveryEmail = async () => {
        setRecoveryStep('sending');
        setRecoveryMessage(null);
        setError(null);

        try {
            const email = targetEmail();
            const res = await apiFetch('/api/v1/request-otp', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, purpose: 'pin_reset', file_id: item.id })
            });

            if (!res.ok) {
                const text = await res.text();
                throw new Error(text || 'Fehler beim Senden der Wiederherstellungs-Mail.');
            }

            setRecoveryStep('code_sent');
            setRecoveryMessage(`Wiederherstellungscode an ${email || 'deine E-Mail'} gesendet.`);
        } catch (e: unknown) {
            setRecoveryStep('idle');
            setError(e instanceof Error ? e.message : 'E-Mail-Versand fehlgeschlagen.');
        }
    };

    const handleVerifyRecoveryOtp = async () => {
        if (!recoveryOtp.trim()) {
            setError('Bitte gib den Code aus der E-Mail ein.');
            return;
        }

        setRecoveryStep('verifying');
        setError(null);

        try {
            const res = await apiFetch('/api/v1/verify-otp', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: targetEmail(), code: recoveryOtp.trim(), purpose: 'pin_reset' })
            });

            if (!res.ok) {
                const text = await res.text();
                throw new Error(text || 'Ungültiger oder abgelaufener Code.');
            }

            setRecoveryStep('success');
            // Unlocks item and allows user to update security settings
            if (securitySettings) {
                recordItemUnlock(item.id, securitySettings);
            }
            onUnlock('');
            onOpenSecuritySettings?.();
        } catch (e: unknown) {
            setRecoveryStep('code_sent');
            setError(e instanceof Error ? e.message : 'Ungültiger Code.');
        }
    };

    const kindLabel = item.type === 'folder' ? 'Ordner' : 'Notiz';

    return (
        <div className={`flex w-full flex-col items-center text-center ${layout === 'panel' ? 'max-w-[340px]' : ''}`}>
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-t2-line bg-t2-sub text-t2-ink">
                <Lock size={24} strokeWidth={1.75} />
            </div>

            <h3 className="text-[17px] font-semibold tracking-tight text-t2-ink">{kindLabel} entsperren</h3>
            <p className="mt-1 mb-5 max-w-full truncate text-[13px] text-t2-ink-2">
                „{item.title}“ ist mit einem Passwort geschützt.
            </p>

            {error && (
                <div className="mb-3 flex w-full items-center gap-2 rounded-[10px] border border-red-500/20 bg-red-500/10 p-2.5 text-left text-xs text-red-600 dark:text-red-400">
                    <AlertCircle size={14} className="shrink-0" />
                    <span>{error}</span>
                </div>
            )}

            {!showRecovery ? (
                <form onSubmit={handleUnlock} className="flex w-full flex-col gap-2.5">
                    <div className="relative">
                        <input
                            type={showPin ? 'text' : 'password'}
                            autoFocus
                            autoComplete="off"
                            value={pin}
                            onChange={e => setPin(e.target.value)}
                            placeholder="Passwort"
                            aria-label="Passwort"
                            className={`${INPUT_CLASS} pl-3.5 pr-11`}
                        />
                        <button
                            type="button"
                            onClick={() => setShowPin(!showPin)}
                            aria-label={showPin ? 'Passwort verbergen' : 'Passwort anzeigen'}
                            className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-t2-ink-3 transition-colors hover:text-t2-ink"
                        >
                            {showPin ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                    </div>

                    <button type="submit" disabled={isVerifying || !pin} className={PRIMARY_CLASS}>
                        {isVerifying ? 'Prüfe…' : 'Entsperren'}
                    </button>
                    <button type="button" onClick={onCancel} className={GHOST_CLASS}>Abbrechen</button>
                    <button
                        type="button"
                        onClick={() => setShowRecovery(true)}
                        className="mt-0.5 text-xs font-medium text-t2-ink-3 transition-colors hover:text-t2-ink hover:underline focus:outline-none"
                    >
                        Passwort vergessen?
                    </button>
                </form>
            ) : (
                <div className="flex w-full flex-col gap-3 text-left">
                    <div className="rounded-[12px] border border-t2-line bg-t2-sub p-3.5 text-xs">
                        <div className="mb-1 flex items-center gap-1.5 font-semibold text-t2-ink">
                            <Mail size={14} />
                            <span>Wiederherstellung per E-Mail</span>
                        </div>
                        <p className="text-t2-ink-2">Wir senden einen Bestätigungscode an deine hinterlegte E-Mail-Adresse.</p>
                    </div>

                    {recoveryStep === 'idle' && (
                        <button type="button" onClick={handleRequestRecoveryEmail} className={PRIMARY_CLASS}>
                            Bestätigungscode anfordern
                        </button>
                    )}

                    {recoveryStep === 'sending' && (
                        <div className="flex items-center justify-center gap-2 py-3 text-xs text-t2-ink">
                            <RefreshCw size={14} className="animate-spin" />
                            <span>Sende E-Mail…</span>
                        </div>
                    )}

                    {(recoveryStep === 'code_sent' || recoveryStep === 'verifying') && (
                        <div className="flex flex-col gap-2.5">
                            {recoveryMessage && (
                                <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{recoveryMessage}</p>
                            )}
                            <div className="flex gap-2">
                                <input
                                    type="text"
                                    maxLength={6}
                                    value={recoveryOtp}
                                    onChange={e => setRecoveryOtp(e.target.value)}
                                    placeholder="6-stelliger Code"
                                    className={`${INPUT_CLASS} flex-1 px-3 text-center font-mono tracking-widest`}
                                />
                                <button
                                    type="button"
                                    onClick={handleVerifyRecoveryOtp}
                                    disabled={recoveryStep === 'verifying'}
                                    className={`${PRIMARY_CLASS} !w-auto px-5`}
                                >
                                    {recoveryStep === 'verifying' ? '…' : 'OK'}
                                </button>
                            </div>
                        </div>
                    )}

                    <button
                        type="button"
                        onClick={() => { setShowRecovery(false); setError(null); }}
                        className={GHOST_CLASS}
                    >
                        <ArrowLeft size={14} className="mr-1.5" /> Zurück zur Passwort-Eingabe
                    </button>
                </div>
            )}
        </div>
    );
}

/** The password question as a popup (shown by `DialogHost`). */
export default function PinPromptModal({
    isOpen,
    onClose,
    item,
    userEmail,
    onUnlock,
    onOpenSecuritySettings
}: PinPromptModalProps) {
    useEffect(() => {
        if (!isOpen) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        const originalOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        window.addEventListener('keydown', handleKeyDown);
        return () => {
            document.body.style.overflow = originalOverflow;
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [isOpen, onClose]);

    if (!isOpen || typeof document === 'undefined') return null;

    return createPortal(
        <div
            className="fixed inset-0 z-[10000] flex items-center justify-center overflow-y-auto bg-[color-mix(in_srgb,var(--t2-ink)_30%,transparent)] p-4 backdrop-blur-xs animate-in fade-in duration-200"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                className="my-auto max-h-[calc(100dvh-2rem)] w-full max-w-[340px] overflow-y-auto rounded-[22px] border border-t2-line bg-t2-surface p-6 shadow-[0px_24px_64px_rgba(17,24,39,0.16)] animate-in zoom-in-95 duration-150"
                onClick={e => e.stopPropagation()}
            >
                <PinUnlockCard
                    item={item}
                    userEmail={userEmail}
                    onUnlock={onUnlock}
                    onCancel={onClose}
                    onOpenSecuritySettings={onOpenSecuritySettings}
                />
            </div>
        </div>,
        document.body
    );
}
