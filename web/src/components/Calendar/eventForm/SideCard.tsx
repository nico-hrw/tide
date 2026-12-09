'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { DT } from '@/lib/designTokens';

const GAP = 12;
const WIDE = 280;
const NARROW = 220;
const MARGIN = 8;

type Placement = 'right' | 'left' | 'over';

/** Where the side card fits next to the main card. */
function usePlacement(main: HTMLElement | null): Placement {
    const [placement, setPlacement] = useState<Placement>('right');
    useEffect(() => {
        if (!main) return;
        const place = () => {
            const r = main.getBoundingClientRect();
            if (r.right + GAP + WIDE <= window.innerWidth - MARGIN) setPlacement('right');
            else if (r.left - GAP - WIDE >= MARGIN) setPlacement('left');
            else setPlacement('over');
        };
        // After the popover has positioned the main card.
        const frame = requestAnimationFrame(place);
        window.addEventListener('resize', place);
        return () => { cancelAnimationFrame(frame); window.removeEventListener('resize', place); };
    }, [main]);
    return placement;
}

const POSITION: Record<Placement, React.CSSProperties> = {
    right: { top: 0, left: `calc(100% + ${GAP}px)` },
    left: { top: 0, right: `calc(100% + ${GAP}px)` },
    over: { top: 64, right: 16 },
};

/**
 * The card beside the event popup. It stays one box: switching between options, date and time
 * changes its size smoothly while the new content fades in.
 */
export function SideCard({ main, panel, wide, children }: {
    main: HTMLElement | null;
    /** Name of the shown content; a change fades the new content in. */
    panel: string;
    wide: boolean;
    children: React.ReactNode;
}) {
    const placement = usePlacement(main);
    const content = useRef<HTMLDivElement>(null);
    const [height, setHeight] = useState<number>();
    useLayoutEffect(() => {
        const el = content.current;
        if (!el) return;
        const measure = () => setHeight(el.offsetHeight || undefined);
        measure();
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
        observer?.observe(el);
        return () => observer?.disconnect();
    }, [panel]);
    const width = wide ? WIDE : NARROW;
    return (
        <div
            data-popover-extra
            data-testid="event-side-card"
            onMouseDown={(e) => e.stopPropagation()}
            className="pointer-events-auto absolute z-10 overflow-y-auto overflow-x-hidden rounded-3xl border border-t2-line bg-t2-surface transition-[width,height] duration-[400ms] ease-[cubic-bezier(.3,.8,.3,1)]"
            style={{ ...POSITION[placement], width, height, maxHeight: 'calc(100vh - 16px)', boxShadow: DT.overlay.shadow }}
        >
            <div ref={content} key={panel} className={`animate-in fade-in slide-in-from-bottom-2 duration-300 ${wide ? 'p-4' : 'p-2.5'}`} style={{ width: width - 2 }}>
                {children}
            </div>
        </div>
    );
}
