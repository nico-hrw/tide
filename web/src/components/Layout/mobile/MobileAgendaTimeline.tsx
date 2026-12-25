import React, { useState, useMemo, useRef } from 'react';
import { getEffectStyle } from '@/components/Calendar/CalendarEventItem';
import { format, isSameDay } from 'date-fns';
import { de } from 'date-fns/locale';
import { Calendar as CalendarIcon, Plus } from 'lucide-react';
import { useDataStore } from '@/store/useDataStore';
import { isFromOtherWorkspace } from '@/lib/todoSafes';
import { useHiddenExternal } from '@/lib/hiddenExternal';
import { CALENDAR_CATEGORIES } from '@/lib/calendarColors';
import { paletteFor, type PaletteEntry } from './eventPalette';
import { AllDayTodoPills, TimedTodoRow } from './AgendaParts';
import {
  DAY_MIN_BLOCK_PX,
  DAY_PX_PER_MIN,
  DAY_SHORT_MIN_PX,
  DAY_SHORT_THRESHOLD_MIN,
  blockHeightPx,
} from './timelineMath';
import { BlockSeg, GapSeg, NowLine, SEG_PAD_PX, buildClusters, columnsFor, dayCardStyle, dayNowLayout, nowFractionIn } from './DayTimelineParts';
import { DayClusterGhostOverlay, DayThumbActionBar } from './DayFocusOverlays';
import { useDayListGestures } from './useDayListGestures';

const T = {
  bg: 'var(--background)', card: 'var(--sidebar-bg)', pri: 'var(--foreground)',
  sec: 'var(--muted-text)', mut: 'var(--text-subtle)', brd: 'var(--border-color)',
  hov: 'var(--hover-bg)', accent: '#3B82F6', danger: '#EF4444',
} as const;

export const PX_PER_MIN = 1.1;
export const MIN_EVENT_HEIGHT = 56;

export interface LaneItem<T> {
  event: T;
  desiredTop: number;
  height: number;
}

export function packLanes<T extends { id: string; start: string; end?: string }>(
  events: T[], clusterStart: Date, pxPerMin: number = PX_PER_MIN, minHeight: number = MIN_EVENT_HEIGHT,
): LaneItem<T>[][] {
  const sorted = [...events].sort((a, b) => {
    const aS = new Date(a.start).getTime(), bS = new Date(b.start).getTime();
    if (aS !== bS) return aS - bS;
    return ((b.end ? new Date(b.end).getTime() : bS + 3600000) - bS) - ((a.end ? new Date(a.end).getTime() : aS + 3600000) - aS);
  });
  const lanes: { items: LaneItem<T>[]; bottomPx: number }[] = [];
  for (const ev of sorted) {
    const s = new Date(ev.start), e = ev.end ? new Date(ev.end) : new Date(s.getTime() + 3600000);
    const top = Math.round(Math.max(0, (s.getTime() - clusterStart.getTime()) / 60000) * pxPerMin);
    const durMin = Math.max(5, (e.getTime() - s.getTime()) / 60000);
    const effMin = minHeight === DAY_MIN_BLOCK_PX && durMin <= DAY_SHORT_THRESHOLD_MIN ? DAY_SHORT_MIN_PX : minHeight;
    const h = Math.max(effMin, Math.round(durMin * pxPerMin));
    const lane = lanes.find(l => l.bottomPx + 6 <= top);
    if (lane) { lane.items.push({ event: ev, desiredTop: top, height: h }); lane.bottomPx = top + h; }
    else { lanes.push({ items: [{ event: ev, desiredTop: top, height: h }], bottomPx: top + h }); }
  }
  return lanes.map(l => l.items);
}

