import { describe, it, expect, beforeEach, vi } from 'vitest';
import React, { act } from 'react';
import { buttonByText, click, deferred, isDanger, mount, showsLoading, typeInto } from '@/components/UI/overlay/__tests__/dialogTestHelpers';

const searchGate = { current: null as null | ReturnType<typeof deferred<{ ok: boolean; status: number; json: () => Promise<unknown> }>> };
const sharesPayload = [{ file_id: 'f1', user_id: 'u2', status: 'accepted', permission: 'view', username: 'Anna' }];

vi.mock('@/lib/api', () => ({
    apiFetch: vi.fn(async (url: string, opts?: { method?: string }) => {
        if (url.includes('/contacts/search') && searchGate.current) return searchGate.current.promise;
        if (opts?.method === 'DELETE' && deleteGate.current) return deleteGate.current.promise;
        if (url.includes('/shares')) return { ok: true, status: 200, json: async () => sharesPayload };
        return { ok: true, status: 200, json: async () => [] };
    }),
}));
const deleteGate = { current: null as null | ReturnType<typeof deferred<{ ok: boolean; status: number; json: () => Promise<unknown> }>> };
vi.mock('@/lib/feedback', () => ({ notify: vi.fn(), notifyError: vi.fn(), askConfirm: vi.fn(async () => true) }));

import { useDataStore } from '@/store/useDataStore';
import ShareModal from '../../ShareModal';
import ShareManagementPanel from '../../ShareManagementPanel';

const noop = () => {};

beforeEach(() => {
    document.body.innerHTML = '';
    searchGate.current = null;
    deleteGate.current = null;
    useDataStore.setState({ myId: 'me', language: 'de' } as never);
});

describe('sharing dialogs on the shared overlay', () => {
    it('share dialog: search shows LoadingIndicator in its button while pending (no delete action here)', async () => {
        searchGate.current = deferred();
        await mount(<ShareModal fileId="f1" fileName="Notiz" onClose={noop} onShare={async () => {}} myId="me" callerPermission="view" />);
        expect(document.querySelector('[role="dialog"]')).not.toBeNull();
        await typeInto(document.querySelector('input[type="email"]'), 'x@y.de');
        await click(buttonByText('Suchen'));
        const searchBtn = buttonByText('Suchen') as HTMLButtonElement;
        expect(searchBtn.disabled).toBe(true);
        expect(showsLoading(searchBtn)).toBe(true);
        await act(async () => searchGate.current!.resolve({ ok: true, status: 200, json: async () => [] }));
    });

    it('management panel: revoke uses the danger button and shows LoadingIndicator while pending', async () => {
        deleteGate.current = deferred();
        await mount(<ShareManagementPanel fileId="f1" onClose={noop} isOwner />);
        const revoke = buttonByText('Entfernen');
        expect(isDanger(revoke)).toBe(true);
        await click(revoke);
        const busy = buttonByText('Entfernen') as HTMLButtonElement;
        expect(busy.disabled).toBe(true);
        expect(showsLoading(busy)).toBe(true);
        await act(async () => deleteGate.current!.resolve({ ok: true, status: 200, json: async () => ({}) }));
    });

    it('management panel: leaving a shared note uses the danger button', async () => {
        await mount(<ShareManagementPanel fileId="f1" onClose={noop} isOwner={false} myPermission="view" onLeave={noop} />);
        expect(isDanger(buttonByText('Notiz verlassen'))).toBe(true);
    });
});
