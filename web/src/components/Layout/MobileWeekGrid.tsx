"use client";

import React, { useRef, useState, useCallback, useEffect } from 'react';
import { paletteFor } from './mobile/eventPalette';

const withAlpha = (c: string, pct: number) => `color-mix(in srgb, ${c} ${pct}%, transparent)`;
import { flushSync } from 'react-dom';
import { format, isSameDay } from 'date-fns';
import { de } from 'date-fns/locale';

const DEFAULT_HOUR_H = 42;
const TIME_W = 38;
const HOURS = Array.from({ length: 24 }, (_, i) => i);
const SNAP_MINS = 15;
const MIN_HOUR_H = 24;
const MAX_HOUR_H = 120;
const SCROLL_ZONE = 80;
const EDGE_ZONE = 28;

interface CalEvent { id: string; title: string; start: string; end?: string; color?: string; allDay?: boolean; }

interface Props {
  weekDays: Date[];
  events: CalEvent[];
  now: Date;
  onEventTap: (id: string) => void;
  onNewEvent: (start: Date, end: Date) => void;
  onEventUpdate?: (id: string, newStart: Date, newEnd: Date) => void;
  onWeekShift?: (dir: 1 | -1) => void;
  onEventDragChange?: (active: boolean) => void;
  hideTimeStrip?: boolean;
  onScrollY?: (top: number) => void;
  onHourHeightChange?: (h: number) => void;
  expandedColIdx?: number | null;
  onToggleExpandCol?: (colIdx: number) => void;
}

function snapMins(m: number) { return Math.round(m / SNAP_MINS) * SNAP_MINS; }
function minsToPx(m: number, hh: number) { return (m / 60) * hh; }
function pxToMins(px: number, hh: number) { return (px / hh) * 60; }
function snapY(y: number, hh: number) { return minsToPx(snapMins(Math.max(0, pxToMins(y, hh))), hh); }
function yToDate(y: number, day: Date, hh: number): Date {
  const total = snapMins(Math.max(0, pxToMins(y, hh)));
  const d = new Date(day);
  d.setHours(Math.min(23, Math.floor(total / 60)), total % 60, 0, 0);
  return d;
}
function dayEvents(events: CalEvent[], day: Date): CalEvent[] {
  return events.filter(e => !e.allDay && (() => {
    try {
      const start = new Date(e.start);
      const end = e.end ? new Date(e.end) : new Date(start.getTime() + 3_600_000);
      const dayStart = new Date(day); dayStart.setHours(0, 0, 0, 0);
      const dayEnd = new Date(day); dayEnd.setHours(23, 59, 59, 999);
      // include events that start on this day OR span into this day (overnight continuation)
      return start <= dayEnd && end > dayStart;
    } catch { return false; }
  })());
}

interface CreationDrag { colIdx: number; startY: number; curY: number; }
interface EventDrag {
  eventId: string;
  type: 'move' | 'resize-top' | 'resize-bottom';
  colIdx: number;
  originalColIdx: number;
  startTouchY: number;
  startTouchX: number;
  originalStart: Date;
  originalEnd: Date;
  previewStart: Date;
  previewEnd: Date;
}

// Layout helper for overlapping events in a column
function arrangeEvents(events: CalEvent[], drag?: EventDrag | null): Map<string, { left: number; width: number; lane: number }> {
  const getTimes = (evt: CalEvent) => {
    const isBeingDragged = drag?.eventId === evt.id;
    const start = isBeingDragged ? drag!.previewStart.getTime() : new Date(evt.start).getTime();
    const end = isBeingDragged
      ? drag!.previewEnd.getTime()
      : (evt.end ? new Date(evt.end).getTime() : start + 3_600_000);
    return {
      start,
      end: end > start ? end : start + 3_600_000,
    };
  };

  const sorted = [...events].sort((a, b) => {
    const ta = getTimes(a);
    const tb = getTimes(b);
    if (ta.start === tb.start) {
      return tb.end - ta.end;
    }
    return ta.start - tb.start;
  });

  const clusters: CalEvent[][] = [];
  let currentCluster: CalEvent[] = [];
  let clusterEnd = 0;

  sorted.forEach(evt => {
    const { start, end } = getTimes(evt);

    if (currentCluster.length === 0) {
      currentCluster.push(evt);
      clusterEnd = end;
    } else {
      if (start < clusterEnd) {
        currentCluster.push(evt);
        clusterEnd = Math.max(clusterEnd, end);
      } else {
        clusters.push(currentCluster);
        currentCluster = [evt];
        clusterEnd = end;
      }
    }
  });
  if (currentCluster.length > 0) clusters.push(currentCluster);

  const layout = new Map<string, { left: number; width: number; lane: number }>();

  clusters.forEach(cluster => {
    const lanes: number[] = [];
    const eventLanes = new Map<string, number>();

    cluster.forEach(evt => {
      const { start, end } = getTimes(evt);

      let placed = false;
      for (let i = 0; i < lanes.length; i++) {
        if (lanes[i] <= start) {
          lanes[i] = end;
          eventLanes.set(evt.id, i);
          placed = true;
          break;
        }
      }
      if (!placed) {
        lanes.push(end);
        eventLanes.set(evt.id, lanes.length - 1);
      }
    });

    // Cascade layout (Google Calendar style): each lane is offset to the right and overlaps lower lanes
    const laneCount = lanes.length || 1;
    const step = laneCount > 1 ? Math.min(30, 55 / (laneCount - 1)) : 0;
    cluster.forEach(evt => {
      const lane = eventLanes.get(evt.id) || 0;
      layout.set(evt.id, {
        left: lane * step,
        width: 100 - lane * step,
        lane,
      });
    });
  });

  return layout;
}

