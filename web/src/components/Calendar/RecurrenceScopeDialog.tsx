import React from 'react';
import { Dialog, ButtonPrimary, ButtonSecondary } from '@/components/UI/overlay';
import type { RecurrenceScope } from '@/lib/recurrence';
import type { ScopeAction } from '@/lib/dialogHost';

const COPY = {
    move: { heading: 'Serientermin ändern', this: 'Nur dieser Termin', all: 'Ganze Serie' },
    delete: { heading: 'Serientermin löschen', this: 'Nur dieser Termin', all: 'Ganze Serie löschen' },
} as const;

interface RecurrenceScopeViewProps {
    action: ScopeAction;
    title: string;
    onAnswer: (scope: RecurrenceScope | null) => void;
}

/** "Only this one or the whole series?" as a popup (shown by `DialogHost`). */
export function RecurrenceScopeView({ action, title, onAnswer }: RecurrenceScopeViewProps) {
    const copy = COPY[action];
    return (
        <Dialog
            open
            onClose={() => onAnswer(null)}
            title={copy.heading}
            description={<span className="block truncate">{title}</span>}
            size="sm"
            showCloseButton={false}
        >
            <div className="flex flex-col gap-2.5 pb-4">
                <ButtonPrimary autoFocus onClick={() => onAnswer('this')}>{copy.this}</ButtonPrimary>
                <ButtonSecondary onClick={() => onAnswer('all')}>{copy.all}</ButtonSecondary>
                <ButtonSecondary onClick={() => onAnswer(null)}>Abbrechen</ButtonSecondary>
            </div>
        </Dialog>
    );
}

export default RecurrenceScopeView;
