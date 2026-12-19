import React, { useState } from "react";
import { format, getISOWeek } from "date-fns";
import { de } from "date-fns/locale";
import { ChevronDown, ChevronLeft, ChevronRight, Eye, EyeOff, Plus } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { CalendarTagFilter } from "./CalendarTagFilter";
import { CalendarViewsMenu } from "./CalendarViewsMenu";
import type { CalendarViewProps, CalendarViewMode } from "./types";

interface CalendarToolbarProps {
    date: Date;
    viewMode: CalendarViewMode;
    onViewModeChange: (mode: CalendarViewMode) => void;
    themes: CalendarViewProps['themes'];
    /** Steps the visible range by one unit of the current view (day, week or month). */
    onStep: (dir: 1 | -1) => void;
    onToday: () => void;
    /** Creates an event at 9:00 on the selected day. Omitted when creating is not possible. */
    onCreate?: () => void;
    hiddenExternalCount?: number;
    showHiddenExternal?: boolean;
    onToggleShowHiddenExternal?: () => void;
    onUnhideAllExternal?: () => void;
}

const VIEW_OPTIONS: { id: CalendarViewMode; label: string }[] = [
    { id: 'day', label: 'Tag' },
    { id: 'week', label: 'Woche' },
    { id: 'month', label: 'Monat' },
    { id: 'continuous', label: 'Fortlaufend' },
];

/** Asks the app shell to switch to the todo list (handled in useDashboardListeners). */
const openTodos = () => window.dispatchEvent(new CustomEvent('tide:navigate', { detail: { tab: 'todos' } }));

/** Tide 2 header: title with calendar week, navigation, view menu, import and "Termin", plus the group chips row. */
export function CalendarToolbar({
    date,
    viewMode,
    onViewModeChange,
    themes = [],
    onStep,
    onToday,
    onCreate,
    hiddenExternalCount = 0,
    showHiddenExternal = false,
    onToggleShowHiddenExternal,
    onUnhideAllExternal,
}: CalendarToolbarProps) {
    const { t } = useTranslation();
    const [viewMenuOpen, setViewMenuOpen] = useState(false);
    const currentLabel = VIEW_OPTIONS.find((o) => o.id === viewMode)?.label ?? '';

    return (
        // position:relative + zIndex:500 creates a stacking context above
        // all sticky calendar elements (time col z-[160], day headers z-[150]).
        <div className="flex flex-col bg-transparent border-b border-t2-line " style={{ position: 'relative', zIndex: 500 }}>
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="flex items-center gap-2">
                    <h2 className="text-lg font-bold tracking-tight text-t2-ink sm:text-xl">
                        {viewMode === 'day'
                            ? format(date, "EEEE, d. MMMM yyyy", { locale: de })
                            : format(date, "MMMM yyyy", { locale: de })}
                    </h2>
                    <span className="text-[13px] text-t2-ink-3">KW {getISOWeek(date)}</span>
                    <div className="ml-2 flex items-center">
                        <button
                            type="button"
                            onClick={() => onStep(-1)}
                            aria-label={t('calendar', 'previousWeek')}
                            title={t('calendar', 'previousWeek')}
                            className="rounded-[8px] p-1.5 text-t2-ink-2 transition-colors hover:bg-t2-hover"
                        >
                            <ChevronLeft size={16} />
                        </button>
                        <button
                            type="button"
                            onClick={onToday}
                            className="rounded-[8px] px-2.5 py-1 text-[13px] text-t2-ink-2 transition-colors hover:bg-t2-hover"
                        >
                            {t('common', 'today')}
                        </button>
                        <button
                            type="button"
                            onClick={() => onStep(1)}
                            aria-label={t('calendar', 'nextWeek')}
                            title={t('calendar', 'nextWeek')}
                            className="rounded-[8px] p-1.5 text-t2-ink-2 transition-colors hover:bg-t2-hover"
                        >
                            <ChevronRight size={16} />
                        </button>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <div className="relative">
                        <button
                            type="button"
                            onClick={() => setViewMenuOpen((open) => !open)}
                            className="flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-[13.5px] text-t2-ink-2 transition-colors hover:bg-t2-hover"
                            aria-haspopup="menu"
                            aria-expanded={viewMenuOpen}
                        >
                            {currentLabel}
                            <ChevronDown size={14} className={`transition-transform duration-150 ${viewMenuOpen ? 'rotate-180' : ''}`} />
                        </button>
                        {viewMenuOpen && (
                            <div role="menu" className="absolute right-0 top-full z-[600] mt-1 flex w-44 flex-col gap-0.5 rounded-[12px] bg-t2-surface p-1.5 shadow-[0_0_0_1px_var(--t2-line)] animate-in fade-in zoom-in-95 duration-150">
                                {VIEW_OPTIONS.map((opt) => (
                                    <button
                                        key={opt.id}
                                        type="button"
                                        role="menuitem"
                                        onClick={() => {
                                            onViewModeChange(opt.id);
                                            setViewMenuOpen(false);
                                        }}
                                        className={`flex items-center justify-between rounded-[8px] px-2.5 py-1.5 text-left text-[13.5px] transition-colors hover:bg-t2-hover ${
                                            viewMode === opt.id ? "font-semibold text-t2-ink" : "text-t2-ink-2"
                                        }`}
                                    >
                                        {opt.label}
                                        {viewMode === opt.id && <span className="text-t2-ink-3">✓</span>}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    <button
                        type="button"
                        onClick={onCreate}
                        disabled={!onCreate}
                        className="flex items-center gap-1.5 rounded-[10px] bg-t2-ink px-3.5 py-1.5 text-[13.5px] font-semibold text-t2-bg transition-opacity hover:opacity-90 disabled:opacity-40"
                    >
                        <Plus size={14} />
                        Termin
                    </button>
                </div>
            </div>

            {/* Row 2: tag filter */}
            <div className="flex items-center gap-2 border-t border-t2-line px-4 py-2">
                <CalendarViewsMenu tags={themes} viewMode={viewMode} onViewModeChange={onViewModeChange} onOpenTodos={openTodos} />
                <CalendarTagFilter tags={themes} className="min-w-0 flex-1" />
                {hiddenExternalCount > 0 && onToggleShowHiddenExternal && (
                    <div className="flex shrink-0 items-center gap-1">
                        <button
                            type="button"
                            onClick={onToggleShowHiddenExternal}
                            className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                                showHiddenExternal ? 'bg-t2-ink text-t2-bg' : 'bg-t2-hover text-t2-ink-2 hover:bg-t2-stage'
                            }`}
                            title={showHiddenExternal ? 'Ausgeblendete Termine wieder verbergen' : 'Ausgeblendete Termine anzeigen'}
                        >
                            {showHiddenExternal ? <Eye size={12} /> : <EyeOff size={12} />}
                            <span>{hiddenExternalCount} ausgeblendet</span>
                        </button>
                        {showHiddenExternal && onUnhideAllExternal && (
                            <button
                                type="button"
                                onClick={onUnhideAllExternal}
                                className="rounded-full px-2 py-1 text-[11px] font-medium text-t2-accent hover:bg-t2-hover cursor-pointer"
                            >
                                Alle einblenden
                            </button>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
