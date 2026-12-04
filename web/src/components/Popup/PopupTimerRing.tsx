import type { RefObject } from 'react';
import { POPUP_RING_RADIUS } from '@/hooks/usePopupTimer';

interface PopupTimerRingProps {
    reactiveRef: RefObject<SVGCircleElement | null>;
    ceilingRef: RefObject<SVGCircleElement | null>;
}

/**
 * The close timers of a popup as a small circle in its top-left corner: the outer ring is the reactive timer
 * (runs down while the mouse is away), the inner dot the ceiling timer. Empty ring = closes. Put it inside the popup,
 * which needs `relative`. Driven by usePopupTimer.
 */
export function PopupTimerRing({ reactiveRef, ceilingRef }: PopupTimerRingProps) {
    const size = 2 * POPUP_RING_RADIUS.reactive + 2;
    const c = size / 2;
    return (
        <svg
            className="pointer-events-none absolute left-2 top-2 z-10 -rotate-90"
            width={size}
            height={size}
            viewBox={`0 0 ${size} ${size}`}
            aria-hidden="true"
        >
            <circle cx={c} cy={c} r={POPUP_RING_RADIUS.reactive} fill="none" strokeWidth={1.5} className="stroke-t2-line" />
            <circle
                ref={reactiveRef}
                cx={c}
                cy={c}
                r={POPUP_RING_RADIUS.reactive}
                fill="none"
                strokeWidth={1.5}
                strokeLinecap="round"
                className="stroke-t2-ink-3"
            />
            <circle cx={c} cy={c} r={POPUP_RING_RADIUS.ceiling} fill="none" strokeWidth={1.5} className="stroke-t2-line" />
            <circle
                ref={ceilingRef}
                cx={c}
                cy={c}
                r={POPUP_RING_RADIUS.ceiling}
                fill="none"
                strokeWidth={1.5}
                strokeLinecap="round"
                className="stroke-t2-ink-2"
            />
        </svg>
    );
}

export default PopupTimerRing;