function getEvInfo(ev: any, now: Date, isToday: boolean, nextUpcomingId: string | null) {
  const evStart = new Date(ev.start), evEnd = ev.end ? new Date(ev.end) : new Date(evStart.getTime() + 3600000);
  const durM = Math.max(15, Math.round((evEnd.getTime() - evStart.getTime()) / 60000));
  const durStr = durM >= 60 ? `${Math.floor(durM / 60)}h ${durM % 60 > 0 ? `${durM % 60}m` : ''}`.trim() : `${durM} Min.`;
  const isActive = isToday && (() => { try { return evStart <= now && evEnd > now; } catch { return false; } })();
  const isNext = isToday && !isActive && ev.id === nextUpcomingId;
  const remM = Math.max(1, Math.round((evEnd.getTime() - now.getTime()) / 60000));
  const remStr = remM >= 60 ? `${Math.floor(remM / 60)} Std. ${remM % 60 > 0 ? `${remM % 60} Min.` : ''}`.trim() : `${remM} Min.`;
  const startM = Math.max(1, Math.round((evStart.getTime() - now.getTime()) / 60000));
  const startStr = startM >= 60 ? `${Math.floor(startM / 60)} Std. ${startM % 60 > 0 ? `${startM % 60} Min.` : ''}`.trim() : `${startM} Min.`;
  return { evStart, evEnd, durM, durStr, isActive, isNext, remStr, startStr, color: ev.color || T.accent };
}

function getCardStyle(pal: PaletteEntry, isActive: boolean, extra?: React.CSSProperties, effect?: string): React.CSSProperties {
  // The event pattern (stripes, dots …) sits on the category colour, as on the desktop.
  return {
    background: pal.bg, color: pal.ink, border: 'none', ...(getEffectStyle(effect) ?? {}),
    boxShadow: isActive ? '0 8px 22px -8px rgba(0,0,0,0.35)' : 'none',
    transition: 'box-shadow 0.2s ease', ...extra,
  };
}

function DayClusterBox({
  depKey,
  children,
}: {
  depKey: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref} className="relative w-full h-full">
      {children}
      <DayClusterGhostOverlay containerRef={ref} depKey={depKey} />
    </div>
  );
}

function StatusBadges({ isActive, remStr, durStr, ink }: { isActive: boolean; remStr: string; durStr: string; ink: string }) {
  if (!isActive) return null;
  return (
    <div className="mt-1.5 flex items-center gap-2 flex-wrap">
      <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-md flex items-center gap-1.5 shrink-0" style={{ background: 'rgba(128,128,128,0.25)', color: ink }}>
        <span className="w-1.5 h-1.5 rounded-full" style={{ background: ink }} />
        Noch {remStr}
      </span>
      <span className="text-[11px] font-medium opacity-75 ml-auto shrink-0">{durStr}</span>
    </div>
  );
}

