'use client';

import React from 'react';

const RADIUS = 16;

function Arc({ part, stroke }: { part: number; stroke: string }) {
    if (part <= 0) return null;
    return (
        <circle cx="20" cy="20" r={RADIUS} pathLength={100} stroke={stroke} strokeWidth="4" strokeLinecap="round"
            transform="rotate(-90 20 20)" strokeDasharray={`${Math.min(part, 1) * 100} 100`} />
    );
}

export interface EventRingProps {
    /** Follows the pointer, 0..1. */
    remaining: number;
    /** Upper limit of the timer, 0..1; beyond it the ring is used up. */
    ceiling: number;
    onClose: () => void;
}

/**
 * Close button in a notch cut out of the coloured header: the auto-close timer as a grey ring
 * (dark = remaining, light = upper limit, dotted = used up). Place inside a `relative` header.
 */
export function EventRing({ remaining, ceiling, onClose }: EventRingProps) {
    return (
        <>
            <svg aria-hidden="true" width="53" height="53" viewBox="0 0 53 53" className="pointer-events-none absolute -right-px -top-px">
                <path className="fill-t2-surface" d="M0.9 0 A10 10 0 0 1 10.7 12.3 A25 25 0 0 0 40.7 42.3 A10 10 0 0 1 53 52.1 L53 0 Z" />
            </svg>
            <button
                type="button"
                aria-label="Schließen"
                title="Schließen"
                onClick={onClose}
                className="absolute -right-0.5 -top-0.5 h-10 w-10 rounded-full text-t2-ink cursor-pointer"
            >
                <svg width="40" height="40" viewBox="0 0 40 40" fill="none" aria-hidden="true">
                    <circle cx="20" cy="20" r={RADIUS} stroke="color-mix(in srgb, var(--t2-ink) 20%, transparent)" strokeWidth="2" strokeDasharray="1.5 3.5" />
                    <Arc part={ceiling} stroke="color-mix(in srgb, var(--t2-ink) 24%, transparent)" />
                    <Arc part={remaining} stroke="var(--t2-ink)" />
                    <path d="M16 16l8 8M24 16l-8 8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                </svg>
            </button>
        </>
    );
}
