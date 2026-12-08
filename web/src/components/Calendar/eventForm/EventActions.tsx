'use client';

import React from 'react';
import { Ban, Eye, EyeOff, Globe, Share2, SquareCheck, Star, Trash2 } from 'lucide-react';
import { DT } from '@/lib/designTokens';

const ROW = 'group flex h-12 w-full items-center gap-3 rounded-2xl px-1.5 text-left text-[13px] font-bold text-t2-ink enabled:cursor-pointer enabled:hover:bg-t2-sub disabled:opacity-40';

/** One option: the icon turns into its colour while hovered or switched on. */
function Action({ icon, label, color, on, onClick, danger, disabled, title }: {
    icon: React.ReactNode; label: string; color?: string; on?: boolean;
    onClick?: (e: React.MouseEvent) => void; danger?: boolean; disabled?: boolean; title?: string;
}) {
    const tint = on || danger ? 'text-[var(--act)]' : 'text-t2-ink-2 group-enabled:group-hover:text-[var(--act)]';
    return (
        <button
            type="button"
            aria-pressed={on}
            disabled={disabled}
            title={title}
            onClick={onClick}
            className={ROW}
            style={{ '--act': color ?? 'var(--t2-ink-2)', ...(danger ? { color } : {}) } as React.CSSProperties}
        >
            <span className={`grid h-7 w-7 shrink-0 place-items-center transition-[color,transform] duration-200 group-enabled:group-hover:scale-110 ${tint}`}>{icon}</span>
            <span className="truncate">{label}</span>
        </button>
    );
}

export interface EventActionsProps {
    favorite?: { on: boolean; toggle: () => void };
    todo?: { on: boolean; toggle: () => void };
    cancel?: { on: boolean; occurrence: boolean; toggle: () => void };
    onShare?: (e: React.MouseEvent) => void;
    /** Hide an event of another workspace in this one. */
    external?: { hidden: boolean; onToggle: () => void };
    onDelete?: () => void;
    /** Extra settings below the options (e.g. the private lock). */
    children?: React.ReactNode;
}

/** Options of an event: beside the popup on desktop, in a popup above the sheet on the phone. */
export function EventActions({ favorite, todo, cancel, onShare, external, onDelete, children }: EventActionsProps) {
    return (
        <div className="flex flex-col gap-0.5">
            {favorite && (
                <Action icon={<Star size={17} className={favorite.on ? 'fill-current' : ''} />} label="Favorit"
                    color={DT.eventAction.favorite} on={favorite.on} onClick={favorite.toggle} />
            )}
            {todo && <Action icon={<SquareCheck size={17} />} label="Todo" color={DT.eventAction.todo} on={todo.on} onClick={todo.toggle} />}
            {cancel && (
                <Action icon={<Ban size={17} />} label={cancel.on ? 'Absage aufheben' : cancel.occurrence ? 'Diesen absagen' : 'Absagen'}
                    color={DT.eventAction.cancel} on={cancel.on} onClick={cancel.toggle} />
            )}
            <Action icon={<Globe size={17} />} label="Veröffentlichen" disabled title="Kommt später" />
            {onShare && <Action icon={<Share2 size={17} />} label="Teilen" color={DT.eventAction.share} onClick={onShare} />}
            {external && (
                <Action icon={external.hidden ? <Eye size={17} /> : <EyeOff size={17} />}
                    label={external.hidden ? 'Hier einblenden' : 'Hier ausblenden'} onClick={external.onToggle} />
            )}
            {children}
            {onDelete && <Action icon={<Trash2 size={17} />} label="Löschen" color={DT.danger} danger onClick={onDelete} />}
        </div>
    );
}
