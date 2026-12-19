'use client';

import React, { useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { format } from 'date-fns';
import { de } from 'date-fns/locale';
import { useIslandModel } from './useIslandModel';
import { useIslandText } from './islandText';
import { onActivateKey, useIsClient, useIslandDismiss, useIslandFlip, useSlotRect, type Rect } from './islandMotion';
import IslandBody from './IslandBody';
import { ChristmasSmartIslandSnow } from '@/components/Theme/ChristmasDecorations';

interface DesktopIslandProps {
    /** Klassen des Platzhalters, der die Größe des Quadrats bestimmt (Seitenleiste: quadratisch, volle Breite) */
    slotClassName: string;
    selectedDate?: Date;
    onSelectDate?: (d: Date) => void;
    compact?: boolean;
    onHoverChange?: (hovering: boolean) => void;
}

/**
 * Desktop/Tablet: ein Quadrat mit dem Monatsraster. Die Karte wächst daraus nach oben und über die
 * Seitenleisten-Grenze hinaus; sie liegt in einem Portal über allem, die Seitenleiste behält ihre Breite.
 */
export default function DesktopIsland({ slotClassName, selectedDate, onSelectDate, compact = false, onHoverChange }: DesktopIslandProps) {
    const slotRef = useRef<HTMLDivElement>(null);
    const rect = useSlotRect(slotRef);
    const client = useIsClient();
    // Nur eine sichtbare Island trägt ein Modell: ist der Platzhalter ausgeblendet (Seitenleiste zu,
    // Handy-Breite), wird nichts gemountet, damit sich Warteschlange und Erfassung nicht doppeln.
    const visible = client && rect !== null && rect.visible;
    return (
        <>
            <div ref={slotRef} className={slotClassName} aria-hidden="true" />
            {visible && rect &&
                createPortal(
                    <DesktopPanel
                        rect={rect}
                        selectedDate={selectedDate}
                        onSelectDate={onSelectDate}
                        compact={compact}
                        onHoverChange={onHoverChange}
                    />,
                    document.body,
                )}
        </>
    );
}

const ISLAND_RESIZE_SPRING = { type: 'spring' as const, stiffness: 320, damping: 23, mass: 0.85 };

function DesktopPanel({
    rect,
    selectedDate,
    onSelectDate,
    compact = false,
    onHoverChange,
}: { rect: Rect } & Pick<DesktopIslandProps, 'selectedDate' | 'onSelectDate' | 'compact' | 'onHoverChange'>) {
    const model = useIslandModel('desktop');
    const text = useIslandText();
    const panelRef = useRef<HTMLDivElement>(null);
    const prefersReduced = useReducedMotion();

    useIslandFlip(panelRef, `${model.state}:${model.expanded}`);
    useIslandDismiss(model.expanded, [panelRef], model.close);

    const interactive = model.state !== 'capture';
    const showCompactBadge = compact && !model.expanded;
    const activeDate = selectedDate ?? new Date();
    const label = text.tr(model.state === 'rest' ? 'monthOverview' : model.state === 'day' ? 'dayOverview' : 'quickCapture');
    const openCalendar = () => {
        if (onSelectDate) {
            onSelectDate(activeDate);
        } else {
            window.dispatchEvent(new CustomEvent('tide:navigate', { detail: { tab: 'calendar' } }));
        }
    };

    return (
        <motion.div
            className="pointer-events-none fixed z-[150]"
            initial={false}
            animate={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
            transition={prefersReduced ? { duration: 0 } : ISLAND_RESIZE_SPRING}
        >
            <div
                ref={panelRef}
                data-island-state={model.state}
                role={interactive ? 'button' : 'group'}
                tabIndex={interactive ? 0 : undefined}
                aria-label={label}
                aria-expanded={interactive ? model.expanded : undefined}
                onClick={interactive ? openCalendar : undefined}
                onKeyDown={interactive ? onActivateKey(openCalendar) : undefined}
                onMouseEnter={() => onHoverChange?.(true)}
                onMouseLeave={() => onHoverChange?.(false)}
                // Own fill (slightly darker than the sidebar), set inline so no theme or utility class can turn it transparent
                style={{ maxHeight: 'calc(100dvh - 24px)', background: 'color-mix(in srgb, var(--t2-ink) 7%, var(--t2-surface))' }}
                className={`pointer-events-auto absolute bottom-0 left-0 origin-bottom-left overflow-hidden text-left text-t2-ink shadow-[0_0_0_1.5px_var(--t2-line),var(--shadow-float)] will-change-transform ${
                    showCompactBadge ? 'rounded-[12px]' : 'rounded-[18px]'
                } ${
                    model.expanded ? 'w-[340px] max-w-[calc(100vw-24px)]' : 'h-full w-full'
                } ${interactive ? 'cursor-pointer' : ''} ${
                    !model.expanded && interactive ? 'transition-transform duration-150 hover:scale-[1.03] active:scale-[0.97]' : ''
                }`}
            >
                <ChristmasSmartIslandSnow />
                <AnimatePresence mode="wait" initial={false}>
                    {showCompactBadge ? (
                        <motion.div
                            key="compact-badge"
                            initial={prefersReduced ? false : { opacity: 0, scale: 0.9 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={prefersReduced ? undefined : { opacity: 0, scale: 0.9 }}
                            transition={{ duration: 0.14 }}
                            className="flex h-full w-full flex-col items-center justify-center select-none"
                        >
                            <span className="text-[8.5px] font-bold tracking-[0.06em] leading-none text-t2-now mb-0.5">
                                {format(activeDate, 'MMM', { locale: de }).replace('.', '').toUpperCase()}
                            </span>
                            <span className="text-[14px] font-bold leading-none text-t2-ink">
                                {format(activeDate, 'd')}
                            </span>
                        </motion.div>
                    ) : (
                        <motion.div
                            key="full-island"
                            initial={prefersReduced ? false : { opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={prefersReduced ? undefined : { opacity: 0 }}
                            transition={{ duration: 0.14 }}
                            className="h-full w-full"
                        >
                            <IslandBody model={model} text={text} selectedDate={selectedDate} onSelectDate={onSelectDate} />
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>
        </motion.div>
    );
}
