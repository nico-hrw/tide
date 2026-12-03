import { apiFetch } from './api';

export interface MailAccount {
    id: string;
    user_id: string;
    label: string;
    email: string;
    color: string;
    imap_host: string;
    imap_port: number;
    imap_tls: boolean;
    imap_username: string;
    sync_enabled: boolean;
    last_sync_at?: string;
    last_error?: string;
    unread_count: number;
    created_at: string;
    updated_at: string;
}

export interface MailAccountInput {
    label: string;
    email: string;
    color: string;
    imap_host: string;
    imap_port: number;
    imap_tls: boolean;
    imap_username: string;
    password?: string;
    sync_enabled: boolean;
}

export interface MailMessageSummary {
    id: string;
    user_id: string;
    account_id: string;
    account_label?: string;
    account_color?: string;
    folder: string;
    uid: number;
    message_id?: string;
    subject: string;
    from_name: string;
    from_address: string;
    to_addresses: string[];
    snippet: string;
    received_at: string;
    is_read: boolean;
    is_starred: boolean;
    has_attachments: boolean;
    created_at: string;
}

export interface MailMessageDetail extends MailMessageSummary {
    body_text?: string;
    body_html?: string;
}

export interface MailFilter {
    id: string;
    user_id: string;
    name: string;
    color: string;
    account_ids: string[];
    folder: string;
    from_contains: string;
    subject_contains: string;
    query: string;
    only_unread: boolean;
    only_starred: boolean;
    show_in_feed: boolean;
    sort_order: number;
    created_at: string;
    updated_at: string;
}

export interface MailFilterInput {
    name: string;
    color: string;
    account_ids: string[];
    folder: string;
    from_contains: string;
    subject_contains: string;
    query: string;
    only_unread: boolean;
    only_starred: boolean;
    show_in_feed: boolean;
    sort_order?: number;
}

export interface MailFilterBadge {
    id: string;
    name: string;
    color: string;
}

export interface MailFeedItem extends MailMessageSummary {
    matched_filters: MailFilterBadge[];
}

export interface MailQuery {
    accountIds?: string[];
    folder?: string;
    q?: string;
    from?: string;
    subject?: string;
    unread?: boolean;
    starred?: boolean;
    since?: string;
    limit?: number;
    offset?: number;
}

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
    try {
        const text = await res.text();
        if (text) {
            try {
                const parsed = JSON.parse(text) as { error?: string };
                if (parsed.error) return parsed.error;
            } catch {
                return text;
            }
        }
    } catch {
        // ignore
    }
    return fallback;
}

export async function listMailAccounts(): Promise<MailAccount[]> {
    const res = await apiFetch('/api/v1/mail/accounts');
    if (!res.ok) throw new Error(await readErrorMessage(res, 'Postfächer konnten nicht geladen werden'));
    const data = (await res.json()) as { accounts?: MailAccount[] };
    return data.accounts ?? [];
}

