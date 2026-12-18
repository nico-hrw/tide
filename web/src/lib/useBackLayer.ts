import { useEffect, useRef } from 'react';

/**
 * Back layers for the Android back gesture / hardware back in the WebView.
 *
 * Every open overlay (and every mobile tab change) pushes one history entry and registers a
 * "go back" callback. One shared popstate listener pops the newest layer, so a back press closes
 * the topmost layer or returns to the previous tab, and only leaves the app when no layer is left.
 * A layer closed by a button drops its own history entry without firing its callback.
 */
interface BackLayer { onBack: () => void }

const stack: BackLayer[] = [];
/** history.back() calls we made ourselves; their popstate must not pop another layer. */
let ownBacks = 0;
let pendingBacks = 0;
let flushScheduled = false;
let installed = false;

function flushPendingBacks() {
    flushScheduled = false;
    if (pendingBacks <= 0) return;
    const n = pendingBacks;
    pendingBacks = 0;
    ownBacks++;
    window.history.go(-n);
}

function onPopState() {
    if (ownBacks > 0) { ownBacks--; return; }
    const top = stack.pop();
    top?.onBack();
}

function ensureInstalled() {
    if (installed || typeof window === 'undefined') return;
    window.addEventListener('popstate', onPopState);
    installed = true;
}

/** Pushes a back layer. Returns `dispose`, which removes the layer silently (closed by a button). */
export function pushBackLayer(onBack: () => void): () => void {
    ensureInstalled();
    const layer: BackLayer = { onBack };
    stack.push(layer);
    if (pendingBacks > 0) {
        pendingBacks--;
    } else {
        window.history.pushState({ tideBackLayer: true }, '');
    }
    return () => {
        const idx = stack.lastIndexOf(layer);
        if (idx === -1) return; // already popped by the back gesture
        stack.splice(idx, 1);
        pendingBacks++;
        if (!flushScheduled) {
            flushScheduled = true;
            queueMicrotask(flushPendingBacks);
        }
    };
}

/** Keeps a back layer while `open` is true; the back gesture calls `onBack` (which should close it). */
export function useBackLayer(open: boolean, onBack: () => void) {
    const onBackRef = useRef(onBack);
    useEffect(() => {
        onBackRef.current = onBack;
    }, [onBack]);
    useEffect(() => {
        if (!open) return;
        return pushBackLayer(() => onBackRef.current());
    }, [open]);
}
