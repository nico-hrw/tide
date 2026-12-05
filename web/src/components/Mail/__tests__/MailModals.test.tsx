import { describe, it, expect, beforeEach, vi } from 'vitest';
import React, { act } from 'react';
import { buttonByText, deferred, isDanger, mount, showsLoading, submit } from '@/components/UI/overlay/__tests__/dialogTestHelpers';

vi.mock('@/lib/mailApi', async (orig) => ({
    ...(await orig<typeof import('@/lib/mailApi')>()),
    createMailAccount: vi.fn(),
    updateMailAccount: vi.fn(),
    deleteMailAccount: vi.fn(),
    testMailConnection: vi.fn(),
    createMailFilter: vi.fn(),
    updateMailFilter: vi.fn(),
    deleteMailFilter: vi.fn(),
    createMailRule: vi.fn(),
    updateMailRule: vi.fn(),
    deleteMailRule: vi.fn(),
    testMailRule: vi.fn(),
    listRemoteFolders: vi.fn(async () => []),
}));

import * as api from '@/lib/mailApi';
import type { MailAccount, MailFilter, MailRule } from '@/lib/mailApi';
import MailAccountModal from '../MailAccountModal';
import MailFilterModal from '../MailFilterModal';
import MailRuleModal from '../MailRuleModal';

const account = {
    id: 'a1', user_id: 'u', label: 'Uni', email: 'a@b.de', color: '#3B82F6', imap_host: 'imap.b.de', imap_port: 993,
    imap_tls: true, imap_username: 'a@b.de', sync_enabled: true, unread_count: 0, load_remote_images: false, created_at: '', updated_at: '',
} as MailAccount;
const expr = { op: 'and' as const, children: [{ op: 'match' as const, field: 'has_attachment' as const }] };
const filter = {
    id: 'f1', user_id: 'u', name: 'Rechnungen', color: '#6366F1', account_ids: [], folder: '', from_contains: '', subject_contains: '',
    query: '', only_unread: false, only_starred: false, show_in_feed: true, sort_order: 0, condition: expr, created_at: '', updated_at: '',
} as MailFilter;
const rule = {
    id: 'r1', name: 'Profs', color: '#6366F1', enabled: true, sort_order: 0, account_ids: [], expression: expr,
    actions: { star: true, show_in_feed: true }, stop_processing: false, created_at: '', updated_at: '',
} as MailRule;

const submitButton = () => document.querySelector('button[type="submit"]');
const noop = () => {};

beforeEach(() => {
    document.body.innerHTML = '';
    vi.clearAllMocks();
});

describe('mail dialogs on the shared overlay', () => {
    it('account: save shows LoadingIndicator in the primary button while pending', async () => {
        const d = deferred();
        vi.mocked(api.updateMailAccount).mockReturnValue(d.promise as never);
        await mount(<MailAccountModal open account={account} onClose={noop} onSaved={noop} />);
        expect(document.querySelector('[role="dialog"]')).not.toBeNull();
        await submit(document.querySelector('form'));
        expect(showsLoading(submitButton())).toBe(true);
        expect((submitButton() as HTMLButtonElement).disabled).toBe(true);
        await act(async () => d.resolve());
    });

    it('account: remove uses the danger button', async () => {
        await mount(<MailAccountModal open account={account} onClose={noop} onSaved={noop} />);
        expect(isDanger(buttonByText('Entfernen'))).toBe(true);
    });

    it('filter: save shows LoadingIndicator in the primary button while pending', async () => {
        const d = deferred();
        vi.mocked(api.updateMailFilter).mockReturnValue(d.promise as never);
        await mount(<MailFilterModal open filter={filter} accounts={[]} onClose={noop} onSaved={noop} />);
        await submit(document.querySelector('form'));
        expect(showsLoading(submitButton())).toBe(true);
        await act(async () => d.resolve());
    });

    it('filter: delete uses the danger button', async () => {
        await mount(<MailFilterModal open filter={filter} accounts={[]} onClose={noop} onSaved={noop} />);
        expect(isDanger(buttonByText('Löschen'))).toBe(true);
    });

    it('rule: save shows LoadingIndicator in the primary button while pending', async () => {
        const d = deferred();
        vi.mocked(api.updateMailRule).mockReturnValue(d.promise as never);
        await mount(<MailRuleModal open rule={rule} accounts={[account]} onClose={noop} onSaved={noop} />);
        await submit(document.querySelector('form'));
        expect(showsLoading(submitButton())).toBe(true);
        await act(async () => d.resolve());
    });

    it('rule: delete uses the danger button', async () => {
        await mount(<MailRuleModal open rule={rule} accounts={[account]} onClose={noop} onSaved={noop} />);
        expect(isDanger(buttonByText('Löschen'))).toBe(true);
    });
});
