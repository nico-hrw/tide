"use client";

import React from 'react';
import { DT } from '@/lib/designTokens';
import { LoadingIndicator } from './LoadingIndicator';

export type OverlayButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  busy?: boolean;
};

const BASE =
  'relative inline-flex items-center justify-center h-10 px-4 rounded-[10px] text-sm font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60';

/** Keeps the button width stable: label stays in layout (hidden) while busy. */
function Content({ busy, children }: { busy?: boolean; children: React.ReactNode }) {
  if (!busy) return <>{children}</>;
  return (
    <>
      <span className="invisible">{children}</span>
      <span className="absolute inset-0 flex items-center justify-center">
        <LoadingIndicator size="xs" />
      </span>
    </>
  );
}

export function ButtonDanger({ busy = false, disabled, className = '', style, children, ...rest }: OverlayButtonProps) {
  const [hover, setHover] = React.useState(false);
  const isDisabled = disabled || busy;
  return (
    <button
      type="button"
      {...rest}
      disabled={isDisabled}
      aria-busy={busy || undefined}
      onMouseEnter={(e) => { setHover(true); rest.onMouseEnter?.(e); }}
      onMouseLeave={(e) => { setHover(false); rest.onMouseLeave?.(e); }}
      className={`${BASE} ${className}`.trim()}
      style={{
        background: hover && !isDisabled ? DT.overlay.danger.hover : DT.overlay.danger.bg,
        color: DT.overlay.danger.text,
        ...style,
      }}
    >
      <Content busy={busy}>{children}</Content>
    </button>
  );
}

export function ButtonPrimary({ busy = false, disabled, className = '', children, ...rest }: OverlayButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={`${BASE} bg-t2-accent text-t2-accent-ink hover:opacity-90 ${className}`.trim()}
    >
      <Content busy={busy}>{children}</Content>
    </button>
  );
}

export function ButtonSecondary({ busy = false, disabled, className = '', children, ...rest }: OverlayButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={`${BASE} border border-border bg-transparent text-t2-ink hover:bg-t2-hover ${className}`.trim()}
    >
      <Content busy={busy}>{children}</Content>
    </button>
  );
}

export default ButtonDanger;