// Static hour/half-hour grid lines — memoized so touchmove-driven re-renders don't rebuild gradients.
const HourGridLines = React.memo(function HourGridLines({ hourH }: { hourH: number }) {
  return (
    <div style={{
      position: 'absolute', inset: 0, pointerEvents: 'none',
      backgroundImage: [
        // Even hours strong (0.45), odd hours faint (0.12) — 2*hourH period
        `repeating-linear-gradient(to bottom, rgba(128,128,128,0.45) 0px, rgba(128,128,128,0.45) 0.5px, transparent 0.5px, transparent ${hourH}px, rgba(128,128,128,0.12) ${hourH}px, rgba(128,128,128,0.12) ${hourH + 0.5}px, transparent ${hourH + 0.5}px, transparent ${2 * hourH}px)`,
        // Half-hour tick lines
        `repeating-linear-gradient(to bottom, transparent ${hourH / 2 - 0.5}px, rgba(128,128,128,0.06) ${hourH / 2 - 0.5}px, rgba(128,128,128,0.06) ${hourH / 2 + 0.5}px, transparent ${hourH / 2 + 0.5}px, transparent ${hourH}px)`,
      ].join(', '),
    }} />
  );
});

export default function MobileWeekGrid({ weekDays, events, now, onEventTap, onNewEvent, onEventUpdate, onWeekShift, onEventDragChange, hideTimeStrip, onScrollY, onHourHeightChange, expandedColIdx, onToggleExpandCol }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const columnsRef = useRef<HTMLDivElement>(null);
  const hourHRef = useRef(DEFAULT_HOUR_H);

  const [hourH, setHourH] = useState<number>(() => {
    if (typeof window === 'undefined') return DEFAULT_HOUR_H;
    const s = localStorage.getItem('tide_mobile_hour_h');
    const v = s ? Math.max(MIN_HOUR_H, Math.min(MAX_HOUR_H, parseFloat(s))) : DEFAULT_HOUR_H;
    hourHRef.current = v;
    return v;
  });
  const updateHourH = (v: number) => { hourHRef.current = v; setHourH(v); onHourHeightChange?.(v); };

  const [creation, setCreation] = useState<CreationDrag | null>(null);
  const holdRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isCreatingRef = useRef(false);
  const didHandleRef = useRef(false);

  const [evDrag, setEvDrag] = useState<EventDrag | null>(null);
  const evDragRef = useRef<EventDrag | null>(null);
  const [evHoverPillId, setEvHoverPillId] = useState<string | null>(null);
  const dragOverlayRef = useRef<HTMLElement | null>(null);
  const evHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const evPendingMoveRef = useRef(false); // true while waiting for 1s hold on event move

  const autoScrollRAF = useRef<number | null>(null);
  const edgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pinchRef = useRef({ dist: 0, active: false, scrollTop: 0, centerY: 0 });
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const weekDaysRef = useRef(weekDays);
  useEffect(() => { weekDaysRef.current = weekDays; }, [weekDays]);
  const onEventUpdateRef = useRef(onEventUpdate);
  useEffect(() => { onEventUpdateRef.current = onEventUpdate; }, [onEventUpdate]);
  const onWeekShiftRef = useRef(onWeekShift);
  useEffect(() => { onWeekShiftRef.current = onWeekShift; }, [onWeekShift]);

  useEffect(() => {
    if (!scrollRef.current) return;
    const saved = localStorage.getItem('tide_mobile_scroll');
    if (saved) scrollRef.current.scrollTop = parseFloat(saved);
    else scrollRef.current.scrollTop = Math.max(0, (now.getHours() + now.getMinutes() / 60) * hourHRef.current - hourHRef.current);
  }, []);

  const scrollSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onScroll = () => {
    if (scrollRef.current) onScrollY?.(scrollRef.current.scrollTop);
    if (scrollSaveTimer.current) clearTimeout(scrollSaveTimer.current);
    scrollSaveTimer.current = setTimeout(() => {
      if (scrollRef.current) localStorage.setItem('tide_mobile_scroll', String(scrollRef.current.scrollTop));
    }, 300);
  };
  const nowTop = (now.getHours() + now.getMinutes() / 60) * hourH;

  const stopAutoScroll = () => {
    if (autoScrollRAF.current !== null) { cancelAnimationFrame(autoScrollRAF.current); autoScrollRAF.current = null; }
  };
  const stopEdgeTimer = () => { if (edgeTimerRef.current) { clearTimeout(edgeTimerRef.current); edgeTimerRef.current = null; } };

  const getColIdx = (clientX: number): number => {
    if (!columnsRef.current) return 0;
    const r = columnsRef.current.getBoundingClientRect();
    return Math.max(0, Math.min(weekDaysRef.current.length - 1, Math.floor(((clientX - r.left) / r.width) * weekDaysRef.current.length)));
  };

  const triggerAutoScroll = (touchY: number) => {
    if (!scrollRef.current) return;
    const r = scrollRef.current.getBoundingClientRect();
    const relY = touchY - r.top;
    const h = r.height;
    stopAutoScroll();
    if (relY < SCROLL_ZONE || relY > h - SCROLL_ZONE) {
      const dir = relY < SCROLL_ZONE ? -1 : 1;
      const speed = relY < SCROLL_ZONE ? (SCROLL_ZONE - relY) / 8 : (relY - (h - SCROLL_ZONE)) / 8;
      const tick = () => {
        if (scrollRef.current) scrollRef.current.scrollTop += dir * Math.max(2, speed);
        autoScrollRAF.current = requestAnimationFrame(tick);
      };
      autoScrollRAF.current = requestAnimationFrame(tick);
    }
  };

  const clearHold = () => { if (holdRef.current) clearTimeout(holdRef.current); };

  // ── Creation drag (long-press on empty column area) ──────────────────────────
  const colTouchStart = useCallback((e: React.TouchEvent, colIdx: number) => {
    if (e.touches.length === 2 || evDragRef.current || evPendingMoveRef.current) return;
    const touch = e.touches[0];
    // Use scrollRef top (not column top) to avoid double-counting scrollTop
    const scrollTop = scrollRef.current?.scrollTop ?? 0;
    const scrollViewTop = scrollRef.current?.getBoundingClientRect().top ?? 0;
    const y = snapY(touch.clientY - scrollViewTop + scrollTop, hourHRef.current);
    holdRef.current = setTimeout(() => {
      isCreatingRef.current = true;
      didHandleRef.current = true;
      setCreation({ colIdx, startY: y, curY: y + hourHRef.current });
    }, 420);
  }, []);

  const colTouchMove = useCallback((e: React.TouchEvent, colIdx: number) => {
    if (e.touches.length === 2 || evDragRef.current) return;
    if (!isCreatingRef.current || creation?.colIdx !== colIdx) { clearHold(); return; }
    e.preventDefault();
    const touch = e.touches[0];
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const y = snapY(Math.max(creation!.startY + minsToPx(SNAP_MINS, hourHRef.current), touch.clientY - rect.top + (scrollRef.current?.scrollTop ?? 0)), hourHRef.current);
    setCreation(prev => prev ? { ...prev, curY: y } : null);
  }, [creation]);

  const colTouchEnd = useCallback((colIdx: number) => {
    clearHold();
    if (isCreatingRef.current && creation?.colIdx === colIdx) {
      const day = weekDaysRef.current[colIdx];
      const start = yToDate(creation.startY, day, hourHRef.current);
      const end = yToDate(creation.curY, day, hourHRef.current);
      if (end.getTime() - start.getTime() < 900_000) end.setTime(start.getTime() + 3_600_000);
      onNewEvent(start, end);
    }
    isCreatingRef.current = false;
    setCreation(null);
  }, [creation, onNewEvent]);

  const handleColumnClick = useCallback((e: React.MouseEvent, colIdx: number) => {
    if (didHandleRef.current) { didHandleRef.current = false; return; }
    if (onToggleExpandCol && expandedColIdx !== colIdx) {
      onToggleExpandCol(colIdx);
      return;
    }
    const scrollTop = scrollRef.current?.scrollTop ?? 0;
    const scrollViewTop = scrollRef.current?.getBoundingClientRect().top ?? 0;
    const y = snapY(e.clientY - scrollViewTop + scrollTop, hourHRef.current);
    const start = yToDate(y, weekDaysRef.current[colIdx], hourHRef.current);
    onNewEvent(start, new Date(start.getTime() + 3_600_000));
  }, [onNewEvent, onToggleExpandCol, expandedColIdx]);

  // ── Event drag ───────────────────────────────────────────────────────────────
  // Root cause of "only one column": React re-render moves the event pill between DOM columns,
  // detaching the original touchstart target. Detached elements don't bubble to document.
  // Fix: keep event pill invisible (opacity:0) in original column the whole drag.
  //      DOM overlay follows the finger. Column highlight via direct style (no React re-renders).
  //      Capture-phase listeners are a safety net on top.
  const evTouchStart = useCallback((e: React.TouchEvent, eventId: string, type: EventDrag['type'], colIdx: number) => {
    if (e.touches.length !== 1) return;

    const ev = events.find(ev => ev.id === eventId);
    if (!ev) return;

    const startX = e.touches[0].clientX;
    const startY = e.touches[0].clientY;

    // Resize handles: require a deliberate hold (~220ms) before activating
    // so that normal vertical scrolling never accidentally drags and resizes the event.
    if (type !== 'move') {
      clearHold();
      isCreatingRef.current = false;
      setCreation(null);

      let resizeActivated = false;
      const originalStart = new Date(ev.start);
      const originalEnd = ev.end ? new Date(ev.end) : new Date(originalStart.getTime() + 3_600_000);

      const activateResize = () => {
        if (resizeActivated) return;
        resizeActivated = true;
        didHandleRef.current = true;
        const drag: EventDrag = {
          eventId, type, colIdx, originalColIdx: colIdx,
          startTouchY: startY, startTouchX: startX,
          originalStart, originalEnd,
          previewStart: new Date(originalStart), previewEnd: new Date(originalEnd),
        };
        evDragRef.current = drag;
        flushSync(() => setEvDrag({ ...drag }));
        onEventDragChange?.(true);
        document.body.setAttribute('data-ev-drag', '1');
      };

      const resizeHoldTimer = setTimeout(() => {
        activateResize();
      }, 220);

      const cleanup = () => {
        clearTimeout(resizeHoldTimer);
        stopAutoScroll();
        stopEdgeTimer();
        document.removeEventListener('touchmove', onMove, { capture: true });
        document.removeEventListener('touchend', onEnd, { capture: true });
        document.removeEventListener('touchcancel', onEnd, { capture: true });
      };

      const onMove = (evt: TouchEvent) => {
        if (evt.touches.length === 0) return;
        const touch = evt.touches[0];
        const dy = touch.clientY - startY;
        const dx = touch.clientX - startX;

        if (!resizeActivated) {
          // If the finger moves before the 220ms hold, it's a scroll gesture - abort resize!
          if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
            cleanup();
            return;
          }
          return;
        }

        evt.preventDefault();
        const d = evDragRef.current;
        if (!d) return;
        const hh = hourHRef.current;
        const deltaMins = snapMins(pxToMins(touch.clientY - d.startTouchY, hh));
        let previewStart: Date, previewEnd: Date;
        if (d.type === 'resize-bottom') {
          previewStart = new Date(d.originalStart);
          const endMins = d.originalEnd.getHours() * 60 + d.originalEnd.getMinutes() + deltaMins;
          const clamped = Math.max(d.originalStart.getHours() * 60 + d.originalStart.getMinutes() + 15, Math.min(23 * 60 + 59, endMins));
          previewEnd = new Date(d.originalStart);
          previewEnd.setHours(Math.floor(clamped / 60), clamped % 60, 0, 0);
        } else {
          previewEnd = new Date(d.originalEnd);
          const startMins = d.originalStart.getHours() * 60 + d.originalStart.getMinutes() + deltaMins;
          const clamped = Math.max(0, Math.min(d.originalEnd.getHours() * 60 + d.originalEnd.getMinutes() - 15, startMins));
          previewStart = new Date(d.originalStart);
          previewStart.setHours(Math.floor(clamped / 60), clamped % 60, 0, 0);
        }
        const updated: EventDrag = { ...d, colIdx: d.originalColIdx, previewStart, previewEnd };
        evDragRef.current = updated;
        setEvDrag({ ...updated });
        triggerAutoScroll(touch.clientY);
      };

      const onEnd = () => {
        cleanup();
        if (!resizeActivated) return;
        document.body.removeAttribute('data-ev-drag');
        if (dragOverlayRef.current) { dragOverlayRef.current.remove(); dragOverlayRef.current = null; }
        columnsRef.current?.querySelectorAll<HTMLElement>('[data-col-idx]').forEach(el => el.style.removeProperty('background'));
        const d = evDragRef.current;
        evDragRef.current = null;
        flushSync(() => setEvDrag(null));
        onEventDragChange?.(false);
        // iOS: preventDefault() during drag can freeze UIScrollView. Jiggling scrollTop re-enables it.
        if (scrollRef.current) { const st = scrollRef.current.scrollTop; scrollRef.current.scrollTop = st + 1; scrollRef.current.scrollTop = st; }
        if (d && (d.previewStart.getTime() !== d.originalStart.getTime() || d.previewEnd.getTime() !== d.originalEnd.getTime())) {
          onEventUpdateRef.current?.(d.eventId, d.previewStart, d.previewEnd);
        }
      };

      document.addEventListener('touchmove', onMove, { passive: false, capture: true });
      document.addEventListener('touchend', onEnd, { capture: true });
      document.addEventListener('touchcancel', onEnd, { capture: true });
      return;
    }

    // 'move': require 1 second hold before activating drag.
    // Don't stopPropagation — lets week-swipe handler in MobileLayout receive the touch.
    // Don't preventDefault — allows native scroll while waiting.
    clearHold();
    isCreatingRef.current = false;
    setCreation(null);
    evPendingMoveRef.current = true; // blocks colTouchStart creation timer

    // Pre-capture pill rect while element is still in DOM (before any flushSync)
    const pillEl = (e.currentTarget as HTMLElement).parentElement;
    const pillRect = pillEl ? pillEl.getBoundingClientRect() : null;

    const originalStart = new Date(ev.start);
    const originalEnd = ev.end ? new Date(ev.end) : new Date(originalStart.getTime() + 3_600_000);

    const cancelPending = () => {
      evPendingMoveRef.current = false;
      if (evHoldTimerRef.current) { clearTimeout(evHoldTimerRef.current); evHoldTimerRef.current = null; }
    };

    const onEarlyMove = (evt: TouchEvent) => {
      if (!evt.touches.length) return;
      const dx = Math.abs(evt.touches[0].clientX - startX);
      const dy = Math.abs(evt.touches[0].clientY - startY);
      if (dx > 8 || dy > 8) {
        cancelPending();
        document.removeEventListener('touchmove', onEarlyMove);
        document.removeEventListener('touchend', onEarlyEnd);
      }
    };
    const onEarlyEnd = () => {
      cancelPending();
      document.removeEventListener('touchmove', onEarlyMove);
    };

    document.addEventListener('touchmove', onEarlyMove, { passive: true });
    document.addEventListener('touchend', onEarlyEnd, { once: true });

    evHoldTimerRef.current = setTimeout(() => {
      evHoldTimerRef.current = null;
      evPendingMoveRef.current = false;
      document.removeEventListener('touchmove', onEarlyMove);
      document.removeEventListener('touchend', onEarlyEnd);
      didHandleRef.current = true;

      const drag: EventDrag = {
        eventId, type: 'move', colIdx, originalColIdx: colIdx,
        startTouchY: startY, startTouchX: startX,
        originalStart, originalEnd,
        previewStart: new Date(originalStart), previewEnd: new Date(originalEnd),
      };

      // Show hover/lift on the pill to confirm hold is ready — drag activates on first move
      setEvHoverPillId(eventId);
      onEventDragChange?.(true);
      document.body.setAttribute('data-ev-drag', '1');

      const activateDrag = () => {
        if (evDragRef.current) return; // already activated
        evDragRef.current = drag;
        flushSync(() => { setEvHoverPillId(null); setEvDrag({ ...drag }); });
        if (pillRect && pillRect.width > 0) {
          const color = paletteFor(ev.color).bg;
          const overlay = document.createElement('div');
          overlay.style.cssText = `position:fixed;left:${pillRect.left}px;top:${pillRect.top}px;width:${pillRect.width}px;height:${pillRect.height}px;background:${withAlpha(color, 93)};border-radius:7px;border:2px solid ${color};box-shadow:0 8px 28px ${withAlpha(color, 33)};z-index:9999;pointer-events:none;padding:4px;overflow:hidden;will-change:transform;`;
          const titleEl = document.createElement('div');
          titleEl.style.fontSize = '11px';
          titleEl.style.fontWeight = '700';
          titleEl.style.color = paletteFor(ev.color).ink;
          titleEl.style.lineHeight = '1.3';
          titleEl.style.overflow = 'hidden';
          titleEl.style.textOverflow = 'ellipsis';
          titleEl.style.whiteSpace = 'nowrap';
          titleEl.textContent = ev.title;
          overlay.replaceChildren(titleEl);
          document.body.appendChild(overlay);
          dragOverlayRef.current = overlay;
        }
      };

      const onMove = (evt: TouchEvent) => {
        if (evt.touches.length === 0) return;
        evt.preventDefault();
        activateDrag();
        const d = evDragRef.current;
        if (!d) return;
        const touch = evt.touches[0];
        const hh = hourHRef.current;
        const dy = touch.clientY - d.startTouchY;
        const dx = touch.clientX - d.startTouchX;
        const deltaMins = snapMins(pxToMins(dy, hh));

        if (dragOverlayRef.current) {
          dragOverlayRef.current.style.transform = `translate(${dx}px,${dy}px)`;
        }
        let newColIdx = d.originalColIdx;
        const colsEl = columnsRef.current;
        if (colsEl) {
          const r = colsEl.getBoundingClientRect();
          const colEls = Array.from(colsEl.querySelectorAll<HTMLElement>('[data-col-idx]'));
          const hit = colEls.find((el) => {
            const cr = el.getBoundingClientRect();
            return touch.clientX >= cr.left && touch.clientX <= cr.right;
          });
          if (hit) {
            newColIdx = Number(hit.getAttribute('data-col-idx') ?? d.originalColIdx);
          } else {
            const nCols = weekDaysRef.current.length;
            newColIdx = Math.max(0, Math.min(nCols - 1, Math.floor(((touch.clientX - r.left) / r.width) * nCols)));
          }
          colEls.forEach(el => el.style.removeProperty('background'));
          const targetEl = colsEl.querySelector<HTMLElement>(`[data-col-idx="${newColIdx}"]`);
          if (targetEl) targetEl.style.background = 'rgba(59,130,246,0.08)';
          const relX = touch.clientX - r.left;
          if (relX < EDGE_ZONE) {
            if (!edgeTimerRef.current) edgeTimerRef.current = setTimeout(() => { onWeekShiftRef.current?.(-1); edgeTimerRef.current = null; }, 900);
          } else if (relX > r.width - EDGE_ZONE) {
            if (!edgeTimerRef.current) edgeTimerRef.current = setTimeout(() => { onWeekShiftRef.current?.(1); edgeTimerRef.current = null; }, 900);
          } else { stopEdgeTimer(); }
        }
        const duration = d.originalEnd.getTime() - d.originalStart.getTime();
        const targetDay = weekDaysRef.current[newColIdx];
        const newTotalMins = Math.max(0, Math.min(23 * 60 + 45,
          d.originalStart.getHours() * 60 + d.originalStart.getMinutes() + deltaMins));
        const previewStart = new Date(targetDay);
        previewStart.setHours(Math.floor(newTotalMins / 60), newTotalMins % 60, 0, 0);
        const previewEnd = new Date(previewStart.getTime() + duration);
        evDragRef.current = { ...d, colIdx: newColIdx, previewStart, previewEnd };
        triggerAutoScroll(touch.clientY);
      };

      const onEnd = () => {
        stopAutoScroll();
        stopEdgeTimer();
        document.removeEventListener('touchmove', onMove, { capture: true });
        document.removeEventListener('touchend', onEnd, { capture: true });
        document.removeEventListener('touchcancel', onEnd, { capture: true });
        document.body.removeAttribute('data-ev-drag');
        if (dragOverlayRef.current) { dragOverlayRef.current.remove(); dragOverlayRef.current = null; }
        columnsRef.current?.querySelectorAll<HTMLElement>('[data-col-idx]').forEach(el => el.style.removeProperty('background'));
        const d = evDragRef.current;
        evDragRef.current = null;
        setEvHoverPillId(null);
        flushSync(() => setEvDrag(null));
        onEventDragChange?.(false);
        // iOS: preventDefault() during drag can freeze UIScrollView. Jiggling scrollTop re-enables it.
        if (scrollRef.current) { const st = scrollRef.current.scrollTop; scrollRef.current.scrollTop = st + 1; scrollRef.current.scrollTop = st; }
        if (d) onEventUpdateRef.current?.(d.eventId, d.previewStart, d.previewEnd);
      };

      document.addEventListener('touchmove', onMove, { passive: false, capture: true });
      document.addEventListener('touchend', onEnd, { capture: true });
      document.addEventListener('touchcancel', onEnd, { capture: true });
    }, 700);
  }, [events]);

  // ── Pinch zoom ───────────────────────────────────────────────────────────────
  const containerTouchStart = useCallback((e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchRef.current = { dist: Math.hypot(dx, dy), active: true, scrollTop: scrollRef.current?.scrollTop ?? 0, centerY: (e.touches[0].clientY + e.touches[1].clientY) / 2 };
    }
  }, []);

  const containerTouchMove = useCallback((e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchRef.current.active) {
      e.preventDefault();
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const newDist = Math.hypot(dx, dy);
      const scale = newDist / pinchRef.current.dist;
      pinchRef.current.dist = newDist;
      const next = Math.max(MIN_HOUR_H, Math.min(MAX_HOUR_H, hourHRef.current * scale));
      if (scrollRef.current) {
        const ratio = (pinchRef.current.scrollTop + pinchRef.current.centerY) / (hourHRef.current * 24);
        scrollRef.current.scrollTop = ratio * next * 24 - pinchRef.current.centerY;
      }
      updateHourH(next);
    }
  }, []);

  const containerTouchEnd = useCallback(() => {
    if (pinchRef.current.active) {
      pinchRef.current.active = false;
      try {
        localStorage.setItem('tide_mobile_hour_h', String(hourHRef.current));
      } catch {}
    }
  }, []);

  useEffect(() => () => { stopAutoScroll(); stopEdgeTimer(); }, []);

  return (
    <div ref={scrollRef} className="flex-1 overflow-y-auto no-scrollbar" style={{ position: 'relative', touchAction: 'pan-y', paddingBottom: 'calc(84px + env(safe-area-inset-bottom))' }}
      onScroll={onScroll} onTouchStart={containerTouchStart} onTouchMove={containerTouchMove} onTouchEnd={containerTouchEnd}>
      <div style={{ display: 'flex', minHeight: `${24 * hourH}px`, position: 'relative' }}>

        {/* Time labels — hidden when parent renders its own shared strip */}
        {!hideTimeStrip && (
          <div style={{ width: TIME_W, flexShrink: 0, position: 'relative' }}>
            {HOURS.map(h => h > 0 && (
              <div key={h} style={{ position: 'absolute', top: h * hourH - 7, right: 5, left: 0, textAlign: 'right' }}>
                <span style={{ fontSize: 11, color: 'var(--text-subtle)', fontVariantNumeric: 'tabular-nums', fontWeight: 500 }}>{h}:00</span>
              </div>
            ))}
          </div>
        )}

        {/* Day columns */}
        <div ref={columnsRef} style={{ flex: 1, display: 'flex', position: 'relative', borderLeft: hideTimeStrip ? 'none' : '1px solid var(--border-color)' }}>
          {weekDays.map((day, colIdx) => {
            const isToday = isSameDay(day, now);
            const isColExpanded = expandedColIdx === colIdx;
            // Base events for this day (exclude the dragged event — we handle it separately)
            const baseEvents = dayEvents(events, day).filter(e => !(evDrag && e.id === evDrag.eventId));
            // Dragged event appears in PREVIEW column (colIdx === evDrag.colIdx) regardless of its ev.start day
            const draggedEv = evDrag ? events.find(e => e.id === evDrag.eventId) : null;
            const colEvents = (draggedEv && evDrag!.colIdx === colIdx)
              ? [...baseEvents, draggedEv]
              : baseEvents;
            // Ghost shown in the ORIGINAL column when cross-day dragging
            const ghostEv = (draggedEv && evDrag!.originalColIdx === colIdx && evDrag!.colIdx !== colIdx)
              ? draggedEv : null;
            const layout = arrangeEvents(colEvents, evDrag);

            return (
              <div key={day.toISOString()} data-col-idx={colIdx}
                style={{
                  flex: isColExpanded ? 4.5 : 1,
                  minWidth: 0,
                  transition: 'flex-grow 0.24s cubic-bezier(0.2, 0.8, 0.2, 1)',
                  position: 'relative',
                  borderRight: '1px solid var(--border-color)',
                  background: isColExpanded
                    ? 'color-mix(in srgb, var(--t2-sub) 55%, transparent)'
                    : isToday
                      ? 'rgba(59,130,246,0.025)'
                      : 'transparent',
                  userSelect: 'none',
                  contain: 'layout style',
                }}
                onTouchStart={e => colTouchStart(e, colIdx)} onTouchMove={e => colTouchMove(e, colIdx)} onTouchEnd={() => colTouchEnd(colIdx)} onClick={e => handleColumnClick(e, colIdx)}
              >
                {/* Hour grid via CSS gradient (2×period for even/odd alternating opacity) */}
                <HourGridLines hourH={hourH} />

                {/* Creation ghost */}
                {creation?.colIdx === colIdx && (
                  <div style={{ position: 'absolute', top: Math.min(creation.startY, creation.curY), height: Math.max(minsToPx(SNAP_MINS, hourH), Math.abs(creation.curY - creation.startY)), left: 2, right: 2, zIndex: 8, background: 'rgba(59,130,246,0.18)', border: '2px solid #3B82F6', borderRadius: 8, pointerEvents: 'none', display: 'flex', alignItems: 'flex-start', padding: 4 }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: '#3B82F6', lineHeight: 1 }}>
                      {format(yToDate(creation.startY, day, hourH), 'HH:mm')} – {format(yToDate(creation.curY, day, hourH), 'HH:mm')}
                    </span>
                  </div>
                )}

                {/* Current time line */}
                {isToday && (<>
                  <div style={{ position: 'absolute', left: -4, top: nowTop - 4, width: 8, height: 8, borderRadius: '50%', background: 'var(--t2-now)', zIndex: 18 }} />
                  <div style={{ position: 'absolute', left: -1, right: 0, top: nowTop, height: 2, background: 'var(--t2-now)', zIndex: 18 }} />
                </>)}

                {/* Ghost placeholder at original position during cross-day drag */}
                {ghostEv && (() => {
                  const evStart = new Date(ghostEv.start);
                  const evEnd = ghostEv.end ? new Date(ghostEv.end) : new Date(evStart.getTime() + 3_600_000);
                  const top = (evStart.getHours() + evStart.getMinutes() / 60) * hourH;
                  const height = Math.max(minsToPx(SNAP_MINS, hourH), ((evEnd.getTime() - evStart.getTime()) / 3_600_000) * hourH);
                  return <div key={`ghost-${ghostEv.id}`} style={{ position: 'absolute', top, height, left: 2, right: 2, zIndex: 3, background: withAlpha(paletteFor(ghostEv.color).bg, 20), borderRadius: 7, border: `1.5px dashed ${withAlpha(paletteFor(ghostEv.color).bg, 40)}`, pointerEvents: 'none' }} />;
                })()}

                {/* Events — lower cascade lanes first, then longest-first; dragged event always last (on top) */}
                {[...colEvents].sort((a, b) => {
                  if (evDrag?.eventId === a.id) return 1;
                  if (evDrag?.eventId === b.id) return -1;
                  const laneDiff = (layout.get(a.id)?.lane ?? 0) - (layout.get(b.id)?.lane ?? 0);
                  if (laneDiff !== 0) return laneDiff;
                  const durA = (a.end ? new Date(a.end).getTime() : new Date(a.start).getTime() + 3_600_000) - new Date(a.start).getTime();
                  const durB = (b.end ? new Date(b.end).getTime() : new Date(b.start).getTime() + 3_600_000) - new Date(b.start).getTime();
                  return durB - durA;
                }).map(ev => {
                  const isBeingDragged = evDrag?.eventId === ev.id;

                  const evStartRaw = isBeingDragged ? evDrag!.previewStart : new Date(ev.start);
                  const evEndRaw   = isBeingDragged ? evDrag!.previewEnd   : (ev.end ? new Date(ev.end) : new Date(new Date(ev.start).getTime() + 3_600_000));

                  // Clamp to this day's 00:00–24:00 window for display
                  const dayWinStart = new Date(day); dayWinStart.setHours(0, 0, 0, 0);
                  const dayWinEnd   = new Date(day); dayWinEnd.setHours(24, 0, 0, 0);
                  const isContinuation = evStartRaw < dayWinStart; // started previous day
                  const isContinued    = evEndRaw   > dayWinEnd;   // continues into next day

                  // Hide dragged move-ghost in non-original column to avoid phantom pill
                  if (isBeingDragged && evDrag?.type === 'move' && isContinuation) return null;

                  const evStart = isContinuation ? dayWinStart : evStartRaw;
                  const evEnd   = isContinued    ? dayWinEnd   : evEndRaw;

                  const top    = (evStart.getHours() + evStart.getMinutes() / 60) * hourH;
                  const height = Math.max(minsToPx(SNAP_MINS, hourH), ((evEnd.getTime() - evStart.getTime()) / 3_600_000) * hourH);

                  const pos = layout.get(ev.id) || { left: 0, width: 100, lane: 0 };

                  const isSelected = selectedId === ev.id;
                  const pal = paletteFor(ev.color);
                  const color = pal.bg;
                  const borderRadiusVal = `${isContinuation ? 0 : 7}px ${isContinuation ? 0 : 7}px ${isContinued ? 0 : 7}px ${isContinued ? 0 : 7}px`;

                  const handleH = height >= 48 ? 10 : height >= 32 ? 6 : 0;
                  // Body fills full pill — handles are absolute overlays so text gets all available space
                  const bodyTop = 0;
                  const bodyBot = 0;

                  const isHovered = evHoverPillId === ev.id;
                  const isCascaded = pos.lane > 0;
                  const baseShadow = isBeingDragged ? `0 8px 28px ${withAlpha(color, 33)}` : isHovered ? `0 10px 28px ${withAlpha(color, 53)}` : isSelected ? `0 2px 8px ${withAlpha(color, 27)}` : 'none';
                  // Cascaded pills get a thin outline in the background color to separate them from the pill underneath
                  const pillShadow = isCascaded
                    ? (baseShadow === 'none' ? '0 0 0 1.5px var(--background)' : `0 0 0 1.5px var(--background), ${baseShadow}`)
                    : baseShadow;
                  return (
                    <div key={`${ev.id}-${isContinuation ? 'cont' : 'orig'}`}
                      style={{ position: 'absolute', top, height, left: `calc(${pos.left}% + 1px)`, width: `calc(${pos.width}% - 2px)`, zIndex: isBeingDragged ? 20 : 4 + pos.lane,
                        background: withAlpha(color, isBeingDragged ? 93 : isSelected ? 87 : isCascaded ? 94 : 80),
                        borderRadius: borderRadiusVal, overflow: 'hidden',
                        borderTop:    isContinuation ? '2px dashed rgba(255,255,255,0.4)' : ((isSelected || isBeingDragged) ? `2px solid ${color}` : '1px solid rgba(255,255,255,0.2)'),
                        borderRight:  (isSelected || isBeingDragged) ? `2px solid ${color}` : '1px solid rgba(255,255,255,0.2)',
                        borderBottom: isContinued   ? '2px dashed rgba(255,255,255,0.4)' : ((isSelected || isBeingDragged) ? `2px solid ${color}` : '1px solid rgba(255,255,255,0.2)'),
                        borderLeft:   (isSelected || isBeingDragged) ? `2px solid ${color}` : '1px solid rgba(255,255,255,0.2)',
                        boxShadow: pillShadow,
                        transform: isHovered ? 'scale(1.04)' : 'none',
                        transition: isBeingDragged ? 'none' : 'transform 0.15s ease, box-shadow 0.15s ease',
                        cursor: isBeingDragged ? 'grabbing' : 'grab',
                        opacity: (isBeingDragged && evDrag?.type === 'move') ? 0 : 1 }}>
                      {/* Top resize handle — hidden for continuations and tiny pills */}
                      {!isContinuation && handleH > 0 && (
                        <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: handleH, zIndex: 2, borderRadius: '7px 7px 0 0', touchAction: 'none' }}
                          onTouchStart={e => evTouchStart(e, ev.id, 'resize-top', colIdx)}
                          onClick={e => { e.stopPropagation(); setSelectedId(isSelected ? null : ev.id); onEventTap(ev.id); }}>
                          <div style={{ width: 12, height: 1, background: 'rgba(255,255,255,0.35)', borderRadius: 1, margin: `${Math.max(3, handleH - 5)}px auto 0` }} />
                        </div>
                      )}
                      {/* Body (move) — pan-y so native scroll still works when not dragging */}
                      <div style={{ position: 'absolute', top: bodyTop, left: 0, right: 0, bottom: bodyBot, padding: `${handleH > 0 && !isContinuation ? handleH + 1 : 2}px 4px ${handleH > 0 && !isContinued ? handleH + 1 : 2}px`, overflow: 'hidden', touchAction: isBeingDragged ? 'none' : 'pan-y' }}
                        onTouchStart={e => !isContinuation && evTouchStart(e, ev.id, 'move', colIdx)}
                        onClick={e => {
                          e.stopPropagation();
                          if (onToggleExpandCol && !isColExpanded) {
                            onToggleExpandCol(colIdx);
                            return;
                          }
                          setSelectedId(isSelected ? null : ev.id);
                          onEventTap(ev.id);
                        }}>
                        {(!onToggleExpandCol || isColExpanded) ? (
                          <>
                            <div style={{ fontSize: 11, fontWeight: 700, color: pal.ink, lineHeight: 1.25, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {isContinuation ? '↑ ' : ''}{ev.title}
                            </div>
                            {height - handleH * 2 > 26 && (
                              <div style={{ fontSize: 10.5, color: pal.ink, opacity: 0.85, lineHeight: 1.1, marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {format(evStartRaw, 'HH:mm')} – {format(evEndRaw, 'HH:mm')}
                                {isContinued ? ' ↓' : ''}
                              </div>
                            )}
                          </>
                        ) : height >= 34 ? (
                          <div style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)', fontSize: 9.5, fontWeight: 700, color: pal.ink, whiteSpace: 'nowrap', overflow: 'hidden', maxHeight: '100%', lineHeight: 1.1 }}>
                            {isContinuation ? '↑ ' : ''}{ev.title}
                          </div>
                        ) : (
                          <div style={{ fontSize: 9, fontWeight: 700, color: pal.ink, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', lineHeight: 1.1 }}>
                            {ev.title}
                          </div>
                        )}
                      </div>
                      {/* Bottom resize handle — hidden for continued events and tiny pills */}
                      {!isContinued && handleH > 0 && (
                        <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: handleH, zIndex: 2, borderRadius: '0 0 7px 7px', touchAction: 'none', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', paddingBottom: 3 }}
                          onTouchStart={e => evTouchStart(e, ev.id, 'resize-bottom', colIdx)}
                          onClick={e => { e.stopPropagation(); setSelectedId(isSelected ? null : ev.id); onEventTap(ev.id); }}>
                          <div style={{ width: 12, height: 1, background: 'rgba(255,255,255,0.35)', borderRadius: 1 }} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
