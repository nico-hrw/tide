/**
 * Close timers of every popup, menu and message (one system, different durations per popup).
 *
 * Two timers run side by side; the popup closes as soon as either one has run out:
 *
 * A. Reactive timer (`remaining`): runs down while the mouse is away from the popup. It runs faster the further
 *    and the faster the mouse moves away (linear, not exponential), refills while the mouse is near, and wins
 *    time while the mouse heads back towards the popup. Capped at `duration`.
 *
 * B. Ceiling timer (`ceilingLeft`): the more lenient upper limit. It runs down regardless of the mouse and only
 *    stands still while the mouse is very near. When the mouse arrives it is topped up to `ceilingGain`, but
 *    never gains more than that in total. Capped at `ceiling`.
 *
 * Settings-like dialogs are not timed at all (they are simply not passed through this system).
 * Pure functions; the hook (usePopupTimer) feeds them the distance each frame.
 */
export interface PopupTimerConfig {
    /** Timer A: ms of time at full, from "mouse far away" until closing */
    duration: number;
    /** Timer B: ms of total open time, independent of the mouse (except very near) */
    ceiling: number;
    /** Distance (px) up to which the mouse counts as "at the popup": A refills, B stands still */
    nearPx: number;
    /** Distance (px) up to which moving towards the popup wins time back on A, and speed-up applies */
    reachPx: number;
    /** Refill speed of A near the popup, in ms of time per ms passed */
    refillPerMs: number;
    /** Timer B is topped up to this value when the mouse arrives near the popup (never more) */
    ceilingGain: number;
}

export const defaultPopupTimerConfig = (duration = 2200, ceiling = 5000): PopupTimerConfig => ({
    duration,
    ceiling,
    nearPx: 48,
    reachPx: 320,
    refillPerMs: 3,
    ceilingGain: 750,
});

export interface PopupTimerState {
    /** Timer A: ms left (reactive) */
    remaining: number;
    /** Timer B: ms left (ceiling) */
    ceilingLeft: number;
    /** last distance mouse -> popup, null while unknown */
    lastDistance: number | null;
}

export const initialPopupTimer = (cfg: PopupTimerConfig): PopupTimerState => ({
    remaining: cfg.duration,
    ceilingLeft: cfg.ceiling,
    lastDistance: null,
});

/**
 * `distance` = px between mouse and popup (0 over it), or null if unknown (touch): then the popup never expires.
 * `hold` keeps it open and full (e.g. while a text field inside has focus).
 */
export function stepPopupTimer(
    s: PopupTimerState,
    dt: number,
    distance: number | null,
    cfg: PopupTimerConfig,
    hold = false,
): { state: PopupTimerState; expired: boolean } {
    if (hold || distance === null) {
        return { state: { remaining: cfg.duration, ceilingLeft: cfg.ceiling, lastDistance: distance }, expired: false };
    }
    const near = distance <= cfg.nearPx;
    let remaining = s.remaining;
    let ceilingLeft = s.ceilingLeft;

    if (near) {
        remaining = Math.min(cfg.duration, remaining + dt * cfg.refillPerMs);
        // B stands still here; arriving tops it up, but never beyond the gain
        ceilingLeft = Math.min(cfg.ceiling, Math.max(ceilingLeft, cfg.ceilingGain));
    } else {
        // speed of the mouse away from the popup in px per ms (negative = towards it)
        const v = s.lastDistance === null || dt <= 0 ? 0 : (distance - s.lastDistance) / dt;
        const farness = Math.min(distance / cfg.reachPx, 2) * 0.5; // 0..1: further away runs faster
        const speed = Math.min(Math.max(v, 0) * 2, 2); // 0..2: fast movement away runs faster
        remaining -= dt * (1 + farness + speed);
        const approaching = s.lastDistance !== null && distance < s.lastDistance - 0.5 && distance <= cfg.reachPx;
        if (approaching) remaining += dt * 3; // net +2 per ms of approach
        remaining = Math.min(remaining, cfg.duration);
        ceilingLeft -= dt;
    }
    const expired = remaining <= 0 || ceilingLeft <= 0;
    return { state: { remaining, ceilingLeft, lastDistance: distance }, expired };
}

/** 0..1 for each timer (1 = full). */
export function popupTimerProgress(s: PopupTimerState, cfg: PopupTimerConfig): { reactive: number; ceiling: number } {
    return {
        reactive: Math.max(0, Math.min(1, s.remaining / cfg.duration)),
        ceiling: Math.max(0, Math.min(1, s.ceilingLeft / cfg.ceiling)),
    };
}