function TimelineEventItem({
  ev, now, isToday, nextUpcomingId, isExpanded, onToggleExpand, onTaskComplete, isParallel = false, hasClusterFocus = false, style, proportional = false,
}: {
  ev: any; now: Date; isToday: boolean; isEven: boolean; nextUpcomingId: string | null; theme: string;
  isExpanded: boolean; onToggleExpand: () => void; onCloseOptions: () => void; isExternal?: boolean; onHideExternal?: () => void;
  onDeleteEvent?: (id: string) => void; onEditEvent?: (ev: any) => void; onTaskComplete?: (id: string, completed: boolean) => void; isParallel?: boolean; hasClusterFocus?: boolean; style?: React.CSSProperties; proportional?: boolean;
}) {
  const info = getEvInfo(ev, now, isToday, nextUpcomingId);
  // Der laufende Termin ist dunkler als die übrigen: die eigene Farbe nachgedunkelt, mit heller Schrift (nie weiß).
  const basePal = paletteFor(ev.color);
  const pal = info.isActive ? { bg: `color-mix(in srgb, ${basePal.bg} 52%, #000)`, ink: '#FFFFFF' } : basePal;
  // Legacy height by duration; in the proportional day view the card fills its segment instead.
  const pHeight = Math.max(54, Math.min(180, 44 + info.durM * 0.6));
  const fill = proportional ? 'h-full' : 'my-1';
  const isShort = proportional && info.durM <= DAY_SHORT_THRESHOLD_MIN;

  const isTask = !!(ev.is_task || ev.linkedTaskId);
  const tasks = useDataStore(state => state.tasks);
  const calendarShowDescription = useDataStore(state => state.calendarShowDescription);
  const linkedTask = ev.linkedTaskId ? tasks?.find(t => t.id === ev.linkedTaskId) : undefined;
  const isCompleted = linkedTask ? !!linkedTask.isCompleted : !!ev.is_completed;
  const isCancelled = !!ev.is_cancelled;
  // Cancelled entries stay visible: hatched, struck through and dimmed.
  const cancelledClass = isCancelled ? ' tide-cancelled opacity-70' : '';

  const handleToggleTask = (e: React.MouseEvent) => {
    e.stopPropagation();
    const nextCompleted = !isCompleted;
    if (ev.linkedTaskId) {
      useDataStore.getState().toggleTask(ev.linkedTaskId);
      onTaskComplete?.(ev.id, nextCompleted);
    } else if (onTaskComplete) {
      onTaskComplete(ev.id, nextCompleted);
    } else {
      useDataStore.setState(s => ({
        events: s.events.map(e =>
          e.id === ev.id ? { ...e, is_completed: nextCompleted } : e
        )
      }));
    }
  };

  if (isParallel) {
    const focusRingClass = isExpanded
      ? ' shadow-[0_0_0_2px_var(--background),0_0_0_3.5px_var(--t2-ink),var(--shadow-float)]'
      : hasClusterFocus
        ? ' opacity-55'
        : '';
    return (
      <div
        id={`ev-${ev.id}`}
        data-cluster-ev={ev.id}
        className={`w-full flex flex-col text-left rounded-[14px] transition-all relative overflow-hidden${cancelledClass}${proportional ? ' select-none' : ''}${focusRingClass}`}
        style={getCardStyle(pal, info.isActive, dayCardStyle(proportional, style), ev.effect)}
      >
        <button
          data-card-body
          onClick={onToggleExpand}
          className={`w-full flex-1 flex flex-col text-left cursor-pointer ${isShort ? 'px-2.5 py-1 justify-center' : 'p-3'}`}
          style={{ border: 'none', background: 'transparent' }}
        >
          <div data-ev-text-zone className="w-full">
            {!isShort && (
              <div className="flex items-center justify-between gap-1 mb-1 w-full">
                <span className="text-[11px] font-bold" style={{ color: pal.ink }}>
                  {format(info.evStart, 'HH:mm')} – {format(info.evEnd, 'HH:mm')}
                </span>
                <span className="text-[11px] font-medium shrink-0 px-1.5 py-0.5 rounded-md" style={{ background: 'rgba(128,128,128,0.22)', color: pal.ink }}>{info.durStr}</span>
              </div>
            )}
            <div className={`flex items-start gap-1.5 min-w-0 w-full ${isShort ? '' : 'mb-1'}`}>
              {isTask && (
                <button
                  type="button"
                  onClick={handleToggleTask}
                  className={`w-3.5 h-3.5 mt-0.5 rounded-[4px] border border-current shrink-0 flex items-center justify-center cursor-pointer transition-all active:scale-90 z-20 ${isCompleted ? 'opacity-40' : 'opacity-100'}`}
                  style={{ borderColor: pal.ink, color: pal.ink }}
                  title={isCompleted ? "Als unerledigt markieren" : "Als erledigt markieren"}
                >
                  {isCompleted && (
                    <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
                  )}
                </button>
              )}
              <span className={`text-xs sm:text-sm font-bold flex-1 leading-snug ${isShort ? 'truncate' : 'line-clamp-2'} ${isCompleted || isCancelled ? 'line-through opacity-60' : ''}`} style={{ color: pal.ink }}>{ev.title}</span>
            </div>
          </div>
          {!isShort && <StatusBadges isActive={info.isActive} remStr={info.remStr} durStr={info.durStr} ink={pal.ink} />}
          {calendarShowDescription && !isShort && ev.description && (
            <p className="text-[11px] mt-0.5 line-clamp-1 leading-relaxed" style={{ color: pal.ink }}>{ev.description}</p>
          )}
        </button>
      </div>
    );
  }

  return (
    <div id={`ev-${ev.id}`} className={`w-full rounded-xl ${fill} relative transition-all overflow-hidden${cancelledClass}${proportional ? ' select-none' : ''}${isExpanded ? ' ring-2 ring-t2-ink/35' : ''}`} style={getCardStyle(pal, info.isActive, dayCardStyle(proportional, proportional ? style : { minHeight: pHeight, ...style }), ev.effect)}>
      <button data-card-body onClick={onToggleExpand} className={`w-full flex text-left p-0 transition-all cursor-pointer ${isShort ? 'items-center px-3 py-1.5' : 'items-stretch'} ${proportional ? fill : ''}`} style={{ border: 'none', background: 'transparent', minHeight: proportional ? undefined : pHeight }}>
        {isShort ? (
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            {isTask && (
              <button
                type="button"
                onClick={handleToggleTask}
                className={`w-3.5 h-3.5 rounded-[4px] border border-current shrink-0 flex items-center justify-center cursor-pointer transition-all active:scale-90 z-20 ${isCompleted ? 'opacity-40' : 'opacity-100'}`}
                style={{ borderColor: pal.ink, color: pal.ink }}
                title={isCompleted ? "Als unerledigt markieren" : "Als erledigt markieren"}
              >
                {isCompleted && (
                  <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
                )}
              </button>
            )}
            <span className={`font-bold truncate flex-1 min-w-0 text-[13px] ${isCompleted || isCancelled ? 'line-through opacity-60' : ''}`} style={{ color: pal.ink }}>{ev.title}</span>
          </div>
        ) : (
          <>
            <div className="w-[58px] shrink-0 flex flex-col items-end pr-2 pt-3.5">
              <span className={`font-bold leading-none ${info.isActive ? 'text-[13px]' : 'text-[12px]'}`} style={{ color: pal.ink }}>{format(info.evStart, 'HH:mm')}</span>
              <span className="text-[11px] font-medium mt-1" style={{ color: pal.ink }}>{format(info.evEnd, 'HH:mm')}</span>
            </div>
            <div className="w-[24px] shrink-0 flex flex-col items-center pt-3.5 pb-2.5 self-stretch">
              <div className={`w-3 h-3 rounded-full shrink-0 ${info.isActive ? 'animate-pulse' : ''}`} style={{ background: pal.ink }} />
              <div className="w-[2px] flex-1 mt-1.5 mb-1 rounded-full" style={{ minHeight: proportional ? 8 : Math.max(16, pHeight - 48), background: pal.ink, opacity: 0.25 }} />
            </div>
            <div className="flex-1 py-3 pr-3 min-w-0 flex flex-col justify-start">
              <div className="flex items-center justify-between gap-1.5 w-full">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  {isTask && (
                    <button
                      type="button"
                      onClick={handleToggleTask}
                      className={`w-3.5 h-3.5 rounded-[4px] border border-current shrink-0 flex items-center justify-center cursor-pointer transition-all active:scale-90 z-20 ${isCompleted ? 'opacity-40' : 'opacity-100'}`}
                      style={{ borderColor: pal.ink, color: pal.ink }}
                      title={isCompleted ? "Als unerledigt markieren" : "Als erledigt markieren"}
                    >
                      {isCompleted && (
                        <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
                      )}
                    </button>
                  )}
                  <span className={`font-bold truncate flex-1 min-w-0 ${info.isActive ? 'text-sm' : 'text-[13px]'} ${isCompleted || isCancelled ? 'line-through opacity-60' : ''}`} style={{ color: pal.ink }}>{ev.title}</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 ml-1">
                  {!info.isActive && !info.isNext && (
                    <span className="text-[11px] font-medium px-1.5 py-0.5 rounded-md" style={{ background: 'rgba(128,128,128,0.22)', color: pal.ink }}>{info.durStr}</span>
                  )}
                </div>
              </div>
              <StatusBadges isActive={info.isActive} remStr={info.remStr} durStr={info.durStr} ink={pal.ink} />
              {calendarShowDescription && ev.description && (
                <p className="text-xs mt-1.5 line-clamp-1 leading-relaxed" style={{ color: pal.ink }}>{ev.description}</p>
              )}
            </div>
          </>
        )}
      </button>
    </div>
  );
}

