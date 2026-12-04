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
    /** Opt-in for images from the sender's servers (off by default). */
    load_remote_images: boolean;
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
    load_remote_images?: boolean;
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
    /** A rule highlighted this mail and the highlight is still active. */
    highlighted?: boolean;
    highlight_color?: string;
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
    condition?: MailExpr | null;
    created_at: string;
    updated_at: string;
}

export interface MailFilterInput {
    name: string;
    color: string;
    account_ids: string[];
    folder: string;
    /** The search condition (rule tree without actions). */
    condition?: MailExpr | null;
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
    /** Saved search: its condition decides, the other parameters are ignored. */
    filterId?: string;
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

export async function syncMailAccount(id: string, folder?: string): Promise<{ synced: number; error?: string }> {
    const qs = folder ? `?folder=${encodeURIComponent(folder)}` : '';
    const res = await apiFetch(`/api/v1/mail/accounts/${encodeURIComponent(id)}/sync${qs}`, { method: 'POST' });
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
    if (query.filterId) params.set('filter_id', query.filterId);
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

// ── Ordner, Verschieben, Löschen ──────────────────────────────────────────────

export type MailFolderKind = 'inbox' | 'junk' | 'trash' | 'sent' | 'drafts' | 'archive' | '';

export interface MailFolderInfo {
    name: string;
    special?: MailFolderKind;
}

/** Ordner direkt vom Mailserver. */
export async function listRemoteFolders(accountId: string): Promise<MailFolderInfo[]> {
    const res = await apiFetch(`/api/v1/mail/accounts/${encodeURIComponent(accountId)}/folders`);
    if (!res.ok) throw new Error(await readErrorMessage(res, 'Ordner konnten nicht geladen werden'));
    return ((await res.json()) as { folders?: MailFolderInfo[] }).folders ?? [];
}

export async function createRemoteFolder(accountId: string, name: string): Promise<string> {
    const res = await apiFetch(`/api/v1/mail/accounts/${encodeURIComponent(accountId)}/folders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
    });
    if (!res.ok) throw new Error(await readErrorMessage(res, 'Ordner konnte nicht angelegt werden'));
    return ((await res.json()) as { name: string }).name;
}

/** Verschiebt eine Mail auf dem Server. `folder` darf "@spam" sein (Spam-Ordner des Servers). */
export async function moveMailMessage(id: string, folder: string): Promise<void> {
    const res = await apiFetch(`/api/v1/mail/messages/${encodeURIComponent(id)}/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folder }),
    });
    if (!res.ok) throw new Error(await readErrorMessage(res, 'Verschieben fehlgeschlagen'));
}

/** Löscht eine Mail auf dem Server (Papierkorb, bei Mails im Papierkorb endgültig) und in Tide. */
export async function deleteMailMessage(id: string): Promise<{ permanent: boolean }> {
    const res = await apiFetch(`/api/v1/mail/messages/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!res.ok) throw new Error(await readErrorMessage(res, 'Löschen fehlgeschlagen'));
    return { permanent: Boolean(((await res.json()) as { permanent?: boolean }).permanent) };
}

// ── Regeln ───────────────────────────────────────────────────────────────────

export type MailExprOp = 'and' | 'or' | 'xor' | 'not' | 'match';
export type MailField = 'from' | 'from_name' | 'from_address' | 'to' | 'subject' | 'body' | 'any' | 'folder' | 'account' | 'has_attachment' | 'is_read' | 'is_starred' | 'received';
export type MailTimeMatch = 'within_days' | 'older_than_days' | 'after' | 'before' | 'between';
export type MailMatch = 'contains' | 'equals' | 'starts_with' | 'ends_with' | 'regex' | MailTimeMatch;

/** Ein Knoten des Regelbaums: Gruppe (und, oder, xor, nicht) oder Bedingung (match). */
export interface MailExpr {
    op: MailExprOp;
    children?: MailExpr[];
    field?: MailField;
    match?: MailMatch;
    value?: string;
    case_sensitive?: boolean;
}

export interface MailRuleActions {
    /** Ordnername oder "@spam" (Spam-Ordner des Servers). */
    move_to_folder?: string;
    mark_read?: boolean;
    star?: boolean;
    highlight?: { color: string; hours?: number; until_read?: boolean };
    notify?: boolean;
    show_in_feed?: boolean;
    /** Legt die Mail als Notiz mit Verweis in einem Notizordner ab (statt einer eigenen Aktivität). */
    save_to_notes?: { safe: string; folder_id: string };
}

export interface MailRule {
    id: string;
    name: string;
    color: string;
    enabled: boolean;
    sort_order: number;
    account_ids: string[];
    expression: MailExpr;
    actions: MailRuleActions;
    stop_processing: boolean;
    created_at: string;
    updated_at: string;
}

export interface MailRuleInput {
    name: string;
    color: string;
    enabled?: boolean;
    sort_order?: number;
    account_ids: string[];
    expression: MailExpr;
    actions: MailRuleActions;
    stop_processing?: boolean;
}

export async function listMailRules(): Promise<MailRule[]> {
    const res = await apiFetch('/api/v1/mail/rules');
    if (!res.ok) throw new Error(await readErrorMessage(res, 'Regeln konnten nicht geladen werden'));
    return ((await res.json()) as { rules?: MailRule[] }).rules ?? [];
}

export async function createMailRule(input: MailRuleInput): Promise<MailRule> {
    const res = await apiFetch('/api/v1/mail/rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(await readErrorMessage(res, 'Regel konnte nicht gespeichert werden'));
    return (await res.json()) as MailRule;
}

export async function updateMailRule(id: string, input: Partial<MailRuleInput>): Promise<MailRule> {
    const res = await apiFetch(`/api/v1/mail/rules/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(await readErrorMessage(res, 'Regel konnte nicht gespeichert werden'));
    return (await res.json()) as MailRule;
}

export async function deleteMailRule(id: string): Promise<void> {
    const res = await apiFetch(`/api/v1/mail/rules/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!res.ok) throw new Error(await readErrorMessage(res, 'Regel konnte nicht gelöscht werden'));
}

export interface MailRuleTestResult {
    checked: number;
    matched: number;
    samples: { subject: string; from_name: string; from_address: string; received_at: string }[];
}

/** Probiert einen Regelbaum an den neuesten 200 gespeicherten Mails aus. */
export async function testMailRule(expression: MailExpr, accountIds: string[]): Promise<MailRuleTestResult> {
    const res = await apiFetch('/api/v1/mail/rules/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expression, account_ids: accountIds }),
    });
    if (!res.ok) throw new Error(await readErrorMessage(res, 'Test fehlgeschlagen'));
    return (await res.json()) as MailRuleTestResult;
}

export interface MailRuleApplyResult {
    checked: number;
    matched: number;
    applied: number;
    errors: string[];
}

/** Wendet eine Regel von Hand an: auf eine Mail, einen Ordner eines Postfachs oder alle Postfächer der Regel. */
export async function applyMailRule(id: string, target: { messageId?: string; accountId?: string; folder?: string; limit?: number }): Promise<MailRuleApplyResult> {
    const res = await apiFetch(`/api/v1/mail/rules/${encodeURIComponent(id)}/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message_id: target.messageId, account_id: target.accountId, folder: target.folder, limit: target.limit }),
    });
    if (!res.ok) throw new Error(await readErrorMessage(res, 'Regel konnte nicht angewendet werden'));
    const data = (await res.json()) as Partial<MailRuleApplyResult>;
    return { checked: data.checked ?? 0, matched: data.matched ?? 0, applied: data.applied ?? 0, errors: data.errors ?? [] };
}
