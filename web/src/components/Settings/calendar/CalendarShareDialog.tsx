'use client';

import React, { useEffect, useState } from 'react';
import { ButtonPrimary, ButtonSecondary, Dialog, LoadingIndicator } from '@/components/UI/overlay';
import { useT } from '../useT';
import { useCalendarShareRules, useCalendarShareStore } from '@/store/useCalendarShareStore';
import { CalendarShareForm } from './CalendarShareForm';

export interface CalendarShareDialogProps {
    group: { id: string; title: string };
    onClose: () => void;
}

/**
 * "Kalender „X“ teilen". The form is only shown once the stored rules have been (re-)read: seeding it from a
 * rule that is still loading would make "Speichern" overwrite the stored people without revoking them.
 */
export function CalendarShareDialog({ group, onClose }: CalendarShareDialogProps) {
    const t = useT();
    const rules = useCalendarShareRules();
    const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
    const [formBusy, setFormBusy] = useState(false);

    const readRules = () => useCalendarShareStore.getState().load({ force: true }).then((ok) => setPhase(ok ? 'ready' : 'error'));
    const retryLoad = () => {
        setPhase('loading');
        void readRules();
    };

    // Re-read the rules on open (another device may have changed them).
    useEffect(() => {
        void readRules(); // phase starts as 'loading'
    }, [group.id]);

    if (typeof document === 'undefined') return null;
    return (
        <Dialog
            open
            onClose={onClose}
            title={t('calShare.title', { name: group.title })}
            size="md"
            isBusy={formBusy}
            bodyClassName="flex flex-col gap-4"
        >
            {phase === 'ready' ? (
                <CalendarShareForm group={group} rule={rules[group.id]} onClose={onClose} onBusyChange={setFormBusy} />
            ) : (
                <>
                    {phase === 'loading' ? (
                        <div className="flex justify-center py-2 text-t2-ink-2"><LoadingIndicator size="md" /></div>
                    ) : (
                        <p role="alert" className="flex flex-wrap items-center gap-1 text-[13px] text-t2-late">
                            {t('calShare.loadFailed')} ·
                            <button type="button" className="font-semibold underline" onClick={retryLoad}>{t('calShare.retry')}</button>
                        </p>
                    )}
                    <div className="flex justify-end gap-2">
                        <ButtonSecondary onClick={onClose}>{t('calShare.cancel')}</ButtonSecondary>
                        <ButtonPrimary disabled>{t('calShare.confirm')}</ButtonPrimary>
                    </div>
                </>
            )}
        </Dialog>
    );
}
