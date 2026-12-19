"use client";

import React, { useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, Check, Info, X } from 'lucide-react';
import { DT } from '@/lib/designTokens';
import { useFeedbackStore, type Toast } from '@/store/useFeedbackStore';
import { defaultToastTimerConfig, initialToastTimer, stepToastTimer, toastTimerProgress } from '@/lib/toastTimer';
import { distanceToRect, getMousePos, trackMouse } from '@/lib/mousePosition';
import { ButtonDanger, ButtonPrimary, ButtonSecondary, Dialog } from '@/components/UI/overlay';

const RING_R = 12;
const RING_C = 2 * Math.PI * RING_R;

function ToastItem({ toast }: { toast: Toast }) {
    const dismiss = useFeedbackStore((s) => s.dismissToast);
    const rootRef = useRef<HTMLDivElement>(null);
    const ringRef = useRef<SVGCircleElement>(null);

    // Auto-dismiss: slow users get more time while the mouse heads for the banner (see lib/toastTimer.ts)
    useEffect(() => {
        trackMouse();
        const cfg = defaultToastTimerConfig(toast.duration);
        let state = initialToastTimer(toast.duration);
        let shown = 1; // eased ring value, so it glides instead of jumping
        let last = performance.now();
        let raf = 0;
        const tick = (now: number) => {
            const dt = Math.min(now - last, 100); // a background tab must not burn the timer in one step
            last = now;
            const rect = rootRef.current?.getBoundingClientRect();
            const mouse = getMousePos();
            const distance = rect && mouse ? distanceToRect(mouse, rect) : null;
            const r = stepToastTimer(state, dt, distance, cfg);
            state = r.state;
            if (r.expired) { dismiss(toast.id); return; }
            const target = toastTimerProgress(state, cfg);
            shown += (target - shown) * (1 - Math.exp(-dt / 140));
            ringRef.current?.setAttribute('stroke-dashoffset', String(RING_C * (1 - shown)));
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [toast.id, toast.duration, dismiss]);

    const Icon = toast.tone === 'error' ? AlertCircle : toast.tone === 'success' ? Check : Info;
    return (
        <motion.div
            ref={rootRef}
            layout
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.95 }}
            transition={{ duration: 0.18, ease: DT.motion.easeOut }}
            role={toast.tone === 'error' ? 'alert' : 'status'}
            className="pointer-events-auto flex min-w-[260px] max-w-[min(440px,calc(100vw-32px))] items-center gap-3 rounded-2xl border border-t2-line bg-t2-surface px-4 py-3 text-t2-ink shadow-[0_14px_36px_rgba(0,0,0,0.18)]"
        >
            <Icon size={16} className={`shrink-0 ${toast.tone === 'error' ? 'text-t2-late' : 'text-t2-ink-3'}`} aria-hidden />
            <span className="min-w-0 flex-1 text-[13.5px] leading-snug">{toast.message}</span>
            {toast.action && (
                <button
                    type="button"
                    onClick={() => { void toast.action!.onClick(); dismiss(toast.id); }}
                    className="shrink-0 rounded-lg bg-t2-ink px-3 py-1.5 text-[12.5px] font-semibold text-t2-bg transition-opacity hover:opacity-90 cursor-pointer"
                >
                    {toast.action.label}
                </button>
            )}
            <button
                type="button"
                onClick={() => dismiss(toast.id)}
                aria-label="Schließen"
                className="relative -mr-1.5 grid h-7 w-7 shrink-0 place-items-center rounded-full text-t2-ink-3 transition-colors hover:bg-t2-hover hover:text-t2-ink active:scale-95 cursor-pointer"
            >
                <svg className="pointer-events-none absolute inset-0 -rotate-90" viewBox="0 0 28 28" aria-hidden>
                    <circle cx="14" cy="14" r={RING_R} fill="none" stroke="currentColor" strokeOpacity="0.15" strokeWidth="2" />
                    <circle ref={ringRef} cx="14" cy="14" r={RING_R} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
                        strokeDasharray={RING_C} strokeDashoffset={0} />
                </svg>
                <X size={13} />
            </button>
        </motion.div>
    );
}

function ConfirmDialog() {
    const request = useFeedbackStore((s) => s.confirm);
    const resolve = useFeedbackStore((s) => s.resolveConfirm);
    const tone = request?.tone;

    // Destructive questions start on "cancel" so a stray Enter never deletes.
    // A callback ref, because the dialog mounts after the first render of this component.
    const focusFooter = useCallback((el: HTMLSpanElement | null) => {
        const buttons = el?.querySelectorAll('button');
        if (buttons?.length) buttons[tone === 'danger' ? 0 : buttons.length - 1].focus();
    }, [tone]);

    if (!request) return null;
    const danger = request.tone === 'danger';
    const ConfirmButton = danger ? ButtonDanger : ButtonPrimary;
    return (
        <Dialog
            open
            onClose={() => resolve(false)}
            title={request.title}
            description={request.message ? <span className="whitespace-pre-line">{request.message}</span> : undefined}
            size="sm"
            showCloseButton={false}
            footer={
                <span ref={focusFooter} className="contents">
                    <ButtonSecondary onClick={() => resolve(false)}>{request.cancelLabel}</ButtonSecondary>
                    <ConfirmButton onClick={() => resolve(true)}>{request.confirmLabel}</ConfirmButton>
                </span>
            }
        >
            {null}
        </Dialog>
    );
}

/** Mounted once at the root: the stack of toasts and the question dialog (see lib/feedback.ts). */
export default function FeedbackHost() {
    const toasts = useFeedbackStore((s) => s.toasts);
    const mounted = React.useSyncExternalStore(() => () => {}, () => true, () => false);
    if (!mounted) return null;
    return createPortal(
        <>
            <div className="pointer-events-none fixed inset-x-0 z-[1250] flex flex-col items-center gap-2 px-4"
                style={{ bottom: 'max(1.25rem, calc(env(safe-area-inset-bottom) + 0.5rem))' }}>
                <AnimatePresence mode="popLayout">
                    {toasts.map((t) => <ToastItem key={t.id} toast={t} />)}
                </AnimatePresence>
            </div>
            <ConfirmDialog />
        </>,
        document.body,
    );
}
