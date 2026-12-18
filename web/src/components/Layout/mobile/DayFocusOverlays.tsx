'use client';

import React, { useId, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { EyeOff, Pencil, Trash2 } from 'lucide-react';

interface GhostCardRect {
  id: string;
  z: number;
  bg: string;
  x: number;
  y: number;
  w: number;
  h: number;
  tx: number;
  ty: number;
  tw: number;
  th: number;
}

/**
 * Renders dashed outlines for overlapped events inside a cluster, automatically
 * masked out wherever a higher-z-index card's text/time zone sits.
 */
export function DayClusterGhostOverlay({
  containerRef,
  depKey,
}: {
  containerRef: React.RefObject<HTMLDivElement | null>;
  depKey: string;
}) {
  const rawMaskPrefix = useId().replace(/:/g, '');
  const [box, setBox] = useState<{ w: number; h: number; cards: GhostCardRect[] }>({
    w: 0,
    h: 0,
    cards: [],
  });

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      const lr = el.getBoundingClientRect();
      if (lr.width <= 0 || lr.height <= 0) return;

      const cards: GhostCardRect[] = Array.from(
        el.querySelectorAll<HTMLElement>('[data-cluster-ev]'),
      ).map((cardEl) => {
        const r = cardEl.getBoundingClientRect();
        const tz = cardEl.querySelector<HTMLElement>('[data-ev-text-zone]');
        const tzr = tz ? tz.getBoundingClientRect() : null;
        const z = parseInt(getComputedStyle(cardEl).zIndex || '1', 10) || 1;
        const bg = getComputedStyle(cardEl).backgroundColor || '#647677';
        return {
          id: cardEl.getAttribute('data-cluster-ev') || '',
          z,
          bg,
          x: r.left - lr.left,
          y: r.top - lr.top,
          w: r.width,
          h: r.height,
          tx: tzr ? tzr.left - lr.left - 4 : 0,
          ty: tzr ? tzr.top - lr.top - 3 : 0,
          tw: tzr ? tzr.width + 8 : 0,
          th: tzr ? tzr.height + 6 : 0,
        };
      });

      setBox({ w: lr.width, h: lr.height, cards });
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [containerRef, depKey]);

  if (box.cards.length < 2 || box.w <= 0 || box.h <= 0) return null;

  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full overflow-visible z-[38]"
    >
      <defs>
        {box.cards.map((c, idx) => {
          const maskId = `${rawMaskPrefix}-${idx}`;
          const cutouts = box.cards.filter(
            (other) => other.id !== c.id && other.z >= c.z && other.tw > 0,
          );
          return (
            <mask key={maskId} id={maskId}>
              <rect x={0} y={0} width={box.w} height={box.h} fill="white" />
              {cutouts.map((other) => (
                <rect
                  key={other.id}
                  x={other.tx}
                  y={other.ty}
                  width={other.tw}
                  height={other.th}
                  rx={6}
                  fill="black"
                />
              ))}
            </mask>
          );
        })}
      </defs>
      {box.cards.map((c, idx) => {
        const maskId = `${rawMaskPrefix}-${idx}`;
        return (
          <rect
            key={c.id}
            x={c.x + 1}
            y={c.y + 1}
            width={Math.max(0, c.w - 2)}
            height={Math.max(0, c.h - 2)}
            rx={13}
            fill="none"
            stroke={c.bg}
            strokeWidth={1.6}
            strokeDasharray="5 4"
            opacity={0.6}
            mask={`url(#${maskId})`}
          />
        );
      })}
    </svg>
  );
}

/**
 * Thumb-friendly floating action bar above MobileBottomNav (Variante B).
 */
export function DayThumbActionBar({
  title,
  timeLabel,
  isExternal,
  onEdit,
  onHideExternal,
  onDelete,
  onClose,
}: {
  title: string;
  timeLabel: string;
  isExternal?: boolean;
  onEdit: () => void;
  onHideExternal?: () => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      onClick={(e) => e.stopPropagation()}
      className="fixed left-3 right-3 z-[45] mx-auto max-w-[520px] rounded-2xl border border-t2-line bg-t2-surface/95 backdrop-blur-md shadow-[var(--shadow-float)] px-3 py-2 flex items-center justify-between gap-2"
      style={{ bottom: 'calc(80px + env(safe-area-inset-bottom, 0px))' }}
    >
      <div className="min-w-0 flex-1">
        <div className="text-[12.5px] font-bold text-t2-ink truncate">{title || 'Termin'}</div>
        <div className="text-[11px] text-t2-ink-3 truncate">{timeLabel}</div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={() => {
            onClose();
            onEdit();
          }}
          className="bg-transparent hover:bg-t2-hover rounded-lg px-2 py-1.5 text-[11.5px] font-semibold text-t2-ink inline-flex items-center gap-1 cursor-pointer active:scale-95 transition-transform"
        >
          <Pencil size={14} />
          <span>Bearbeiten</span>
        </button>

        {isExternal && onHideExternal && (
          <button
            type="button"
            aria-label="In diesem Workspace ausblenden"
            title="In diesem Workspace ausblenden"
            onClick={() => {
              onHideExternal();
              onClose();
            }}
            className="bg-transparent hover:bg-t2-hover rounded-lg px-2 py-1.5 text-[11.5px] font-semibold text-t2-ink-2 inline-flex items-center gap-1 cursor-pointer active:scale-95 transition-transform"
          >
            <EyeOff size={14} />
          </button>
        )}

        {onDelete && (
          <button
            type="button"
            onClick={() => {
              onClose();
              onDelete();
            }}
            className="bg-transparent hover:bg-t2-hover rounded-lg px-2 py-1.5 text-[11.5px] font-semibold text-t2-late inline-flex items-center gap-1 cursor-pointer active:scale-95 transition-transform"
          >
            <Trash2 size={14} />
            <span>Löschen</span>
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}