export interface DbTimelineDayProps {
  day: Date; dayEvs: any[]; allDayEvs: any[]; isToday: boolean; now: Date;
  theme: string; onSelectEvent?: (ev: any) => void; onNewEvent?: (date: Date) => void; onDeleteEvent?: (id: string) => void;
  onEditEvent?: (ev: any) => void; onTaskComplete?: (id: string, completed: boolean) => void;
  /** Day view only: proportional heights, growing active gap, positioned now-line. Off = legacy list. */
  proportional?: boolean;
  /** Day view gestures (only with `proportional`): hold a card = quick edit, double tap = draft at that time. */
  onQuickEdit?: (ev: DbTimelineDayProps['dayEvs'][number]) => void;
  /** Hold a card and drag it inside the list; called with the new time on release. */
  onMoveEvent?: (ev: DbTimelineDayProps['dayEvs'][number], start: Date, end: Date) => void; onDraftAt?: (start: Date, end: Date) => void;
}

export const DbTimelineDay = React.memo(function DbTimelineDay({
  day, dayEvs, allDayEvs, isToday, now, theme, onNewEvent, onDeleteEvent, onEditEvent, onTaskComplete, proportional = false, onQuickEdit, onMoveEvent, onDraftAt,
}: DbTimelineDayProps) {
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null);
  // Empty-day button takes a random calendar colour per mount (not stored).
  const [emptyAccentKey] = useState(() => CALENDAR_CATEGORIES[Math.floor(Math.random() * CALENDAR_CATEGORIES.length)].key);
  const tasks = useDataStore(state => state.tasks);
  const activeSafes = useDataStore(state => state.activeSafes);
  const { hide: hideExternalEvent } = useHiddenExternal('event');
  const baseEventId = (id: string) => (typeof id === 'string' && id.includes('_') ? id.split('_')[0] : id);

  const regularAllDay = useMemo(() => allDayEvs.filter(e => !e.is_task && !e.linkedTaskId), [allDayEvs]);
  const allDayTodos = useMemo(() => allDayEvs.filter(e => e.is_task || e.linkedTaskId), [allDayEvs]);

  const sortedAllDayTodos = useMemo(() => {
    // Only top-level todos appear in the calendar. Subtodos are never shown on their own;
    // they belong to their parent and appear when the parent is expanded.
    return allDayTodos.filter(e => {
      const task = e.linkedTaskId ? tasks?.find(t => t.id === e.linkedTaskId) : undefined;
      return !(task?.parentId || e.parent_id);
    });
  }, [allDayTodos, tasks]);

  const isTodoEv = (e: { is_task?: boolean; linkedTaskId?: string }) => !!(e.is_task || e.linkedTaskId);
  const realEvs = useMemo(() => dayEvs.filter(e => !isTodoEv(e)), [dayEvs]);
  const timedTodos = useMemo(() => dayEvs.filter(isTodoEv), [dayEvs]);

  const nextUpcomingId = useMemo(() => {
    if (!isToday) return null;
    const upcoming = realEvs
      .filter(e => { try { return new Date(e.start) > now; } catch { return false; } })
      .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
    return upcoming.length > 0 ? upcoming[0].id : null;
  }, [realEvs, isToday, now]);

  const clusters = useMemo(() => buildClusters(realEvs), [realEvs]);
  const gestureProps = useDayListGestures({ enabled: proportional && !!(onQuickEdit || onMoveEvent || onDraftAt), day, now, events: realEvs, expandedEventId, setExpandedEventId, onQuickEdit, onMoveEvent, onDraftAt });
  const expandedEv = useMemo(
    () => (expandedEventId ? [...regularAllDay, ...realEvs].find(e => e.id === expandedEventId) ?? null : null),
    [expandedEventId, regularAllDay, realEvs],
  );
  const expandedTimeLabel = useMemo(() => {
    if (!expandedEv) return '';
    if (regularAllDay.some(e => e.id === expandedEv.id)) return 'Ganztag';
    const s = new Date(expandedEv.start);
    const e = expandedEv.end ? new Date(expandedEv.end) : new Date(s.getTime() + 3600000);
    return `${format(s, 'HH:mm')} – ${format(e, 'HH:mm')}`;
  }, [expandedEv, regularAllDay]);

  if (dayEvs.length === 0 && allDayEvs.length === 0) {
    return (
      <div className="py-8 flex flex-col items-center justify-center text-center" {...gestureProps}>
        <p className="text-xs font-medium mb-3" style={{ color: T.mut }}>Keine Termine an diesem Tag</p>
        {onNewEvent && (
          <button onClick={() => onNewEvent(day)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold active:scale-95 transition-transform" style={{ background: paletteFor(emptyAccentKey).bg, color: paletteFor(emptyAccentKey).ink }}>
            <Plus size={13} /> Termin anlegen
          </button>
        )}
      </div>
    );
  }

  // A timed todo sits right before the first event cluster that starts after it (or at the end).
  const todoSlot = (start: string) => {
    const ts = new Date(start).getTime();
    const i = clusters.findIndex(c => c.clusterStart.getTime() > ts);
    return i === -1 ? clusters.length : i;
  };

  let eventCounter = 0;
  // Where "now" sits: inside a block or gap (drawn there, at its share of the height) or before/after all.
  const { placement, flowIdx } = dayNowLayout(clusters, isToday, now, proportional);
  const dark = theme === 'dark';

  return (
    <div
      className="flex flex-col py-1"
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest('[data-card-body], [data-allday-card]')) {
          setExpandedEventId(null);
        }
      }}
      {...gestureProps}
    >
      {allDayEvs.length > 0 && (
        <div className="flex flex-col gap-1.5 mb-2.5 w-full">
          <AllDayTodoPills todos={sortedAllDayTodos} onTaskComplete={onTaskComplete} />
          {/* Regular all-day events */}
          {regularAllDay.map(ev => {
            const isExp = expandedEventId === ev.id;
            return (
              <div key={`allday-${ev.id}`} data-allday-card className={`w-full rounded-xl overflow-hidden transition-all relative ${isExp ? 'ring-2 ring-t2-ink/35' : ''}`} style={{ background: theme === 'dark' ? 'rgba(255,255,255,0.05)' : '#f4f4f5', border: 'none' }}>
                <button onClick={() => setExpandedEventId(p => p === ev.id ? null : ev.id)} className="w-full flex items-center justify-between text-left px-3.5 py-2.5 active:scale-[0.99] transition-transform cursor-pointer" style={{ border: 'none', background: 'transparent' }}>
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: ev.color || T.accent }} />
                    <span className="text-xs sm:text-sm font-bold truncate" style={{ color: T.pri }}>{ev.title}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 ml-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md" style={{ background: `${ev.color || T.accent}18`, color: ev.color || T.accent }}>Ganztag</span>
                  </div>
                </button>
              </div>
            );
          })}

        </div>
      )}

      {clusters.map((cluster, cIdx) => {
        const nowEl = cIdx === flowIdx ? <NowLine time={now} dark={dark} /> : null;
        const prev = clusters[cIdx - 1];
        const pauseEl = prev ? <GapSeg prevEnd={prev.clusterEnd} nextStart={cluster.clusterStart} nowMs={isToday ? now.getTime() : null} nowFraction={nowFractionIn(placement, 'in-gap', cIdx - 1)} now={now} dark={dark} proportional={proportional} /> : null;
        const todosBefore = timedTodos.filter(t => todoSlot(t.start) === cIdx);
        const todoEls = todosBefore.map(t => <TimedTodoRow key={`tt-${t.id}`} ev={t} onTaskComplete={onTaskComplete} />);
        const blockH = blockHeightPx(cluster.clusterStart.getTime(), cluster.clusterEnd.getTime());
        const segProps = { start: cluster.clusterStart, end: cluster.clusterEnd, nowFraction: nowFractionIn(placement, 'in-block', cIdx), now, dark, proportional };

        if (cluster.events.length === 1) {
          const ev = cluster.events[0];
          return (
            <React.Fragment key={ev.id}>
              {todoEls}
              {pauseEl}
              {nowEl}
              <BlockSeg {...segProps} height={blockH}>
                <TimelineEventItem
                  ev={ev} now={now} isToday={isToday} isEven={(eventCounter++) % 2 === 0} nextUpcomingId={nextUpcomingId}
                  theme={theme} isExpanded={expandedEventId === ev.id} onToggleExpand={() => setExpandedEventId(p => p === ev.id ? null : ev.id)}
                  onCloseOptions={() => setExpandedEventId(null)}
                  isExternal={isFromOtherWorkspace(ev, activeSafes ?? [])}
                  onHideExternal={() => hideExternalEvent(baseEventId(ev.id))}
                  onDeleteEvent={onDeleteEvent} onEditEvent={onEditEvent} onTaskComplete={onTaskComplete} proportional={proportional}
                />
              </BlockSeg>
            </React.Fragment>
          );
        }

        // Überlappende Termine liegen übereinander, jeder Ebene um ein Stück nach rechts versetzt.
        // Nicht nebeneinander und nicht über die volle Breite.
        const lanes = proportional ? packLanes(cluster.events, cluster.clusterStart, DAY_PX_PER_MIN, DAY_MIN_BLOCK_PX) : packLanes(cluster.events, cluster.clusterStart);
        const placed = lanes.flatMap((laneItems, laneIdx) => laneItems.map((item) => ({ ...item, laneIdx })));
        const clusterH = placed.reduce((m, it) => Math.max(m, it.desiredTop + it.height), 0);
        const columns = columnsFor(cluster.events, !proportional);
        const hasClusterFocus = cluster.events.some((e) => e.id === expandedEventId);
        const clusterDepKey = `${expandedEventId ?? ''}:${cluster.events.map(e => `${e.id}:${e.start}:${e.end ?? ''}`).join('|')}`;
        return (
          <React.Fragment key={`cluster-${cluster.clusterStart.toISOString()}-${cIdx}`}>
            {todoEls}
            {pauseEl}
            {nowEl}
            <BlockSeg {...segProps} cluster height={proportional ? Math.max(blockH, clusterH + 2 * SEG_PAD_PX) : clusterH}>
              <DayClusterBox depKey={clusterDepKey}>
                {placed.map(({ event: ev, desiredTop, height }) => {
                  const isExp = expandedEventId === ev.id;
                  return (
                    <TimelineEventItem
                      key={ev.id} ev={ev} now={now} isToday={isToday} isEven={(eventCounter++) % 2 === 0} nextUpcomingId={nextUpcomingId}
                      theme={theme} isExpanded={isExp} onToggleExpand={() => setExpandedEventId(p => p === ev.id ? null : ev.id)}
                      onCloseOptions={() => setExpandedEventId(null)}
                      isExternal={isFromOtherWorkspace(ev, activeSafes ?? [])}
                      onHideExternal={() => hideExternalEvent(baseEventId(ev.id))}
                      onDeleteEvent={onDeleteEvent} onEditEvent={onEditEvent} onTaskComplete={onTaskComplete} isParallel hasClusterFocus={hasClusterFocus} proportional={proportional}
                      style={{
                        position: 'absolute',
                        top: desiredTop,
                        left: `${columns.get(ev.id)?.left ?? 0}%`,
                        width: `calc(${100 - (columns.get(ev.id)?.left ?? 0)}% - 4px)`,
                        height,
                        minHeight: height,
                        zIndex: isExp ? 45 : (columns.get(ev.id)?.z ?? 1),
                      }}
                    />
                  );
                })}
              </DayClusterBox>
            </BlockSeg>
          </React.Fragment>
        );
      })}
      {flowIdx === clusters.length && <NowLine time={now} dark={dark} />}
      {timedTodos
        .filter(t => todoSlot(t.start) === clusters.length)
        .map(t => <TimedTodoRow key={`tt-${t.id}`} ev={t} onTaskComplete={onTaskComplete} />)}
      {expandedEv && (
        <DayThumbActionBar
          title={expandedEv.title}
          timeLabel={expandedTimeLabel}
          isExternal={isFromOtherWorkspace(expandedEv, activeSafes ?? [])}
          onEdit={() => {
            if (onEditEvent) onEditEvent(expandedEv);
            else window.dispatchEvent(new CustomEvent('mobile_edit_event', { detail: { id: expandedEv.id } }));
          }}
          onHideExternal={() => hideExternalEvent(baseEventId(expandedEv.id))}
          onDelete={onDeleteEvent ? () => onDeleteEvent(expandedEv.id) : undefined}
          onClose={() => setExpandedEventId(null)}
        />
      )}
    </div>
  );
});

