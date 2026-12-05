"use client";

import React, { useState } from 'react';
import { askConfirm } from '@/lib/feedback';
import {
    Shield,
    Check,
    AlertTriangle,
    Trash2,
    CheckCircle2,
    ArrowRight,
    ArrowLeft
} from 'lucide-react';
import { ButtonDanger, ButtonPrimary, ButtonSecondary, Dialog } from '@/components/UI/overlay';
import { 
    ItemSecuritySettings, 
    generateSalt, 
    hashPin, 
    verifyPin,
    lockItem,
    recordItemUnlock
} from '@/lib/pinSecurity';
import { apiFetch } from '@/lib/api';

interface SecuritySettingsModalProps {
    isOpen: boolean;
    onClose: () => void;
    item: {
        id: string;
        title: string;
        type: 'file' | 'folder' | 'canvas' | 'note';
        metadata?: any;
    };
    userEmail?: string;
    onSaveSettings: (settings: ItemSecuritySettings | null) => Promise<void>;
}

export default function SecuritySettingsModal({
    isOpen,
    onClose,
    item,
    userEmail,
    onSaveSettings
}: SecuritySettingsModalProps) {
    const existingSettings: ItemSecuritySettings | null = 
        item.metadata?.security_settings || 
        (item.metadata?.has_custom_password ? {
            has_custom_password: true,
            pwd_salt: item.metadata.pwd_salt || '',
            pin_hash: item.metadata.pin_hash || '',
            frequency: item.metadata.frequency || 'session',
            require_for_shares: item.metadata.require_for_shares ?? true,
        } : null);

    const isCurrentlyProtected = !!existingSettings?.has_custom_password;

    // PIN 1-Field Workflow State
    const [pinStep, setPinStep] = useState<'enter' | 'confirm'>('enter');
    const [firstPin, setFirstPin] = useState('');
    const [confirmPin, setConfirmPin] = useState('');
    const [currentPin, setCurrentPin] = useState('');

    // Frequency state
    const [frequencyMode, setFrequencyMode] = useState<'always' | 'session' | 'once' | 'custom'>(
        existingSettings?.frequency === 'always' ? 'always' :
        existingSettings?.frequency === 'session' ? 'session' :
        existingSettings?.frequency === 'once' ? 'once' : 'custom'
    );
    const [customUnit, setCustomUnit] = useState<'timeout_minutes' | 'every_x_times' | 'timeout_days'>(
        existingSettings?.frequency === 'every_x_times' ? 'every_x_times' :
        existingSettings?.frequency === 'timeout_days' ? 'timeout_days' : 'timeout_minutes'
    );
    const [frequencyValue, setFrequencyValue] = useState<number>(
        existingSettings?.frequency_value || 30
    );
    const [requireForShares, setRequireForShares] = useState<boolean>(
        existingSettings?.require_for_shares ?? true
    );

    // E-Mail Recovery State
    const [recoveryStep, setRecoveryStep] = useState<'idle' | 'sending' | 'code_sent' | 'verifying' | 'success'>('idle');
    const [recoveryOtp, setRecoveryOtp] = useState('');
    const [recoveryMessage, setRecoveryMessage] = useState<string | null>(null);

    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const [isRemoving, setIsRemoving] = useState(false);

    const handleFirstPinSubmit = (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        setErrorMessage(null);

        if (!firstPin.trim()) {
            setErrorMessage('Bitte gib eine PIN oder ein Passwort ein.');
            return;
        }

        setPinStep('confirm');
    };

    const handleSavePin = async () => {
        setErrorMessage(null);
        setSuccessMessage(null);

        if (!firstPin.trim()) {
            setErrorMessage('Bitte gib eine PIN ein.');
            return;
        }

        if (firstPin !== confirmPin) {
            setErrorMessage('Die wiederholte PIN stimmt nicht überein.');
            return;
        }

        // If updating existing PIN and not in recovery mode, verify current PIN
        if (isCurrentlyProtected && recoveryStep !== 'success') {
            if (!currentPin) {
                setErrorMessage('Bitte gib deine aktuelle PIN ein, um sie zu ändern.');
                return;
            }
            if (existingSettings?.pwd_salt && existingSettings?.pin_hash) {
                const isValid = await verifyPin(currentPin, existingSettings.pwd_salt, existingSettings.pin_hash);
                if (!isValid) {
                    setErrorMessage('Die aktuelle PIN ist nicht korrekt.');
                    return;
                }
            }
        }

        setIsSaving(true);
        try {
            const salt = generateSalt();
            const hashed = await hashPin(firstPin, salt);

            const effectiveFrequency: ItemSecuritySettings['frequency'] = 
                frequencyMode === 'custom' ? customUnit : frequencyMode;

            const newSettings: ItemSecuritySettings = {
                has_custom_password: true,
                pwd_salt: salt,
                pin_hash: hashed,
                require_for_shares: requireForShares,
                frequency: effectiveFrequency,
                frequency_value: frequencyMode === 'custom' ? Math.max(1, frequencyValue) : undefined,
                updated_at: new Date().toISOString()
            };

            await onSaveSettings(newSettings);
            recordItemUnlock(item.id, newSettings, firstPin);
            setSuccessMessage('Sicherheitseinstellungen gespeichert!');
            setTimeout(() => {
                onClose();
            }, 1000);
        } catch (e: any) {
            setErrorMessage(e.message || 'Fehler beim Speichern der Einstellungen.');
        } finally {
            setIsSaving(false);
        }
    };

    const handleRemoveProtection = async () => {
        if (!(await askConfirm({ title: 'PIN-Schutz entfernen?', message: 'Die Notiz ist danach ohne PIN zugänglich.', confirmLabel: 'Entfernen', tone: 'danger' }))) {
            return;
        }

        setIsSaving(true);
        setIsRemoving(true);
        try {
            await onSaveSettings(null);
            lockItem(item.id);
            setSuccessMessage('PIN-Schutz wurde aufgehoben.');
            setTimeout(() => {
                onClose();
            }, 1000);
        } catch (e: any) {
            setErrorMessage(e.message || 'Fehler beim Entfernen des Schutzes.');
        } finally {
            setIsSaving(false);
            setIsRemoving(false);
        }
    };

    const handleRequestRecoveryEmail = async () => {
        setRecoveryStep('sending');
        setRecoveryMessage(null);
        setErrorMessage(null);

        try {
            const targetEmail = userEmail || localStorage.getItem('tide_user_email') || '';
            const res = await apiFetch('/api/v1/request-otp', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: targetEmail, purpose: 'pin_reset', file_id: item.id })
            });

            if (!res.ok) {
                const text = await res.text();
                throw new Error(text || 'Fehler beim Senden der E-Mail.');
            }

            setRecoveryStep('code_sent');
            setRecoveryMessage(`Wiederherstellungscode an ${targetEmail || 'deine E-Mail'} gesendet.`);
        } catch (e: any) {
            setRecoveryStep('idle');
            setErrorMessage(e.message || 'E-Mail-Versand fehlgeschlagen.');
        }
    };

    const handleVerifyRecoveryOtp = async () => {
        if (!recoveryOtp.trim()) {
            setErrorMessage('Bitte gib den 6-stelligen Code ein.');
            return;
        }

        setRecoveryStep('verifying');
        setErrorMessage(null);

        try {
            const targetEmail = userEmail || localStorage.getItem('tide_user_email') || '';
            const res = await apiFetch('/api/v1/verify-otp', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: targetEmail, otp: recoveryOtp.trim(), code: recoveryOtp.trim(), purpose: 'pin_reset' })
            });

            if (!res.ok) {
                const text = await res.text();
                throw new Error(text || 'Ungültiger Code.');
            }

            setRecoveryStep('success');
            setSuccessMessage('Identität per E-Mail verifiziert. Du kannst nun eine neue PIN festlegen.');
        } catch (e: any) {
            setRecoveryStep('code_sent');
            setErrorMessage(e.message || 'Ungültiger Code.');
        }
    };

    const isMatch = confirmPin.length > 0 && confirmPin === firstPin;
    const isMismatch = confirmPin.length > 0 && confirmPin !== firstPin;

    const recoveryBusy = recoveryStep === 'sending' || recoveryStep === 'verifying';

    const footer = (
        <div className="flex w-full items-center justify-between gap-2">
            {isCurrentlyProtected ? (
                <ButtonDanger onClick={handleRemoveProtection} busy={isRemoving} disabled={isSaving}>
                    <span className="flex items-center gap-1.5"><Trash2 size={15} /> Schutz entfernen</span>
                </ButtonDanger>
            ) : <div />}

            <div className="flex items-center gap-2">
                <ButtonSecondary onClick={onClose} disabled={isSaving}>Abbrechen</ButtonSecondary>
                <ButtonPrimary
                    onClick={handleSavePin}
                    busy={isSaving && !isRemoving}
                    disabled={isSaving || (pinStep === 'confirm' && (!isMatch || isMismatch))}
                >
                    <span className="flex items-center gap-2"><Check size={15} /> Speichern</span>
                </ButtonPrimary>
            </div>
        </div>
    );

    return (
        <Dialog
            open={isOpen}
            onClose={onClose}
            title={isCurrentlyProtected ? 'Sicherheit & PIN verwalten' : 'PIN-Schutz aktivieren'}
            description={<span className="block truncate">{item.title}</span>}
            icon={<Shield size={18} />}
            size="md"
            isBusy={isSaving || recoveryBusy}
            footer={footer}
            bodyClassName="flex flex-col gap-4"
        >
                {/* Notifications */}
                {errorMessage && (
                    <div className="p-3 rounded-[12px] bg-t2-sub border border-t2-line text-t2-late text-xs flex items-center gap-2">
                        <AlertTriangle size={15} className="shrink-0" />
                        <span>{errorMessage}</span>
                    </div>
                )}
                {successMessage && (
                    <div className="p-3 rounded-[12px] bg-t2-sub border border-t2-line text-t2-ink text-xs flex items-center gap-2">
                        <CheckCircle2 size={15} className="shrink-0" />
                        <span>{successMessage}</span>
                    </div>
                )}

                {/* Main Settings Form */}
                <div className="space-y-4">
                    {/* Current PIN verification if changing */}
                    {isCurrentlyProtected && recoveryStep !== 'success' && (
                        <div className="space-y-1.5 p-3 rounded-[12px] bg-t2-sub  border border-t2-line ">
                            <div className="flex justify-between items-center">
                                <label className="text-xs font-semibold text-t2-ink ">
                                    Aktuelle PIN
                                </label>
                                <button
                                    type="button"
                                    onClick={handleRequestRecoveryEmail}
                                    className="text-[11px] text-t2-ink-2  hover:text-t2-ink  hover:underline font-medium"
                                >
                                    PIN vergessen?
                                </button>
                            </div>
                            <input
                                type="password"
                                value={currentPin}
                                onChange={e => setCurrentPin(e.target.value)}
                                placeholder="Aktuelle PIN eingeben..."
                                className="w-full h-[40px] px-3.5 rounded-[8px] border border-t2-line  bg-t2-surface  text-xs text-t2-ink  focus:outline-none focus:ring-2 focus:ring-t2-accent focus:ring-offset-2 transition-colors"
                            />
                        </div>
                    )}

                    {/* Recovery Flow Banner */}
                    {(recoveryStep === 'code_sent' || recoveryStep === 'verifying') && (
                        <div className="p-3.5 rounded-[12px] bg-t2-sub  border border-t2-line  space-y-2.5">
                            <p className="text-xs text-t2-ink  font-medium">{recoveryMessage}</p>
                            <div className="flex gap-2">
                                <input
                                    type="text"
                                    maxLength={6}
                                    value={recoveryOtp}
                                    onChange={e => setRecoveryOtp(e.target.value)}
                                    placeholder="6-stelliger Code..."
                                    className="flex-1 h-[40px] px-3 rounded-[8px] border border-t2-line  bg-t2-surface  text-xs font-mono text-center text-t2-ink  focus:outline-none focus:ring-2 focus:ring-t2-accent focus:ring-offset-2"
                                />
                                <ButtonPrimary onClick={handleVerifyRecoveryOtp} busy={recoveryStep === 'verifying'}>
                                    Prüfen
                                </ButtonPrimary>
                            </div>
                        </div>
                    )}

                    {/* 1-Field PIN Workflow */}
                    <div className="space-y-1.5">
                        <div className="flex justify-between items-center">
                            <label className="text-xs font-semibold text-t2-ink ">
                                {pinStep === 'enter' ? 'Neue PIN / Passwort festlegen' : 'PIN bestätigen'}
                            </label>
                            {pinStep === 'confirm' && (
                                <button
                                    type="button"
                                    onClick={() => { setPinStep('enter'); setConfirmPin(''); }}
                                    className="text-[11px] text-t2-ink-2 hover:text-t2-ink  flex items-center gap-1 font-medium"
                                >
                                    <ArrowLeft size={11} /> Ändern
                                </button>
                            )}
                        </div>

                        {pinStep === 'enter' ? (
                            <div className="flex gap-2">
                                <input
                                    type="password"
                                    autoFocus
                                    value={firstPin}
                                    onChange={e => setFirstPin(e.target.value)}
                                    onKeyDown={e => { if (e.key === 'Enter') handleFirstPinSubmit(e); }}
                                    placeholder="PIN / Passwort eingeben..."
                                    className="flex-1 h-[42px] px-3.5 rounded-[8px] border border-t2-line  bg-t2-surface  text-xs text-t2-ink  focus:outline-none focus:ring-2 focus:ring-t2-accent focus:ring-offset-2 transition-colors"
                                />
                                <ButtonPrimary onClick={() => handleFirstPinSubmit()} disabled={!firstPin.trim()}>
                                    <span className="flex items-center gap-1.5">Weiter <ArrowRight size={13} /></span>
                                </ButtonPrimary>
                            </div>
                        ) : (
                            <div className="relative">
                                <input
                                    type="password"
                                    autoFocus
                                    value={confirmPin}
                                    onChange={e => setConfirmPin(e.target.value)}
                                    onKeyDown={e => { if (e.key === 'Enter' && isMatch) handleSavePin(); }}
                                    placeholder="PIN erneut eingeben..."
                                    className={`w-full h-[42px] pl-3.5 pr-10 rounded-[8px] border text-xs text-t2-ink  focus:outline-none transition-colors ${
                                        isMatch ? 'border-t2-ink ring-2 ring-t2-line bg-t2-surface' :
                                        isMismatch ? 'border-t2-late ring-2 ring-t2-line bg-t2-surface' :
                                        'border-t2-line  bg-t2-surface  focus:ring-2 focus:ring-t2-accent focus:ring-offset-2'
                                    }`}
                                />
                                <div className="absolute right-3.5 top-1/2 -translate-y-1/2 flex items-center gap-1 pointer-events-none">
                                    {isMatch && (
                                        <span title="PIN identisch" className="text-t2-ink flex items-center gap-1 text-[11px] font-medium animate-in fade-in">
                                            <CheckCircle2 size={16} />
                                        </span>
                                    )}
                                    {isMismatch && (
                                        <span title="PIN nicht identisch" className="text-t2-late flex items-center gap-1 text-[11px] font-medium animate-in fade-in">
                                            <AlertTriangle size={16} />
                                        </span>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Streamlined Frequency Configuration */}
                    <div className="space-y-2 pt-1 border-t border-t2-line ">
                        <label className="text-xs font-semibold text-t2-ink ">
                            PIN-Abfragehäufigkeit
                        </label>
                        
                        <div className="space-y-1.5 text-xs">
                            {/* Line 1: Always */}
                            <label className="flex items-center gap-2 p-2 rounded-[8px] hover:bg-t2-sub  cursor-pointer transition-colors border border-transparent has-[:checked]:border-t2-line  has-[:checked]:bg-t2-hover ">
                                <input
                                    type="radio"
                                    name="frequency"
                                    checked={frequencyMode === 'always'}
                                    onChange={() => setFrequencyMode('always')}
                                    className="w-4 h-4 text-t2-ink focus:ring-2 focus:ring-t2-accent focus:ring-offset-2 accent-t2-accent"
                                />
                                <span className="text-t2-ink  font-medium">Jedes Mal beim Öffnen</span>
                            </label>

                            {/* Line 2: Session & Once */}
                            <div className="grid grid-cols-2 gap-2">
                                <label className="flex items-center gap-2 p-2 rounded-[8px] hover:bg-t2-sub  cursor-pointer transition-colors border border-transparent has-[:checked]:border-t2-line  has-[:checked]:bg-t2-hover ">
                                    <input
                                        type="radio"
                                        name="frequency"
                                        checked={frequencyMode === 'session'}
                                        onChange={() => setFrequencyMode('session')}
                                        className="w-4 h-4 text-t2-ink focus:ring-2 focus:ring-t2-accent focus:ring-offset-2 accent-t2-accent"
                                    />
                                    <span className="text-t2-ink  truncate font-medium">Einmal pro Sitzung</span>
                                </label>
                                <label className="flex items-center gap-2 p-2 rounded-[8px] hover:bg-t2-sub  cursor-pointer transition-colors border border-transparent has-[:checked]:border-t2-line  has-[:checked]:bg-t2-hover ">
                                    <input
                                        type="radio"
                                        name="frequency"
                                        checked={frequencyMode === 'once'}
                                        onChange={() => setFrequencyMode('once')}
                                        className="w-4 h-4 text-t2-ink focus:ring-2 focus:ring-t2-accent focus:ring-offset-2 accent-t2-accent"
                                    />
                                    <span className="text-t2-ink  truncate font-medium">Einmal auf diesem Gerät</span>
                                </label>
                            </div>

                            {/* Line 3: Custom Interval */}
                            <div className={`flex items-center gap-2 p-2 rounded-[8px] border transition-all ${
                                frequencyMode === 'custom' ? 'border-t2-ink-3  bg-t2-hover ' : 'border-t2-line  hover:bg-t2-sub '
                            }`}>
                                <input
                                    type="radio"
                                    name="frequency"
                                    checked={frequencyMode === 'custom'}
                                    onChange={() => setFrequencyMode('custom')}
                                    className="w-4 h-4 text-t2-ink focus:ring-2 focus:ring-t2-accent focus:ring-offset-2 accent-t2-accent"
                                />
                                <span className="text-t2-ink  font-medium">Alle</span>
                                <input
                                    type="number"
                                    min={1}
                                    max={999}
                                    disabled={frequencyMode !== 'custom'}
                                    value={frequencyValue}
                                    onChange={e => setFrequencyValue(parseInt(e.target.value, 10) || 1)}
                                    className="w-14 px-2 py-1 text-center font-bold rounded-[6px] border border-t2-line  bg-t2-surface  text-xs text-t2-ink  focus:outline-none focus:ring-2 focus:ring-t2-accent focus:ring-offset-2"
                                />
                                <select
                                    disabled={frequencyMode !== 'custom'}
                                    value={customUnit}
                                    onChange={e => setCustomUnit(e.target.value as any)}
                                    className="flex-1 px-2 py-1 rounded-[6px] border border-t2-line  bg-t2-surface  text-xs text-t2-ink  focus:outline-none focus:ring-2 focus:ring-t2-accent focus:ring-offset-2"
                                >
                                    <option value="timeout_minutes">Minuten</option>
                                    <option value="every_x_times">Öffnungen</option>
                                    <option value="timeout_days">Tage</option>
                                </select>
                            </div>
                        </div>
                    </div>

                    {/* Require for shares checkbox */}
                    <label className="flex items-center gap-2.5 pt-1 text-xs cursor-pointer text-t2-ink  font-medium">
                        <input
                            type="checkbox"
                            checked={requireForShares}
                            onChange={e => setRequireForShares(e.target.checked)}
                            className="w-4 h-4 rounded text-t2-ink focus:ring-2 focus:ring-t2-accent focus:ring-offset-2 accent-t2-accent"
                        />
                        <span>PIN auch für freigegebene Empfänger verlangen</span>
                    </label>
                </div>
        </Dialog>
    );
}
