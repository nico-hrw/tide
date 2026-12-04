import { describe, expect, it } from 'vitest';
import { defaultPopupTimerConfig, initialPopupTimer, popupTimerProgress, stepPopupTimer, type PopupTimerState } from '@/lib/popupTimer';

const cfg = defaultPopupTimerConfig(1000, 5000);

describe('stepPopupTimer', () => {
  it('timer A runs down while the mouse is far away and the popup closes', () => {
    let s = initialPopupTimer(cfg);
    let expired = false;
    for (let i = 0; i < 20 && !expired; i++) {
      const r = stepPopupTimer(s, 100, 600, cfg);
      s = r.state;
      expired = r.expired;
    }
    expect(expired).toBe(true);
  });
  it('runs faster the further away the mouse is', () => {
    const near = stepPopupTimer({ remaining: 500, ceilingLeft: 5000, lastDistance: 60 }, 100, 60, cfg).state;
    const far = stepPopupTimer({ remaining: 500, ceilingLeft: 5000, lastDistance: 900 }, 100, 900, cfg).state;
    expect(500 - far.remaining).toBeGreaterThan(500 - near.remaining + 0);
  });
  it('runs faster when the mouse moves away quickly', () => {
    const slow = stepPopupTimer({ remaining: 500, ceilingLeft: 5000, lastDistance: 200 }, 100, 200.1, cfg).state;
    const fast = stepPopupTimer({ remaining: 500, ceilingLeft: 5000, lastDistance: 200 }, 100, 300, cfg).state;
    expect(500 - fast.remaining).toBeGreaterThan(500 - slow.remaining);
  });
  it('refills A near the popup, never above its duration', () => {
    let s: PopupTimerState = { remaining: 300, ceilingLeft: 5000, lastDistance: 100 };
    s = stepPopupTimer(s, 100, 20, cfg).state;
    expect(s.remaining).toBe(600);
    for (let i = 0; i < 10; i++) s = stepPopupTimer(s, 100, 0, cfg).state;
    expect(s.remaining).toBe(cfg.duration);
    expect(popupTimerProgress(s, cfg).reactive).toBe(1);
  });
  it('wins time on A while the mouse heads back towards the popup', () => {
    const s = stepPopupTimer({ remaining: 500, ceilingLeft: 5000, lastDistance: 300 }, 100, 250, cfg).state;
    expect(s.remaining).toBeGreaterThan(500);
  });
  it('tops B up to 750 ms when the mouse arrives, and gains nothing above that', () => {
    const low = stepPopupTimer({ remaining: 1000, ceilingLeft: 300, lastDistance: 200 }, 10, 0, cfg).state;
    expect(low.ceilingLeft).toBe(750);
    const high = stepPopupTimer({ remaining: 1000, ceilingLeft: 1200, lastDistance: 200 }, 10, 0, cfg).state;
    expect(high.ceilingLeft).toBe(1200);
  });
  it('B runs down regardless of the mouse and expires', () => {
    let s = initialPopupTimer({ ...cfg, duration: 1e9 });
    s = { ...s, lastDistance: 0 };
    let expired = false;
    for (let i = 0; i < 100 && !expired; i++) {
      const r = stepPopupTimer(s, 100, 30, cfg); // near: B stands still
      s = r.state;
      expired = r.expired;
    }
    expect(expired).toBe(false);
    s = { ...s, lastDistance: 500 };
    for (let i = 0; i < 100 && !expired; i++) {
      const r = stepPopupTimer(s, 100, 500, { ...cfg, duration: 1e9 });
      s = r.state;
      expired = r.expired;
    }
    expect(expired).toBe(true);
  });
  it('never expires without a mouse (touch) or while held', () => {
    const touch = stepPopupTimer({ remaining: 1, ceilingLeft: 1, lastDistance: null }, 500, null, cfg);
    expect(touch.expired).toBe(false);
    expect(touch.state.remaining).toBe(cfg.duration);
    const held = stepPopupTimer({ remaining: 1, ceilingLeft: 1, lastDistance: 900 }, 500, 900, cfg, true);
    expect(held.expired).toBe(false);
    expect(held.state.remaining).toBe(cfg.duration);
    expect(held.state.ceilingLeft).toBe(cfg.ceiling);
  });
  it('reports the share of each timer for the ring', () => {
    expect(popupTimerProgress({ remaining: 250, ceilingLeft: 2500, lastDistance: null }, cfg)).toEqual({ reactive: 0.25, ceiling: 0.5 });
    expect(popupTimerProgress({ remaining: -5, ceilingLeft: -5, lastDistance: null }, cfg)).toEqual({ reactive: 0, ceiling: 0 });
  });
});
