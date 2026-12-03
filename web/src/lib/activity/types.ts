/**
 * Activity feed schema. Mirrors the server model (cloud/internal/db/activity.go) and the
 * documented interface (web/docs/extensions/ACTIVITY_FEED.md). Field names are snake_case on the wire.
 */

export type ActivityCategory = 'message' | 'event' | 'note' | 'task' | 'file' | 'system' | 'other';
export type ActivityImportance = 'low' | 'normal' | 'high';
export type ActivityBodyFormat = 'text' | 'markdown';
export type ActivityActorKind = 'person' | 'system' | 'bot';
export type ActivityAttachmentKind = 'file' | 'image' | 'audio' | 'video' | 'document';
export type ActivityTargetType = 'note' | 'event' | 'todo' | 'file' | 'view' | 'plugin';

export const ACTIVITY_CATEGORIES: readonly ActivityCategory[] = ['message', 'event', 'note', 'task', 'file', 'system', 'other'];

export interface ActivityActor {
    id?: string;
    name?: string;
    email?: string;
    avatar_url?: string;
    kind?: ActivityActorKind;
}

/** An object inside Tide. `view` ids: home, calendar, todos, social. `plugin` ids: the plugin id (job_planner, mail, ...). */
export interface ActivityTarget {
    type: ActivityTargetType;
    id: string;
}

/** Either `url` (http, https, mailto, tel) or `target`, never both. */
export interface ActivityLink {
    rel?: string;
    label?: string;
    url?: string;
    target?: ActivityTarget;
}

export interface ActivityAttachment {
    id?: string;
    name: string;
    mime_type?: string;
    size?: number;
    kind?: ActivityAttachmentKind;
    url?: string;
    thumbnail_url?: string;
}

/** What a plugin sends (POST /api/v1/activities). */
export interface ActivityInput {
    source: string;
    source_label?: string;
    external_id?: string;
    type: string;
    category?: ActivityCategory;
    title: string;
    summary?: string;
    body?: string;
    body_format?: ActivityBodyFormat;
    actor?: ActivityActor;
    participants?: ActivityActor[];
    /** RFC 3339. Defaults to the time of the report. */
    occurred_at?: string;
    importance?: ActivityImportance;
    read?: boolean;
    archived?: boolean;
    /** RFC 3339, must lie in the future. The entry disappears afterwards. */
    expires_at?: string;
    links?: ActivityLink[];
    attachments?: ActivityAttachment[];
    tags?: string[];
    group_key?: string;
    safe?: string;
    /** Plugin-specific JSON, max 16 KiB. Never interpreted by Tide. */
    data?: unknown;
}

/** What the server returns and the feed shows. */
export interface Activity {
    id: string;
    source: string;
    source_label?: string;
    external_id?: string;
    type: string;
    category: ActivityCategory;
    title: string;
    summary?: string;
    body?: string;
    body_format?: ActivityBodyFormat;
    actor?: ActivityActor;
    participants?: ActivityActor[];
    occurred_at: string;
    created_at: string;
    updated_at: string;
    importance: ActivityImportance;
    read: boolean;
    read_at?: string;
    archived: boolean;
    expires_at?: string;
    links?: ActivityLink[];
    attachments?: ActivityAttachment[];
    tags?: string[];
    group_key?: string;
    safe?: string;
    data?: unknown;
    /** Set by the client for entries Tide derives itself (notes, todos); they are never stored on the server. */
    local?: boolean;
}

export interface ActivitySourceSummary {
    source: string;
    source_label?: string;
    count: number;
    unread_count: number;
    last_occurred_at: string;
}

/** Query options of GET /api/v1/activities. */
export interface ActivityQuery {
    source?: string[];
    type?: string[];
    category?: ActivityCategory[];
    importance?: ActivityImportance;
    unread?: boolean;
    archived?: boolean;
    tag?: string;
    actor?: string;
    group_key?: string;
    safe?: string;
    has_attachments?: boolean;
    q?: string;
    from?: string;
    to?: string;
    before?: string;
    limit?: number;
}

export interface ActivityPage {
    items: Activity[];
    next_cursor: string | null;
    unread_count: number;
}
