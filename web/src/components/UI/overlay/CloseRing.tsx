"use client";

import React from 'react';
import { DT } from '@/lib/designTokens';

const SIZE = 16;
const STROKE = 2;
const RADIUS = (SIZE - STROKE) / 2;
const CENTER = SIZE / 2;

/** Arc from fraction a to b of the full circle, starting at 12 o'clock, clockwise. */
function arc(a: number, b: number): string {
  const end = Math.min(b, 0.9999);
  if (end <= a) return '';
  const point = (f: number) => {
    const angle = f * 2 * Math.PI - Math.PI / 2;
    return `${CENTER + RADIUS * Math.cos(angle)} ${CENTER + RADIUS * Math.sin(angle)}`;
  };
  const large = end - a > 0.5 ? 1 : 0;
  return `M ${point(a)} A ${RADIUS} ${RADIUS} 0 ${large} 1 ${point(end)}`;
}

export interface CloseRingProps {
  /** R / base, 0..1: filled arc. */
  remaining: number;
  /** C / base, 0..1: the range beyond it is drawn as a dashed track. */
  ceiling: number;
}

export function CloseRing({ remaining, ceiling }: CloseRingProps) {
  const r = Math.min(Math.max(remaining, 0), 1);
  const c = Math.min(Math.max(ceiling, r), 1);
  return (
    <svg
      width={SIZE}
      height={SIZE}
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      aria-hidden="true"
      className="pointer-events-none"
    >
      <path
        d={arc(c, 1)}
        fill="none"
        stroke={DT.overlay.border}
        strokeWidth={STROKE}
        strokeDasharray="1.5 2.5"
      />
      <path
        d={arc(0, r)}
        fill="none"
        stroke="var(--t2-ink-2)"
        strokeWidth={STROKE}
        strokeLinecap="round"
      />
    </svg>
  );
}

export default CloseRing;
