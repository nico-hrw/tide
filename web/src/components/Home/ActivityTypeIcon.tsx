import React from 'react';
import { CheckCircle2, Eye, FilePlus2, Pencil, Plus, Share2, Trash2, XCircle } from 'lucide-react';

/**
 * Small icon before the title that says what happened: a green check for finished things, a red cross for
 * failed, overdue or removed ones, and one icon per kind of note action. Types without a known meaning (and
 * everything in the "message" category, which has the sender's picture) get no icon.
 */

type IconSpec = { Icon: React.ComponentType<{ size?: number; className?: string }>; className: string; label: string };

const GREEN = 'text-emerald-600';
const RED = 'text-red-500';
const MUTED = 'text-t2-ink-3';

const BY_TYPE: Record<string, IconSpec> = {
    'todo.completed': { Icon: CheckCircle2, className: GREEN, label: 'Erledigt' },
    'todo.overdue': { Icon: XCircle, className: RED, label: 'Überfällig' },
    'todo.deleted': { Icon: XCircle, className: RED, label: 'Gelöscht' },
    'todo.created': { Icon: Plus, className: MUTED, label: 'Erstellt' },
    'note.created': { Icon: FilePlus2, className: MUTED, label: 'Erstellt' },
    'note.updated': { Icon: Pencil, className: MUTED, label: 'Bearbeitet' },
    'note.shared': { Icon: Share2, className: MUTED, label: 'Geteilt' },
    'note.deleted': { Icon: Trash2, className: RED, label: 'Gelöscht' },
    'note.opened': { Icon: Eye, className: MUTED, label: 'Geöffnet' },
};

const BY_VERB: Record<string, IconSpec> = {
    completed: BY_TYPE['todo.completed'],
    done: BY_TYPE['todo.completed'],
    failed: { Icon: XCircle, className: RED, label: 'Fehlgeschlagen' },
    cancelled: { Icon: XCircle, className: RED, label: 'Abgesagt' },
    rejected: { Icon: XCircle, className: RED, label: 'Abgelehnt' },
    overdue: BY_TYPE['todo.overdue'],
    deleted: { Icon: Trash2, className: RED, label: 'Gelöscht' },
    shared: BY_TYPE['note.shared'],
    updated: BY_TYPE['note.updated'],
    created: { Icon: Plus, className: MUTED, label: 'Erstellt' },
};

export function iconForActivity(type: string, category: string): IconSpec | null {
    if (BY_TYPE[type]) return BY_TYPE[type];
    if (category === 'message') return null;
    const verb = type.split('.').pop() ?? '';
    return BY_VERB[verb] ?? null;
}

export function ActivityTypeIcon({ type, category }: { type: string; category: string }) {
    const spec = iconForActivity(type, category);
    if (!spec) return null;
    const { Icon, className, label } = spec;
    return (
        <span className={`mr-1.5 inline-flex shrink-0 translate-y-[2px] ${className}`} title={label} role="img" aria-label={label}>
            <Icon size={15} />
        </span>
    );
}
