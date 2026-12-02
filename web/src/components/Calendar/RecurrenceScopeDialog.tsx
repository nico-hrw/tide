import React from 'react';
import { createPortal } from 'react-dom';
import type { RecurrenceScope } from '@/lib/recurrence';
import type { ScopeAction } from '@/lib/dialogHost';

const COPY = {
    move: { heading: 'Wiederholenden Termin ändern', this: 'Nur dieser Termin', all: 'Alle Wiederholungen' },
    delete: { heading: 'Wiederholenden Termin löschen', this: 'Nur dieser Termin', all: 'Alle Wiederholungen löschen' },
} as const;

interface RecurrenceScopeViewProps {
    action: ScopeAction;
    title: string;
    onAnswer: (scope: RecurrenceScope | null) => void;
}

/** "Only this one or the whole series?" as a popup (shown by `DialogHost`). */
export function RecurrenceScopeView({ action, title, onAnswer }: RecurrenceScopeViewProps) {
    const copy = COPY[action];
    if (typeof document === 'undefined') return null;
    return createPortal(
        <div
            className="fixed inset-0 z-[10000] flex items-center justify-center bg-[color-mix(in_srgb,var(--t2-ink)_30%,transparent)] p-4 backdrop-blur-xs animate-in fade-in duration-200"
            onClick={() => onAnswer(null)}
            onKeyDown={(e) => e.key === 'Escape' && onAnswer(null)}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label={copy.heading}
                className="w-full max-w-[340px] rounded-[22px] border border-t2-line bg-t2-surface p-6 text-t2-ink shadow-[0px_24px_64px_rgba(17,24,39,0.16)] animate-in zoom-in-95 duration-150"
                onClick={(e) => e.stopPropagation()}
            >
                <h2 className="text-[17px] font-semibold tracking-tight">{copy.heading}</h2>
                <p className="mt-1 truncate text-[13px] text-t2-ink-2">{title}</p>
                <div className="mt-5 flex flex-col gap-2.5">
                    <button
                        type="button"
                        autoFocus
                        onClick={() => onAnswer('this')}
                        className="h-[44px] rounded-[10px] bg-t2-accent text-[14px] font-semibold text-t2-accent-ink transition-opacity hover:opacity-90 cursor-pointer"
                    >
                        {copy.this}
                    </button>
                    <button
                        type="button"
                        onClick={() => onAnswer('all')}
                        className="h-[44px] rounded-[10px] border border-t2-line text-[14px] font-semibold transition-colors hover:bg-t2-hover cursor-pointer"
                    >
                        {copy.all}
                    </button>
                    <button
                        type="button"
                        onClick={() => onAnswer(null)}
                        className="h-[40px] rounded-[10px] text-[13px] font-medium text-t2-ink-2 transition-colors hover:bg-t2-sub hover:text-t2-ink cursor-pointer"
                    >
                        Abbrechen
                    </button>
                </div>
            </div>
        </div>,
        document.body,
    );
}

export default RecurrenceScopeView;
