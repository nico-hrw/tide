"use client";

import React from 'react';

const DOT_PX = { xs: 4, sm: 6, md: 8 } as const;
const DELAYS_MS = [0, 150, 300];

export interface LoadingIndicatorProps {
  size?: keyof typeof DOT_PX;
}

/** Three dots in a wave. Color follows `currentColor`. */
export function LoadingIndicator({ size = 'sm' }: LoadingIndicatorProps) {
  const dot = DOT_PX[size];
  return (
    <span role="status" aria-label="Loading" className="inline-flex items-center" style={{ gap: dot / 2 }}>
      <style>{`@keyframes overlay-dot-wave{0%,60%,100%{transform:translateY(0);opacity:.4}30%{transform:translateY(-${dot * 0.6}px);opacity:1}}`}</style>
      {DELAYS_MS.map((delay) => (
        <span
          key={delay}
          style={{
            width: dot,
            height: dot,
            borderRadius: '50%',
            background: 'currentColor',
            animation: 'overlay-dot-wave 900ms ease-in-out infinite',
            animationDelay: `${delay}ms`,
          }}
        />
      ))}
    </span>
  );
}

export default LoadingIndicator;