export async function testMailConnection(input: Pick<MailAccountInput, 'imap_host' | 'imap_port' | 'imap_tls' | 'imap_username' | 'password'>): Promise<{ ok: boolean; error?: string }> {
    const res = await apiFetch('/api/v1/mail/accounts/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    return { ok: Boolean(data.ok), error: data.error };
}

export async function createMailAccount(input: MailAccountInput): Promise<MailAccount> {
    const res = await apiFetch('/api/v1/mail/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(await readErrorMessage(res, 'Postfach konnte nicht erstellt werden'));
    return (await res.json()) as MailAccount;
}

export async function updateMailAccount(id: string, input: Partial<MailAccountInput>): Promise<MailAccount> {
    const res = await apiFetch(`/api/v1/mail/accounts/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(await readErrorMessage(res, 'Postfach konnte nicht aktualisiert werden'));
    return (await res.json()) as MailAccount;
}

export async function deleteMailAccount(id: string): Promise<void> {
    const res = await apiFetch(`/api/v1/mail/accounts/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!res.ok) throw new Error(await readErrorMessage(res, 'Postfach konnte nicht gelöscht werden'));
}

export async function syncMailAccount(id: string): Promise<{ synced: number; error?: string }> {
    const res = await apiFetch(`/api/v1/mail/accounts/${encodeURIComponent(id)}/sync`, { method: 'POST' });
    const data = (await res.json()) as { synced?: number; error?: string };
    return { synced: data.synced ?? 0, error: data.error };
}

export async function syncAllMailAccounts(): Promise<{ synced: number; errors?: string[] }> {
    const res = await apiFetch('/api/v1/mail/sync', { method: 'POST' });
    if (!res.ok) throw new Error(await readErrorMessage(res, 'Synchronisation fehlgeschlagen'));
    return (await res.json()) as { synced: number; errors?: string[] };
}

export async function listMailMessages(query: MailQuery = {}): Promise<MailMessageSummary[]> {
    const params = new URLSearchParams();
    if (query.accountIds && query.accountIds.length > 0) params.set('account_ids', query.accountIds.join(','));
    if (query.folder) params.set('folder', query.folder);
    if (query.q) params.set('q', query.q);
    if (query.from) params.set('from', query.from);
    if (query.subject) params.set('subject', query.subject);
    if (query.unread) params.set('unread', 'true');
    if (query.starred) params.set('starred', 'true');
    if (query.since) params.set('since', query.since);
    if (query.limit) params.set('limit', String(query.limit));
    if (query.offset) params.set('offset', String(query.offset));

    const qs = params.toString();
    const res = await apiFetch(`/api/v1/mail/messages${qs ? `?${qs}` : ''}`);
    if (!res.ok) throw new Error(await readErrorMessage(res, 'Nachrichten konnten nicht geladen werden'));
    const data = (await res.json()) as { messages?: MailMessageSummary[] };
    return data.messages ?? [];
}

export async function getMailMessage(id: string): Promise<MailMessageDetail> {
    const res = await apiFetch(`/api/v1/mail/messages/${encodeURIComponent(id)}`);
    if (!res.ok) throw new Error(await readErrorMessage(res, 'Nachricht konnte nicht geladen werden'));
    return (await res.json()) as MailMessageDetail;
}

export async function updateMailMessageFlags(id: string, flags: { is_read?: boolean; is_starred?: boolean }): Promise<void> {
    const res = await apiFetch(`/api/v1/mail/messages/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(flags),
    });
    if (!res.ok) throw new Error(await readErrorMessage(res, 'Status konnte nicht aktualisiert werden'));
}

export async function listMailFolders(accountId?: string): Promise<string[]> {
    const qs = accountId ? `?account_id=${encodeURIComponent(accountId)}` : '';
    const res = await apiFetch(`/api/v1/mail/folders${qs}`);
    if (!res.ok) throw new Error(await readErrorMessage(res, 'Ordner konnten nicht geladen werden'));
    const data = (await res.json()) as { folders?: string[] };
    return data.folders ?? [];
}

export async function listMailFilters(): Promise<MailFilter[]> {
    const res = await apiFetch('/api/v1/mail/filters');
    if (!res.ok) throw new Error(await readErrorMessage(res, 'Filter konnten nicht geladen werden'));
    const data = (await res.json()) as { filters?: MailFilter[] };
    return data.filters ?? [];
}

export async function createMailFilter(input: MailFilterInput): Promise<MailFilter> {
    const res = await apiFetch('/api/v1/mail/filters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(await readErrorMessage(res, 'Filter konnte nicht erstellt werden'));
    return (await res.json()) as MailFilter;
}

export async function updateMailFilter(id: string, input: Partial<MailFilterInput>): Promise<MailFilter> {
    const res = await apiFetch(`/api/v1/mail/filters/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(await readErrorMessage(res, 'Filter konnte nicht aktualisiert werden'));
    return (await res.json()) as MailFilter;
}

export async function deleteMailFilter(id: string): Promise<void> {
    const res = await apiFetch(`/api/v1/mail/filters/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!res.ok) throw new Error(await readErrorMessage(res, 'Filter konnte nicht gelöscht werden'));
}

export async function getMailFeed(options: { filterId?: string; unreadOnly?: boolean; since?: string; limit?: number } = {}): Promise<MailFeedItem[]> {
    const params = new URLSearchParams();
    if (options.filterId) params.set('filter_id', options.filterId);
    if (options.unreadOnly) params.set('unread', 'true');
    if (options.since) params.set('since', options.since);
    if (options.limit) params.set('limit', String(options.limit));
    const qs = params.toString();
    const res = await apiFetch(`/api/v1/mail/feed${qs ? `?${qs}` : ''}`);
    if (!res.ok) throw new Error(await readErrorMessage(res, 'Mail-Feed konnte nicht geladen werden'));
    const data = (await res.json()) as { items?: MailFeedItem[] };
    return data.items ?? [];
}
