import { apiFetch } from '@/lib/api';
import type { Activity, ActivityInput, ActivityPage, ActivityQuery, ActivitySourceSummary } from './types';

/**
 * Client of the activity interface (REST, /api/v1/activities). Code that runs inside the Tide web app,
 * for example a plugin, reports activities with reportActivity(); external programs call the same
 * endpoints with a Personal Access Token (see web/docs/extensions/ACTIVITY_FEED.md).
 */

const BASE = '/api/v1/activities';

export class ActivityApiError extends Error {
    constructor(public status: number, message: string) {
        super(message);
        this.name = 'ActivityApiError';
    }
}

async function readError(res: Response): Promise<ActivityApiError> {
    let message = `HTTP ${res.status}`;
    try {
        const body = (await res.json()) as { message?: string };
        if (body.message) message = body.message;
    } catch {
        /* keep the status text */
    }
    return new ActivityApiError(res.status, message);
}

export function buildActivityQuery(q: ActivityQuery): string {
    const p = new URLSearchParams();
    const list = (key: string, v: string[] | undefined) => { if (v?.length) p.set(key, v.join(',')); };
    list('source', q.source);
    list('type', q.type);
    list('category', q.category);
    if (q.importance) p.set('importance', q.importance);
    if (q.unread !== undefined) p.set('unread', String(q.unread));
    if (q.archived !== undefined) p.set('archived', String(q.archived));
    if (q.tag) p.set('tag', q.tag);
    if (q.actor) p.set('actor', q.actor);
    if (q.group_key) p.set('group_key', q.group_key);
    if (q.safe) p.set('safe', q.safe);
    if (q.has_attachments !== undefined) p.set('has_attachments', String(q.has_attachments));
    if (q.q?.trim()) p.set('q', q.q.trim());
    if (q.from) p.set('from', q.from);
    if (q.to) p.set('to', q.to);
    if (q.before) p.set('before', q.before);
    if (q.limit) p.set('limit', String(q.limit));
    const s = p.toString();
    return s ? `?${s}` : '';
}

export async function listActivities(query: ActivityQuery = {}): Promise<ActivityPage> {
    const res = await apiFetch(`${BASE}${buildActivityQuery(query)}`);
    if (!res.ok) throw await readError(res);
    const body = (await res.json()) as Partial<ActivityPage>;
    return { items: body.items ?? [], next_cursor: body.next_cursor ?? null, unread_count: body.unread_count ?? 0 };
}

export async function listActivitySources(): Promise<ActivitySourceSummary[]> {
    const res = await apiFetch(`${BASE}/sources`);
    if (!res.ok) throw await readError(res);
    const body = (await res.json()) as { sources?: ActivitySourceSummary[] };
    return body.sources ?? [];
}

/** Creates an activity, or updates the one with the same source and external_id. */
export async function reportActivity(input: ActivityInput): Promise<Activity> {
    const res = await apiFetch(BASE, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
    });
    if (!res.ok) throw await readError(res);
    return (await res.json()) as Activity;
}

export interface ActivityBatchResult {
    results: { index: number; status: 'created' | 'updated' | 'error'; id?: string; error?: string }[];
    created: number;
    updated: number;
    failed: number;
}

/** Up to 100 activities in one call; each item succeeds or fails on its own. */
export async function reportActivities(items: ActivityInput[]): Promise<ActivityBatchResult> {
    const res = await apiFetch(`${BASE}/batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
    });
    if (!res.ok) throw await readError(res);
    return (await res.json()) as ActivityBatchResult;
}

export async function setActivityState(id: string, state: { read?: boolean; archived?: boolean }): Promise<Activity> {
    const res = await apiFetch(`${BASE}/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state),
    });
    if (!res.ok) throw await readError(res);
    return (await res.json()) as Activity;
}

/** Marks entries as read: by ids, by source (and optionally up to a time), or everything when called without options. */
export async function markActivitiesRead(opts: { ids?: string[]; source?: string; before?: string } = {}): Promise<number> {
    const res = await apiFetch(`${BASE}/mark-read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(opts),
    });
    if (!res.ok) throw await readError(res);
    return ((await res.json()) as { updated: number }).updated;
}

export async function deleteActivity(id: string): Promise<void> {
    const res = await apiFetch(`${BASE}/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 404) throw await readError(res);
}

/** Retracts an activity by the plugin's own id, e.g. when the mail was deleted. */
export async function deleteActivityByExternalId(source: string, externalId: string): Promise<void> {
    const q = new URLSearchParams({ source, external_id: externalId });
    const res = await apiFetch(`${BASE}?${q.toString()}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 404) throw await readError(res);
}
