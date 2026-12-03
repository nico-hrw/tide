import type { ActivityAttachment, ActivityLink, ActivityTarget } from './types';

const ALLOWED_LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);
const ALLOWED_MEDIA_PROTOCOLS = new Set(['http:', 'https:']);

/**
 * Plugins are third-party code, so a link is only rendered when its scheme cannot run code.
 * The server rejects other schemes too; this is the second line of defence for old or foreign entries.
 */
export function isSafeActivityUrl(raw: string | undefined, allowMail = true): raw is string {
    if (!raw) return false;
    try {
        const { protocol } = new URL(raw.trim());
        return (allowMail ? ALLOWED_LINK_PROTOCOLS : ALLOWED_MEDIA_PROTOCOLS).has(protocol.toLowerCase());
    } catch {
        return false;
    }
}

export function isSafeMediaUrl(raw: string | undefined): raw is string {
    return isSafeActivityUrl(raw, false);
}

/** What the UI does when the user follows a link. */
export type ActivityNavigation =
    | { kind: 'external'; url: string }
    | { kind: 'internal'; target: ActivityTarget };

export function resolveActivityLink(link: ActivityLink): ActivityNavigation | null {
    if (link.target) return { kind: 'internal', target: link.target };
    if (isSafeActivityUrl(link.url)) return { kind: 'external', url: link.url.trim() };
    return null;
}

/** The link the whole card opens: the first with rel "open", otherwise the first usable one. */
export function primaryActivityLink(links: ActivityLink[] | undefined): ActivityLink | null {
    if (!links?.length) return null;
    const usable = links.filter((l) => resolveActivityLink(l));
    return usable.find((l) => (l.rel ?? 'open') === 'open') ?? usable[0] ?? null;
}

const LINK_LABELS: Record<string, string> = {
    open: 'Öffnen',
    reply: 'Antworten',
    source: 'Quelle',
    download: 'Herunterladen',
    related: 'Verwandt',
};

export function activityLinkLabel(link: ActivityLink): string {
    if (link.label) return link.label;
    const nav = resolveActivityLink(link);
    if (nav?.kind === 'internal') {
        const t = nav.target.type;
        return t === 'note' ? 'Notiz öffnen' : t === 'event' ? 'Termin öffnen' : t === 'todo' ? 'Aufgabe öffnen' : 'In Tide öffnen';
    }
    return LINK_LABELS[link.rel ?? 'open'] ?? 'Öffnen';
}

export function formatAttachmentSize(bytes: number | undefined): string {
    if (!bytes || bytes < 0) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

export function openableAttachmentUrl(att: ActivityAttachment): string | null {
    return isSafeMediaUrl(att.url) ? att.url.trim() : null;
}
