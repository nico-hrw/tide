"use client";

import React from 'react';
import { CalendarDays, CheckSquare, Folder, House, Mail, Settings } from 'lucide-react';

/** Icon column shown instead of the sidebar while the mail page is open. Hover expands the full sidebar. */
export const RAIL_WIDTH = 56;

const ITEMS: { id: string; label: string; Icon: React.ComponentType<{ size?: number }> }[] = [
    { id: 'home', label: 'Home', Icon: House },
    { id: 'folders', label: 'Notizen', Icon: Folder },
    { id: 'calendar', label: 'Kalender', Icon: CalendarDays },
    { id: 'todos', label: 'Todos', Icon: CheckSquare },
    { id: 'mail', label: 'Mail', Icon: Mail },
];

export function SidebarRail({ activeTabId, onSelect, onSettings }: {
    activeTabId: string;
    onSelect: (id: string) => void;
    onSettings: () => void;
}) {
    return (
        <div className="flex h-full flex-col items-center gap-1 py-3" style={{ width: RAIL_WIDTH }}>
            {ITEMS.map(({ id, label, Icon }) => (
                <button
                    key={id}
                    type="button"
                    title={label}
                    aria-label={label}
                    onClick={() => onSelect(id)}
                    className={`grid h-9 w-9 place-items-center rounded-xl transition-colors cursor-pointer ${
                        activeTabId === id ? 'bg-t2-sub text-t2-ink' : 'text-t2-ink-2 hover:bg-t2-hover'
                    }`}
                >
                    <Icon size={18} />
                </button>
            ))}
            <div className="mt-auto">
                <button type="button" title="Einstellungen" aria-label="Einstellungen" onClick={onSettings}
                    className="grid h-9 w-9 place-items-center rounded-xl text-t2-ink-2 hover:bg-t2-hover transition-colors cursor-pointer">
                    <Settings size={18} />
                </button>
            </div>
        </div>
    );
}