export type DayItem =
  | { kind: 'day'; date: Date; events: any[]; allDayEvents: any[]; isToday: boolean }
  | { kind: 'empty-range'; startDate: Date; endDate: Date; count: number };

export function getGroupedDayViewItems(dayViewDays: Date[], events: any[], now: Date): DayItem[] {
  const items: DayItem[] = [];
  let emptyRun: Date[] = [];
  const flush = () => {
    if (!emptyRun.length) return;
    if (emptyRun.length === 1) items.push({ kind: 'day', date: emptyRun[0], events: [], allDayEvents: [], isToday: false });
    else items.push({ kind: 'empty-range', startDate: emptyRun[0], endDate: emptyRun[emptyRun.length - 1], count: emptyRun.length });
    emptyRun = [];
  };
  for (const day of dayViewDays) {
    const isToday = isSameDay(day, now);
    const same = (e: { start: string }) => { try { return isSameDay(new Date(e.start), day); } catch { return false; } };
    const allDayEvs = events.filter(e => e.allDay && same(e));
    const dEvs = events.filter(e => !e.allDay && same(e)).sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
    if (day.getDate() === 1 && emptyRun.length > 0) flush();
    if (isToday || allDayEvs.length > 0 || dEvs.length > 0) {
      flush();
      items.push({ kind: 'day', date: day, events: dEvs, allDayEvents: allDayEvs, isToday });
    } else emptyRun.push(day);
  }
  flush();
  return items;
}

