"use client";

import React, { useEffect, useState } from 'react';
import {
  CalendarPlus,
  Check,
  CheckSquare,
  FolderPlus,
  PenLine,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  MobileBottomNav,
  MobileBottomNavProps,
  MobileTab,
} from './MobileBottomNav';

export interface MobileBottomDockProps {
  activeTab: MobileTab;
  setActiveTab: (tab: MobileTab) => void;
  navBadges?: MobileBottomNavProps['badges'];
  editingTodoId: string | null;
  onCancelEditTodo: () => void;
  onDeleteEditTodo: (id: string) => void;
  onDoneEditTodo: (id: string) => void;
  onAddSubtask: () => void;
  isPlusMenuOpen: boolean;
  setIsPlusMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  onNewEvent: () => void;
  onNewTodo: () => void;
  onNewNote: () => void;
  onNewFolder?: () => void;
  onMoreClick?: () => void;
  onGoToToday?: () => void;
}

export const MobileBottomDock: React.FC<MobileBottomDockProps> = ({
  activeTab,
  setActiveTab,
  navBadges,
  editingTodoId,
  onCancelEditTodo,
  onDeleteEditTodo,
  onDoneEditTodo,
  onAddSubtask,
  isPlusMenuOpen,
  setIsPlusMenuOpen,
  onNewEvent,
  onNewTodo,
  onNewNote,
  onNewFolder,
  onMoreClick,
  onGoToToday,
}) => {
  // ── Keyboard-aware bottom bar offset ────────────────────────────────────────
  const [kbOffset, setKbOffset] = useState(0);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const vv = window.visualViewport;
    if (!vv) return;

    let raf: number | null = null;
    const handler = () => {
      if (raf !== null) return;
      raf = requestAnimationFrame(() => {
        raf = null;
        const next = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
        setKbOffset((prev) => (prev === next ? prev : next));
      });
    };

    vv.addEventListener('resize', handler);
    vv.addEventListener('scroll', handler);
    return () => {
      if (raf !== null) cancelAnimationFrame(raf);
      vv.removeEventListener('resize', handler);
      vv.removeEventListener('scroll', handler);
    };
  }, []);

  // What the + button offers: the current page's own action first, the rest small below it.
  const actions: Array<{ id: MobileTab | 'folder'; label: string; Icon: React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>; run: () => void }> = [
    { id: 'calendar', label: 'Termin', Icon: CalendarPlus, run: onNewEvent },
    { id: 'todos', label: 'To-Do', Icon: CheckSquare, run: onNewTodo },
    { id: 'notes', label: 'Notiz', Icon: PenLine, run: onNewNote },
    { id: 'folder', label: 'Ordner', Icon: FolderPlus, run: () => onNewFolder?.() },
  ];
  const primary = actions.find((a) => a.id === activeTab) ?? actions[0];
  const secondary = actions.filter((a) => a !== primary).filter((a) => a.id !== 'folder' || onNewFolder);

  if (editingTodoId) {
    return (
      <div
        className="fixed left-0 right-0 px-4 pb-2 sm:pb-2.5 pt-1.5 flex items-center justify-between z-30 pointer-events-none"
        style={{
          bottom: kbOffset > 0 ? kbOffset : 0,
          paddingBottom: kbOffset > 0 ? 8 : 'max(8px, env(safe-area-inset-bottom))',
        }}
      >
        {/* Central Pill: Abbrechen, Löschen, Fertig */}
        <div className="pointer-events-auto bg-t2-surface backdrop-blur-md border border-t2-line rounded-full p-1.5 shadow-lg flex items-center gap-1.5">
          <button
            type="button"
            onClick={onCancelEditTodo}
            className="h-10 px-3.5 flex items-center gap-1.5 rounded-full text-xs font-semibold text-t2-ink-2 hover:text-t2-ink hover:bg-t2-hover transition-all active:scale-95 shrink-0 cursor-pointer"
            title="Abbrechen"
          >
            <X size={15} />
            <span>Abbrechen</span>
          </button>

          <button
            type="button"
            onClick={() => onDeleteEditTodo(editingTodoId)}
            className="w-10 h-10 flex items-center justify-center rounded-full text-rose-500 hover:bg-rose-500/10 transition-all active:scale-95 shrink-0 cursor-pointer"
            title="Löschen"
            aria-label="Löschen"
          >
            <Trash2 size={16} />
          </button>

          <button
            type="button"
            onClick={() => onDoneEditTodo(editingTodoId)}
            className="h-10 px-4 flex items-center gap-1.5 rounded-full text-xs font-semibold bg-t2-ink text-t2-bg shadow-sm transition-all active:scale-95 shrink-0 cursor-pointer hover:bg-t2-ink"
            title="Fertig"
          >
            <Check size={15} strokeWidth={2.4} />
            <span>Fertig</span>
          </button>
        </div>

        {/* Right Floating FAB Button */}
        <button
          type="button"
          onClick={onAddSubtask}
          aria-label="Unteraufgabe hinzufügen"
          className="pointer-events-auto w-[52px] h-[52px] rounded-full bg-t2-ink text-t2-bg flex items-center justify-center shadow-lg hover:bg-t2-ink active:scale-95 transition-all cursor-pointer shrink-0"
          title="Unteraufgabe hinzufügen"
        >
          <Plus size={24} />
        </button>
      </div>
    );
  }

  return (
    <>
      <MobileBottomNav
        activeTab={activeTab}
        onTabChange={(tab: MobileTab) => {
          if (tab !== activeTab) {
            setActiveTab(tab);
          }
          setIsPlusMenuOpen(false);
        }}
        onTabReclick={(tab: MobileTab) => {
          if (tab === 'calendar') {
            onGoToToday?.();
          } else if (tab === 'todos') {
            window.dispatchEvent(new CustomEvent('tide:scroll-to-today'));
          }
        }}
        onMoreClick={onMoreClick}
        onFabClick={() => {
          setIsPlusMenuOpen((prev) => !prev);
        }}
        badges={navBadges}
      />

      {isPlusMenuOpen && (
        <>
          <div
            className="fixed inset-0 z-40 bg-black/20"
            onClick={() => setIsPlusMenuOpen(false)}
          />
          {/* A bubble right above the + button: the page's own action large, the rest small and quiet below it. */}
          <div
            role="menu"
            aria-label="Neues Element erstellen"
            className="fixed right-4 z-50 w-[236px] origin-bottom-right rounded-[20px] border border-t2-line bg-t2-surface p-2 shadow-[0_18px_44px_-12px_rgba(0,0,0,0.3)] animate-in fade-in zoom-in-95 duration-150"
            style={{ bottom: 'calc(max(10px, env(safe-area-inset-bottom)) + 52px + 14px)' }}
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setIsPlusMenuOpen(false);
                primary.run();
              }}
              className="flex w-full items-center gap-3 rounded-[14px] bg-t2-accent px-3.5 py-3 text-left text-[15px] font-bold text-t2-accent-ink transition-opacity active:opacity-80 cursor-pointer"
            >
              <primary.Icon size={19} strokeWidth={1.9} className="shrink-0" />
              <span>{primary.label}</span>
            </button>
            <div className="mt-1.5 flex gap-1.5">
              {secondary.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsPlusMenuOpen(false);
                    item.run();
                  }}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-[11px] bg-t2-sub px-1 py-2 text-[12px] font-medium text-t2-ink-2 transition-colors active:bg-t2-hover cursor-pointer"
                >
                  <item.Icon size={14} strokeWidth={1.8} className="shrink-0" />
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
            <span
              aria-hidden="true"
              className="absolute -bottom-[6px] right-[20px] h-3 w-3 rotate-45 border-b border-r border-t2-line bg-t2-surface"
            />
          </div>
        </>
      )}
    </>
  );
};

export default MobileBottomDock;
