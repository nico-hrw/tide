import { resolveActivityLink } from './links';
import type { ActivityLink, ActivityTarget } from './types';

/** What the dashboard can do for a link target; supplied by the component that owns the tabs. */
export interface ActivityNavigationHandlers {
    openNote: (id: string) => void;
    openEvent: (id: string) => void;
    openView: (view: 'home' | 'calendar' | 'todos' | 'mail' | 'social' | 'job_planner') => void;
}

const VIEW_IDS = new Set(['home', 'calendar', 'todos', 'mail', 'social', 'job_planner']);

/** Opens something inside Tide. Unknown targets are ignored (a plugin may know more views than this client). */
export function openActivityTarget(target: ActivityTarget, h: ActivityNavigationHandlers): boolean {
    // "ghost-" ids make the editor create a new note when followed. Plugin data must never trigger that.
    if (target.id.startsWith('ghost-')) return false;
    switch (target.type) {
        case 'note':
        case 'file':
            h.openNote(target.id);
            return true;
        case 'event':
            h.openEvent(target.id);
            return true;
        case 'todo':
            h.openView('todos');
            return true;
        case 'view':
        case 'plugin':
            if (!VIEW_IDS.has(target.id)) return false;
            h.openView(target.id as Parameters<ActivityNavigationHandlers['openView']>[0]);
            return true;
        default:
            return false;
    }
}

/** Follows a link: inside Tide via the handlers, outside in a new tab without leaking the opener. */
export function followActivityLink(link: ActivityLink, h: ActivityNavigationHandlers): boolean {
    const nav = resolveActivityLink(link);
    if (!nav) return false;
    if (nav.kind === 'internal') return openActivityTarget(nav.target, h);
    if (nav.url.startsWith('mailto:') || nav.url.startsWith('tel:')) {
        window.location.href = nav.url;
        return true;
    }
    window.open(nav.url, '_blank', 'noopener,noreferrer');
    return true;
}