export interface MobileAgendaTimelineProps {
  dayViewDays: Date[]; events: any[]; now: Date; theme: string;
  onNewEvent?: (date: Date) => void; onDeleteEvent?: (id: string) => void; onSelectEvent?: (ev: any) => void;
  onEditEvent?: (ev: any) => void; onTaskComplete?: (id: string, completed: boolean) => void;
  dayViewSentinelRef?: React.RefObject<HTMLDivElement | null>;
  onSelectDate?: (date: Date) => void;
  onTodayClick?: () => void;
}

export const MobileAgendaTimeline = React.memo(function MobileAgendaTimeline({
  dayViewDays, events, now, theme, onNewEvent, onDeleteEvent, onEditEvent, onTaskComplete, dayViewSentinelRef,
}: MobileAgendaTimelineProps) {
  const groupedDayViewItems = useMemo(() => getGroupedDayViewItems(dayViewDays, events, now), [dayViewDays, events, now]);

  return (
    <div className="isolate" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden', position: 'relative' }}>
      <div className="flex-1 overflow-y-auto pb-4 px-4 pt-2">
        {groupedDayViewItems.map((item) => (
          <React.Fragment key={item.kind === 'day' ? item.date.toISOString() : `empty-${item.startDate.toISOString()}-${item.endDate.toISOString()}`}>
            {item.kind === 'empty-range' ? (
              <div className="my-3 px-3.5 py-2.5 rounded-lg flex items-center justify-between text-xs" style={{ background: theme === 'dark' ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.03)', color: T.mut }}>
                <div className="flex items-center gap-2 min-w-0">
                  <CalendarIcon size={13} style={{ opacity: 0.6, flexShrink: 0 }} />
                  <span className="truncate">{format(item.startDate, 'EEE d. MMM', { locale: de })} – {format(item.endDate, 'EEE d. MMM', { locale: de })}</span>
                  <span className="font-semibold shrink-0" style={{ color: T.sec }}>· {item.count} Tage frei</span>
                </div>
              </div>
            ) : (
              <div id={`day-${format(item.date, 'yyyy-MM-dd')}`} className="mb-4">
                <div className="flex items-center gap-3 py-2.5">
                  <span className="text-[11px] uppercase tracking-wider" style={{ color: item.isToday ? T.pri : T.sec, fontWeight: item.isToday ? 800 : 700 }}>
                    {format(item.date, 'EEEE d. MMMM', { locale: de })}
                  </span>
                  <div className="flex-1 h-px" style={{ background: T.brd }} />
                </div>
                <DbTimelineDay day={item.date} dayEvs={item.events} allDayEvs={item.allDayEvents} isToday={item.isToday} now={now} theme={theme} onNewEvent={onNewEvent} onDeleteEvent={onDeleteEvent} onEditEvent={onEditEvent} onTaskComplete={onTaskComplete} />
              </div>
            )}
          </React.Fragment>
        ))}
        {dayViewSentinelRef && <div ref={dayViewSentinelRef} style={{ height: 1 }} />}
      </div>

    </div>
  );
});

export default MobileAgendaTimeline;
